import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ApiClientError } from '../../shared/api/client';
import {
  Button,
  DialogShell,
  InputField,
  SelectField,
  StateView,
  StatusBadge,
  useToast,
} from '../../shared/components';
import { decAdd, decCompare, decIsPositive, decMul, decRound, decToVes } from '../../shared/utils/decimal';
import { formatDateTimeVE } from '../../shared/utils/localeVe';
import { formatRateBCV, formatUSD, formatVES } from '../../shared/utils/money';
import type { PaymentMethod, SaleSummaryItem } from '../pos/types';
import { creditNotesApi, type SaleAdjustmentsResponse } from './creditNotesApi';

export interface SaleAdjustmentsModalProps {
  sale: SaleSummaryItem | null;
  terminalCode: string;
  onClose: () => void;
  onUpdated: () => void;
}

type ModalTab = 'nc' | 'nd' | 'history';

const REFUND_METHOD_OPTIONS = [
  { value: 'efectivo_ves', label: 'Efectivo Bs (VES)' },
  { value: 'efectivo_usd', label: 'Efectivo USD' },
  { value: 'pago_movil', label: 'Pago Móvil (VES)' },
  { value: 'zelle', label: 'Zelle (USD)' },
];

export function SaleAdjustmentsModal({
  sale,
  terminalCode,
  onClose,
  onUpdated,
}: SaleAdjustmentsModalProps) {
  const { showToast } = useToast();
  const [tab, setTab] = useState<ModalTab>('nc');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<SaleAdjustmentsResponse | null>(null);

  // Estado Nota de Crédito (devolución parcial)
  const [returnQtyMap, setReturnQtyMap] = useState<Record<number, string>>({});
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('efectivo_ves');
  const [refundRef, setRefundRef] = useState('');
  const [ncReason, setNcReason] = useState('');
  const [submittingNc, setSubmittingNc] = useState(false);
  const [ncError, setNcError] = useState<string | null>(null);

  // Estado Nota de Débito (cargo adicional)
  const [ndConcept, setNdConcept] = useState('');
  const [ndQty, setNdQty] = useState('1');
  const [ndAmountUsd, setNdAmountUsd] = useState('');
  const [ndTaxRate, setNdTaxRate] = useState('16');
  const [ndReason, setNdReason] = useState('');
  const [submittingNd, setSubmittingNd] = useState(false);
  const [ndError, setNdError] = useState<string | null>(null);

  const loadData = useCallback(async (saleId: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await creditNotesApi.getSaleAdjustments(saleId);
      setData(res.data);
      const initialMap: Record<number, string> = {};
      for (const line of res.data.lineas_disponibles) {
        initialMap[line.detalle_venta_id] = '';
      }
      setReturnQtyMap(initialMap);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'No se pudieron cargar las notas de esta venta.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!sale) {
      setData(null);
      return;
    }
    setTab('nc');
    setNcReason('');
    setRefundRef('');
    setNcError(null);
    setNdConcept('');
    setNdQty('1');
    setNdAmountUsd('');
    setNdReason('');
    setNdError(null);
    void loadData(sale.id);
  }, [sale, loadData]);

  const ncEstimate = useMemo(() => {
    if (!data) return { usd: '0.00', ves: '0.00', itemsCount: 0 };
    let totalUsd = '0.00';
    let itemsCount = 0;

    for (const line of data.lineas_disponibles) {
      const raw = (returnQtyMap[line.detalle_venta_id] ?? '').trim().replace(',', '.');
      if (!raw || !decIsPositive(raw, 3)) continue;
      if (decCompare(raw, line.cantidad_disponible, 3) > 0) continue;
      const subUsd = decMul(line.precio_unitario_usd, raw, 2);
      const taxFactor = decMul(line.tasa_impuesto, '0.01', 4);
      const ivaUsd = decMul(subUsd, taxFactor, 2);
      totalUsd = decAdd(totalUsd, decAdd(subUsd, ivaUsd, 2), 2);
      itemsCount++;
    }

    return {
      usd: totalUsd,
      ves: decToVes(totalUsd, data.tasa_bcv, 2),
      itemsCount,
    };
  }, [data, returnQtyMap]);

  const handleSubmitNc = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!sale || !data) return;
    setNcError(null);

    const items: Array<{ detalle_venta_id: number; cantidad: string }> = [];
    for (const line of data.lineas_disponibles) {
      const raw = (returnQtyMap[line.detalle_venta_id] ?? '').trim().replace(',', '.');
      if (!raw || !decIsPositive(raw, 3)) continue;
      items.push({
        detalle_venta_id: line.detalle_venta_id,
        cantidad: decRound(raw, 3),
      });
    }

    if (items.length === 0) {
      setNcError('Indica la cantidad a devolver en al menos un producto.');
      return;
    }
    if (ncReason.trim() === '') {
      setNcError('Explica el motivo de la devolución.');
      return;
    }

    setSubmittingNc(true);
    try {
      const res = await creditNotesApi.createCreditNote(sale.id, {
        terminal_codigo: terminalCode,
        motivo: ncReason.trim(),
        metodo_reembolso: refundMethod,
        referencia_reembolso: refundRef.trim() || null,
        items,
      });
      setData(res.data);
      setNcReason('');
      setRefundRef('');
      setReturnQtyMap({});
      setTab('history');
      showToast('Nota de crédito emitida e inventario actualizado', 'success');
      onUpdated();
    } catch (err) {
      setNcError(
        err instanceof ApiClientError ? err.message : 'No se pudo emitir la nota de crédito.',
      );
    } finally {
      setSubmittingNc(false);
    }
  };

  const handleSubmitNd = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!sale) return;
    setNdError(null);

    if (ndConcept.trim() === '' || ndReason.trim() === '') {
      setNdError('Completa el concepto y el motivo del cargo.');
      return;
    }
    const unitNorm = ndAmountUsd.trim().replace(',', '.');
    if (!unitNorm || !decIsPositive(unitNorm, 4)) {
      setNdError('Ingresa un monto unitario en USD mayor a cero.');
      return;
    }

    setSubmittingNd(true);
    try {
      const res = await creditNotesApi.createDebitNote(sale.id, {
        motivo: ndReason.trim(),
        items: [
          {
            concepto: ndConcept.trim(),
            cantidad: decRound(ndQty.trim().replace(',', '.') || '1', 3),
            monto_unitario_usd: decRound(unitNorm, 4),
            tasa_impuesto: ndTaxRate,
          },
        ],
      });
      setData(res.data);
      setNdConcept('');
      setNdQty('1');
      setNdAmountUsd('');
      setNdReason('');
      setTab('history');
      showToast('Nota de débito interna registrada', 'success');
      onUpdated();
    } catch (err) {
      setNdError(
        err instanceof ApiClientError ? err.message : 'No se pudo emitir la nota de débito.',
      );
    } finally {
      setSubmittingNd(false);
    }
  };

  const canCreateNote = data?.estado === 'completada';
  const totalNotesCount =
    (data?.notas_credito.length ?? 0) + (data?.notas_debito.length ?? 0);

  return (
    <DialogShell
      isOpen={Boolean(sale)}
      title={sale ? `Devoluciones y notas · ${sale.numero_venta}` : 'Notas'}
      subtitle={
        data
          ? `Tasa snapshot de la venta: ${formatRateBCV(data.tasa_bcv)} · Documento interno sin validez fiscal`
          : undefined
      }
      headerBadge={
        data ? (
          <StatusBadge variant={data.estado === 'completada' ? 'success' : 'warning'}>
            {data.estado}
          </StatusBadge>
        ) : undefined
      }
      onClose={onClose}
      maxWidthClass="max-w-[680px]"
    >
      <div className="flex flex-col">
        <div
          role="tablist"
          aria-label="Tipo de ajuste"
          className="grid grid-cols-3 border-b border-line-subtle px-4 pt-2"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'nc'}
            onClick={() => setTab('nc')}
            className={`min-h-[44px] cursor-pointer border-b-2 text-[13px] font-semibold ${
              tab === 'nc'
                ? 'border-brand-accent text-ink-primary'
                : 'border-transparent text-ink-secondary hover:text-ink-primary'
            }`}
          >
            Devolución (NC)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'nd'}
            onClick={() => setTab('nd')}
            className={`min-h-[44px] cursor-pointer border-b-2 text-[13px] font-semibold ${
              tab === 'nd'
                ? 'border-brand-accent text-ink-primary'
                : 'border-transparent text-ink-secondary hover:text-ink-primary'
            }`}
          >
            Cargo (ND)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'history'}
            onClick={() => setTab('history')}
            className={`min-h-[44px] cursor-pointer border-b-2 text-[13px] font-semibold ${
              tab === 'history'
                ? 'border-brand-accent text-ink-primary'
                : 'border-transparent text-ink-secondary hover:text-ink-primary'
            }`}
          >
            Historial ({totalNotesCount})
          </button>
        </div>

        <div className="max-h-[70vh] overflow-y-auto p-5">
          {loading ? (
            <StateView kind="loading" title="Cargando líneas de la venta" />
          ) : error ? (
            <StateView
              kind="error"
              title="Error cargando ajustes"
              description={error}
              actionLabel="Reintentar"
              onAction={() => sale && void loadData(sale.id)}
            />
          ) : data && tab === 'nc' ? (
            <form onSubmit={(e) => void handleSubmitNc(e)} className="space-y-4">
              {!canCreateNote && (
                <div className="rounded-md border border-status-warning-border bg-status-warning-bg px-3 py-2 text-[12px] text-status-warning">
                  Esta venta ya no está en estado completada; no admite nuevas devoluciones.
                </div>
              )}

              <div className="overflow-hidden rounded-md border border-line-subtle">
                <table className="w-full border-collapse text-left text-[12px] tabular-nums">
                  <thead className="bg-subtle text-ink-secondary">
                    <tr>
                      <th className="px-3 py-2">Producto</th>
                      <th className="px-3 py-2 text-right">Vendida</th>
                      <th className="px-3 py-2 text-right">Disp.</th>
                      <th className="px-3 py-2 text-right">Devolver</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-subtle">
                    {data.lineas_disponibles.map((line) => (
                      <tr key={line.detalle_venta_id}>
                        <td className="px-3 py-2">
                          <p className="font-semibold text-ink-primary">{line.nombre}</p>
                          <p className="text-[11px] text-ink-secondary">
                            {formatUSD(line.precio_unitario_usd)} c/u
                          </p>
                        </td>
                        <td className="px-3 py-2 text-right text-ink-secondary">
                          {line.cantidad_vendida}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-ink-primary">
                          {line.cantidad_disponible}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="text"
                            inputMode="decimal"
                            disabled={!canCreateNote || !decIsPositive(line.cantidad_disponible, 3)}
                            value={returnQtyMap[line.detalle_venta_id] ?? ''}
                            onChange={(e) =>
                              setReturnQtyMap((prev) => ({
                                ...prev,
                                [line.detalle_venta_id]: e.target.value,
                              }))
                            }
                            placeholder="0"
                            aria-label={`Cantidad a devolver de ${line.nombre}`}
                            className="min-h-[36px] w-20 rounded-md border border-line-strong bg-surface px-2 text-right text-[13px] font-semibold text-ink-primary disabled:bg-subtle"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <SelectField
                  label="Método de reembolso"
                  value={refundMethod}
                  onChange={(e) => setRefundMethod(e.target.value as PaymentMethod)}
                  options={REFUND_METHOD_OPTIONS}
                  disabled={!canCreateNote}
                />
                <InputField
                  label="Referencia reembolso (opcional)"
                  value={refundRef}
                  onChange={(e) => setRefundRef(e.target.value)}
                  placeholder="Ej. ref. Pago Móvil o Zelle"
                  disabled={!canCreateNote}
                />
              </div>

              <InputField
                label="Motivo de la devolución"
                value={ncReason}
                onChange={(e) => setNcReason(e.target.value)}
                maxLength={255}
                placeholder="Ej. producto defectuoso o cambio de talla"
                disabled={!canCreateNote}
                required
              />

              {ncEstimate.itemsCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line-subtle bg-canvas px-3.5 py-2.5 text-[13px] tabular-nums">
                  <span className="text-ink-secondary">Reembolso estimado (tasa origen):</span>
                  <span className="font-bold text-ink-primary">
                    {formatUSD(ncEstimate.usd)} / {formatVES(ncEstimate.ves)}
                  </span>
                </div>
              )}

              {ncError && (
                <p
                  role="alert"
                  className="rounded-md border border-status-danger-border bg-status-danger-bg px-3 py-2 text-[12px] text-status-danger"
                >
                  {ncError}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <Button variant="secondary" type="button" className="min-h-[44px]" onClick={onClose}>
                  Cerrar
                </Button>
                <Button
                  variant="primary"
                  type="submit"
                  className="min-h-[44px]"
                  disabled={!canCreateNote}
                  isLoading={submittingNc}
                >
                  Emitir nota de crédito
                </Button>
              </div>
            </form>
          ) : data && tab === 'nd' ? (
            <form onSubmit={(e) => void handleSubmitNd(e)} className="space-y-4">
              {!canCreateNote && (
                <div className="rounded-md border border-status-warning-border bg-status-warning-bg px-3 py-2 text-[12px] text-status-warning">
                  Solo puedes registrar notas de débito sobre ventas completadas.
                </div>
              )}
              <InputField
                label="Concepto del cargo adicional"
                value={ndConcept}
                onChange={(e) => setNdConcept(e.target.value)}
                maxLength={180}
                placeholder="Ej. flete adicional o ajuste de precio"
                disabled={!canCreateNote}
                required
              />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <InputField
                  label="Cantidad"
                  inputMode="decimal"
                  tabular
                  value={ndQty}
                  onChange={(e) => setNdQty(e.target.value)}
                  disabled={!canCreateNote}
                  required
                />
                <InputField
                  label="Monto unitario (USD)"
                  inputMode="decimal"
                  tabular
                  value={ndAmountUsd}
                  onChange={(e) => setNdAmountUsd(e.target.value)}
                  placeholder="0.00"
                  disabled={!canCreateNote}
                  required
                />
                <SelectField
                  label="IVA (%)"
                  value={ndTaxRate}
                  onChange={(e) => setNdTaxRate(e.target.value)}
                  disabled={!canCreateNote}
                  options={[
                    { value: '0', label: '0% (Exento)' },
                    { value: '8', label: '8% (Reducido)' },
                    { value: '16', label: '16% (General)' },
                  ]}
                />
              </div>
              <InputField
                label="Motivo"
                value={ndReason}
                onChange={(e) => setNdReason(e.target.value)}
                maxLength={255}
                placeholder="Ej. envío extra acordado con el cliente"
                disabled={!canCreateNote}
                required
              />
              {ndError && (
                <p
                  role="alert"
                  className="rounded-md border border-status-danger-border bg-status-danger-bg px-3 py-2 text-[12px] text-status-danger"
                >
                  {ndError}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <Button variant="secondary" type="button" className="min-h-[44px]" onClick={onClose}>
                  Cerrar
                </Button>
                <Button
                  variant="primary"
                  type="submit"
                  className="min-h-[44px]"
                  disabled={!canCreateNote}
                  isLoading={submittingNd}
                >
                  Emitir nota de débito
                </Button>
              </div>
            </form>
          ) : data ? (
            <div className="space-y-4">
              {data.notas_credito.length === 0 && data.notas_debito.length === 0 ? (
                <StateView
                  kind="empty"
                  title="Sin notas emitidas"
                  description="Aún no se han registrado devoluciones ni cargos adicionales para esta venta."
                />
              ) : (
                <>
                  {data.notas_credito.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-[13px] font-bold text-ink-primary">Notas de crédito</h3>
                      {data.notas_credito.map((nc) => (
                        <article
                          key={nc.id}
                          className="rounded-md border border-line-subtle bg-canvas p-3 text-[12px] tabular-nums"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-bold text-ink-primary">
                              {nc.numero_nota}
                            </span>
                            <StatusBadge variant="warning">
                              -{formatUSD(nc.total_usd)} / -{formatVES(nc.total_ves)}
                            </StatusBadge>
                          </div>
                          <p className="mt-1 text-ink-secondary">{nc.motivo}</p>
                          <p className="mt-1 text-[11px] text-ink-muted">
                            {formatDateTimeVE(nc.creado_en)} · {nc.usuario_nombre} · Reembolso:{' '}
                            {nc.metodo_reembolso}
                          </p>
                        </article>
                      ))}
                    </div>
                  )}

                  {data.notas_debito.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-[13px] font-bold text-ink-primary">Notas de débito</h3>
                      {data.notas_debito.map((nd) => (
                        <article
                          key={nd.id}
                          className="rounded-md border border-line-subtle bg-canvas p-3 text-[12px] tabular-nums"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-bold text-ink-primary">
                              {nd.numero_nota}
                            </span>
                            <StatusBadge variant="info">
                              +{formatUSD(nd.total_usd)} / +{formatVES(nd.total_ves)}
                            </StatusBadge>
                          </div>
                          <p className="mt-1 text-ink-secondary">{nd.motivo}</p>
                          <p className="mt-1 text-[11px] text-ink-muted">
                            {formatDateTimeVE(nd.creado_en)} · {nd.usuario_nombre}
                          </p>
                        </article>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </DialogShell>
  );
}
