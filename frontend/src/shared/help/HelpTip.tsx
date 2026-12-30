import { useEffect, useId, useRef, useState } from 'react';
import { HelpCircleIcon, XIcon } from '../../design-system';
import { useHelp } from './HelpContext';

export interface HelpTipProps {
  title: string;
  content: string;
  example?: string;
  /** Palabra clave para abrir directamente en el Glosario del HelpDrawer */
  glossaryQuery?: string;
  className?: string;
}

/**
 * Ícono contextual `?` accesible por clic, toque y teclado (sin depender de hover).
 * En escritorio despliega popover limpio; en móvil (< 640px) abre panel centrado seguro.
 */
export function HelpTip({
  title,
  content,
  example,
  glossaryQuery,
  className = '',
}: HelpTipProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const panelId = useId();
  const { openHelp } = useHelp();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  return (
    <span ref={rootRef} className={`relative inline-flex items-center ${className}`}>
      <button
        type="button"
        aria-label={`Ayuda: ${title}`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className="h-5 w-5 rounded-full inline-flex items-center justify-center text-ink-muted hover:text-brand-interactive hover:bg-subtle focus-visible:outline-2 focus-visible:outline-brand-interactive transition-colors cursor-pointer shrink-0"
      >
        <HelpCircleIcon size={14} />
      </button>

      {open && (
        <>
          {/* Backdrop solo en móvil */}
          <div
            className="sm:hidden fixed inset-0 z-50"
            style={{ backgroundColor: 'var(--overlay)' }}
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
          />

          <div
            id={panelId}
            role="dialog"
            aria-label={title}
            onClick={(e) => e.stopPropagation()}
            className="fixed inset-x-4 bottom-4 sm:inset-auto sm:left-0 sm:bottom-full sm:mb-2 z-50 w-auto sm:w-[290px] rounded-[var(--radius-lg)] border border-border-subtle bg-elevated p-3.5 shadow-[var(--shadow-floating)] text-left"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-[13px] font-bold text-ink-primary leading-snug">{title}</p>
              <button
                type="button"
                aria-label="Cerrar explicación"
                onClick={() => setOpen(false)}
                className="h-6 w-6 rounded-[var(--radius-xs)] inline-flex items-center justify-center text-ink-muted hover:bg-subtle hover:text-ink-primary cursor-pointer shrink-0"
              >
                <XIcon size={14} />
              </button>
            </div>

            <p className="mt-1.5 text-[12px] leading-relaxed text-ink-secondary">{content}</p>

            {example && (
              <p className="mt-2 rounded-[var(--radius-md)] border border-border-subtle bg-canvas px-2.5 py-1.5 text-[11px] font-mono text-ink-primary tabular-nums">
                {example}
              </p>
            )}

            {glossaryQuery && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  openHelp('glossary', glossaryQuery);
                }}
                className="mt-2.5 text-[12px] font-semibold text-brand-interactive hover:text-brand-interactive-hover cursor-pointer"
              >
                Ver más en glosario
              </button>
            )}
          </div>
        </>
      )}
    </span>
  );
}

/**
 * Botón compacto `?` para barras superiores (Caja, Gestión, Selector de modo).
 */
export function HelpTriggerButton({
  compact = false,
  className = '',
}: {
  compact?: boolean;
  className?: string;
}) {
  const { openHelp } = useHelp();

  return (
    <button
      type="button"
      onClick={() => openHelp('screen')}
      aria-label="Abrir ayuda (F1)"
      title="Ayuda (F1)"
      className={[
        'h-9 rounded-[var(--radius-md)] border border-border-subtle bg-surface text-ink-secondary hover:border-border-strong hover:text-ink-primary hover:bg-subtle transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0',
        compact ? 'w-9' : 'px-2.5 text-[12px] font-semibold',
        className,
      ].join(' ')}
    >
      <HelpCircleIcon size={16} />
      {!compact && <span className="hidden md:inline">Ayuda</span>}
    </button>
  );
}
