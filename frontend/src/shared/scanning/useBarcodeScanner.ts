import { useCallback, useEffect, useRef, useState } from 'react';

export type ScannerConnectionState = 'connecting' | 'connected' | 'disconnected';

export type ScannerSource = 'hid' | 'virtual';

export interface BarcodeScanMeta {
  source: ScannerSource;
  format: string;
  origin: 'hid' | 'webcam' | 'movil' | 'manual';
  timestamp: string;
}

export interface UseBarcodeScannerOptions {
  /**
   * Callback unificado para ambas fuentes (escáner físico HID y WebSocket virtual).
   */
  onScan: (codigo: string, meta: BarcodeScanMeta) => void;
  /**
   * Si es false, ignora las ráfagas HID (por ejemplo, cuando hay un modal de cobro abierto).
   * La conexión WebSocket se mantiene viva para no perder estado en la barra superior.
   */
  enabled?: boolean;
  /**
   * Permite deshabilitar completamente el listener WebSocket.
   */
  enableWebSocket?: boolean;
  /**
   * URL base del agente local (http://127.0.0.1:9100 por defecto).
   */
  agentUrl?: string;
  /**
   * Intervalo máximo en ms entre teclas para considerar la secuencia una ráfaga HID.
   */
  maxKeyIntervalMs?: number;
  /**
   * Longitud mínima del código para disparar lectura HID.
   */
  minLength?: number;
  /**
   * Callback opcional cuando cambia el estado del WebSocket del escáner.
   */
  onStatusChange?: (status: ScannerConnectionState) => void;
}

export interface UseBarcodeScannerResult {
  wsStatus: ScannerConnectionState;
  lastScan: { codigo: string; meta: BarcodeScanMeta } | null;
  reconnect: () => void;
}

const DEFAULT_AGENT_URL =
  import.meta.env.VITE_PRINT_AGENT_URL?.trim() || 'http://127.0.0.1:9100';

function toWebSocketUrl(baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, '');
  if (clean.startsWith('https://')) {
    return `wss://${clean.slice('https://'.length)}/ws`;
  }
  if (clean.startsWith('http://')) {
    return `ws://${clean.slice('http://'.length)}/ws`;
  }
  if (clean.startsWith('ws://') || clean.startsWith('wss://')) {
    return clean.endsWith('/ws') ? clean : `${clean}/ws`;
  }
  return `ws://${clean}/ws`;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return true;
  }
  return target.isContentEditable;
}

function normalizeOrigin(raw: unknown): BarcodeScanMeta['origin'] {
  if (typeof raw !== 'string') return 'manual';
  const low = raw.trim().toLowerCase();
  if (low === 'webcam') return 'webcam';
  if (low === 'movil' || low === 'mobile') return 'movil';
  return 'manual';
}

