import { Button } from './Button';
import { DialogShell } from './DialogShell';

export interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary';
  isConfirming?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmDialog({
  isOpen,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancelar',
  variant = 'danger',
  isConfirming = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <DialogShell
      isOpen={isOpen}
      title={title}
      onClose={onCancel}
      closeDisabled={isConfirming}
      maxWidthClass="max-w-[440px]"
    >
      <div className="px-5 py-4">
        <p className="text-[14px] leading-[1.5] text-ink-secondary">{description}</p>
      </div>

      <div className="flex flex-col-reverse justify-end gap-2.5 border-t border-line-subtle bg-canvas px-5 py-3.5 sm:flex-row">
        <Button
          variant="secondary"
          size="md"
          className="min-h-[44px]"
          onClick={onCancel}
          disabled={isConfirming}
        >
          {cancelLabel}
        </Button>
        <Button
          variant={variant}
          size="md"
          className="min-h-[44px]"
          isLoading={isConfirming}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      </div>
    </DialogShell>
  );
}
