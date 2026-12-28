import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { HelpTip } from '../../shared/help';
import {
  Button,
  DialogShell,
  PlusIcon,
  StatusBadge,
  TrashIcon,
} from '../../shared/components';
import { decIsPositive, decRound, decToUsd } from '../../shared/utils/decimal';
import { VENEZUELAN_BANKS } from '../../shared/utils/banksVe';
import { formatRateBCV, formatUSD, formatVES } from '../../shared/utils/money';
import { calculatePaymentTotals } from './posMath';
import { buildChangeSuggestions, type CashRoundingStep } from './changeSuggester';
import { salesApi } from './salesApi';
import {
  PAYMENT_METHODS_META,
  type PaymentEntry,
  type PaymentMethod,
} from './types';

export interface PaymentModalProps {
  isOpen: boolean;
  totalBeforeIgtfUsd: string;
  totalBeforeIgtfVes: string;
  bcvRate: string;
  igtfEnabled: boolean;
  igtfRatePercent: string;
  roundingStepVes?: CashRoundingStep;
  availableDrawerUsd?: string | null;
  paymentMethodOrder?: PaymentMethod[];
  isSubmitting: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onConfirm: (payments: PaymentEntry[], changes: PaymentEntry[]) => void;
}

const USD_METHODS: PaymentMethod[] = ['efectivo_usd', 'zelle'];
const VES_METHODS: PaymentMethod[] = ['efectivo_ves', 'pago_movil', 'debito', 'credito', 'biopago'];

const CHANGE_USD_METHODS: PaymentMethod[] = ['efectivo_usd', 'zelle'];
const CHANGE_VES_METHODS: PaymentMethod[] = ['efectivo_ves', 'pago_movil'];