export function useBarcodeScanner({
  onScan,
  enabled = true,
  enableWebSocket = true,
  agentUrl = DEFAULT_AGENT_URL,
  maxKeyIntervalMs = 50,
  minLength = 3,
  onStatusChange,
}: UseBarcodeScannerOptions): UseBarcodeScannerResult {
  const [wsStatus, setWsStatus] = useState<ScannerConnectionState>(
    enableWebSocket ? 'connecting' : 'disconnected',
  );
  const [lastScan, setLastScan] = useState<{ codigo: string; meta: BarcodeScanMeta } | null>(null);
  const [connectAttempt, setConnectAttempt] = useState(0);

  const onScanRef = useRef(onScan);
  const enabledRef = useRef(enabled);
  const onStatusChangeRef = useRef(onStatusChange);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);

  useEffect(() => {
    onStatusChangeRef.current = onStatusChange;
  }, [onStatusChange]);

  const updateStatus = useCallback((next: ScannerConnectionState) => {
    setWsStatus(next);
    onStatusChangeRef.current?.(next);
  }, []);

  const reconnect = useCallback(() => {
    setConnectAttempt((prev) => prev + 1);
  }, []);

  // 1) Escáner físico real (HID Keyboard Wedge)
  useEffect(() => {
    let buffer = '';
    let lastKeyTime = 0;

    const reset = () => {
      buffer = '';
      lastKeyTime = 0;
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!enabledRef.current) {
        reset();
        return;
      }

      // Ignorar combinaciones con Ctrl/Alt/Meta (atajos de navegador/POS)
      if (event.ctrlKey || event.altKey || event.metaKey) {
        reset();
        return;
      }

      // No interferir cuando el usuario escribe en inputs normales
      // ni duplicar lecturas cuando el foco ya está en el input del escáner
      if (isEditableElement(event.target)) {
        reset();
        return;
      }

      const now = performance.now();

      if (event.key === 'Enter') {
        if (buffer.length >= minLength && now - lastKeyTime <= maxKeyIntervalMs * 2.5) {
          const code = buffer.trim();
          reset();
          if (code.length >= minLength) {
            event.preventDefault();
            event.stopPropagation();
            const meta: BarcodeScanMeta = {
              source: 'hid',
              format: 'HID',
              origin: 'hid',
              timestamp: new Date().toISOString(),
            };
            setLastScan({ codigo: code, meta });
            onScanRef.current(code, meta);
          }
          return;
        }
        reset();
        return;
      }

      if (event.key.length === 1) {
        if (lastKeyTime > 0 && now - lastKeyTime > maxKeyIntervalMs) {
          buffer = event.key;
        } else {
          buffer += event.key;
        }
        lastKeyTime = now;
      } else if (event.key !== 'Shift' && event.key !== 'Dead') {
        reset();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [maxKeyIntervalMs, minLength]);

  // 2) Escáner virtual (WebSocket desde print-agent)
  useEffect(() => {
    if (!enableWebSocket) {
      updateStatus('disconnected');
      return;
    }

    let disposed = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let retries = 0;

    const wsUrl = toWebSocketUrl(agentUrl);

    const scheduleReconnect = () => {
      if (disposed) return;
      const delay = Math.min(1000 * Math.pow(1.5, retries), 8000);
      retries = Math.min(retries + 1, 6);
      reconnectTimer = window.setTimeout(connect, delay);
    };

    const connect = () => {
      if (disposed) return;
      updateStatus('connecting');

      try {
        socket = new WebSocket(wsUrl);
      } catch {
        updateStatus('disconnected');
        scheduleReconnect();
        return;
      }

      socket.addEventListener('open', () => {
        if (disposed) return;
        retries = 0;
        updateStatus('connected');
      });

      socket.addEventListener('message', (event) => {
        if (disposed || !enabledRef.current) return;
        try {
          const msg = JSON.parse(String(event.data)) as {
            tipo?: string;
            codigo?: string;
            formato?: string;
            origen?: string;
            timestamp?: string;
          };

          if (msg.tipo === 'codigo_escaneado' && typeof msg.codigo === 'string') {
            const code = msg.codigo.trim();
            if (!code) return;
            const meta: BarcodeScanMeta = {
              source: 'virtual',
              format: typeof msg.formato === 'string' && msg.formato.trim() ? msg.formato : 'MANUAL',
              origin: normalizeOrigin(msg.origen),
              timestamp: msg.timestamp || new Date().toISOString(),
            };
            setLastScan({ codigo: code, meta });
            onScanRef.current(code, meta);
          }
        } catch {
          // Ignorar mensajes no JSON o de otros subsistemas
        }
      });

      socket.addEventListener('close', () => {
        if (disposed) return;
        updateStatus('disconnected');
        scheduleReconnect();
      });

      socket.addEventListener('error', () => {
        if (disposed) return;
        // 'close' se disparará enseguida y gestionará la reconexión
      });
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (socket) {
        socket.close();
      }
    };
  }, [agentUrl, enableWebSocket, connectAttempt, updateStatus]);

  return {
    wsStatus,
    lastScan,
    reconnect,
  };
}
