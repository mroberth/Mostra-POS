import { reportClientError } from '../diagnostics/errorReporter';

export interface ApiSuccessResponse<T> {
  ok: true;
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  details: Record<string, unknown>;
}

export interface ApiErrorResponse {
  ok: false;
  error: ApiErrorPayload;
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

export interface HealthCheckData {
  status: 'online';
  service: string;
  php_version: string;
  timezone: string;
  database: {
    connected: boolean;
    engine: string;
  };
  timestamp: string;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code = 'API_ERROR',
    details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const rawBaseUrl = import.meta.env.VITE_API_URL?.trim() || 'http://127.0.0.1:8000';
export const API_BASE_URL = rawBaseUrl.replace(/\/+$/, '');

const AUTH_TOKEN_STORAGE_KEY = 'pos_core_auth_token';

let activeToken: string | null =
  typeof window !== 'undefined' ? window.sessionStorage.getItem(AUTH_TOKEN_STORAGE_KEY) : null;

let unauthorizedListener: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  activeToken = token;
  if (typeof window === 'undefined') {
    return;
  }
  // Asegurar limpieza de cualquier token heredado en localStorage
  window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  if (token) {
    window.sessionStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
  } else {
    window.sessionStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  }
}

export function getAuthToken(): string | null {
  return activeToken;
}

export function setOnUnauthorized(listener: (() => void) | null): void {
  unauthorizedListener = listener;
}

export function resolveMediaUrl(relativePath: string | null | undefined): string | null {
  if (!relativePath) {
    return null;
  }
  if (relativePath.startsWith('http://') || relativePath.startsWith('https://')) {
    return relativePath;
  }
  const normalized = relativePath.startsWith('/') ? relativePath : `/${relativePath}`;
  return `${API_BASE_URL}${normalized}`;
}

export interface RequestOptions extends Omit<RequestInit, 'body' | 'method'> {
  timeoutMs?: number;
  skipAuth?: boolean;
  /** Evita reportar respuestas 4xx esperadas (ej. 404 en checks de disponibilidad). */
  silentErrorReport?: boolean;
}

async function executeFetch<T>(
  method: string,
  path: string,
  body?: unknown,
  options: RequestOptions = {},
  isMultipart = false,
): Promise<ApiSuccessResponse<T>> {
  const {
    timeoutMs = 8000,
    headers,
    skipAuth = false,
    silentErrorReport = false,
    signal: callerSignal,
    ...restOptions
  } = options;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (callerSignal?.aborted) {
    throw new ApiClientError('Solicitud cancelada.', 0, 'REQUEST_ABORTED');
  }

  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    callerSignal.addEventListener('abort', onCallerAbort, { once: true });
  }

  const authHeaders: Record<string, string> =
    !skipAuth && activeToken ? { Authorization: `Bearer ${activeToken}` } : {};

  try {
    const response = await fetch(`${API_BASE_URL}${normalizedPath}`, {
      ...restOptions,
      method,
      headers: {
        Accept: 'application/json',
        ...(!isMultipart && body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...authHeaders,
        ...headers,
      },
      body: isMultipart
        ? (body as FormData)
        : body !== undefined
          ? JSON.stringify(body)
          : undefined,
      signal: controller.signal,
    });

    const text = await response.text();
    let parsed: ApiResponse<T> | null = null;

    if (text) {
      try {
        parsed = JSON.parse(text) as ApiResponse<T>;
      } catch {
        throw new ApiClientError(
          'El servidor del negocio devolvió una respuesta inválida.',
          response.status,
          'INVALID_SERVER_RESPONSE',
        );
      }
    }

    if (response.status === 401 && !skipAuth && unauthorizedListener) {
      unauthorizedListener();
    }

    if (!response.ok || !parsed || !parsed.ok) {
      const errCode = parsed && !parsed.ok ? parsed.error.code : 'HTTP_ERROR';
      const errMessage =
        parsed && !parsed.ok
          ? parsed.error.message
          : 'No fue posible completar la solicitud. Intenta de nuevo en unos segundos.';

      // DIA-03: Reportar errores HTTP 4xx/5xx silenciosamente (sin bucles ni 401 esperados de login/sesion)
      const isExpectedAuthRejection =
        response.status === 401 &&
        (normalizedPath === '/api/auth/login' || normalizedPath === '/api/auth/me');
      if (
        !silentErrorReport &&
        response.status >= 400 &&
        normalizedPath !== '/api/sistema/errores-cliente' &&
        !isExpectedAuthRejection
      ) {
        reportClientError({
          origen: 'frontend',
          severidad: response.status >= 500 ? 'critico' : 'advertencia',
          codigo_error: errCode,
          mensaje: errMessage,
          metodo_http: method,
          ruta: normalizedPath,
          estado_http: response.status,
        });
      }

      if (parsed && !parsed.ok) {
        throw new ApiClientError(
          parsed.error.message,
          response.status,
          parsed.error.code,
          parsed.error.details,
        );
      }

      throw new ApiClientError(
        'No fue posible completar la solicitud. Intenta de nuevo en unos segundos.',
        response.status,
        'HTTP_ERROR',
      );
    }

    return parsed;
  } catch (error) {
    if (error instanceof ApiClientError) {
      throw error;
    }

    if (error instanceof DOMException && error.name === 'AbortError') {
      if (timedOut) {
        reportClientError({
          origen: 'frontend',
          severidad: 'error',
          codigo_error: 'NETWORK_TIMEOUT',
          mensaje: 'Tiempo de espera agotado al conectar con el servidor LAN.',
          metodo_http: method,
          ruta: normalizedPath,
          estado_http: 0,
        });
        throw new ApiClientError(
          'Se agotó el tiempo de espera al conectar con el servidor del negocio.',
          0,
          'NETWORK_TIMEOUT',
        );
      }
      throw new ApiClientError('Solicitud cancelada.', 0, 'REQUEST_ABORTED');
    }

    if (callerSignal?.aborted) {
      throw new ApiClientError('Solicitud cancelada.', 0, 'REQUEST_ABORTED');
    }

    if (normalizedPath !== '/api/sistema/errores-cliente' && normalizedPath !== '/api/health') {
      reportClientError({
        origen: 'frontend',
        severidad: 'error',
        codigo_error: 'NETWORK_UNREACHABLE',
        mensaje: 'Sin conexión con el servidor LAN.',
        metodo_http: method,
        ruta: normalizedPath,
      });
    }

    throw new ApiClientError(
      'No hay conexión con el servidor del negocio.',
      0,
      'NETWORK_UNREACHABLE',
    );
  } finally {
    window.clearTimeout(timeoutId);
    if (callerSignal) {
      callerSignal.removeEventListener('abort', onCallerAbort);
    }
  }
}

export const apiClient = {
  get: <T>(path: string, options?: RequestOptions) =>
    executeFetch<T>('GET', path, undefined, options),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    executeFetch<T>('POST', path, body, options),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    executeFetch<T>('PUT', path, body, options),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    executeFetch<T>('PATCH', path, body, options),
  delete: <T>(path: string, options?: RequestOptions) =>
    executeFetch<T>('DELETE', path, undefined, options),
  upload: <T>(path: string, formData: FormData, options?: RequestOptions) =>
    executeFetch<T>('POST', path, formData, { timeoutMs: 15000, ...options }, true),
};
