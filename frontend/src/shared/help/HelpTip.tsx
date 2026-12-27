import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircleIcon, XIcon } from '../components/Icons';
import { getGlossaryTerm } from './catalog';

export interface HelpTipProps {
  /** ID de un término en HELP_GLOSSARY (opcional si se pasa title + description) */
  termId?: string;
  /** Título personalizado si no se usa termId */
  title?: string;
  /** Explicación breve personalizada si no se usa termId */
  description?: string;
  /** Ejemplo numérico opcional */
  example?: string;
  /** Etiqueta accesible para lectores de pantalla */
  label?: string;
  className?: string;
}

interface PopoverCoords {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
  width?: number;
  maxHeight: number;
}

const VIEWPORT_MARGIN = 12;
const DESKTOP_POPOVER_WIDTH = 300;
const TRIGGER_GAP = 8;

export function HelpTip({
  termId,
  title,
  description,
  example,
  label,
  className = '',
}: HelpTipProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const popoverId = useId();

  const entry = termId ? getGlossaryTerm(termId) : undefined;
  const resolvedTitle = title ?? entry?.term ?? 'Ayuda rápida';
  const resolvedDescription = description ?? entry?.explanation ?? entry?.short ?? '';
  const resolvedExample = example ?? entry?.example;

  const updatePosition = useCallback(() => {
    if (typeof window === 'undefined' || !triggerRef.current) return;

    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // En móvil (< 640px) usar tarjeta inferior fija para lectura cómoda sin desbordes
    if (vw < 640) {
      setCoords({
        left: VIEWPORT_MARGIN,
        right: VIEWPORT_MARGIN,
        bottom: VIEWPORT_MARGIN,
        maxHeight: Math.max(180, vh - VIEWPORT_MARGIN * 4),
      });
      return;
    }

    const rect = triggerRef.current.getBoundingClientRect();
    const width = Math.min(DESKTOP_POPOVER_WIDTH, vw - VIEWPORT_MARGIN * 2);

    // Centrar respecto al botón y limitar estrictamente dentro del viewport horizontal
    let left = rect.left + rect.width / 2 - width / 2;
    if (left + width > vw - VIEWPORT_MARGIN) {
      left = vw - VIEWPORT_MARGIN - width;
    }
    if (left < VIEWPORT_MARGIN) {
      left = VIEWPORT_MARGIN;
    }

    const spaceBelow = vh - rect.bottom - TRIGGER_GAP - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - TRIGGER_GAP - VIEWPORT_MARGIN;
    const measuredHeight = popoverRef.current?.offsetHeight ?? 200;

    // Abrir arriba si no cabe abajo (ej. fila IVA dentro de totales del POS)
    const openAbove = spaceBelow < Math.min(measuredHeight, 220) && spaceAbove > spaceBelow;

    if (openAbove) {
      setCoords({
        left,
        bottom: vh - rect.top + TRIGGER_GAP,
        width,
        maxHeight: Math.max(140, spaceAbove),
      });
    } else {
      setCoords({
        left,
        top: rect.bottom + TRIGGER_GAP,
        width,
        maxHeight: Math.max(140, spaceBelow),
      });
    }
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);
    return () => window.cancelAnimationFrame(raf);
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const handleOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleViewportChange = () => updatePosition();

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey, true);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [open, updatePosition]);

  if (!resolvedDescription) return null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        aria-label={label ?? `¿Qué es ${resolvedTitle}?`}
        title={`¿Qué es ${resolvedTitle}?`}
        className={`inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-muted align-middle leading-none transition-colors hover:bg-subtle hover:text-ink-primary ${className}`}
      >
        <HelpCircleIcon size={16} className="h-3.5 w-3.5" />
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            id={popoverId}
            role="dialog"
            aria-label={resolvedTitle}
            style={{
              position: 'fixed',
              top: coords.top,
              bottom: coords.bottom,
              left: coords.left,
              right: coords.right,
              width: coords.width,
              maxHeight: coords.maxHeight,
            }}
            className="z-[70] overflow-y-auto rounded-lg border border-line-subtle bg-elevated p-3.5 text-left shadow-floating"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-[13px] leading-snug font-bold text-ink-primary">
                {resolvedTitle}
              </p>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Cerrar explicación"
                className="inline-flex h-7 w-7 -mt-1 -mr-1 shrink-0 cursor-pointer items-center justify-center rounded-sm text-ink-secondary hover:bg-subtle hover:text-ink-primary"
              >
                <XIcon size={16} />
              </button>
            </div>
            <p className="mt-1.5 text-[12px] leading-relaxed text-ink-secondary">
              {resolvedDescription}
            </p>
            {resolvedExample && (
              <p className="mt-2 rounded-md border border-line-subtle bg-subtle px-2.5 py-1.5 text-[11px] leading-relaxed text-ink-primary tabular-nums">
                <span className="font-semibold">Ejemplo: </span>
                {resolvedExample}
              </p>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
