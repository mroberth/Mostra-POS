import { useCallback, useEffect, useRef, useState } from 'react';

export type DebouncedCheckStatus = 'idle' | 'checking' | 'valid' | 'invalid';

export interface UseDebouncedCheckOptions {
  /** Valor actual del campo (o clave compuesta) a verificar. */
  value: string;
  /** Si es false, no se ejecuta ninguna consulta remota. */
  enabled?: boolean;
  /** Longitud mínima del valor recortado para consultar. */
  minLength?: number;
  /** Retardo debounce en ms (por defecto 380 ms para cuidar la LAN). */
  delayMs?: number;
  /** Valor a ignorar (ej. SKU/documento del registro que se está editando). */
  ignoreValue?: string | null;
  /** Función asíncrona que devuelve string con mensaje de error si falla, o null si es válido/disponible. */
  check: (trimmedValue: string, signal: AbortSignal) => Promise<string | null>;
}

export interface DebouncedCheckResult {
  status: DebouncedCheckStatus;
  error: string | null;
  isChecking: boolean;
  reset: () => void;
}

function isAbort(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (typeof err === 'object' && err !== null && 'code' in err) {
    return (err as { code?: unknown }).code === 'REQUEST_ABORTED';
  }
  return false;
}

/**
 * Hook transversal para validaciones de unicidad en tiempo real contra MariaDB.
 * Usa debounce + AbortController para evitar sobrecargar la LAN o el rate limit.
 */
export function useDebouncedCheck({
  value,
  enabled = true,
  minLength = 1,
  delayMs = 380,
  ignoreValue = null,
  check,
}: UseDebouncedCheckOptions): DebouncedCheckResult {
  const [status, setStatus] = useState<DebouncedCheckStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const checkRef = useRef(check);
  const abortRef = useRef<AbortController | null>(null);

  checkRef.current = check;

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStatus('idle');
    setError(null);
  }, []);

  useEffect(() => {
    const trimmed = value.trim();
    const ignored = ignoreValue !== null ? ignoreValue.trim() : null;

    if (
      !enabled ||
      trimmed === '' ||
      trimmed.length < minLength ||
      (ignored !== null && ignored !== '' && trimmed.toLowerCase() === ignored.toLowerCase())
    ) {
      reset();
      return;
    }

    abortRef.current?.abort();
    setStatus('checking');
    setError(null);

    const controller = new AbortController();
    abortRef.current = controller;

    const timerId = window.setTimeout(() => {
      void (async () => {
        try {
          const message = await checkRef.current(trimmed, controller.signal);
          if (controller.signal.aborted || abortRef.current !== controller) return;
          if (message) {
            setStatus('invalid');
            setError(message);
          } else {
            setStatus('valid');
            setError(null);
          }
        } catch (err) {
          if (isAbort(err) || controller.signal.aborted || abortRef.current !== controller) {
            return;
          }
          // Ante error temporal de red no bloquear el formulario; el backend valida al guardar
          setStatus('idle');
          setError(null);
        }
      })();
    }, delayMs);

    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [value, enabled, minLength, delayMs, ignoreValue, reset]);

  return {
    status,
    error,
    isChecking: status === 'checking',
    reset,
  };
}
