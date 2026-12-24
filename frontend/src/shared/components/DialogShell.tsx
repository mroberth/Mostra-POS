import { useEffect, useId, useRef, type ReactNode } from 'react';
import { XIcon } from './Icons';

export interface DialogShellProps {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  headerBadge?: ReactNode;
  onClose: () => void;
  closeLabel?: string;
  closeDisabled?: boolean;
  maxWidthClass?: string;
  mobileSheet?: boolean;
  children: ReactNode;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export function DialogShell({
  isOpen,
  title,
  subtitle,
  headerBadge,
  onClose,
  closeLabel = 'Cerrar ventana',
  closeDisabled = false,
  maxWidthClass = 'max-w-[560px]',
  mobileSheet = true,
  children,
}: DialogShellProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const closeDisabledRef = useRef(closeDisabled);

  onCloseRef.current = onClose;
  closeDisabledRef.current = closeDisabled;

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const dialogEl = dialogRef.current;
    const focusFirst = () => {
      if (!dialogEl) return;
      if (dialogEl.contains(document.activeElement)) return;
      const focusable = Array.from(
        dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      );
      if (focusable.length > 0) {
        focusable[0].focus();
      } else {
        dialogEl.focus();
      }
    };

    const frameId = window.requestAnimationFrame(focusFirst);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!closeDisabledRef.current) {
          event.stopPropagation();
          onCloseRef.current();
        }
        return;
      }

      if (event.key === 'Tab' && dialogEl) {
        const focusable = Array.from(
          dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);

        if (focusable.length === 0) {
          event.preventDefault();
          dialogEl.focus();
          return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (event.shiftKey) {
          if (!active || active === first || !dialogEl.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !dialogEl.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener('keydown', handleKeyDown, true);
      const prev = previousFocusRef.current;
      if (prev && document.contains(prev)) {
        prev.focus();
      }
    };
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className={`fixed inset-0 z-50 flex justify-center bg-overlay ${
        mobileSheet ? 'items-end p-0 sm:items-center sm:p-4' : 'items-center p-4'
      }`}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`flex w-full flex-col overflow-hidden border border-line-subtle bg-elevated shadow-floating ${maxWidthClass} ${
          mobileSheet
            ? 'max-h-[94dvh] rounded-t-sheet sm:max-h-[92dvh] sm:rounded-xl'
            : 'max-h-[92dvh] rounded-xl'
        }`}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line-subtle px-5 py-3.5">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id={titleId}
                className="text-[18px] leading-[1.3] font-bold text-ink-primary"
              >
                {title}
              </h2>
              {headerBadge}
            </div>
            {subtitle && (
              <p className="text-[13px] leading-[1.4] text-ink-secondary">{subtitle}</p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={closeDisabled}
            aria-label={closeLabel}
            className="inline-flex h-11 w-11 -mr-1.5 -mt-1 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-subtle hover:text-ink-primary disabled:opacity-50"
          >
            <XIcon size={20} />
          </button>
        </div>

        {children}
      </div>
    </div>
  );
}
