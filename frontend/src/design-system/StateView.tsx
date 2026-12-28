import type { ReactNode } from 'react';
import { Button } from './Button';
import { AlertCircleIcon, InboxIcon, RefreshIcon } from './Icons';

export interface StateViewProps {
  status: 'loading' | 'empty' | 'error';
  title?: string;
  description?: string;
  action?: ReactNode;
  onRetry?: () => void;
  rows?: number;
  className?: string;
}

export function StateView({
  status,
  title,
  description,
  action,
  onRetry,
  rows = 4,
  className = '',
}: StateViewProps) {
  if (status === 'loading') {
    return (
      <div
        role="status"
        aria-label="Cargando información"
        className={`rounded-[var(--radius-lg)] border border-border-subtle bg-surface p-4 flex flex-col gap-3 ${className}`}
      >
        <div className="h-4 w-40 rounded bg-subtle animate-pulse" />
        {Array.from({ length: rows }).map((_, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4 py-1.5">
            <div className="h-4 w-1/3 rounded bg-subtle animate-pulse" />
            <div className="h-4 w-1/5 rounded bg-subtle animate-pulse" />
            <div className="h-4 w-1/6 rounded bg-subtle animate-pulse" />
          </div>
        ))}
      </div>
    );
  }

  const isError = status === 'error';

  return (
    <div
      className={[
        'rounded-[var(--radius-lg)] border border-border-subtle bg-surface px-6 py-10 text-center flex flex-col items-center justify-center gap-3',
        className,
      ].join(' ')}
    >
      <div
        className={[
          'h-11 w-11 rounded-full flex items-center justify-center',
          isError
            ? 'bg-status-danger-bg text-status-danger'
            : 'bg-subtle text-ink-muted',
        ].join(' ')}
      >
        {isError ? <AlertCircleIcon size={20} /> : <InboxIcon size={24} />}
      </div>

      <div className="max-w-md">
        <h3 className="text-[15px] font-bold text-ink-primary">
          {title ?? (isError ? 'Ocurrió un problema al cargar' : 'Sin resultados todavía')}
        </h3>
        {description && (
          <p className="mt-1 text-[13px] text-ink-secondary leading-relaxed">{description}</p>
        )}
      </div>

      {isError && onRetry && (
        <Button variant="secondary" size="sm" leftIcon={<RefreshIcon size={14} />} onClick={onRetry}>
          Reintentar
        </Button>
      )}
      {!isError && action}
    </div>
  );
}