function nextId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export function PaymentModal({
  isOpen,
  totalBeforeIgtfUsd,
  totalBeforeIgtfVes,
  bcvRate,
  igtfEnabled,
  igtfRatePercent,
  roundingStepVes = 0,
  availableDrawerUsd = null,
  paymentMethodOrder,
  isSubmitting,
  errorMessage,
  onClose,
  onConfirm,
}: PaymentModalProps) {
  const [payments, setPayments] = useState<PaymentEntry[]>([]);
  const [changes, setChanges] = useState<PaymentEntry[]>([]);
  const [remoteRefErrors, setRemoteRefErrors] = useState<Record<string, string>>({});
  const [checkingRefIds, setCheckingRefIds] = useState<Record<string, boolean>>({});

  const orderedQuickMethods = useMemo<PaymentMethod[]>(() => {
    const base: PaymentMethod[] = paymentMethodOrder && paymentMethodOrder.length > 0
      ? paymentMethodOrder.filter((m): m is PaymentMethod => m in PAYMENT_METHODS_META)
      : ['efectivo_usd', 'efectivo_ves', 'pago_movil', 'debito'];
    return base.slice(0, 4);
  }, [paymentMethodOrder]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setPayments([
      {
        id: nextId('pay'),
        metodo_pago: 'efectivo_ves',
        moneda: 'VES',
        monto: decRound(totalBeforeIgtfVes, 2),
        referencia: '',
      },
    ]);
    setChanges([]);
    setRemoteRefErrors({});
    setCheckingRefIds({});
  }, [isOpen, totalBeforeIgtfVes]);

  // Validacion local inmediata de montos y referencias duplicadas entre filas
  const amountErrors = useMemo(() => {
    const errs: Record<string, string> = {};
    for (const row of payments) {
      const raw = row.monto.trim().replace(',', '.');
      if (raw !== '' && !/^\d+(\.\d{1,2})?$/.test(raw)) {
        errs[row.id] = 'Usa un monto válido (máx. 2 decimales).';
      }
    }
    return errs;
  }, [payments]);

  const localDuplicateRefErrors = useMemo(() => {
    const errs: Record<string, string> = {};
    const seen = new Map<string, string>();
    const checkedMethods = new Set<PaymentMethod>([
      'pago_movil',
      'zelle',
      'debito',
      'credito',
      'biopago',
    ]);
    for (const row of payments) {
      const ref = row.referencia.trim();
      const amount = row.monto.trim().replace(',', '.');
      if (!ref || !checkedMethods.has(row.metodo_pago) || !/^\d+(\.\d{1,2})?$/.test(amount)) {
        continue;
      }
      const key = `${row.metodo_pago}|${ref.toLowerCase()}|${decRound(amount, 2)}`;
      if (seen.has(key)) {
        errs[row.id] = 'Esta referencia ya está repetida en otro pago de esta venta.';
      } else {
        seen.set(key, row.id);
      }
    }
    return errs;
  }, [payments]);

  // Validacion remota con debounce (400 ms) + AbortController contra BD
  useEffect(() => {
    if (!isOpen) return;
    const checkedMethods = new Set<PaymentMethod>([
      'pago_movil',
      'zelle',
      'debito',
      'credito',
      'biopago',
    ]);
    const candidates = payments.filter((row) => {
      const ref = row.referencia.trim();
      const amount = row.monto.trim().replace(',', '.');
      return (
        checkedMethods.has(row.metodo_pago) &&
        ref.length >= 4 &&
        /^\d+(\.\d{1,2})?$/.test(amount) &&
        decIsPositive(amount, 2) &&
        !localDuplicateRefErrors[row.id]
      );
    });

    if (candidates.length === 0) {
      setRemoteRefErrors({});
      setCheckingRefIds({});
      return;
    }

    const controller = new AbortController();
    const timerId = window.setTimeout(() => {
      const nextChecking: Record<string, boolean> = {};
      for (const row of candidates) nextChecking[row.id] = true;
      setCheckingRefIds(nextChecking);

      void Promise.all(
        candidates.map(async (row) => {
          try {
            const res = await salesApi.checkPaymentReference(
              {
                metodo_pago: row.metodo_pago,
                referencia: row.referencia.trim(),
                monto: decRound(row.monto.trim().replace(',', '.'), 2),
              },
              controller.signal,
            );
            return {
              id: row.id,
              error: res.data.duplicada
                ? `Referencia "${row.referencia.trim()}" ya registrada hoy por este monto.`
                : null,
            };
          } catch {
            return { id: row.id, error: null };
          }
        }),
      ).then((results) => {
        if (controller.signal.aborted) return;
        const nextErrors: Record<string, string> = {};
        for (const r of results) {
          if (r.error) nextErrors[r.id] = r.error;
        }
        setRemoteRefErrors(nextErrors);
        setCheckingRefIds({});
      });
    }, 400);

    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [isOpen, payments, localDuplicateRefErrors]);

  const activeRefErrors = useMemo(
    () => ({ ...remoteRefErrors, ...localDuplicateRefErrors }),
    [remoteRefErrors, localDuplicateRefErrors],
  );
  const hasValidationErrors =
    Object.keys(amountErrors).length > 0 || Object.keys(activeRefErrors).length > 0;

  const summary = useMemo(
    () =>
      calculatePaymentTotals(
        totalBeforeIgtfUsd,
        totalBeforeIgtfVes,
        bcvRate,
        payments,
        changes,
        igtfEnabled,
        igtfRatePercent,
      ),
    [totalBeforeIgtfUsd, totalBeforeIgtfVes, bcvRate, payments, changes, igtfEnabled, igtfRatePercent],
  );

  const changeSuggestions = useMemo(() => {
    if (!summary.hasUnassignedChange) return [];
    return buildChangeSuggestions({
      unassignedVes: summary.unassignedChangeVes,
      bcvRate,
      roundingStepVes,
      availableDrawerUsd,
    });
  }, [summary.hasUnassignedChange, summary.unassignedChangeVes, bcvRate, roundingStepVes, availableDrawerUsd]);

  const applySuggestion = (legs: Array<{ metodo_pago: 'efectivo_usd' | 'efectivo_ves'; moneda: 'USD' | 'VES'; monto: string }>) => {
    setChanges(
      legs.map((leg) => ({
        id: nextId('chg'),
        metodo_pago: leg.metodo_pago,
        moneda: leg.moneda,
        monto: leg.monto,
        referencia: '',
      })),
    );
  };

  const addPayment = (method: PaymentMethod = 'efectivo_usd') => {
    const meta = PAYMENT_METHODS_META[method];
    const suggested =
      meta.currency === 'USD'
        ? decIsPositive(summary.missingUsd, 2)
          ? summary.missingUsd
          : ''
        : decIsPositive(summary.missingVes, 2)
          ? summary.missingVes
          : '';
    setPayments((prev) => [
      ...prev,
      {
        id: nextId('pay'),
        metodo_pago: method,
        moneda: meta.currency,
        monto: suggested,
        referencia: '',
      },
    ]);
  };

  const updatePayment = (id: string, patch: Partial<PaymentEntry>) => {
    setPayments((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const nextMethod = patch.metodo_pago ?? row.metodo_pago;
        const nextCurrency = PAYMENT_METHODS_META[nextMethod].currency;
        return { ...row, ...patch, metodo_pago: nextMethod, moneda: nextCurrency };
      }),
    );
  };

  const removePayment = (id: string) => {
    setPayments((prev) => (prev.length > 1 ? prev.filter((row) => row.id !== id) : prev));
  };

  const addChange = (method: PaymentMethod = 'efectivo_ves') => {
    const meta = PAYMENT_METHODS_META[method];
    const suggested =
      meta.currency === 'USD'
        ? decIsPositive(summary.unassignedChangeVes, 2)
          ? decToUsd(summary.unassignedChangeVes, bcvRate, 2)
          : ''
        : decIsPositive(summary.unassignedChangeVes, 2)
          ? summary.unassignedChangeVes
          : '';
    setChanges((prev) => [
      ...prev,
      {
        id: nextId('chg'),
        metodo_pago: method,
        moneda: meta.currency,
        monto: suggested,
        referencia: '',
      },
    ]);
  };

  const updateChange = (id: string, patch: Partial<PaymentEntry>) => {
    setChanges((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const nextMethod = patch.metodo_pago ?? row.metodo_pago;
        const nextCurrency = PAYMENT_METHODS_META[nextMethod].currency;
        return { ...row, ...patch, metodo_pago: nextMethod, moneda: nextCurrency };
      }),
    );
  };

  const removeChange = (id: string) => {
    setChanges((prev) => prev.filter((row) => row.id !== id));
  };

  const fillExactSingle = (method: PaymentMethod) => {
    const meta = PAYMENT_METHODS_META[method];
    const approxIgtfAmount =
      meta.currency === 'USD' && igtfEnabled && decIsPositive(igtfRatePercent, 2)
        ? calculatePaymentTotals(
            totalBeforeIgtfUsd,
            totalBeforeIgtfVes,
            bcvRate,
            [{ id: 'tmp', metodo_pago: method, moneda: 'USD', monto: totalBeforeIgtfUsd, referencia: '' }],
            [],
            true,
            igtfRatePercent,
          ).totalUsd
        : meta.currency === 'USD'
          ? decRound(totalBeforeIgtfUsd, 2)
          : decRound(totalBeforeIgtfVes, 2);

    setPayments([
      {
        id: nextId('pay'),
        metodo_pago: method,
        moneda: meta.currency,
        monto: approxIgtfAmount,
        referencia: '',
      },
    ]);
    setChanges([]);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!summary.isCovered || hasValidationErrors) return;
    const validPayments = payments.filter((p) => decIsPositive(p.monto || '0', 2));
    const validChanges = changes.filter((c) => decIsPositive(c.monto || '0', 2));
    onConfirm(validPayments, validChanges);
  };

  const subtitle = `Tasa BCV vigente: ${formatRateBCV(bcvRate)}${
    igtfEnabled ? ` | IGTF ${igtfRatePercent}% sobre divisa neta` : ''
  }`;

  const isMissing = decIsPositive(summary.missingVes, 2);

  return (
    <DialogShell
      isOpen={isOpen}
      title="Cobrar venta"
      subtitle={subtitle}
      onClose={onClose}
      closeLabel="Cerrar cobro"
      closeDisabled={isSubmitting}
      maxWidthClass="max-w-[760px]"
    >
      <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {errorMessage && (
            <div
              role="alert"
              className="rounded-md border border-status-danger-border bg-status-danger-bg px-3.5 py-2.5 text-[13px] font-medium text-status-danger"
            >
              {errorMessage}
            </div>
          )}

          {/* Resumen dual de totales en vivo (ambas monedas) */}
          <div
            aria-live="polite"
            className="grid grid-cols-2 gap-3 rounded-lg border border-line-subtle bg-canvas p-3.5 sm:grid-cols-4"
          >
            <div>
              <p className="text-[11px] font-semibold text-ink-secondary">Total a pagar (USD)</p>
              <p className="text-[20px] font-bold text-ink-primary tabular-nums">
                {formatUSD(summary.totalUsd)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold text-ink-secondary">Total a pagar (Bs)</p>
              <p className="text-[20px] font-bold text-brand-interactive tabular-nums">
                {formatVES(summary.totalVes)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold text-ink-secondary">
                {isMissing ? 'Faltante' : 'Excedente / Vuelto'}
              </p>
              <p
                className={`text-[18px] font-bold tabular-nums ${
                  isMissing ? 'text-status-danger' : 'text-status-success'
                }`}
              >
                {isMissing ? formatVES(summary.missingVes) : formatVES(summary.excessVes)}
              </p>
              <p className="text-[11px] font-medium text-ink-secondary tabular-nums">
                {isMissing ? formatUSD(summary.missingUsd) : formatUSD(summary.excessUsd)}
              </p>
            </div>
            <div>
              <p className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-ink-secondary">
                <span>IGTF calculado</span>
                <HelpTip termId="igtf" />
              </p>
              <p className="text-[18px] font-bold text-ink-primary tabular-nums">
                {formatUSD(summary.igtfUsd)}
              </p>
              <p className="text-[11px] font-medium text-ink-secondary tabular-nums">
                {formatVES(summary.igtfVes)}
              </p>
            </div>
          </div>

          {/* Atajos de pago rápido 1 toque */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-semibold text-ink-secondary">Pago exacto:</span>
            {orderedQuickMethods.map(
              (m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => fillExactSingle(m)}
                  className="min-h-[44px] cursor-pointer rounded-md border border-line-strong bg-surface px-3 text-[13px] font-semibold text-ink-primary transition-colors hover:bg-subtle"
                >
                  {PAYMENT_METHODS_META[m].label}
                </button>
              ),
            )}
          </div>

          {/* Pagos recibidos */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[14px] font-bold text-ink-primary">Pagos recibidos</h3>
              <Button
                variant="secondary"
                size="md"
                className="min-h-[44px]"
                leftIcon={<PlusIcon size={16} />}
                onClick={() => addPayment('efectivo_usd')}
              >
                Agregar pago
              </Button>
            </div>

            <div className="space-y-2">
              {payments.map((row, idx) => {
                const meta = PAYMENT_METHODS_META[row.metodo_pago];
                return (
                  <div
                    key={row.id}
                    className="grid grid-cols-1 gap-2 rounded-md border border-line-subtle bg-surface p-2.5 sm:grid-cols-12 sm:items-center"
                  >
                    <select
                      aria-label={`Método de pago ${idx + 1}`}
                      value={row.metodo_pago}
                      onChange={(e) =>
                        updatePayment(row.id, { metodo_pago: e.target.value as PaymentMethod })
                      }
                      className="min-h-[44px] rounded-md border border-line-strong bg-surface px-2.5 text-[13px] font-medium text-ink-primary sm:col-span-4"
                    >
                      <optgroup label="Divisas (USD)">
                        {USD_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {PAYMENT_METHODS_META[m].label} (USD)
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Bolívares (Bs)">
                        {VES_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {PAYMENT_METHODS_META[m].label} (VES)
                          </option>
                        ))}
                      </optgroup>
                    </select>

                    <div className="relative sm:col-span-3">
                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[12px] font-bold text-ink-secondary">
                        {meta.currency === 'USD' ? '$' : 'Bs'}
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Monto de pago ${idx + 1}`}
                        aria-invalid={amountErrors[row.id] ? true : undefined}
                        value={row.monto}
                        onChange={(e) => updatePayment(row.id, { monto: e.target.value })}
                        placeholder="0.00"
                        className={`min-h-[44px] w-full rounded-md border bg-surface pl-8 pr-2.5 text-right text-[14px] font-semibold text-ink-primary tabular-nums ${
                          amountErrors[row.id] ? 'border-line-error' : 'border-line-strong'
                        }`}
                      />
                    </div>

                    <input
                      type="text"
                      aria-label={`Referencia de pago ${idx + 1}`}
                      aria-invalid={activeRefErrors[row.id] ? true : undefined}
                      value={row.referencia}
                      onChange={(e) => updatePayment(row.id, { referencia: e.target.value })}
                      placeholder={meta.requiresRef ? 'Referencia / lote' : 'Ref. opcional'}
                      className={`min-h-[44px] rounded-md border bg-surface px-2.5 text-[13px] text-ink-primary sm:col-span-4 ${
                        activeRefErrors[row.id] ? 'border-line-error' : 'border-line-strong'
                      }`}
                    />

                    <div className="flex justify-end sm:col-span-1">
                      <button
                        type="button"
                        onClick={() => removePayment(row.id)}
                        disabled={payments.length <= 1}
                        aria-label={`Eliminar pago ${idx + 1}`}
                        className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md text-ink-secondary hover:bg-status-danger-bg hover:text-status-danger disabled:opacity-35"
                      >
                        <TrashIcon size={16} />
                      </button>
                    </div>

                    {(amountErrors[row.id] || activeRefErrors[row.id] || checkingRefIds[row.id]) && (
                      <div className="sm:col-span-12">
                        {amountErrors[row.id] && (
                          <p role="alert" className="text-[12px] font-medium text-status-danger">
                            {amountErrors[row.id]}
                          </p>
                        )}
                        {activeRefErrors[row.id] ? (
                          <p role="alert" className="text-[12px] font-medium text-status-danger">
                            {activeRefErrors[row.id]}
                          </p>
                        ) : checkingRefIds[row.id] ? (
                          <p className="text-[11px] font-medium text-ink-muted">
                            Verificando referencia...
                          </p>
                        ) : null}
                      </div>
                    )}

                    {(row.metodo_pago === 'pago_movil' || row.metodo_pago === 'zelle') && (
                      <div className="grid grid-cols-1 gap-2 border-t border-line-subtle pt-2 sm:col-span-12 sm:grid-cols-2">
                        {row.metodo_pago === 'pago_movil' && (
                          <select
                            aria-label={`Banco emisor del pago ${idx + 1}`}
                            value={row.banco_codigo ?? ''}
                            onChange={(e) =>
                              updatePayment(row.id, { banco_codigo: e.target.value })
                            }
                            className="min-h-[40px] rounded-md border border-line-strong bg-surface px-2.5 text-[12px] text-ink-primary"
                          >
                            <option value="">Banco emisor (opcional)</option>
                            {VENEZUELAN_BANKS.map((bank) => (
                              <option key={bank.code} value={bank.code}>
                                {bank.code} - {bank.name}
                              </option>
                            ))}
                          </select>
                        )}
                        <input
                          type="text"
                          aria-label={`Datos del pagador ${idx + 1}`}
                          value={row.dato_pagador ?? ''}
                          onChange={(e) =>
                            updatePayment(row.id, { dato_pagador: e.target.value })
                          }
                          maxLength={100}
                          placeholder={
                            row.metodo_pago === 'pago_movil'
                              ? 'Tel. o CI del pagador (opcional)'
                              : 'Titular o correo Zelle (opcional)'
                          }
                          className={`min-h-[40px] rounded-md border border-line-strong bg-surface px-2.5 text-[12px] text-ink-primary ${
                            row.metodo_pago === 'zelle' ? 'sm:col-span-2' : ''
                          }`}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Vueltos mixtos en dos monedas */}
          <div className="space-y-2.5 border-t border-line-subtle pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[14px] font-bold text-ink-primary">
                  Vueltos entregados (USD / Bs)
                </h3>
                {summary.hasUnassignedChange && (
                  <StatusBadge variant="warning">
                    Pendiente: {formatVES(summary.unassignedChangeVes)} ({formatUSD(summary.unassignedChangeUsd)})
                  </StatusBadge>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="md"
                  className="min-h-[44px]"
                  leftIcon={<PlusIcon size={16} />}
                  onClick={() => addChange('efectivo_usd')}
                >
                  Vuelto USD
                </Button>
                <Button
                  variant="secondary"
                  size="md"
                  className="min-h-[44px]"
                  leftIcon={<PlusIcon size={16} />}
                  onClick={() => addChange('efectivo_ves')}
                >
                  Vuelto Bs
                </Button>
              </div>
            </div>

            {summary.hasUnassignedChange && (
              <div className="space-y-2 rounded-md border border-status-warning-border bg-status-warning-bg px-3 py-2.5 text-[12px] font-medium text-status-warning">
                <p role="alert">
                  Asigna el vuelto pendiente en USD o Bs antes de confirmar la venta para mantener el arqueo exacto.
                </p>
                {changeSuggestions.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold">Sugerencia rápida:</span>
                    {changeSuggestions.map((sug) => (
                      <button
                        key={sug.id}
                        type="button"
                        onClick={() => applySuggestion(sug.legs)}
                        title={sug.detail ?? sug.label}
                        className="min-h-[34px] cursor-pointer rounded-md border border-line-strong bg-surface px-2.5 py-1 text-[12px] font-semibold text-ink-primary tabular-nums transition-colors hover:bg-brand-tint"
                      >
                        {sug.label}
                        {sug.detail ? ` (${sug.detail})` : ''}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {summary.excessiveChange && (
              <p
                role="alert"
                className="rounded-md border border-status-danger-border bg-status-danger-bg px-3 py-2 text-[12px] font-medium text-status-danger"
              >
                El vuelto asignado supera el excedente pagado por el cliente.
              </p>
            )}

            {changes.length === 0 ? (
              <p className="text-[12px] text-ink-secondary">
                Sin vuelto registrado. Si el cliente entrega un billete mayor, asigna el vuelto en USD o Bs para mantener el arqueo exacto.
              </p>
            ) : (
              <div className="space-y-2">
                {changes.map((row, idx) => {
                  const meta = PAYMENT_METHODS_META[row.metodo_pago];
                  return (
                    <div
                      key={row.id}
                      className="grid grid-cols-1 gap-2 rounded-md border border-line-subtle bg-subtle/50 p-2.5 sm:grid-cols-12 sm:items-center"
                    >
                      <select
                        aria-label={`Método de vuelto ${idx + 1}`}
                        value={row.metodo_pago}
                        onChange={(e) =>
                          updateChange(row.id, { metodo_pago: e.target.value as PaymentMethod })
                        }
                        className="min-h-[44px] rounded-md border border-line-strong bg-surface px-2.5 text-[13px] font-medium text-ink-primary sm:col-span-4"
                      >
                        <optgroup label="Divisas (USD)">
                          {CHANGE_USD_METHODS.map((m) => (
                            <option key={m} value={m}>
                              {PAYMENT_METHODS_META[m].label} (USD)
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Bolívares (Bs)">
                          {CHANGE_VES_METHODS.map((m) => (
                            <option key={m} value={m}>
                              {PAYMENT_METHODS_META[m].label} (VES)
                            </option>
                          ))}
                        </optgroup>
                      </select>

                      <div className="relative sm:col-span-3">
                        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[12px] font-bold text-ink-secondary">
                          {meta.currency === 'USD' ? '$' : 'Bs'}
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`Monto de vuelto ${idx + 1}`}
                          value={row.monto}
                          onChange={(e) => updateChange(row.id, { monto: e.target.value })}
                          placeholder="0.00"
                          className="min-h-[44px] w-full rounded-md border border-line-strong bg-surface pl-8 pr-2.5 text-right text-[14px] font-semibold text-ink-primary tabular-nums"
                        />
                      </div>

                      <input
                        type="text"
                        aria-label={`Referencia de vuelto ${idx + 1}`}
                        value={row.referencia}
                        onChange={(e) => updateChange(row.id, { referencia: e.target.value })}
                        placeholder="Ref. opcional"
                        className="min-h-[44px] rounded-md border border-line-strong bg-surface px-2.5 text-[13px] text-ink-primary sm:col-span-4"
                      />

                      <div className="flex justify-end sm:col-span-1">
                        <button
                          type="button"
                          onClick={() => removeChange(row.id)}
                          aria-label={`Eliminar vuelto ${idx + 1}`}
                          className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md text-ink-secondary hover:bg-status-danger-bg hover:text-status-danger"
                        >
                          <TrashIcon size={16} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-col-reverse justify-between gap-2.5 border-t border-line-subtle bg-canvas px-5 py-3.5 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-secondary tabular-nums">
            <span>
              Pagado: <strong className="text-ink-primary">{formatVES(summary.paidEqVes)}</strong>
            </span>
            {decIsPositive(summary.changeEqVes, 2) && (
              <span>
                Vuelto: <strong className="text-ink-primary">{formatVES(summary.changeEqVes)}</strong>
              </span>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="secondary"
              size="md"
              className="min-h-[44px]"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              className="min-h-[44px]"
              isLoading={isSubmitting}
              disabled={!summary.isCovered || hasValidationErrors}
            >
              Confirmar venta ({formatUSD(summary.totalUsd)})
            </Button>
          </div>
        </div>
      </form>
    </DialogShell>
  );
}
