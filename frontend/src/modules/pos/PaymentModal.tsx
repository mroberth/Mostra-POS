import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Button,
  CheckIcon,
  PlusIcon,
  StatusBadge,
  UserIcon,
  XIcon,
} from '../../design-system';
import type { CustomerItem } from '../../shared/api/customersApi';
import {
  PAYMENT_METHODS_META,
  salesApi,
  type PaymentEntry,
  type PaymentMethod,
} from '../../shared/api/salesApi';
import { VENEZUELAN_BANKS } from '../../shared/utils/banksVe';
import {
  decAdd,
  decCompare,
  decDiv,
  decIsPositive,
  decMul,
  decRound,
  decToUsd,
  decToVes,
} from '../../shared/utils/decimal';
import { formatRateBCVCompact, formatUSD, formatVES } from '../../shared/utils/money';
import { HelpTip } from '../../shared/help';
import {
  buildChangeSuggestions,
  type CashRoundingStep,
  type ChangeSuggestion,
} from './changeSuggester';
import { calculatePaymentTotals } from './posMath';

export interface PaymentModalProps {
  open: boolean;
  itemCount: number;
  subtotalUsd: string;
  discountUsd: string;
  ivaUsd: string;
  totalBeforeIgtfUsd: string;
  totalBeforeIgtfVes: string;
  bcvRate: string;
  igtfEnabled: boolean;
  igtfRatePercent: string;
  roundingStepVes?: CashRoundingStep;
  availableDrawerUsd?: string | null;
  customer: CustomerItem | null;
  submitting: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onConfirm: (payments: PaymentEntry[], changes: PaymentEntry[]) => void;
}

const ALL_METHODS: PaymentMethod[] = [
  'efectivo_usd',
  'efectivo_ves',
  'pago_movil',
  'debito',
  'credito',
  'biopago',
  'zelle',
];

const CHECKED_REF_METHODS = new Set<PaymentMethod>([
  'pago_movil',
  'zelle',
  'debito',
  'credito',
  'biopago',
]);

function nextId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Modal de Cobro Mixto (06-pos-modal-cobro-mixto.png, atajo F8).
 * 7 métodos VE, IGTF 3% dinámico solo sobre divisas, verificación antiduplicado de referencia,
 * barra de cobertura 100% y sugerencia de vuelto mixto (changeSuggester.ts).
 */
