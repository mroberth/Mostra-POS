import { useState, type FormEvent } from 'react';
import {
  Button,
  ClockIcon,
  InputField,
  Modal,
  StateView,
  TrashIcon,
} from '../../design-system';
import type { HeldTicketItem } from '../../shared/api/salesApi';
import { formatDateTimeVE } from '../../shared/utils/localeVe';
import { formatUSD } from '../../shared/utils/money';
import { calculateCart } from './posMath';

export interface HeldTicketsModalProps {
  open: boolean;
  tickets: HeldTicketItem[];
  loading: boolean;
  hasActiveCartItems: boolean;
  bcvRate: string | null;
  onHoldCurrent: (label: string) => Promise<void>;
  onRestoreTicket: (ticket: HeldTicketItem) => Promise<void>;
  onDeleteTicket: (ticketId: number) => Promise<void>;
  onClose: () => void;
}

export function HeldTicketsModal({
  open,
  tickets,
  loading,
  hasActiveCartItems,
  bcvRate,
  onHoldCurrent,
  onRestoreTicket,
  onDeleteTicket,
  onClose,
}: HeldTicketsModalProps) {
  const [label, setLabel] = useState('');
  const [holding, setHolding] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const handleHoldSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!hasActiveCartItems || holding) return;
    setHolding(true);
    try {
      await onHoldCurrent(label.trim());
      setLabel('');
    } finally {
      setHolding(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Tickets en espera · F6"
      description="Guarda la venta actual para atender a otro cliente y retómala cuando regrese."
      size="md"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Cerrar · Esc
        </Button>
      }
    >
      <div className="space-y-5">
        {hasActiveCartItems && (
          <form
            onSubmit={(e) => void handleHoldSubmit(e)}
            className="rounded-[var(--radius-lg)] border border-border-subtle bg-canvas p-4 space-y-3"
          >
            <p className="text-[13px] font-bold text-ink-primary">
              Poner en espera el ticket actual
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="flex-1">
                <InputField
                  placeholder="Referencia opcional (ej. Señora camisa azul)"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                loading={holding}
                leftIcon={<ClockIcon size={16} />}
              >
                Poner en espera
              </Button>
            </div>
          </form>
        )}

        <div className="space-y-2.5">
          <p className="text-[13px] font-bold text-ink-primary">
            Guardados en esta caja ({tickets.length})
          </p>

          {loading ? (
            <StateView status="loading" rows={2} />
          ) : tickets.length === 0 ? (
            <StateView
              status="empty"
              title="No hay tickets en espera"
              description="Cuando pongas una venta en pausa aparecerá aquí para retomarla con un clic."
            />
          ) : (
            <ul className="space-y-2.5">
              {tickets.map((ticket) => {
                const items = ticket.datos_carrito?.items ?? [];
                const preview = calculateCart(
                  items,
                  bcvRate,
                  ticket.datos_carrito?.modo_tarifa ?? 'auto',
                );
                const customerName = ticket.datos_carrito?.cliente?.nombre ?? 'Consumidor final';
                const isBusy = busyId === ticket.id;

                return (
                  <li
                    key={ticket.id}
                    className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-[14px] font-bold text-ink-primary truncate">
                        {ticket.etiqueta || `Ticket #${ticket.id}`}
                      </p>
                      <p className="text-[12px] text-ink-secondary truncate">
                        {customerName} · {items.length}{' '}
                        {items.length === 1 ? 'producto' : 'productos'}
                      </p>
                      <p className="text-[11px] font-mono text-ink-muted tabular-nums">
                        {formatDateTimeVE(ticket.creado_en)} · Ref.{' '}
                        <strong className="text-ink-primary">
                          {formatUSD(preview.total_sin_igtf_usd)}
                        </strong>
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={isBusy}
                        onClick={() => {
                          setBusyId(ticket.id);
                          void onRestoreTicket(ticket).finally(() => setBusyId(null));
                        }}
                      >
                        Retomar
                      </Button>
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-label={`Eliminar ticket ${ticket.id}`}
                        onClick={() => {
                          setBusyId(ticket.id);
                          void onDeleteTicket(ticket.id).finally(() => setBusyId(null));
                        }}
                        className="h-8 w-8 rounded-[var(--radius-sm)] inline-flex items-center justify-center text-ink-muted hover:bg-status-danger-bg hover:text-status-danger transition-colors cursor-pointer disabled:opacity-40"
                      >
                        <TrashIcon size={16} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}
