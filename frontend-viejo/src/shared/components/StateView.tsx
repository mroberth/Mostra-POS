import type { ReactNode } from 'react';
import { Button } from './Button';
import { AlertCircleIcon, AlertTriangleIcon, InboxIcon } from './Icons';

export type StateViewKind = 'loading' | 'empty' | 'error' | 'warning';

export interface StateViewProps {
  kind: StateViewKind;
  title?: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
  skeletonLines?: number;
  icon?: ReactNode;
}

export function StateView({
  kind,
  title,
  description,
  actionLabel,
  onAction,
  actionDisabled = false,
  skeletonLines = 3,
  icon,
}: StateViewProps) {
  if (kind === 'loading') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label={title ?? 'Cargando información'}
        className="rounded-lg border border-line-subtle bg-surface p-6"
      >
        <div className="space-y-4">
          <div className="h-5 w-48 animate-pulse rounded-xs bg-subtle" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {Array.from({ length: skeletonLines }).map((_, index) => (
              <div
                key={index}
                className="space-y-2.5 rounded-lg border border-line-subtle bg-canvas p-4"
              >
                <div className="h-3.5 w-24 animate-pulse rounded-xs bg-subtle" />
                <div className="h-6 w-32 animate-pulse rounded-xs bg-subtle" />
                <div className="h-3 w-20 animate-pulse rounded-xs bg-subtle" />
              </div>
            ))}
          </div>
          {description && (
            <p className="text-[12px] font-medium text-ink-muted">{description}</p>
          )}
        </div>
      </div>
    );
  }

  const defaultIcon =
    kind === 'error' ? (
      <AlertCircleIcon size={24} className="text-status-danger" />
    ) : kind === 'warning' ? (
      <AlertTriangleIcon size={24} className="text-status-warning" />
    ) : (
      <InboxIcon size={24} className="text-ink-muted" />
    );

  const iconContainerClass =
    kind === 'error'
      ? 'bg-status-danger-bg border-status-danger-border'
      : kind === 'warning'
        ? 'bg-status-warning-bg border-status-warning-border'
        : 'bg-subtle border-line-subtle';

  return (
    <div
      role={kind === 'error' || kind === 'warning' ? 'alert' : 'status'}
      className="flex flex-col items-start gap-4 rounded-lg border border-line-subtle bg-surface p-6 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-4">
        <div
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border ${iconContainerClass}`}
        >
          {icon ?? defaultIcon}
        </div>

        <div className="space-y-1">
          {title && (
            <h2 className="text-[16px] leading-[1.35] font-bold text-ink-primary">
              {title}
            </h2>
          )}
          {description && (
            <p className="max-w-xl text-[14px] leading-[1.5] text-ink-secondary">
              {description}
            </p>
          )}
        </div>
      </div>

      {actionLabel && onAction && (
        <Button
          variant="primary"
          size="md"
          onClick={onAction}
          disabled={actionDisabled}
          className="w-full shrink-0 sm:w-auto"
        >
          {actionLabel}
        </Button>
      )}
    </div>
  );
}
