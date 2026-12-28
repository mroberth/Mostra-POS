import type { ReactNode } from 'react';
import { StatusBadge, type BadgeVariant } from './StatusBadge';

export interface DataCardProps {
  title: string;
  subtitle?: string;
  leading?: ReactNode;
  badge?: {
    label: string;
    variant?: BadgeVariant;
  };
  facts?: Array<{
    label: string;
    value: ReactNode;
    mono?: boolean;
  }>;
  actions?: ReactNode;
  className?: string;
}

/**
 * DataCard de 3 zonas (cabecera, cuerpo max 2 datos clave, pie con borde 1px).
 * Obligatoria en movil (< 640px) para evitar tablas anchas ilegibles.
 */
export function DataCard({
  title,
  subtitle,
  leading,
  badge,
  facts = [],
  actions,
  className = '',
}: DataCardProps) {
  return (
    <article
      className={[
        'rounded-[var(--radius-lg)] border border-border-subtle bg-surface overflow-hidden',
        className,
      ].join(' ')}
    >
      <div className="flex items-start justify-between gap-3 p-3.5">
        <div className="flex items-center gap-3 min-w-0">
          {leading && <div className="shrink-0">{leading}</div>}
          <div className="min-w-0">
            <h4 className="text-[15px] font-bold text-ink-primary truncate leading-snug">{title}</h4>
            {subtitle && <p className="text-[12px] text-ink-muted truncate">{subtitle}</p>}
          </div>
        </div>
        {badge && (
          <StatusBadge variant={badge.variant ?? 'neutral'} className="shrink-0">
            {badge.label}
          </StatusBadge>
        )}
      </div>

      {facts.length > 0 && (
        <div className="grid grid-cols-2 gap-3 px-3.5 pb-3.5">
          {facts.slice(0, 2).map((fact) => (
            <div key={fact.label} className="min-w-0">
              <p className="text-[11px] font-medium text-ink-muted">{fact.label}</p>
              <div
                className={[
                  'text-[14px] font-semibold text-ink-primary truncate',
                  fact.mono ? 'font-mono tabular-nums' : 'tabular-nums',
                ].join(' ')}
              >
                {fact.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {actions && (
        <div className="flex items-center justify-end gap-2 border-t border-border-subtle bg-canvas/60 px-3.5 py-2.5">
          {actions}
        </div>
      )}
    </article>
  );
}
