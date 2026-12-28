import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiClientError } from '../../shared/api/client';
import {
  Button,
  DataCard,
  DialogShell,
  FormModal,
  InputField,
  PlusIcon,
  PrinterIcon,
  ScreenHeader,
  SelectField,
  StateView,
  StatusBadge,
  useToast,
} from '../../shared/components';
import { formatRateBCV, formatUSD, formatVES } from '../../shared/utils/money';
import { customersApi } from '../pos/customersApi';
import type { CustomerItem } from '../pos/customerTypes';
import {
  receivablesApi,
  type CustomerStatement,
  type ReceivableItem,
  type ReceivablePaymentReceipt,
  type RetentionItem,
} from './receivablesApi';

export interface ReceivablesViewProps {
  canManageCxc: boolean;
  canManageRetentions: boolean;
}

type SubTab = 'cxc' | 'retenciones';

const STATUS_BADGE: Record<ReceivableItem['estado'], { label: string; variant: 'warning' | 'info' | 'success' | 'danger' }> = {
  pendiente: { label: 'Pendiente', variant: 'warning' },
  parcial: { label: 'Abono parcial', variant: 'info' },
  pagada: { label: 'Pagada', variant: 'success' },
  anulada: { label: 'Anulada', variant: 'danger' },
};

export function ReceivablesView({ canManageCxc, canManageRetentions }: ReceivablesViewProps) {
  const { showToast } = useToast();
  const [tab, setTab] = useState<SubTab>(canManageCxc ? 'cxc' : 'retenciones');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [customers, setCustomers] = useState<CustomerItem[]>([]);
  const [receivables, setReceivables] = useState<ReceivableItem[]>([]);
  const [retentions, setRetentions] = useState<RetentionItem[]>([]);

  // Modal nueva CxC
  const [createOpen, setCreateOpen] = useState(false);
  const [cxcCustomerId, setCxcCustomerId] = useState('');
  const [cxcAmountUsd, setCxcAmountUsd] = useState('');
  const [cxcDueDate, setCxcDueDate] = useState('');
  const [cxcConcept, setCxcConcept] = useState('');
  const [savingCxc, setSavingCxc] = useState(false);

  // Modal abono
  const [payTarget, setPayTarget] = useState<ReceivableItem | null>(null);
  const [payMethod, setPayMethod] = useState('efectivo_ves');
  const [payCurrency, setPayCurrency] = useState<'USD' | 'VES'>('VES');
  const [payAmount, setPayAmount] = useState('');
  const [payRef, setPayRef] = useState('');
  const [savingPay, setSavingPay] = useState(false);
  const [receipt, setReceipt] = useState<ReceivablePaymentReceipt | null>(null);

  // Modal estado de cuenta
  const [statement, setStatement] = useState<CustomerStatement | null>(null);

  // Modal nueva retención (COM-03)
  const [retOpen, setRetOpen] = useState(false);
  const [retCustomerId, setRetCustomerId] = useState('');
  const [retType, setRetType] = useState<'iva' | 'islr'>('iva');
  const [retPercent, setRetPercent] = useState('75.00');
  const [retVoucher, setRetVoucher] = useState('');
  const [retBaseUsd, setRetBaseUsd] = useState('');
  const [retInvoiceRef, setRetInvoiceRef] = useState('');
  const [retDate, setRetDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [savingRet, setSavingRet] = useState(false);

  const cxcAmountError = (() => {
    const raw = cxcAmountUsd.trim().replace(',', '.');
    if (raw === '') return null;
    if (!/^\d+(\.\d{1,2})?$/.test(raw) || Number(raw) <= 0) {
      return 'Ingresa un monto mayor a 0 (máx. 2 decimales).';
    }
    return null;
  })();

  const payAmountError = (() => {
    const raw = payAmount.trim().replace(',', '.');
    if (raw === '') return null;
    if (!/^\d+(\.\d{1,2})?$/.test(raw) || Number(raw) <= 0) {
      return 'Ingresa un monto mayor a 0 (máx. 2 decimales).';
    }
    return null;
  })();

  const retPercentError = (() => {
    const raw = retPercent.trim().replace(',', '.');
    if (raw === '') return null;
    const n = Number(raw);
    if (!/^\d+(\.\d{1,2})?$/.test(raw) || n <= 0 || n > 100) {
      return 'Usa un porcentaje entre 0,01 y 100.';
    }
    return null;
  })();

  const retBaseError = (() => {
    const raw = retBaseUsd.trim().replace(',', '.');
    if (raw === '') return null;
    if (!/^\d+(\.\d{1,2})?$/.test(raw) || Number(raw) <= 0) {
      return 'Ingresa una base mayor a 0 (máx. 2 decimales).';
    }
    return null;
  })();

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [custRes, cxcRes, retRes] = await Promise.all([
        customersApi.list({ limite: 200 }),
        canManageCxc ? receivablesApi.list() : Promise.resolve({ data: [] as ReceivableItem[] }),
        canManageRetentions
          ? receivablesApi.listRetentions()
          : Promise.resolve({ data: [] as RetentionItem[] }),
      ]);
      setCustomers(custRes.data.items);
      setReceivables(cxcRes.data);
      setRetentions(retRes.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Error cargando cuentas por cobrar.');
    } finally {
      setLoading(false);
    }
  }, [canManageCxc, canManageRetentions]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateCxc = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSavingCxc(true);
    try {
      await receivablesApi.create({
        cliente_id: Number(cxcCustomerId),
        monto_usd: cxcAmountUsd,
        fecha_vencimiento: cxcDueDate || undefined,
        concepto: cxcConcept.trim() || null,
      });
      showToast('Cuenta por cobrar registrada', 'success');
      setCreateOpen(false);
      setCxcAmountUsd('');
      setCxcConcept('');
      await loadData();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'No se pudo crear la cuenta.', 'error');
    } finally {
      setSavingCxc(false);
    }
  };

  const handleRegisterPayment = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!payTarget) return;
    setSavingPay(true);
    try {
      const res = await receivablesApi.registerPayment(payTarget.id, {
        metodo_pago: payMethod,
        moneda: payCurrency,
        monto: payAmount,
        referencia: payRef.trim() || null,
      });
      setPayTarget(null);
      setReceipt(res.data.recibo);
      setPayAmount('');
      setPayRef('');
      showToast(`Abono ${res.data.recibo.numero_recibo} registrado`, 'success');
      await loadData();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'No se pudo registrar el abono.', 'error');
    } finally {
      setSavingPay(false);
    }
  };

  const handleOpenStatement = async (customerId: number) => {
    try {
      const res = await receivablesApi.getStatement(customerId);
      setStatement(res.data);
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'Error consultando estado de cuenta.', 'error');
    }
  };

  const handleCreateRetention = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSavingRet(true);
    try {
      await receivablesApi.createRetention({
        numero_comprobante: retVoucher.trim(),
        tipo: retType,
        porcentaje: retPercent,
        cliente_id: Number(retCustomerId),
        base_imponible_usd: retBaseUsd,
        fecha_comprobante: retDate,
        numero_factura_afectada: retInvoiceRef.trim() || null,
      });
      showToast('Retención registrada', 'success');
      setRetOpen(false);
      setRetVoucher('');
      setRetBaseUsd('');
      setRetInvoiceRef('');
      await loadData();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'No se pudo registrar la retención.', 'error');
    } finally {
      setSavingRet(false);
    }
  };

  const subTabs = [
    ...(canManageCxc ? [{ id: 'cxc', label: 'Cuentas por cobrar' }] : []),
    ...(canManageRetentions ? [{ id: 'retenciones', label: 'Retenciones IVA / ISLR' }] : []),
  ];

  return (
    <div className="flex flex-col gap-5">
      <ScreenHeader
        title="Créditos y retenciones"
        subtitle="Cuentas por cobrar indexadas a USD con abonos BCV del día y comprobantes de retención IVA/ISLR."
        subTabs={subTabs}
        activeSubTab={tab}
        onSelectSubTab={(id) => setTab(id as SubTab)}
        action={
          tab === 'cxc' && canManageCxc ? (
            <Button
              variant="primary"
              size="md"
              className="min-h-[44px]"
              leftIcon={<PlusIcon size={16} />}
              onClick={() => {
                setCxcCustomerId(customers[0] ? String(customers[0].id) : '');
                setCreateOpen(true);
              }}
            >
              Nueva cuenta
            </Button>
          ) : tab === 'retenciones' && canManageRetentions ? (
            <Button
              variant="primary"
              size="md"
              className="min-h-[44px]"
              leftIcon={<PlusIcon size={16} />}
              onClick={() => {
                setRetCustomerId(customers[0] ? String(customers[0].id) : '');
                setRetOpen(true);
              }}
            >
              Registrar retención
            </Button>
          ) : undefined
        }
      />

      {loading ? (
        <StateView kind="loading" title="Cargando datos" skeletonLines={3} />
      ) : error ? (
        <StateView kind="error" title="Error" description={error} actionLabel="Reintentar" onAction={() => void loadData()} />
      ) : tab === 'cxc' ? (
        receivables.length === 0 ? (
          <StateView
            kind="empty"
            title="Sin cuentas por cobrar"
            description="Registra el primer crédito indexado a USD para controlar saldos, vencimientos y abonos."
          />
        ) : (
          <section className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-line-subtle bg-subtle font-semibold text-ink-secondary">
                    <th className="px-4 py-3">Cuenta</th>
                    <th className="px-4 py-3">Cliente</th>
                    <th className="px-4 py-3">Vence</th>
                    <th className="px-4 py-3 text-right">Monto USD</th>
                    <th className="px-4 py-3 text-right">Saldo USD</th>
                    <th className="px-4 py-3">Estado</th>
                    <th className="px-4 py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {receivables.map((row) => {
                    const badge = STATUS_BADGE[row.estado];
                    return (
                      <tr key={row.id} className="h-12 hover:bg-canvas">
                        <td className="px-4 py-2 font-mono font-semibold text-ink-primary">{row.numero_cuenta}</td>
                        <td className="px-4 py-2">
                          <button
                            type="button"
                            onClick={() => void handleOpenStatement(row.cliente_id)}
                            className="cursor-pointer font-semibold text-brand-interactive hover:underline"
                          >
                            {row.cliente_nombre}
                          </button>
                          <span className="block text-[11px] text-ink-secondary">{row.cliente_documento}</span>
                        </td>
                        <td className="px-4 py-2 tabular-nums text-ink-secondary">{row.fecha_vencimiento}</td>
                        <td className="px-4 py-2 text-right font-semibold tabular-nums">{formatUSD(row.monto_usd)}</td>
                        <td className="px-4 py-2 text-right font-bold tabular-nums text-ink-primary">{formatUSD(row.saldo_pendiente_usd)}</td>
                        <td className="px-4 py-2"><StatusBadge variant={badge.variant}>{badge.label}</StatusBadge></td>
                        <td className="px-4 py-2 text-right">
                          {(row.estado === 'pendiente' || row.estado === 'parcial') && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setPayTarget(row);
                                setPayCurrency('VES');
                                setPayMethod('efectivo_ves');
                              }}
                            >
                              Abonar
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="divide-y divide-line-subtle p-3 sm:hidden">
              {receivables.map((row) => {
                const badge = STATUS_BADGE[row.estado];
                return (
                  <div key={row.id} className="py-2 first:pt-0 last:pb-0">
                    <DataCard
                      title={row.cliente_nombre}
                      subtitle={`${row.numero_cuenta} · Vence ${row.fecha_vencimiento}`}
                      badge={<StatusBadge variant={badge.variant}>{badge.label}</StatusBadge>}
                      fields={[
                        { label: 'Monto', value: formatUSD(row.monto_usd) },
                        { label: 'Saldo', value: formatUSD(row.saldo_pendiente_usd), alignRight: true },
                      ]}
                      actions={
                        <>
                          <Button variant="ghost" size="sm" onClick={() => void handleOpenStatement(row.cliente_id)}>
                            Estado
                          </Button>
                          {(row.estado === 'pendiente' || row.estado === 'parcial') && (
                            <Button variant="secondary" size="sm" onClick={() => setPayTarget(row)}>
                              Abonar
                            </Button>
                          )}
                        </>
                      }
                    />
                  </div>
                );
              })}
            </div>
          </section>
        )
      ) : retentions.length === 0 ? (
        <StateView
          kind="empty"
          title="Sin retenciones registradas"
          description="Registra comprobantes de retención IVA (75% / 100%) o ISLR emitidos por contribuyentes especiales."
        />
      ) : (
        <section className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-line-subtle bg-subtle font-semibold text-ink-secondary">
                  <th className="px-4 py-3">Comprobante</th>
                  <th className="px-4 py-3">Tipo</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-4 py-3 text-right">Base USD</th>
                  <th className="px-4 py-3 text-right">Retenido USD</th>
                  <th className="px-4 py-3 text-right">Retenido Bs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {retentions.map((r) => (
                  <tr key={r.id} className="h-12 hover:bg-canvas">
                    <td className="px-4 py-2 font-mono font-semibold text-ink-primary">{r.numero_comprobante}</td>
                    <td className="px-4 py-2"><StatusBadge variant="brand">{r.tipo.toUpperCase()} {r.porcentaje}%</StatusBadge></td>
                    <td className="px-4 py-2">{r.cliente_nombre}</td>
                    <td className="px-4 py-2 tabular-nums text-ink-secondary">{r.fecha_comprobante}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatUSD(r.base_imponible_usd)}</td>
                    <td className="px-4 py-2 text-right font-semibold tabular-nums">{formatUSD(r.monto_retenido_usd)}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-ink-secondary">{formatVES(r.monto_retenido_ves)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Modal Crear CxC */}
      <FormModal
        isOpen={createOpen}
        title="Nueva cuenta por cobrar"
        subtitle="Indexada a USD. Los abonos posteriores se convierten a la tasa BCV del día del pago."
        onClose={() => setCreateOpen(false)}
        onSubmit={(e) => void handleCreateCxc(e)}
        submitLabel="Crear cuenta"
        isSubmitting={savingCxc}
        submitDisabled={Boolean(cxcAmountError || !cxcCustomerId || !cxcAmountUsd.trim())}
      >
        <SelectField
          label="Cliente"
          value={cxcCustomerId}
          onChange={(e) => setCxcCustomerId(e.target.value)}
          options={customers.map((c) => ({ value: String(c.id), label: `${c.nombre} (${c.documento_completo})` }))}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <InputField
            label="Monto USD"
            inputMode="decimal"
            tabular
            value={cxcAmountUsd}
            error={cxcAmountError}
            onChange={(e) => setCxcAmountUsd(e.target.value)}
            placeholder="50.00"
          />
          <InputField label="Vencimiento" type="date" value={cxcDueDate} onChange={(e) => setCxcDueDate(e.target.value)} />
        </div>
        <InputField label="Concepto / nota" value={cxcConcept} onChange={(e) => setCxcConcept(e.target.value)} placeholder="Ej. Mercancía a crédito" />
      </FormModal>

      {/* Modal Abono */}
      <FormModal
        isOpen={Boolean(payTarget)}
        title={payTarget ? `Abonar a ${payTarget.numero_cuenta}` : ''}
        subtitle={payTarget ? `Saldo pendiente: ${formatUSD(payTarget.saldo_pendiente_usd)} (tasa BCV del día)` : ''}
        onClose={() => setPayTarget(null)}
        onSubmit={(e) => void handleRegisterPayment(e)}
        submitLabel="Registrar abono"
        isSubmitting={savingPay}
        submitDisabled={Boolean(payAmountError || !payAmount.trim())}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <SelectField
            label="Moneda"
            value={payCurrency}
            onChange={(e) => setPayCurrency(e.target.value === 'USD' ? 'USD' : 'VES')}
            options={[
              { value: 'VES', label: 'Bolívares (VES)' },
              { value: 'USD', label: 'Dólares (USD)' },
            ]}
          />
          <SelectField
            label="Método"
            value={payMethod}
            onChange={(e) => setPayMethod(e.target.value)}
            options={[
              { value: 'efectivo_ves', label: 'Efectivo Bs' },
              { value: 'pago_movil', label: 'Pago Móvil' },
              { value: 'efectivo_usd', label: 'Efectivo USD' },
              { value: 'zelle', label: 'Zelle' },
              { value: 'debito', label: 'Débito' },
            ]}
          />
        </div>
        <InputField
          label={`Monto (${payCurrency})`}
          inputMode="decimal"
          tabular
          value={payAmount}
          error={payAmountError}
          onChange={(e) => setPayAmount(e.target.value)}
        />
        <InputField label="Referencia (opcional)" value={payRef} onChange={(e) => setPayRef(e.target.value)} />
      </FormModal>

      {/* Modal Recibo Térmico de Abono */}
      <DialogShell
        isOpen={Boolean(receipt)}
        title={receipt ? `Recibo ${receipt.numero_recibo}` : ''}
        subtitle="Comprobante interno de abono"
        onClose={() => setReceipt(null)}
        maxWidthClass="max-w-[400px]"
      >
        {receipt && (
          <div className="space-y-3 p-4">
            <div data-print-area className="rounded-md border border-line-subtle bg-surface p-4 font-mono text-[12px] leading-relaxed tabular-nums">
              <p className="text-center font-bold">RECIBO DE ABONO</p>
              <p>Recibo: {receipt.numero_recibo}</p>
              <p>Cuenta: {receipt.numero_cuenta}</p>
              <p>Cliente: {receipt.cliente_nombre}</p>
              <p>CI/RIF: {receipt.cliente_documento}</p>
              <p>Tasa BCV: {formatRateBCV(receipt.tasa_bcv)}</p>
              <div className="my-2 border-t border-dashed border-line-strong" />
              <p>Abonado: {receipt.moneda === 'USD' ? formatUSD(receipt.monto) : formatVES(receipt.monto)}</p>
              <p>Equiv. USD: {formatUSD(receipt.monto_equivalente_usd)}</p>
              <p>Saldo anterior: {formatUSD(receipt.saldo_anterior_usd)}</p>
              <p className="font-bold">Saldo restante: {formatUSD(receipt.saldo_restante_usd)}</p>
            </div>
            <Button variant="primary" size="md" className="min-h-[44px] w-full" leftIcon={<PrinterIcon size={16} />} onClick={() => window.print()}>
              Imprimir recibo
            </Button>
          </div>
        )}
      </DialogShell>

      {/* Modal Estado de Cuenta */}
      <DialogShell
        isOpen={Boolean(statement)}
        title={statement ? `Estado de cuenta — ${statement.cliente.nombre}` : ''}
        subtitle={statement ? `Saldo abierto: ${formatUSD(statement.saldo_pendiente_usd)}` : ''}
        onClose={() => setStatement(null)}
        maxWidthClass="max-w-[600px]"
      >
        {statement && (
          <div className="max-h-[70vh] space-y-4 overflow-y-auto p-4 text-[13px] tabular-nums">
            <div className="grid grid-cols-2 gap-3 rounded-md border border-line-subtle bg-canvas p-3">
              <div>
                <p className="text-[11px] text-ink-secondary">Saldo pendiente USD</p>
                <p className="text-[18px] font-bold text-ink-primary">{formatUSD(statement.saldo_pendiente_usd)}</p>
              </div>
              <div>
                <p className="text-[11px] text-ink-secondary">Equivalente Bs (hoy)</p>
                <p className="text-[18px] font-bold text-brand-interactive">
                  {statement.saldo_pendiente_ves ? formatVES(statement.saldo_pendiente_ves) : '—'}
                </p>
              </div>
            </div>
            <div>
              <h3 className="mb-2 font-bold text-ink-primary">Últimos abonos ({statement.abonos.length})</h3>
              {statement.abonos.length === 0 ? (
                <p className="text-ink-secondary">Sin abonos registrados todavía.</p>
              ) : (
                <ul className="divide-y divide-line-subtle rounded-md border border-line-subtle">
                  {statement.abonos.map((a) => (
                    <li key={a.id} className="flex justify-between gap-2 px-3 py-2">
                      <span>{a.numero_recibo} · {a.numero_cuenta}</span>
                      <span className="font-semibold">{formatUSD(a.monto_equivalente_usd)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </DialogShell>

      {/* Modal Retención IVA / ISLR */}
      <FormModal
        isOpen={retOpen}
        title="Registrar retención recibida"
        subtitle="Comprobante de agente de retención (contribuyente especial)."
        onClose={() => setRetOpen(false)}
        onSubmit={(e) => void handleCreateRetention(e)}
        submitLabel="Guardar retención"
        isSubmitting={savingRet}
        submitDisabled={Boolean(
          retPercentError ||
            retBaseError ||
            !retCustomerId ||
            !retVoucher.trim() ||
            !retBaseUsd.trim(),
        )}
      >
        <SelectField
          label="Cliente (agente de retención)"
          value={retCustomerId}
          onChange={(e) => setRetCustomerId(e.target.value)}
          options={customers.map((c) => ({ value: String(c.id), label: `${c.nombre} (${c.documento_completo})` }))}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <SelectField
            label="Tipo"
            value={retType}
            onChange={(e) => {
              const next = e.target.value === 'islr' ? 'islr' : 'iva';
              setRetType(next);
              setRetPercent(next === 'iva' ? '75.00' : '2.00');
            }}
            options={[
              { value: 'iva', label: 'IVA' },
              { value: 'islr', label: 'ISLR' },
            ]}
          />
          <InputField
            label="Porcentaje (%)"
            inputMode="decimal"
            tabular
            value={retPercent}
            error={retPercentError}
            onChange={(e) => setRetPercent(e.target.value)}
          />
          <InputField label="Fecha" type="date" value={retDate} onChange={(e) => setRetDate(e.target.value)} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <InputField label="Nro. comprobante" value={retVoucher} onChange={(e) => setRetVoucher(e.target.value)} placeholder="20261200000001" />
          <InputField
            label="Base USD (IVA o subtotal)"
            inputMode="decimal"
            tabular
            value={retBaseUsd}
            error={retBaseError}
            onChange={(e) => setRetBaseUsd(e.target.value)}
            placeholder="16.00"
          />
        </div>
        <InputField label="Factura afectada (opcional)" value={retInvoiceRef} onChange={(e) => setRetInvoiceRef(e.target.value)} />
      </FormModal>
    </div>
  );
}
