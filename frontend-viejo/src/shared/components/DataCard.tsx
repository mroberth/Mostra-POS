import type { ReactNode } from 'react';

export interface DataCardField {
  label: string;
  value: ReactNode;
  alignRight?: boolean;
}

export interface DataCardProps {
  /** Avatar o miniatura cuadrada opcional en la cabecera */
  media?: ReactNode;
  title: string;
  subtitle?: string;
  /** Máximo 1 Badge a la derecha de la cabecera */
  badge?: ReactNode;
  /** Máximo 2 datos clave en línea en el cuerpo (regla DMR Stack) */
  fields?: [DataCardField] | [DataCardField, DataCardField];
  /** Máximo 2 botones en el pie */
  actions?: ReactNode;
}

/**
 * Bloque estructural oficial DMR Stack (3 zonas):
 * 1. Cabecera: media opcional + título (1 línea) + subtítulo + máximo 1 Badge
 * 2. Cuerpo: máximo 2 datos clave en línea
 * 3. Pie: borde superior 1px + máximo 2 acciones
 */
export function DataCard({
  media,
  title,
  subtitle,
  badge,
  fields,
  actions,
}: DataCardProps) {
  return (
    <article className="flex flex-col overflow-hidden rounded-lg border border-line-subtle bg-surface">
      <div className="flex items-start justify-between gap-3 p-3.5">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {media && (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-line-subtle bg-subtle">
              {media}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[15px] leading-[1.35] font-bold text-ink-primary">
              {title}
            </h3>
            {subtitle && (
              <p className="truncate text-[12px] leading-[1.4] text-ink-muted">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        {badge && <div className="shrink-0">{badge}</div>}
      </div>

      {fields && fields.length > 0 && (
        <div className="grid grid-cols-2 gap-3 border-t border-line-subtle/60 px-3.5 py-2.5">
          {fields.map((field) => (
            <div
              key={field.label}
              className={`min-w-0 ${field.alignRight ? 'text-right' : ''}`}
            >
              <p className="text-[11px] leading-[1.3] font-medium text-ink-muted">
                {field.label}
              </p>
              <div className="truncate text-[13px] leading-[1.4] font-semibold text-ink-primary tabular-nums">
                {field.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {actions && (
        <div className="flex items-center justify-end gap-2 border-t border-line-subtle bg-canvas/60 px-3 py-2">
          {actions}
        </div>
      )}
    </article>
  );
}
