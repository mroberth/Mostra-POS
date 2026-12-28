import type { ReactNode } from 'react';

export type StatusBadgeVariant =
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'neutral'
  | 'brand';

export interface StatusBadgeProps {
  variant?: StatusBadgeVariant;
  showDot?: boolean;
  pulseDot?: boolean;
  title?: string;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<StatusBadgeVariant, string> = {
  success:
    'bg-status-success-bg text-status-success border-status-success-border',
  warning:
    'bg-status-warning-bg text-status-warning border-status-warning-border',
  danger: 'bg-status-danger-bg text-status-danger border-status-danger-border',
  info: 'bg-status-info-bg text-status-info border-status-info-border',
  neutral: 'bg-subtle text-ink-secondary border-line-subtle',
  brand: 'bg-brand-tint text-ink-primary border-line-subtle',
};

const DOT_CLASSES: Record<StatusBadgeVariant, string> = {
  success: 'bg-status-success',
  warning: 'bg-status-warning',
  danger: 'bg-status-danger',
  info: 'bg-status-info',
  neutral: 'bg-ink-muted',
  brand: 'bg-brand-interactive',
};

export function StatusBadge({
  variant = 'neutral',
  showDot = false,
  pulseDot = false,
  title,
  children,
}: StatusBadgeProps) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 text-[11px] leading-[1.2] font-bold tabular-nums ${VARIANT_CLASSES[variant]}`}
    >
      {showDot && (
        <span
          aria-hidden="true"
          className={`h-2 w-2 shrink-0 rounded-full ${DOT_CLASSES[variant]} ${pulseDot ? 'animate-pulse' : ''}`}
        />
      )}
      <span>{children}</span>
    </span>
  );
}
