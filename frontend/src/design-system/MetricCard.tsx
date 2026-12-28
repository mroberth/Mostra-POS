import type { ReactNode } from 'react';
import { StatusBadge, type BadgeVariant } from './StatusBadge';

export interface MetricCardProps {
  title: string;
  value: string;
  subtitle?: string;
  subtitleTone?: 'muted' | 'warning' | 'danger' | 'success';
  badge?: {
    label: string;
    variant?: BadgeVariant;
  };
  icon?: ReactNode;
  className?: string;
}

const SUBTITLE_TONE: Record<NonNullable<MetricCardProps['subtitleTone']>, string> = {
  muted: 'text-ink-muted',
  warning: 'text-status-warning font-medium',
  danger: 'text-status-danger font-medium',
  success: 'text-status-success font-medium',
};

export function MetricCard({
  title,
  value,
  subtitle,
  subtitleTone = 'muted',
  badge,
  icon,
  className = '',
}: MetricCardProps) {
  return (
    <section
      className={[
        'rounded-[var(--radius-lg)] border border-border-subtle bg-surface p-4 flex flex-col justify-between gap-2.5',
        className,
      ].join(' ')}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {icon && <span className="text-ink-muted shrink-0">{icon}</span>}
          <h3 className="text-[13px] font-medium text-ink-secondary truncate">{title}</h3>
        </div>
        {badge && (
          <StatusBadge variant={badge.variant ?? 'neutral'} className="shrink-0">
            {badge.label}
          </StatusBadge>
        )}
      </div>

      <div className="flex flex-col gap-0.5">
        <p className="text-[24px] font-bold tracking-tight text-ink-primary font-mono tabular-nums leading-tight">
          {value}
        </p>
        {subtitle && (
          <p className={`text-[12px] font-mono tabular-nums ${SUBTITLE_TONE[subtitleTone]}`}>
            {subtitle}
          </p>
        )}
      </div>
    </section>
  );
}
