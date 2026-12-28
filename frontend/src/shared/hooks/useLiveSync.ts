import { useCallback, useEffect, useRef, useState } from 'react';
import {
  systemApi,
  type SystemPulseData,
  type SystemPulseRate,
} from '../api/systemApi';

export type LiveSyncMode = 'gestion' | 'caja' | 'public';
export type LiveSyncStatus = 'connecting' | 'live' | 'offline';

export interface UseLiveSyncOptions {
  /** 'gestion' = 4 s, 'caja' = 15 s, 'public' = 15 s sin token */
  mode: LiveSyncMode;
  intervalMs?: number;
  enabled?: boolean;
  onPulseChange?: (next: SystemPulseData, prev: SystemPulseData | null) => void;
  onBcvRateChange?: (nextRate: SystemPulseRate | null, prevRate: SystemPulseRate | null) => void;
  onTaxesChange?: (nextHash: string, prevHash: string) => void;
}

export interface UseLiveSyncResult {
  status: LiveSyncStatus;
  pulse: SystemPulseData | null;
  lastSyncedAt: Date | null;
  secondsAgo: number | null;
  isSyncing: boolean;
  refreshNow: () => Promise<void>;
}

const DEFAULT_INTERVAL_BY_MODE: Record<LiveSyncMode, number> = {
  gestion: 4000,
  caja: 15000,
  public: 15000,
};

/**
 * Sincronizacion en tiempo real sobre red LAN usando GET /api/sistema/pulso.
 * - /gestion: polling cada 4 s + inmediato al enfocar la pestana.
 * - /caja: polling cada 15 s + al enfocar pestana (detecta cambios de tasa BCV o impuestos sin interrumpir cobros).
 * - /login ('public'): estado del servidor y tasa BCV vigente sin requerir sesion.
 */
export function useLiveSync({
  mode,
  intervalMs,
  enabled = true,
  onPulseChange,
  onBcvRateChange,
  onTaxesChange,
}: UseLiveSyncOptions): UseLiveSyncResult {
  const effectiveInterval = intervalMs ?? DEFAULT_INTERVAL_BY_MODE[mode];

  const [status, setStatus] = useState<LiveSyncStatus>('connecting');
  const [pulse, setPulse] = useState<SystemPulseData | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [secondsAgo, setSecondsAgo] = useState<number | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const prevPulseRef = useRef<SystemPulseData | null>(null);
  const inflightRef = useRef<AbortController | null>(null);

  const callbacksRef = useRef({ onPulseChange, onBcvRateChange, onTaxesChange });
  callbacksRef.current = { onPulseChange, onBcvRateChange, onTaxesChange };

  const fetchPulse = useCallback(async () => {
    if (!enabled) return;

    inflightRef.current?.abort();
    const controller = new AbortController();
    inflightRef.current = controller;
    setIsSyncing(true);

    try {
      const response = await systemApi.getPulse({
        signal: controller.signal,
        skipAuth: mode === 'public',
      });

      if (controller.signal.aborted) {
        return;
      }

      const next = response.data;
      const prev = prevPulseRef.current;

      setPulse(next);
      setStatus('live');
      const now = new Date();
      setLastSyncedAt(now);
      setSecondsAgo(0);

      if (prev === null || prev.hash_pulso !== next.hash_pulso) {
        callbacksRef.current.onPulseChange?.(next, prev);
      }

      if (prev !== null) {
        const prevRateKey = prev.tasa_bcv ? `${prev.tasa_bcv.id}:${prev.tasa_bcv.tasa_ves}` : '';
        const nextRateKey = next.tasa_bcv ? `${next.tasa_bcv.id}:${next.tasa_bcv.tasa_ves}` : '';
        if (prevRateKey !== nextRateKey) {
          callbacksRef.current.onBcvRateChange?.(next.tasa_bcv, prev.tasa_bcv);
        }

        const prevTaxHash = prev.versiones?.impuestos_hash ?? '';
        const nextTaxHash = next.versiones?.impuestos_hash ?? '';
        if (prevTaxHash && nextTaxHash && prevTaxHash !== nextTaxHash) {
          callbacksRef.current.onTaxesChange?.(nextTaxHash, prevTaxHash);
        }
      }

      prevPulseRef.current = next;
    } catch (error) {
      if (controller.signal.aborted) {
        return;
      }
      if (error instanceof Error && error.message === 'Solicitud cancelada.') {
        return;
      }
      setStatus('offline');
    } finally {
      if (inflightRef.current === controller) {
        setIsSyncing(false);
      }
    }
  }, [enabled, mode]);

  useEffect(() => {
    if (!enabled) {
      inflightRef.current?.abort();
      return;
    }

    void fetchPulse();

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchPulse();
      }
    }, effectiveInterval);

    const handleFocus = () => {
      if (document.visibilityState === 'visible') {
        void fetchPulse();
      }
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
      inflightRef.current?.abort();
    };
  }, [enabled, effectiveInterval, fetchPulse]);

  useEffect(() => {
    if (!lastSyncedAt) {
      setSecondsAgo(null);
      return;
    }
    const tick = () => {
      setSecondsAgo(Math.max(0, Math.floor((Date.now() - lastSyncedAt.getTime()) / 1000)));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [lastSyncedAt]);

  return {
    status,
    pulse,
    lastSyncedAt,
    secondsAgo,
    isSyncing,
    refreshNow: fetchPulse,
  };
}
