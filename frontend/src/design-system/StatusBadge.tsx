import type { ReactNode } from 'react';

export type BadgeVariant = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'mint' | 'brand';

export interface StatusBadgeProps {
  variant?: BadgeVariant;
  dot?: boolean;
  pulse?: boolean;
  mono?: boolean;
  className?: string;
  children: ReactNode;
}

const VARIANT_STYLES: Record<BadgeVariant, string> = {
  success: 'bg-status-success-bg text-status-success border-status-success-border',
  warning: 'bg-status-warning-bg text-status-warning border-status-warning-border',
  danger: 'bg-status-danger-bg text-status-danger border-status-danger-border',
  info: 'bg-status-info-bg text-status-info border-status-info-border',
  neutral: 'bg-subtle text-ink-secondary border-border-subtle',
  // Sobre fondo mint suave: tinta #0A1136 o #008BA5 para contraste AA
  mint: 'bg-brand-accent-soft text-brand-interactive border-transparent',
  brand: 'bg-brand-primary text-brand-primary-fg border-transparent',
};

const DOT_STYLES: Record<BadgeVariant, string> = {
  success: 'bg-status-success',
  warning: 'bg-status-warning',
  danger: 'bg-status-danger',
  info: 'bg-status-info',
  neutral: 'bg-ink-muted',
  mint: 'bg-brand-accent',
  brand: 'bg-brand-accent',
};

export function StatusBadge({
  variant = 'neutral',
  dot = false,
  pulse = false,
  mono = false,
  className = '',
  children,
}: StatusBadgeProps) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold leading-[1.35] whitespace-nowrap',
        mono ? 'font-mono tabular-nums' : 'tabular-nums',
        VARIANT_STYLES[variant],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {dot && (
        <span
          className={[
            'h-1.5 w-1.5 rounded-full shrink-0',
            DOT_STYLES[variant],
            pulse ? 'animate-pulse' : '',
          ]
            .filter(Boolean)
            .join(' ')}
        />
      )}
      {children}
    </span>
  );
}
