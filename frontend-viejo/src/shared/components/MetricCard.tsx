import type { ReactNode } from 'react';

export interface MetricCardProps {
  label: string;
  value: string;
  caption?: string;
  badge?: ReactNode;
  accent?: boolean;
  monospaceValue?: boolean;
}

export function MetricCard({
  label,
  value,
  caption,
  badge,
  accent = false,
  monospaceValue = false,
}: MetricCardProps) {
  return (
    <article className="flex flex-col overflow-hidden rounded-lg border border-line-subtle bg-surface">
      {accent && <div className="h-[2px] w-full shrink-0 bg-brand-accent" aria-hidden="true" />}
      <div className="flex flex-1 flex-col justify-between gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <span className="text-[13px] leading-[1.4] font-medium text-ink-secondary">
            {label}
          </span>
          {badge}
        </div>

        <p
          className={`text-[20px] leading-[1.3] font-bold tracking-tight text-ink-primary tabular-nums ${monospaceValue ? 'font-mono text-[15px]' : ''}`}
        >
          {value}
        </p>

        {caption && (
          <p className="text-[12px] leading-[1.4] font-medium text-ink-secondary tabular-nums">
            {caption}
          </p>
        )}
      </div>
    </article>
  );
}
