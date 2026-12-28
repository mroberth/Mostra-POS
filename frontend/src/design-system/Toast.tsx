import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckCircleIcon,
  InfoIcon,
  XIcon,
} from './Icons';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastInput {
  variant?: ToastVariant;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

interface ToastItem extends ToastInput {
  id: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  notify: (input: ToastInput) => string;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const ICON_BG: Record<ToastVariant, string> = {
  success: 'bg-status-success-bg text-status-success',
  error: 'bg-status-danger-bg text-status-danger',
  warning: 'bg-status-warning-bg text-status-warning',
  info: 'bg-status-info-bg text-status-info',
};

function ToastIcon({ variant }: { variant: ToastVariant }) {
  switch (variant) {
    case 'success':
      return <CheckCircleIcon size={18} />;
    case 'error':
      return <AlertCircleIcon size={18} />;
    case 'warning':
      return <AlertTriangleIcon size={18} />;
    default:
      return <InfoIcon size={18} />;
  }
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback(
    (input: ToastInput): string => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const toast: ToastItem = {
        ...input,
        id,
        variant: input.variant ?? 'info',
      };
      setItems((prev) => [...prev.slice(-3), toast]);

      const duration = input.durationMs ?? 4500;
      if (duration > 0) {
        window.setTimeout(() => dismiss(id), duration);
      }
      return id;
    },
    [dismiss],
  );

  const value = useMemo(() => ({ notify, dismiss }), [notify, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2.5 w-[calc(100vw-2rem)] max-w-[420px] pointer-events-none"
      >
        {items.map((item) => (
          <div
            key={item.id}
            role={item.variant === 'error' ? 'alert' : 'status'}
            className="pointer-events-auto flex items-center gap-3 rounded-[var(--radius-lg)] border border-border-subtle bg-elevated px-4 py-3 shadow-[var(--shadow-floating)]"
          >
            <span
              className={[
                'h-8 w-8 rounded-full flex items-center justify-center shrink-0',
                ICON_BG[item.variant],
              ].join(' ')}
            >
              <ToastIcon variant={item.variant} />
            </span>

            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-bold text-ink-primary leading-snug">{item.title}</p>
              {item.description && (
                <p className="text-[12px] text-ink-secondary leading-snug mt-0.5">
                  {item.description}
                </p>
              )}
            </div>

            {item.actionLabel && item.onAction && (
              <button
                type="button"
                onClick={() => {
                  item.onAction?.();
                  dismiss(item.id);
                }}
                className="h-8 px-2.5 rounded-[var(--radius-sm)] border border-border-subtle bg-subtle text-[12px] font-semibold text-ink-primary hover:bg-chrome transition-colors cursor-pointer shrink-0"
              >
                {item.actionLabel}
              </button>
            )}

            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label="Cerrar notificación"
              className="h-7 w-7 rounded-[var(--radius-xs)] inline-flex items-center justify-center text-ink-muted hover:bg-subtle hover:text-ink-primary transition-colors cursor-pointer shrink-0"
            >
              <XIcon size={14} />
            </button>
          </div>
        ))}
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
