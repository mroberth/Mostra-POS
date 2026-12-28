const CLIENT_ERROR_ENDPOINT = '/api/sistema/errores-cliente';
const DEDUPE_COOLDOWN_MS = 6000;

export type ClientErrorOrigin = 'frontend' | 'periferico';
export type ClientErrorSeverity = 'info' | 'advertencia' | 'error' | 'critico';

export interface ClientErrorPayload {
  origen?: ClientErrorOrigin;
  severidad?: ClientErrorSeverity;
  modulo?: string;
  codigo_error?: string;
  mensaje: string;
  metodo_http?: string;
  ruta?: string;
  estado_http?: number;
  archivo?: string;
  linea?: number;
  traza_sanitizada?: string;
  terminal_codigo?: string;
  contexto?: Record<string, unknown>;
}

const recentFingerprints = new Map<string, number>();
let globalHandlersInstalled = false;

function getApiBaseUrl(): string {
  const raw = import.meta.env.VITE_API_URL?.trim() || 'http://127.0.0.1:8000';
  return raw.replace(/\/+$/, '');
}

function getStoredToken(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return window.sessionStorage.getItem('pos_core_auth_token');
}

export function sanitizeClientText(value: string, maxLength = 500): string {
  if (!value) {
    return '';
  }
  let clean = value
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/=]{6,}/gi, '$1 [OCULTO]')
    .replace(
      /(["']?(?:clave|password|pin|token|authorization|api[_-]?key|secret|secreto|cookie)["']?\s*[:=]\s*["']?)([^"'\s,&;}\]]+)/gi,
      '$1[OCULTO]',
    )
    .replace(/\b[A-Za-z0-9\-_]{16,}\.[A-Za-z0-9\-_]{16,}\.[A-Za-z0-9\-_]{16,}\b/g, '[OCULTO]')
    .trim();

  if (clean.length > maxLength) {
    clean = `${clean.slice(0, Math.max(0, maxLength - 3))}...`;
  }
  return clean;
}

function shouldSkipDuplicate(fingerprint: string): boolean {
  const now = Date.now();
  const prev = recentFingerprints.get(fingerprint);
  if (prev !== undefined && now - prev < DEDUPE_COOLDOWN_MS) {
    return true;
  }
  recentFingerprints.set(fingerprint, now);
  if (recentFingerprints.size > 100) {
    for (const [key, ts] of recentFingerprints.entries()) {
      if (now - ts >= DEDUPE_COOLDOWN_MS) {
        recentFingerprints.delete(key);
      }
    }
  }
  return false;
}

function inferModuleFromRoute(route?: string): string {
  if (!route) return 'frontend';
  const parts = route.replace(/^\/+/, '').split('/');
  if (parts[0] === 'api' && parts[1]) {
    return parts[1].toLowerCase().slice(0, 60);
  }
  return 'frontend';
}

export function reportClientError(payload: ClientErrorPayload): void {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return;
  }

  // Nunca reportar errores originados por el propio endpoint de ingesta
  if (payload.ruta && payload.ruta.includes(CLIENT_ERROR_ENDPOINT)) {
    return;
  }

  const sanitizedMessage = sanitizeClientText(payload.mensaje || 'Error de cliente', 500);
  const ruta = payload.ruta ? sanitizeClientText(payload.ruta, 255) : undefined;
  const fingerprint = `${payload.origen ?? 'frontend'}|${payload.codigo_error ?? ''}|${payload.estado_http ?? 0}|${ruta ?? ''}|${sanitizedMessage.slice(0, 120)}`;

  if (shouldSkipDuplicate(fingerprint)) {
    return;
  }

  const body = {
    origen: payload.origen ?? 'frontend',
    severidad: payload.severidad ?? 'error',
    modulo: (payload.modulo || inferModuleFromRoute(ruta)).slice(0, 60),
    codigo_error: payload.codigo_error ? sanitizeClientText(payload.codigo_error, 80) : undefined,
    mensaje: sanitizedMessage,
    metodo_http: payload.metodo_http?.slice(0, 10),
    ruta,
    estado_http: payload.estado_http,
    archivo: payload.archivo ? sanitizeClientText(payload.archivo, 255) : undefined,
    linea: payload.linea,
    traza_sanitizada: payload.traza_sanitizada
      ? sanitizeClientText(payload.traza_sanitizada, 2500)
      : undefined,
    terminal_codigo: payload.terminal_codigo ?? 'CAJA-01',
    contexto: {
      url_pantalla: window.location.pathname,
      user_agent: navigator.userAgent.slice(0, 180),
      ...(payload.contexto ?? {}),
    },
  };

  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  // Envio completamente silencioso (fire-and-forget) para no bloquear caja ni generar bucles
  void fetch(`${getApiBaseUrl()}${CLIENT_ERROR_ENDPOINT}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    keepalive: true,
  }).catch(() => {
    // Silencioso si el servidor no responde
  });
}

export function installGlobalErrorHandlers(): void {
  if (typeof window === 'undefined' || globalHandlersInstalled) {
    return;
  }
  globalHandlersInstalled = true;

  window.addEventListener('error', (event) => {
    const err = event.error instanceof Error ? event.error : null;
    reportClientError({
      origen: 'frontend',
      severidad: 'critico',
      modulo: 'runtime_js',
      codigo_error: err?.name || 'WINDOW_ERROR',
      mensaje: event.message || err?.message || 'Error inesperado en la interfaz.',
      archivo: event.filename || undefined,
      linea: event.lineno || undefined,
      traza_sanitizada: err?.stack,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const isErr = reason instanceof Error;
    const message = isErr
      ? reason.message
      : typeof reason === 'string'
        ? reason
        : 'Promesa rechazada sin controlador.';
    reportClientError({
      origen: 'frontend',
      severidad: 'error',
      modulo: 'runtime_async',
      codigo_error: isErr ? reason.name : 'UNHANDLED_REJECTION',
      mensaje: message,
      traza_sanitizada: isErr ? reason.stack : undefined,
    });
  });
}
