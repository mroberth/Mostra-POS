import type { FormEvent, ReactNode } from 'react';
import { Button, type ButtonVariant } from './Button';
import { DialogShell } from './DialogShell';

export interface FormModalProps {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  submitLabel: string;
  submitVariant?: ButtonVariant;
  cancelLabel?: string;
  submitDisabled?: boolean;
  hideFooter?: boolean;
  isSubmitting?: boolean;
  errorMessage?: string | null;
  maxWidthClass?: string;
  children: ReactNode;
}

export function FormModal({
  isOpen,
  title,
  subtitle,
  onClose,
  onSubmit,
  submitLabel,
  submitVariant = 'primary',
  cancelLabel = 'Cancelar',
  submitDisabled = false,
  hideFooter = false,
  isSubmitting = false,
  errorMessage = null,
  maxWidthClass = 'max-w-[560px]',
  children,
}: FormModalProps) {
  return (
    <DialogShell
      isOpen={isOpen}
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      closeDisabled={isSubmitting}
      maxWidthClass={maxWidthClass}
    >
      <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {errorMessage && (
            <div
              role="alert"
              className="rounded-md border border-status-danger-border bg-status-danger-bg px-3.5 py-2.5 text-[13px] font-medium text-status-danger"
            >
              {errorMessage}
            </div>
          )}
          {children}
        </div>

        {!hideFooter && (
          <div className="flex flex-col-reverse justify-end gap-2.5 border-t border-line-subtle bg-canvas px-5 py-3.5 sm:flex-row">
            <Button
              variant="secondary"
              size="md"
              className="min-h-[44px]"
              onClick={onClose}
              disabled={isSubmitting}
            >
              {cancelLabel}
            </Button>
            <Button
              type="submit"
              variant={submitVariant}
              size="md"
              className="min-h-[44px]"
              isLoading={isSubmitting}
              disabled={submitDisabled}
            >
              {submitLabel}
            </Button>
          </div>
        )}
      </form>
    </DialogShell>
  );
}
