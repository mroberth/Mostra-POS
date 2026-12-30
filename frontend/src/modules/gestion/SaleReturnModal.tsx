import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Button,
  InputField,
  Modal,
  SelectField,
  StateView,
  StatusBadge,
  useToast,
} from '../../design-system';
import { ApiClientError } from '../../shared/api/client';
import { getStationTerminalCode } from '../../shared/config/stationConfig';
import {
  creditNotesApi,
  type SaleAdjustmentsResponse,
} from '../../shared/api/creditNotesApi';
import type { PaymentMethod, SaleSummaryItem } from '../../shared/api/salesApi';
import { decCompare, decIsPositive } from '../../shared/utils/decimal';
import {
  formatDateTimeVE,
  formatQtyDisplay,
  parseFlexibleDecimalInput,
} from '../../shared/utils/localeVe';
import { formatUSD, formatVES } from '../../shared/utils/money';

export interface SaleReturnModalProps {
  sale: SaleSummaryItem | null;
  onClose: () => void;
  onChanged: () => void;
}

/**
 * Modal de Devoluciones parciales (Notas de crédito internas) conectado a /api/ventas/{id}/notas*.
 */
export function SaleReturnModal({ sale, onClose, onChanged }: SaleReturnModalProps) {
  const { notify } = useToast();
  const [data, setData] = useState<SaleAdjustmentsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [returnQtys, setReturnQtys] = useState<Record<number, string>>({});
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('efectivo_ves');
  const [refundRef, setRefundRef] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadAdjustments = useCallback(async (saleId: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await creditNotesApi.getSaleAdjustments(saleId);
      setData(res.data);
      setReturnQtys({});
      setRefundRef('');
      setReason('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudieron consultar los ajustes de esta venta.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!sale) return;
    void loadAdjustments(sale.id);
  }, [sale, loadAdjustments]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!sale || !data || submitting) return;

    const items: Array<{ detalle_venta_id: number; cantidad: string }> = [];
    for (const line of data.lineas_disponibles) {
      const raw = (returnQtys[line.detalle_venta_id] ?? '').trim();
      if (!raw) continue;
      const clean = parseFlexibleDecimalInput(raw, 3);
      if (clean === null || !decIsPositive(clean, 3)) {
        notify({
          variant: 'error',
          title: 'Cantidad inválida',
          description: `Revisa la cantidad a devolver de ${line.nombre}.`,
        });
        return;
      }
      if (decCompare(clean, line.cantidad_disponible, 3) > 0) {
        notify({
          variant: 'error',
          title: 'Cantidad excedida',
          description: `Solo hay ${formatQtyDisplay(line.cantidad_disponible)} disponible(s) de ${line.nombre}.`,
        });
        return;
      }
      items.push({ detalle_venta_id: line.detalle_venta_id, cantidad: clean });
    }

    if (items.length === 0) {
      notify({
        variant: 'warning',
        title: 'Indica al menos un producto a devolver',
      });
      return;
    }

    if (!reason.trim()) {
      notify({
        variant: 'warning',
        title: 'Indica el motivo de la devolución',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await creditNotesApi.createCreditNote(sale.id, {
        terminal_codigo: getStationTerminalCode(),
        motivo: reason.trim(),
        metodo_reembolso: refundMethod,
        referencia_reembolso: refundRef.trim() || null,
        items,
      });
      setData(res.data);
      setReturnQtys({});
      setRefundRef('');
      setReason('');
      notify({
        variant: 'success',
        title: 'Devolución registrada',
        description: 'La nota de crédito, el reembolso y las existencias fueron actualizados.',
      });
      onChanged();
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo registrar la devolución',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const canReturn = data?.estado === 'completada';

  return (
    <Modal
      open={Boolean(sale)}
      onClose={onClose}
      title={sale ? `Devoluciones y notas · #${sale.numero_venta}` : 'Devoluciones'}
      description="Registra devoluciones parciales con reingreso automático al inventario y reembolso en caja."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cerrar
          </Button>
          {canReturn && (
            <Button
              type="submit"
              form="sale-return-form"
              variant="primary"
              loading={submitting}
            >
              Emitir devolución
            </Button>
          )}
        </>
      }
    >
      {loading ? (
        <StateView status="loading" rows={3} />
      ) : error ? (
        <StateView
          status="error"
          description={error}
          onRetry={sale ? () => void loadAdjustments(sale.id) : undefined}
        />
      ) : !data ? null : (
        <div className="space-y-5">
          {canReturn ? (
            <form
              id="sale-return-form"
              onSubmit={(e) => void handleSubmit(e)}
              className="space-y-4"
            >
              <div className="rounded-[var(--radius-lg)] border border-border-subtle overflow-hidden">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead className="bg-subtle text-ink-secondary">
                    <tr>
                      <th className="px-3.5 py-2 font-semibold">Producto</th>
                      <th className="px-3.5 py-2 font-semibold text-right">Disp.</th>
                      <th className="px-3.5 py-2 font-semibold text-right">Precio USD</th>
                      <th className="px-3.5 py-2 font-semibold text-right w-[120px]">
                        Devolver
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {data.lineas_disponibles.map((line) => (
                      <tr key={line.detalle_venta_id}>
                        <td className="px-3.5 py-2.5">
                          <p className="font-semibold text-ink-primary">{line.nombre}</p>
                          <p className="text-[11px] font-mono text-ink-muted">{line.sku}</p>
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                          {formatQtyDisplay(line.cantidad_disponible)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                          {formatUSD(line.precio_unitario_usd)}
                        </td>
                        <td className="px-3.5 py-2">
                          <InputField
                            aria-label={`Cantidad a devolver de ${line.nombre}`}
                            mono
                            inputMode="decimal"
                            placeholder="0"
                            disabled={!decIsPositive(line.cantidad_disponible, 3)}
                            value={returnQtys[line.detalle_venta_id] ?? ''}
                            onChange={(e) =>
                              setReturnQtys((prev) => ({
                                ...prev,
                                [line.detalle_venta_id]: e.target.value,
                              }))
                            }
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <SelectField
                  label="Método de reembolso"
                  value={refundMethod}
                  onChange={(e) => setRefundMethod(e.target.value as PaymentMethod)}
                >
                  <option value="efectivo_ves">Efectivo Bs.</option>
                  <option value="efectivo_usd">Efectivo $</option>
                  <option value="pago_movil">Pago Móvil (Bs.)</option>
                  <option value="zelle">Zelle ($)</option>
                </SelectField>
                <InputField
                  label="Referencia (opcional)"
                  mono
                  value={refundRef}
                  onChange={(e) => setRefundRef(e.target.value)}
                />
              </div>

              <InputField
                label="Motivo de devolución"
                required
                placeholder="ej. Producto defectuoso o cambio de artículo"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </form>
          ) : (
            <div className="rounded-[var(--radius-md)] border border-border-subtle bg-canvas px-4 py-3 text-[13px] text-ink-secondary">
              Esta venta está en estado <strong>{data.estado}</strong> y no admite nuevas
              devoluciones.
            </div>
          )}

          {/* Historial de notas emitidas */}
          {(data.notas_credito.length > 0 || data.notas_debito.length > 0) && (
            <div className="space-y-2.5 pt-2 border-t border-border-subtle">
              <h3 className="text-[14px] font-bold text-ink-primary">Notas registradas</h3>
              <ul className="space-y-2">
                {data.notas_credito.map((nc) => (
                  <li
                    key={`nc-${nc.id}`}
                    className="rounded-[var(--radius-md)] border border-border-subtle bg-canvas px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <StatusBadge variant="info">Nota de crédito</StatusBadge>
                        <span className="font-mono font-bold text-ink-primary">
                          {nc.numero_nota}
                        </span>
                      </div>
                      <p className="text-ink-secondary">
                        {nc.motivo} · {formatDateTimeVE(nc.creado_en)}
                      </p>
                    </div>
                    <span className="font-mono font-bold text-ink-primary tabular-nums">
                      {formatUSD(nc.total_usd)} / {formatVES(nc.total_ves)}
                    </span>
                  </li>
                ))}
                {data.notas_debito.map((nd) => (
                  <li
                    key={`nd-${nd.id}`}
                    className="rounded-[var(--radius-md)] border border-border-subtle bg-canvas px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <StatusBadge variant="warning">Nota de débito</StatusBadge>
                        <span className="font-mono font-bold text-ink-primary">
                          {nd.numero_nota}
                        </span>
                      </div>
                      <p className="text-ink-secondary">
                        {nd.motivo} · {formatDateTimeVE(nd.creado_en)}
                      </p>
                    </div>
                    <span className="font-mono font-bold text-ink-primary tabular-nums">
                      {formatUSD(nd.total_usd)} / {formatVES(nd.total_ves)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
