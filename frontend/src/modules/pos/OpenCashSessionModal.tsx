import { useState, type FormEvent } from 'react';
import { Button, InputField, Modal } from '../../design-system';
import { cashApi, type CashSession } from '../../shared/api/cashApi';
import { ApiClientError } from '../../shared/api/client';
import { parseFlexibleDecimalInput } from '../../shared/utils/localeVe';

export interface OpenCashSessionModalProps {
  open: boolean;
  terminalCode: string;
  onOpened: (session: CashSession) => void;
  onClose: () => void;
}

export function OpenCashSessionModal({
  open,
  terminalCode,
  onOpened,
  onClose,
}: OpenCashSessionModalProps) {
  const [usd, setUsd] = useState('0.00');
  const [ves, setVes] = useState('0.00');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;

    const cleanUsd = parseFlexibleDecimalInput(usd || '0', 2);
    const cleanVes = parseFlexibleDecimalInput(ves || '0', 2);
    if (cleanUsd === null || cleanVes === null) {
      setError('Ingresa montos válidos con máximo 2 decimales.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const res = await cashApi.openSession({
        terminal_codigo: terminalCode,
        efectivo_inicial_usd: cleanUsd,
        efectivo_inicial_ves: cleanVes,
      });
      onOpened(res.data);
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'No se pudo abrir la sesión de caja.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Abrir turno de caja"
      description={`Declara el fondo inicial en efectivo de ${terminalCode} antes de emitir ventas.`}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="pos-open-cash-form" variant="primary" loading={submitting}>
            Abrir caja
          </Button>
        </>
      }
    >
      <form id="pos-open-cash-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {error && (
          <p
            role="alert"
            className="rounded-[var(--radius-md)] border border-status-danger-border bg-status-danger-bg px-3.5 py-2.5 text-[13px] font-medium text-status-danger"
          >
            {error}
          </p>
        )}

        <InputField
          label="Fondo inicial en Efectivo $"
          mono
          inputMode="decimal"
          value={usd}
          onChange={(e) => setUsd(e.target.value)}
          leftAdornment={<span className="font-mono font-bold text-ink-secondary">$</span>}
          controlSize="pos"
        />

        <InputField
          label="Fondo inicial en Efectivo Bs."
          mono
          inputMode="decimal"
          value={ves}
          onChange={(e) => setVes(e.target.value)}
          leftAdornment={<span className="font-mono font-bold text-ink-secondary">Bs.</span>}
          controlSize="pos"
        />
      </form>
    </Modal>
  );
}
