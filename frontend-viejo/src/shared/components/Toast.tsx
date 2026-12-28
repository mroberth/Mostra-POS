import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckCircleIcon,
  XIcon,
} from './Icons';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: number;
  type: ToastType;
  message: string;
}

interface ToastContextValue {
  showToast: (message: string, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const TOAST_CLASSES: Record<ToastType, string> = {
  success: 'border-status-success-border bg-status-success-bg text-status-success',
  error: 'border-status-danger-border bg-status-danger-bg text-status-danger',
  warning: 'border-status-warning-border bg-status-warning-bg text-status-warning',
  info: 'border-status-info-border bg-status-info-bg text-status-info',
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<number, number>>(new Map());

  const dismiss = useCallback((id: number) => {
    const timerId = timersRef.current.get(id);
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, type: ToastType = 'success') => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev, { id, type, message }]);
      const timerId = window.setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4200);
      timersRef.current.set(id, timerId);
    },
    [],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* Posicionado bajo la topbar para nunca tapar totales ni CTA Cobrar (F10) */}
      <div className="pointer-events-none fixed left-4 right-4 top-16 z-[60] flex flex-col gap-2 sm:left-auto sm:w-full sm:max-w-sm">
        {toasts.map((toast) => {
          const isError = toast.type === 'error';
          return (
            <div
              key={toast.id}
              role={isError ? 'alert' : 'status'}
              aria-live={isError ? 'assertive' : 'polite'}
              className={`pointer-events-auto flex items-center justify-between gap-2 rounded-lg border py-2 pl-4 pr-1.5 text-[13px] font-semibold shadow-floating ${TOAST_CLASSES[toast.type]}`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                {toast.type === 'success' && <CheckCircleIcon size={20} className="shrink-0" />}
                {toast.type === 'error' && <AlertCircleIcon size={20} className="shrink-0" />}
                {toast.type === 'warning' && <AlertTriangleIcon size={20} className="shrink-0" />}
                <span className="break-words">{toast.message}</span>
              </div>

              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                aria-label="Cerrar notificación"
                className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-overlay-dark"
              >
                <XIcon size={16} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast debe usarse dentro de ToastProvider.');
  }
  return ctx;
}