export function PaymentModal({
  open,
  itemCount,
  subtotalUsd,
  discountUsd,
  ivaUsd,
  totalBeforeIgtfUsd,
  totalBeforeIgtfVes,
  bcvRate,
  igtfEnabled,
  igtfRatePercent,
  roundingStepVes = 0,
  availableDrawerUsd = null,
  customer,
  submitting,
  errorMessage,
  onClose,
  onConfirm,
}: PaymentModalProps) {
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod>('efectivo_ves');
  const [draftAmount, setDraftAmount] = useState('');
  const [draftRef, setDraftRef] = useState('');
  const [draftBank, setDraftBank] = useState('');
  const [draftPayer, setDraftPayer] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const [draftCheckingRef, setDraftCheckingRef] = useState(false);

  const [payments, setPayments] = useState<PaymentEntry[]>([]);
  const [changes, setChanges] = useState<PaymentEntry[]>([]);
  const [selectedSuggestionId, setSelectedSuggestionId] = useState<string | null>(null);

  const amountInputRef = useRef<HTMLInputElement | null>(null);
  const submitRef = useRef<(() => void) | null>(null);

  // Reiniciar estado al abrir modal
  useEffect(() => {
    if (!open) return;
    setSelectedMethod('efectivo_ves');
    setDraftAmount(decRound(totalBeforeIgtfVes, 2));
    setDraftRef('');
    setDraftBank('');
    setDraftPayer('');
    setDraftError(null);
    setDraftCheckingRef(false);
    setPayments([]);
    setChanges([]);
    setSelectedSuggestionId(null);
    window.setTimeout(() => amountInputRef.current?.select(), 60);
  }, [open, totalBeforeIgtfVes]);

  // Totales en vivo (exactos con BigInt vía posMath.ts)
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
    [
      totalBeforeIgtfUsd,
      totalBeforeIgtfVes,
      bcvRate,
      payments,
      changes,
      igtfEnabled,
      igtfRatePercent,
    ],
  );

  // Sugerencias de vuelto sobre el excedente total pagado
  const changeSuggestions = useMemo<ChangeSuggestion[]>(() => {
    if (!decIsPositive(summary.excessVes, 2) || decCompare(summary.excessVes, '0.01', 2) <= 0) {
      return [];
    }
    return buildChangeSuggestions({
      unassignedVes: summary.excessVes,
      bcvRate,
      roundingStepVes,
      availableDrawerUsd,
    });
  }, [summary.excessVes, bcvRate, roundingStepVes, availableDrawerUsd]);

  // Auto-seleccionar la primera sugerencia óptima cuando aparece excedente
  useEffect(() => {
    if (!open) return;
    if (changeSuggestions.length === 0) {
      if (changes.length > 0) setChanges([]);
      if (selectedSuggestionId !== null) setSelectedSuggestionId(null);
      return;
    }

    const stillValid = changeSuggestions.find((s) => s.id === selectedSuggestionId);
    const chosen = stillValid ?? changeSuggestions[0];
    setSelectedSuggestionId(chosen.id);
    setChanges(
      chosen.legs.map((leg) => ({
        id: nextId('chg'),
        metodo_pago: leg.metodo_pago,
        moneda: leg.moneda,
        monto: leg.monto,
        referencia: '',
      })),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changeSuggestions, open]);

  // Verificación remota antiduplicado del borrador de referencia (debounce 400 ms)
  useEffect(() => {
    if (!open) return;
    const cleanRef = draftRef.trim();
    const cleanAmt = draftAmount.trim().replace(',', '.');
    if (
      !CHECKED_REF_METHODS.has(selectedMethod) ||
      cleanRef.length < 4 ||
      !/^\d+(\.\d{1,2})?$/.test(cleanAmt) ||
      !decIsPositive(cleanAmt, 2)
    ) {
      setDraftCheckingRef(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setDraftCheckingRef(true);
      void salesApi
        .checkPaymentReference(
          {
            metodo_pago: selectedMethod,
            referencia: cleanRef,
            monto: decRound(cleanAmt, 2),
          },
          controller.signal,
        )
        .then((res) => {
          if (controller.signal.aborted) return;
          if (res.data.duplicada) {
            setDraftError(
              `La referencia "${cleanRef}" ya está registrada hoy por este mismo monto.`,
            );
          } else {
            setDraftError((prev) =>
              prev && prev.includes('ya está registrada') ? null : prev,
            );
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!controller.signal.aborted) setDraftCheckingRef(false);
        });
    }, 400);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, selectedMethod, draftRef, draftAmount]);

  const computeExactForMethod = (method: PaymentMethod): string => {
    const meta = PAYMENT_METHODS_META[method];
    const hasMissing = decIsPositive(summary.missingVes, 2);

    if (payments.length === 0) {
      if (meta.currency === 'USD') {
        if (igtfEnabled && decIsPositive(igtfRatePercent, 2)) {
          return calculatePaymentTotals(
            totalBeforeIgtfUsd,
            totalBeforeIgtfVes,
            bcvRate,
            [
              {
                id: 'tmp',
                metodo_pago: method,
                moneda: 'USD',
                monto: totalBeforeIgtfUsd,
                referencia: '',
              },
            ],
            [],
            true,
            igtfRatePercent,
          ).totalUsd;
        }
        return decRound(totalBeforeIgtfUsd, 2);
      }
      return decRound(totalBeforeIgtfVes, 2);
    }

    if (!hasMissing) return '';
    return meta.currency === 'USD' ? summary.missingUsd : summary.missingVes;
  };

  const handleSelectMethod = (method: PaymentMethod) => {
    setSelectedMethod(method);
    setDraftError(null);
    setDraftRef('');
    setDraftBank('');
    setDraftPayer('');
    setDraftAmount(computeExactForMethod(method));
    window.setTimeout(() => amountInputRef.current?.focus(), 30);
  };

  const handleQuickAmount = (chip: 'exacto' | string) => {
    setDraftError(null);
    if (chip === 'exacto') {
      setDraftAmount(computeExactForMethod(selectedMethod));
      return;
    }
    const cleanCurrent = draftAmount.trim().replace(',', '.');
    const base = /^\d+(\.\d{1,2})?$/.test(cleanCurrent) ? cleanCurrent : '0.00';
    if (selectedMethod === 'efectivo_ves' || PAYMENT_METHODS_META[selectedMethod].currency === 'VES') {
      setDraftAmount(decAdd(base, chip, 2));
    } else {
      setDraftAmount(decRound(chip, 2));
    }
  };

  const handleAddDraftPayment = (event?: FormEvent) => {
    event?.preventDefault();
    const cleanAmt = draftAmount.trim().replace(',', '.');
    if (!/^\d+(\.\d{1,2})?$/.test(cleanAmt) || !decIsPositive(cleanAmt, 2)) {
      setDraftError('Ingresa un monto válido mayor a 0 (máx. 2 decimales).');
      return;
    }

    const roundedAmt = decRound(cleanAmt, 2);
    const cleanRef = draftRef.trim();

    if (CHECKED_REF_METHODS.has(selectedMethod) && cleanRef !== '') {
      const duplicateLocal = payments.some(
        (p) =>
          p.metodo_pago === selectedMethod &&
          p.referencia.trim().toLowerCase() === cleanRef.toLowerCase() &&
          decCompare(p.monto, roundedAmt, 2) === 0,
      );
      if (duplicateLocal) {
        setDraftError('Esta referencia ya fue agregada en otro pago de esta misma venta.');
        return;
      }
    }

    if (draftError && draftError.includes('ya está registrada')) {
      return;
    }

    const meta = PAYMENT_METHODS_META[selectedMethod];
    const nextPayments: PaymentEntry[] = [
      ...payments,
      {
        id: nextId('pay'),
        metodo_pago: selectedMethod,
        moneda: meta.currency,
        monto: roundedAmt,
        referencia: cleanRef,
        banco_codigo: draftBank || undefined,
        dato_pagador: draftPayer.trim() || undefined,
      },
    ];

    setPayments(nextPayments);
    setDraftRef('');
    setDraftBank('');
    setDraftPayer('');
    setDraftError(null);

    const updated = calculatePaymentTotals(
      totalBeforeIgtfUsd,
      totalBeforeIgtfVes,
      bcvRate,
      nextPayments,
      [],
      igtfEnabled,
      igtfRatePercent,
    );
    setDraftAmount(
      decIsPositive(updated.missingVes, 2)
        ? meta.currency === 'USD'
          ? updated.missingUsd
          : updated.missingVes
        : '',
    );
  };

  const handleRemovePayment = (id: string) => {
    setPayments((prev) => prev.filter((p) => p.id !== id));
  };

  const handleSelectSuggestion = (sug: ChangeSuggestion) => {
    setSelectedSuggestionId(sug.id);
    setChanges(
      sug.legs.map((leg) => ({
        id: nextId('chg'),
        metodo_pago: leg.metodo_pago,
        moneda: leg.moneda,
        monto: leg.monto,
        referencia: '',
      })),
    );
  };

  const handleConfirm = () => {
    if (!summary.isCovered || submitting) return;
    onConfirm(payments, changes);
  };

  submitRef.current = handleConfirm;

  // Atajos F8 y Esc dentro del modal de cobro
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        if (!submitting) onClose();
      } else if (event.key === 'F8') {
        event.preventDefault();
        event.stopPropagation();
        submitRef.current?.();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, submitting, onClose]);

  if (!open) {
    return null;
  }

  const activeMeta = PAYMENT_METHODS_META[selectedMethod];
  const cleanDraftAmt = draftAmount.trim().replace(',', '.');
  const draftEquivalentText =
    /^\d+(\.\d{1,2})?$/.test(cleanDraftAmt) && decIsPositive(cleanDraftAmt, 2)
      ? activeMeta.currency === 'VES'
        ? `= ${formatUSD(decToUsd(cleanDraftAmt, bcvRate, 2))}`
        : `= ${formatVES(decToVes(cleanDraftAmt, bcvRate, 2))}`
      : '';

  const totalReceivedUsd = decToUsd(summary.paidEqVes, bcvRate, 2);
  const progressPct = decIsPositive(summary.totalVes, 2)
    ? Math.min(
        100,
        Math.round(Number(decMul(decDiv(summary.paidEqVes, summary.totalVes, 4), '100', 0))),
      )
    : 0;

  const hasChangeToShow =
    decIsPositive(summary.excessVes, 2) && decCompare(summary.excessVes, '0.01', 2) > 0;
  const quickChips = activeMeta.currency === 'VES' ? ['+100', '+200', '+500'] : ['5', '10', '20'];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{ backgroundColor: 'var(--overlay)' }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Cobrar venta"
        className="w-full max-w-[940px] max-h-[94vh] flex flex-col rounded-t-[var(--radius-xl)] sm:rounded-[var(--radius-xl)] border border-border-subtle bg-elevated shadow-[var(--shadow-modal)] overflow-hidden"
      >
        {/* Cabecera */}
        <header className="px-5 py-3.5 border-b border-border-subtle bg-surface flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <h2 className="text-[20px] font-bold text-ink-primary">Cobrar venta</h2>
            <StatusBadge variant="neutral" mono>
              Tasa BCV {formatRateBCVCompact(bcvRate)} / USD
            </StatusBadge>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border border-border-subtle bg-canvas px-2.5 py-1 text-[12px] font-medium text-ink-secondary">
              <UserIcon size={14} className="text-ink-muted" />
              <span className="max-w-[160px] truncate">
                {customer ? customer.nombre : 'Consumidor final'}
              </span>
            </span>

            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="h-8 px-2.5 rounded-[var(--radius-sm)] border border-border-subtle bg-surface text-[12px] font-semibold text-ink-secondary hover:bg-subtle hover:text-ink-primary inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <XIcon size={14} />
              <span>Esc</span>
            </button>
          </div>
        </header>

        {/* Cuerpo 2 columnas */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-[1.2fr_0.9fr] gap-5">
          {/* Columna izquierda: Métodos + Formulario + Pagos registrados */}
          <div className="space-y-4">
            {errorMessage && (
              <div
                role="alert"
                className="rounded-[var(--radius-md)] border border-status-danger-border bg-status-danger-bg px-3.5 py-2.5 text-[13px] font-medium text-status-danger"
              >
                {errorMessage}
              </div>
            )}

            {/* 7 métodos venezolanos */}
            <div>
              <p className="text-[12px] font-semibold text-ink-secondary mb-2">Método de pago</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {ALL_METHODS.map((method) => {
                  const meta = PAYMENT_METHODS_META[method];
                  const active = selectedMethod === method;
                  const showIgtfTag = igtfEnabled && meta.igtfApplies;

                  return (
                    <button
                      key={method}
                      type="button"
                      onClick={() => handleSelectMethod(method)}
                      className={[
                        'min-h-[48px] rounded-[var(--radius-md)] border px-2.5 py-2 text-left flex flex-col justify-center transition-colors cursor-pointer',
                        active
                          ? 'border-brand-interactive bg-selected text-ink-primary'
                          : 'border-border-subtle bg-surface text-ink-primary hover:border-border-strong hover:bg-canvas',
                      ].join(' ')}
                    >
                      <span className="flex items-center gap-1 text-[12px] font-semibold leading-tight">
                        {active && (
                          <CheckIcon size={14} className="text-brand-interactive shrink-0" />
                        )}
                        <span className="truncate">{meta.label}</span>
                      </span>
                      {showIgtfTag && (
                        <span className="text-[10px] font-semibold text-status-warning mt-0.5">
                          IGTF {igtfRatePercent}%
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bloque de captura rápida del pago seleccionado */}
            <form
              onSubmit={handleAddDraftPayment}
              className="rounded-[var(--radius-lg)] border border-border-subtle bg-canvas p-3.5 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-[1.2fr_1fr] gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="pos-pay-amount"
                    className="text-[12px] font-semibold text-ink-secondary"
                  >
                    Monto en {activeMeta.currency === 'USD' ? '$' : 'Bs.'} ({activeMeta.label})
                  </label>
                  <div className="h-[44px] rounded-[var(--radius-md)] border border-brand-interactive bg-surface px-3 flex items-center gap-2 focus-within:shadow-[var(--focus-ring)]">
                    <span className="text-[13px] font-mono font-bold text-ink-muted shrink-0">
                      {activeMeta.currency === 'USD' ? '$' : 'Bs.'}
                    </span>
                    <input
                      ref={amountInputRef}
                      id="pos-pay-amount"
                      type="text"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={draftAmount}
                      onChange={(e) => {
                        setDraftAmount(e.target.value);
                        setDraftError(null);
                      }}
                      className="w-full bg-transparent text-[15px] font-mono font-bold text-ink-primary tabular-nums focus:outline-none"
                    />
                    {draftEquivalentText && (
                      <span className="text-[11px] font-mono font-semibold text-brand-interactive tabular-nums whitespace-nowrap shrink-0">
                        {draftEquivalentText}
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="pos-pay-ref"
                    className="text-[12px] font-semibold text-ink-secondary"
                  >
                    {activeMeta.requiresRef ? 'Referencia' : 'Referencia (opcional)'}
                  </label>
                  <input
                    id="pos-pay-ref"
                    type="text"
                    placeholder={activeMeta.requiresRef ? 'ej. 847291' : 'Sin referencia'}
                    value={draftRef}
                    onChange={(e) => {
                      setDraftRef(e.target.value);
                      setDraftError(null);
                    }}
                    className="h-[44px] w-full rounded-[var(--radius-md)] border border-border-strong bg-surface px-3 text-[14px] font-mono text-ink-primary placeholder:text-ink-muted focus:border-border-focus focus:shadow-[var(--focus-ring)] focus:outline-none"
                  />
                </div>
              </div>

              {(selectedMethod === 'pago_movil' || selectedMethod === 'zelle') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {selectedMethod === 'pago_movil' && (
                    <select
                      aria-label="Banco emisor"
                      value={draftBank}
                      onChange={(e) => setDraftBank(e.target.value)}
                      className="h-[38px] rounded-[var(--radius-md)] border border-border-strong bg-surface px-2.5 text-[12px] text-ink-primary focus:border-border-focus focus:outline-none"
                    >
                      <option value="">Banco emisor (opcional)</option>
                      {VENEZUELAN_BANKS.map((bank) => (
                        <option key={bank.code} value={bank.code}>
                          {bank.code} · {bank.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <input
                    type="text"
                    placeholder={
                      selectedMethod === 'pago_movil'
                        ? 'Tel. o CI del pagador (opcional)'
                        : 'Titular o correo Zelle (opcional)'
                    }
                    value={draftPayer}
                    onChange={(e) => setDraftPayer(e.target.value)}
                    className={[
                      'h-[38px] rounded-[var(--radius-md)] border border-border-strong bg-surface px-2.5 text-[12px] text-ink-primary placeholder:text-ink-muted focus:border-border-focus focus:outline-none',
                      selectedMethod === 'zelle' ? 'sm:col-span-2' : '',
                    ].join(' ')}
                  />
                </div>
              )}

              {draftError && (
                <p role="alert" className="text-[12px] font-medium text-status-danger">
                  {draftError}
                </p>
              )}
              {!draftError && draftCheckingRef && (
                <p className="text-[11px] font-medium text-ink-muted">
                  Verificando que la referencia no esté duplicada…
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleQuickAmount('exacto')}
                    className="h-8 px-2.5 rounded-[var(--radius-sm)] border border-border-strong bg-surface text-[12px] font-semibold text-ink-primary hover:bg-subtle cursor-pointer"
                  >
                    Exacto
                  </button>
                  {quickChips.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => handleQuickAmount(chip)}
                      className="h-8 px-2.5 rounded-[var(--radius-sm)] border border-border-subtle bg-surface text-[12px] font-mono font-semibold text-ink-secondary hover:bg-subtle hover:text-ink-primary cursor-pointer"
                    >
                      {activeMeta.currency === 'USD' ? `$${chip}` : chip}
                    </button>
                  ))}
                </div>

                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  className="!bg-brand-interactive !text-brand-primary-fg !border-transparent hover:!bg-brand-interactive-hover !h-9 !px-3.5"
                  leftIcon={<PlusIcon size={14} />}
                >
                  Agregar pago · Enter
                </Button>
              </div>
            </form>

            {/* Lista de pagos registrados */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-[12px]">
                <h3 className="font-bold text-ink-primary">
                  Pagos registrados ({payments.length})
                </h3>
                <span className="font-mono text-ink-secondary tabular-nums">
                  Total recibido: <strong className="text-ink-primary">{formatUSD(totalReceivedUsd)}</strong>
                </span>
              </div>

              {payments.length === 0 ? (
                <div className="rounded-[var(--radius-lg)] border border-dashed border-border-strong bg-canvas/50 px-4 py-5 text-center text-[13px] text-ink-muted">
                  Selecciona un método arriba y presiona <strong>Agregar pago</strong> (o Enter).
                </div>
              ) : (
                <ul className="space-y-2">
                  {payments.map((row) => {
                    const meta = PAYMENT_METHODS_META[row.metodo_pago];
                    const showIgtfBadge = igtfEnabled && meta.igtfApplies;
                    const rowIgtfUsd = showIgtfBadge
                      ? decMul(row.monto, decDiv(igtfRatePercent, '100', 6), 2)
                      : '0.00';
                    const opposite =
                      row.moneda === 'USD'
                        ? formatVES(decToVes(row.monto, bcvRate, 2))
                        : formatUSD(decToUsd(row.monto, bcvRate, 2));

                    return (
                      <li
                        key={row.id}
                        className="rounded-[var(--radius-md)] border border-border-subtle bg-surface px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="text-[13px] font-bold text-ink-primary">
                            {meta.shortLabel}
                          </span>
                          {showIgtfBadge && (
                            <StatusBadge variant="warning" mono>
                              IGTF +{formatUSD(rowIgtfUsd)}
                            </StatusBadge>
                          )}
                          {row.referencia && (
                            <span className="text-[12px] font-mono text-ink-muted truncate">
                              Ref. {row.referencia}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums">
                          <span className="text-[14px] font-bold text-ink-primary">
                            {row.moneda === 'USD' ? formatUSD(row.monto) : formatVES(row.monto)}
                          </span>
                          <span className="text-[12px] text-ink-muted">({opposite})</span>
                          <button
                            type="button"
                            onClick={() => handleRemovePayment(row.id)}
                            aria-label="Quitar pago"
                            className="h-7 w-7 rounded-[var(--radius-xs)] inline-flex items-center justify-center text-ink-muted hover:bg-status-danger-bg hover:text-status-danger cursor-pointer"
                          >
                            <XIcon size={14} />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Columna derecha: Desglose live, barra de cobertura 100% y vuelto mixto */}
          <div className="space-y-4">
            {/* Resumen de totales */}
            <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface p-4 space-y-2.5">
              <div className="flex justify-between text-[13px] tabular-nums">
                <span className="text-ink-secondary">
                  Subtotal ({itemCount} {itemCount === 1 ? 'artículo' : 'artículos'})
                </span>
                <span className="font-mono font-medium text-ink-primary">
                  {formatUSD(subtotalUsd)}
                </span>
              </div>

              {decIsPositive(discountUsd, 2) && (
                <div className="flex justify-between text-[13px] tabular-nums">
                  <span className="text-ink-secondary">Descuento</span>
                  <span className="font-mono font-medium text-status-success">
                    -{formatUSD(discountUsd)}
                  </span>
                </div>
              )}

              <div className="flex justify-between text-[13px] tabular-nums">
                <span className="text-ink-secondary">IVA</span>
                <span className="font-mono font-medium text-ink-primary">{formatUSD(ivaUsd)}</span>
              </div>

              {igtfEnabled && (
                <div className="flex justify-between text-[13px] tabular-nums gap-2">
                  <span className="inline-flex items-center gap-1.5 text-ink-secondary">
                    <span>
                      IGTF ({igtfRatePercent}%
                      {decIsPositive(summary.baseIgtfUsd, 2)
                        ? ` sobre ${formatUSD(summary.baseIgtfUsd)} divisas`
                        : ' divisas'}
                      )
                    </span>
                    <HelpTip
                      title="IGTF (3% divisas)"
                      content="Solo se aplica a la parte pagada en moneda extranjera (Efectivo USD, Zelle, etc.). Los pagos en bolívares están exentos."
                      example="Si el cliente paga $10,00 USD en efectivo, se suman $0,30 de IGTF."
                      glossaryQuery="IGTF"
                    />
                  </span>
                  <span
                    className={[
                      'font-mono font-semibold whitespace-nowrap',
                      decIsPositive(summary.igtfUsd, 2)
                        ? 'text-status-warning'
                        : 'text-ink-muted',
                    ].join(' ')}
                  >
                    +{formatUSD(summary.igtfUsd)}
                    {decIsPositive(summary.igtfVes, 2) ? ` (${formatVES(summary.igtfVes)})` : ''}
                  </span>
                </div>
              )}

              <div className="pt-2.5 border-t border-border-subtle flex items-start justify-between gap-2">
                <span className="text-[14px] font-bold text-ink-primary pt-1">Total a cobrar</span>
                <div className="text-right font-mono tabular-nums">
                  <p className="text-[24px] font-bold text-ink-primary leading-none">
                    {formatUSD(summary.totalUsd)}
                  </p>
                  <p className="text-[12px] text-ink-muted mt-1">{formatVES(summary.totalVes)}</p>
                </div>
              </div>
            </div>

            {/* Barra de cobertura 100% */}
            <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[12px] font-mono tabular-nums">
                <span className="font-semibold text-ink-primary">
                  Recibido: {formatUSD(totalReceivedUsd)} ({formatVES(summary.paidEqVes)})
                </span>
                {decIsPositive(summary.missingVes, 2) ? (
                  <span className="font-bold text-status-danger shrink-0">
                    Resta: {formatUSD(summary.missingUsd)}
                  </span>
                ) : (
                  <span className="font-bold text-status-success shrink-0">Restante: $0,00</span>
                )}
              </div>

              <div className="h-2 w-full rounded-full bg-subtle overflow-hidden">
                <div
                  className={[
                    'h-full rounded-full transition-all duration-200',
                    progressPct >= 100 ? 'bg-status-success' : 'bg-brand-interactive',
                  ].join(' ')}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {/* Vuelto a entregar + Sugerencia de vuelto mixto */}
            {hasChangeToShow && (
              <div className="rounded-[var(--radius-lg)] border border-status-success-border bg-status-success-bg/70 p-4 space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[13px] font-bold text-status-success">
                    Vuelto a entregar
                  </span>
                  <div className="font-mono tabular-nums flex items-baseline gap-1.5">
                    <span className="text-[20px] font-bold text-status-success">
                      {formatUSD(summary.excessUsd)}
                    </span>
                    <span className="text-[12px] font-semibold text-status-success">
                      · {formatVES(summary.excessVes)}
                    </span>
                  </div>
                </div>

                {changeSuggestions.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-semibold text-status-success">
                      Sugerencia de vuelto mixto
                    </p>
                    {changeSuggestions.map((sug) => {
                      const active = selectedSuggestionId === sug.id;
                      return (
                        <button
                          key={sug.id}
                          type="button"
                          onClick={() => handleSelectSuggestion(sug)}
                          className={[
                            'w-full rounded-[var(--radius-md)] border px-3 py-2.5 text-left flex items-start gap-2.5 transition-colors cursor-pointer',
                            active
                              ? 'border-status-success bg-surface'
                              : 'border-status-success-border bg-surface/70 hover:bg-surface',
                          ].join(' ')}
                        >
                          <span
                            className={[
                              'mt-0.5 h-4 w-4 rounded-full border-2 flex items-center justify-center shrink-0',
                              active ? 'border-status-success' : 'border-border-strong',
                            ].join(' ')}
                          >
                            {active && (
                              <span className="h-2 w-2 rounded-full bg-status-success" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="text-[12px] font-bold font-mono text-ink-primary tabular-nums">
                              {sug.label}
                            </p>
                            {sug.detail && (
                              <p className="text-[11px] text-ink-muted">{sug.detail}</p>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Pie fijo */}
        <footer className="px-5 py-3.5 border-t border-border-subtle bg-surface flex items-center justify-between gap-3 shrink-0">
          <Button variant="secondary" size="pos" onClick={onClose} disabled={submitting}>
            Volver · Esc
          </Button>

          <Button
            variant="primary"
            size="pos"
            loading={submitting}
            disabled={!summary.isCovered}
            leftIcon={<CheckIcon size={16} />}
            onClick={handleConfirm}
            className="min-w-[210px]"
          >
            {submitting ? 'Emitiendo…' : 'Emitir venta · F8'}
          </Button>
        </footer>
      </div>
    </div>
  );
}
