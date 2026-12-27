import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ApiClientError } from '../../shared/api/client';
import {
  BanIcon,
  Button,
  ConfirmDialog,
  DataCard,
  DialogShell,
  FormModal,
  InputField,
  MetricCard,
  PlusIcon,
  ReceiptIcon,
  RefreshIcon,
  ScreenHeader,
  SearchFilterBar,
  SelectField,
  StateView,
  StatusBadge,
  useToast,
} from '../../shared/components';
import {
  decCompare,
  decIsPositive,
  decIsZero,
  decRound,
  decSub,
} from '../../shared/utils/decimal';
import { formatRateBCV, formatUSD, formatVES } from '../../shared/utils/money';
import { ReceiptPreviewModal } from '../pos/ReceiptPreviewModal';
import { SaleAdjustmentsModal } from './SaleAdjustmentsModal';
import { salesApi } from '../pos/salesApi';
import {
  PAYMENT_METHODS_META,
  type SaleDetail,
  type SaleSummaryItem,
} from '../pos/types';
import { cashApi } from './cashApi';
import type { CashSession, CashSessionFlow } from './types';

export interface CashRegisterViewProps {
  terminalCode?: string;
  canOpenClose: boolean;
  canViewFlow: boolean;
  canMoveCash: boolean;
  canVoidSale: boolean;
  onSessionChanged?: (session: CashSession | null) => void;
}

const MAX_DECIMAL_14_2 = '999999999999.99';

function validateMoneyString(
  raw: string,
  options?: { mustBePositive?: boolean },
): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { ok: false, error: 'Ingresa un monto válido.' };
  }

  if (
    (trimmed.includes('.') && trimmed.includes(',')) ||
    (trimmed.match(/\./g)?.length ?? 0) > 1 ||
    (trimmed.match(/,/g)?.length ?? 0) > 1
  ) {
    return {
      ok: false,
      error: 'Usa un solo punto o coma decimal, sin separador de miles (ej. 1500.00).',
    };
  }

  const normalized = trimmed.replace(',', '.');
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) {
    return { ok: false, error: 'Ingresa solo números válidos (ej. 10.50).' };
  }

  if (normalized.startsWith('-')) {
    return { ok: false, error: 'El monto no puede ser negativo.' };
  }

  const dotIdx = normalized.indexOf('.');
  if (dotIdx !== -1 && normalized.length - dotIdx - 1 > 2) {
    return { ok: false, error: 'Ingresa máximo 2 decimales (ej. 10.50).' };
  }

  const rounded = decRound(normalized, 2);
  if (decCompare(rounded, MAX_DECIMAL_14_2, 2) > 0) {
    return { ok: false, error: 'El monto supera el límite máximo permitido.' };
  }

  if (options?.mustBePositive && !decIsPositive(rounded, 2)) {
    return { ok: false, error: 'El monto debe ser mayor a cero.' };
  }

  return { ok: true, value: rounded };
}

function extractFieldErrors(details: Record<string, unknown> | undefined): Record<string, string> {
  if (!details) return {};
  const mapped: Record<string, string> = {};
  for (const [key, value] of Object.entries(details)) {
    if (typeof value === 'string' && value.trim() !== '') {
      mapped[key] = value;
    }
  }
  return mapped;
}

function getSaleStatusMeta(estado: SaleSummaryItem['estado']) {
  if (estado === 'completada') {
    return { label: 'Completada', variant: 'success' as const };
  }
  if (estado === 'reembolsada') {
    return { label: 'Reembolsada', variant: 'warning' as const };
  }
  return { label: 'Anulada', variant: 'danger' as const };
}

function formatDiffText(diff: string, currency: 'VES' | 'USD'): string {
  const fmt = currency === 'USD' ? formatUSD : formatVES;
  if (decIsZero(diff, 2)) return fmt('0.00');
  if (diff.startsWith('-')) return `−${fmt(diff.slice(1))}`;
  return `+${fmt(diff)}`;
}

export function CashRegisterView({
  terminalCode = 'CAJA-01',
  canOpenClose,
  canViewFlow,
  canMoveCash,
  canVoidSale,
  onSessionChanged,
}: CashRegisterViewProps) {
  const { showToast } = useToast();
  const onSessionChangedRef = useRef(onSessionChanged);
  onSessionChangedRef.current = onSessionChanged;

  const loadSeqRef = useRef(0);
  const receiptSeqRef = useRef(0);
  const inFlightRef = useRef(false);

  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeSession, setActiveSession] = useState<CashSession | null>(null);
  const [flow, setFlow] = useState<CashSessionFlow | null>(null);
  const [sales, setSales] = useState<SaleSummaryItem[]>([]);
  const [salesSearch, setSalesSearch] = useState('');
  const [history, setHistory] = useState<CashSession[]>([]);

  // Open session state
  const [openInitialVes, setOpenInitialVes] = useState('0.00');
  const [openInitialUsd, setOpenInitialUsd] = useState('0.00');
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const [openFieldErrors, setOpenFieldErrors] = useState<Record<string, string>>({});

  // Cash movement modal
  const [movOpen, setMovOpen] = useState(false);
  const [movType, setMovType] = useState<'ingreso_efectivo' | 'egreso_efectivo'>('ingreso_efectivo');
  const [movCurrency, setMovCurrency] = useState<'VES' | 'USD'>('VES');
  const [movAmount, setMovAmount] = useState('');
  const [movReason, setMovReason] = useState('');
  const [movSaving, setMovSaving] = useState(false);
  const [movError, setMovError] = useState<string | null>(null);
  const [movFieldErrors, setMovFieldErrors] = useState<Record<string, string>>({});

  // Close session modal + confirm + persistent summary
  const [closeOpen, setCloseOpen] = useState(false);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const [countedVes, setCountedVes] = useState('');
  const [countedUsd, setCountedUsd] = useState('');
  const [closeNotes, setCloseNotes] = useState('');
  const [closing, setClosing] = useState(false);
  const [closeError, setCloseError] = useState<string | null>(null);
  const [closeFieldErrors, setCloseFieldErrors] = useState<Record<string, string>>({});
  const [closedSummary, setClosedSummary] = useState<CashSessionFlow | null>(null);

  // Receipt & void modal
  const [loadingReceiptId, setLoadingReceiptId] = useState<number | null>(null);
  const [receiptSale, setReceiptSale] = useState<SaleDetail | null>(null);
  const [adjustTarget, setAdjustTarget] = useState<SaleSummaryItem | null>(null);
  const [voidTarget, setVoidTarget] = useState<SaleSummaryItem | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voiding, setVoiding] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);
  const [voidFieldErrors, setVoidFieldErrors] = useState<Record<string, string>>({});

  const loadAll = useCallback(
    async (options?: { silent?: boolean }) => {
      const seq = ++loadSeqRef.current;
      const silent = options?.silent ?? false;
      if (silent) {
        setRefreshing(true);
      } else {
        setInitialLoading(true);
      }
      setError(null);

      try {
        const [sessionRes, histRes] = await Promise.all([
          cashApi.getActiveSession(terminalCode),
          canViewFlow
            ? cashApi.listSessions(10, terminalCode)
            : Promise.resolve({ data: [] as CashSession[] }),
        ]);

        if (seq !== loadSeqRef.current) return;

        const session = sessionRes.data;
        setActiveSession(session);
        setHistory(histRes.data);
        onSessionChangedRef.current?.(session);

        if (session && canViewFlow) {
          const [flowRes, salesRes] = await Promise.all([
            cashApi.getSessionFlow(session.id),
            salesApi.listSales({ sesion_caja_id: session.id, limite: 100 }),
          ]);
          if (seq !== loadSeqRef.current) return;
          setFlow(flowRes.data);
          setSales(salesRes.data);
        } else {
          setFlow(null);
          setSales([]);
        }
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'No fue posible consultar el estado de caja.',
        );
      } finally {
        if (seq === loadSeqRef.current) {
          setInitialLoading(false);
          setRefreshing(false);
        }
      }
    },
    [terminalCode, canViewFlow],
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleOpenSession = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlightRef.current) return;

    const vesCheck = validateMoneyString(openInitialVes);
    const usdCheck = validateMoneyString(openInitialUsd);
    const fieldErrs: Record<string, string> = {};
    if (!vesCheck.ok) fieldErrs.efectivo_inicial_ves = vesCheck.error;
    if (!usdCheck.ok) fieldErrs.efectivo_inicial_usd = usdCheck.error;

    if (Object.keys(fieldErrs).length > 0 || !vesCheck.ok || !usdCheck.ok) {
      setOpenFieldErrors(fieldErrs);
      setOpenError('Revisa los montos iniciales antes de abrir la caja.');
      return;
    }

    inFlightRef.current = true;
    setOpening(true);
    setOpenError(null);
    setOpenFieldErrors({});
    try {
      await cashApi.openSession({
        terminal_codigo: terminalCode,
        efectivo_inicial_ves: vesCheck.value,
        efectivo_inicial_usd: usdCheck.value,
      });
      showToast('Caja abierta', 'success');
      await loadAll({ silent: true });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setOpenFieldErrors(extractFieldErrors(err.details));
        setOpenError(err.message);
        if (err.status === 409) {
          void loadAll({ silent: true });
        }
      } else {
        setOpenError('No se pudo abrir la caja. Verifica la conexión LAN.');
      }
    } finally {
      inFlightRef.current = false;
      setOpening(false);
    }
  };

  const resetMovementModal = () => {
    setMovType('ingreso_efectivo');
    setMovCurrency('VES');
    setMovAmount('');
    setMovReason('');
    setMovError(null);
    setMovFieldErrors({});
  };

  const openMovementModal = () => {
    resetMovementModal();
    setMovOpen(true);
  };

  const availableDrawerCash = flow
    ? movCurrency === 'USD'
      ? flow.totales_usd.efectivo_esperado
      : flow.totales_ves.efectivo_esperado
    : null;

  const handleAddMovement = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeSession || inFlightRef.current) return;

    const amountCheck = validateMoneyString(movAmount, { mustBePositive: true });
    const reasonTrimmed = movReason.trim();
    const fieldErrs: Record<string, string> = {};

    if (!amountCheck.ok) {
      fieldErrs.monto = amountCheck.error;
    } else if (
      movType === 'egreso_efectivo' &&
      availableDrawerCash !== null &&
      decCompare(amountCheck.value, availableDrawerCash, 2) > 0
    ) {
      const availFormatted =
        movCurrency === 'USD' ? formatUSD(availableDrawerCash) : formatVES(availableDrawerCash);
      fieldErrs.monto = `Saldo insuficiente en caja (disponible: ${availFormatted}).`;
    }

    if (reasonTrimmed === '') {
      fieldErrs.motivo = 'Indica el motivo del movimiento.';
    } else if (reasonTrimmed.length > 200) {
      fieldErrs.motivo = 'El motivo no puede superar 200 caracteres.';
    }

    if (Object.keys(fieldErrs).length > 0 || !amountCheck.ok) {
      setMovFieldErrors(fieldErrs);
      setMovError('Revisa los datos del movimiento.');
      return;
    }

    inFlightRef.current = true;
    setMovSaving(true);
    setMovError(null);
    setMovFieldErrors({});
    try {
      const res = await cashApi.createMovement(activeSession.id, {
        tipo_movimiento: movType,
        moneda: movCurrency,
        monto: amountCheck.value,
        motivo: reasonTrimmed,
      });
      if (canViewFlow) {
        setFlow(res.data);
      }
      setMovOpen(false);
      resetMovementModal();
      showToast('Movimiento registrado', 'success');
    } catch (err) {
      if (err instanceof ApiClientError) {
        setMovFieldErrors(extractFieldErrors(err.details));
        setMovError(err.message);
        if (err.code === 'CASH_SESSION_CLOSED') {
          void loadAll({ silent: true });
        }
      } else {
        setMovError('No se pudo registrar el movimiento.');
      }
    } finally {
      inFlightRef.current = false;
      setMovSaving(false);
    }
  };

  // Arqueo: efectivo_contado inicia VACÍO para obligar al conteo físico real
  const openCloseModal = () => {
    setCountedVes('');
    setCountedUsd('');
    setCloseNotes('');
    setCloseError(null);
    setCloseFieldErrors({});
    setCloseOpen(true);
  };

  const isBlindClose = Boolean(flow?.cierre_ciego_activo);

  const liveCloseDiff = useMemo(() => {
    if (!flow || isBlindClose) return null;
    if (flow.totales_ves.efectivo_esperado === null || flow.totales_usd.efectivo_esperado === null) {
      return null;
    }
    const vesCheck = validateMoneyString(countedVes);
    const usdCheck = validateMoneyString(countedUsd);
    if (!vesCheck.ok || !usdCheck.ok) return null;

    const diffVes = decSub(vesCheck.value, flow.totales_ves.efectivo_esperado, 2);
    const diffUsd = decSub(usdCheck.value, flow.totales_usd.efectivo_esperado, 2);
    const hasVariance = !decIsZero(diffVes, 2) || !decIsZero(diffUsd, 2);
    return { diffVes, diffUsd, hasVariance };
  }, [flow, isBlindClose, countedVes, countedUsd]);

  const handleRequestCloseConfirm = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const vesCheck = validateMoneyString(countedVes);
    const usdCheck = validateMoneyString(countedUsd);
    const notesTrimmed = closeNotes.trim();
    const fieldErrs: Record<string, string> = {};

    if (!vesCheck.ok) fieldErrs.efectivo_contado_ves = vesCheck.error;
    if (!usdCheck.ok) fieldErrs.efectivo_contado_usd = usdCheck.error;

    if (
      flow &&
      !isBlindClose &&
      flow.totales_ves.efectivo_esperado !== null &&
      flow.totales_usd.efectivo_esperado !== null &&
      vesCheck.ok &&
      usdCheck.ok
    ) {
      const diffVes = decSub(vesCheck.value, flow.totales_ves.efectivo_esperado, 2);
      const diffUsd = decSub(usdCheck.value, flow.totales_usd.efectivo_esperado, 2);
      const hasVariance = !decIsZero(diffVes, 2) || !decIsZero(diffUsd, 2);
      if (hasVariance && notesTrimmed === '') {
        fieldErrs.notas_cierre =
          'Hay una diferencia de arqueo; indica el motivo del sobrante o faltante.';
      }
    }

    if (notesTrimmed.length > 500) {
      fieldErrs.notas_cierre = 'Las notas de cierre no pueden superar 500 caracteres.';
    }

    if (Object.keys(fieldErrs).length > 0) {
      setCloseFieldErrors(fieldErrs);
      setCloseError('Revisa los datos antes de confirmar el cierre.');
      return;
    }

    setCloseError(null);
    setCloseFieldErrors({});
    setCloseConfirmOpen(true);
  };

  const executeCloseSession = async () => {
    if (!activeSession || inFlightRef.current) return;
    const vesCheck = validateMoneyString(countedVes);
    const usdCheck = validateMoneyString(countedUsd);
    if (!vesCheck.ok || !usdCheck.ok) return;

    inFlightRef.current = true;
    setClosing(true);
    setCloseError(null);
    try {
      const res = await cashApi.closeSession(activeSession.id, {
        efectivo_contado_ves: vesCheck.value,
        efectivo_contado_usd: usdCheck.value,
        notas_cierre: closeNotes.trim() || undefined,
      });
      setCloseConfirmOpen(false);
      setCloseOpen(false);
      setClosedSummary(res.data);
      showToast('Caja cerrada', 'success');
      await loadAll({ silent: true });
    } catch (err) {
      setCloseConfirmOpen(false);
      if (err instanceof ApiClientError) {
        setCloseFieldErrors(extractFieldErrors(err.details));
        setCloseError(err.message);
        if (err.code === 'CASH_SESSION_CLOSED') {
          void loadAll({ silent: true });
        }
      } else {
        setCloseError('No se pudo cerrar la caja.');
      }
    } finally {
      inFlightRef.current = false;
      setClosing(false);
    }
  };

  const handleViewReceipt = async (saleId: number) => {
    const seq = ++receiptSeqRef.current;
    setLoadingReceiptId(saleId);
    try {
      const res = await salesApi.getSale(saleId);
      if (seq !== receiptSeqRef.current) return;
      setReceiptSale(res.data);
    } catch (err) {
      if (seq !== receiptSeqRef.current) return;
      showToast(
        err instanceof ApiClientError ? err.message : 'No se pudo cargar el comprobante.',
        'error',
      );
    } finally {
      if (seq === receiptSeqRef.current) {
        setLoadingReceiptId(null);
      }
    }
  };

  const handleConfirmVoid = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!voidTarget || inFlightRef.current) return;

    const reasonTrimmed = voidReason.trim();
    if (reasonTrimmed === '') {
      setVoidFieldErrors({ motivo_anulacion: 'Indica el motivo de anulación.' });
      setVoidError('El motivo de anulación es obligatorio.');
      return;
    }
    if (reasonTrimmed.length > 255) {
      setVoidFieldErrors({
        motivo_anulacion: 'El motivo no puede superar 255 caracteres.',
      });
      setVoidError('El motivo de anulación es demasiado largo.');
      return;
    }

    inFlightRef.current = true;
    setVoiding(true);
    setVoidError(null);
    setVoidFieldErrors({});
    try {
      await salesApi.voidSale(voidTarget.id, reasonTrimmed);
      setVoidTarget(null);
      setVoidReason('');
      showToast('Venta anulada e inventario revertido', 'success');
      await loadAll({ silent: true });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setVoidFieldErrors(extractFieldErrors(err.details));
        setVoidError(err.message);
        if (err.code === 'SALE_ALREADY_VOIDED' || err.code === 'CASH_SESSION_CLOSED') {
          void loadAll({ silent: true });
        }
      } else {
        setVoidError('No se pudo anular la venta.');
      }
    } finally {
      inFlightRef.current = false;
      setVoiding(false);
    }
  };

  const closedHistory = useMemo(
    () => history.filter((h) => h.estado === 'cerrada').slice(0, 5),
    [history],
  );

  const filteredSales = useMemo(() => {
    const q = salesSearch.trim().toLowerCase();
    if (!q) return sales;
    return sales.filter(
      (s) =>
        s.numero_venta.toLowerCase().includes(q) ||
        (s.cliente_nombre ?? '').toLowerCase().includes(q),
    );
  }, [sales, salesSearch]);

  const totalSessionSales = flow
    ? flow.resumen_ventas.ventas_completadas + flow.resumen_ventas.ventas_anuladas
    : sales.length;

  const summaryDiffVes = closedSummary?.diferencia_ves ?? null;
  const summaryDiffUsd = closedSummary?.diferencia_usd ?? null;
  const summaryHasVariance =
    closedSummary !== null &&
    summaryDiffVes !== null &&
    summaryDiffUsd !== null &&
    (!decIsZero(summaryDiffVes, 2) || !decIsZero(summaryDiffUsd, 2));

  return (
    <div className="flex flex-col gap-5">
      <div data-tour="cash-header">
        <ScreenHeader
          title="Caja y arqueo"
          subtitle={`Terminal ${terminalCode}. Control de apertura, movimientos, ventas y cierre por moneda.`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="md"
              className="min-h-[44px]"
              isLoading={refreshing}
              leftIcon={<RefreshIcon size={16} />}
              onClick={() => void loadAll({ silent: true })}
            >
              Actualizar
            </Button>
            {activeSession && canMoveCash && (
              <Button
                variant="secondary"
                size="md"
                className="min-h-[44px]"
                leftIcon={<PlusIcon size={16} />}
                onClick={openMovementModal}
              >
                Ingreso / egreso
              </Button>
            )}
            {activeSession && canOpenClose && (
              <Button
                variant="primary"
                size="md"
                className="min-h-[44px]"
                onClick={openCloseModal}
              >
                Cerrar caja
              </Button>
            )}
          </div>
        }
      />
      </div>

      <div data-tour="cash-content" className="flex flex-col gap-5">
      {initialLoading ? (
        <StateView
          kind="loading"
          title="Consultando caja"
          description="Obteniendo sesión activa y flujo por moneda."
        />
      ) : error ? (
        <StateView
          kind="error"
          title="No se pudo cargar caja"
          description={error}
          actionLabel="Reintentar"
          onAction={() => void loadAll()}
        />
      ) : !activeSession ? (
        <div className="mx-auto w-full max-w-[540px] rounded-xl border border-line-subtle bg-surface p-6">
          <div className="mb-4 space-y-1">
            <StatusBadge variant="warning">Caja cerrada</StatusBadge>
            <h2 className="pt-1 text-[18px] font-bold text-ink-primary">
              Abrir sesión en {terminalCode}
            </h2>
            <p className="text-[13px] text-ink-secondary">
              Declara los fondos iniciales de sencillo en bolívares y dólares por separado para comenzar a facturar.
            </p>
          </div>

          {canOpenClose ? (
            <form onSubmit={handleOpenSession} className="space-y-4">
              {openError && (
                <div
                  role="alert"
                  className="rounded-md border border-status-danger-border bg-status-danger-bg px-3.5 py-2.5 text-[13px] font-medium text-status-danger"
                >
                  {openError}
                </div>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <InputField
                  label="Efectivo inicial (Bs)"
                  hint="Sin separador de miles (ej. 500.00)"
                  inputMode="decimal"
                  tabular
                  value={openInitialVes}
                  onChange={(e) => {
                    setOpenInitialVes(e.target.value);
                    setOpenFieldErrors((prev) => ({ ...prev, efectivo_inicial_ves: '' }));
                  }}
                  error={openFieldErrors.efectivo_inicial_ves || null}
                  required
                />
                <InputField
                  label="Efectivo inicial (USD)"
                  hint="Sin separador de miles (ej. 20.00)"
                  inputMode="decimal"
                  tabular
                  value={openInitialUsd}
                  onChange={(e) => {
                    setOpenInitialUsd(e.target.value);
                    setOpenFieldErrors((prev) => ({ ...prev, efectivo_inicial_usd: '' }));
                  }}
                  error={openFieldErrors.efectivo_inicial_usd || null}
                  required
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                size="lg"
                isLoading={opening}
                className="min-h-[48px] w-full"
              >
                Abrir caja ahora
              </Button>
            </form>
          ) : (
            <p className="text-[13px] text-status-danger">
              No tienes permiso para abrir sesiones de caja. Solicita apoyo a un supervisor.
            </p>
          )}
        </div>
      ) : (
        <>
          {/* Franja de contexto de la sesión activa */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-subtle bg-surface px-4 py-3 text-[13px]">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <StatusBadge variant="success" showDot>
                Sesión #{activeSession.id} abierta
              </StatusBadge>
              <span className="text-ink-secondary">
                Abierta por <strong className="text-ink-primary">{activeSession.abierto_por_nombre}</strong>
              </span>
              <span className="text-ink-secondary tabular-nums">{activeSession.abierto_en}</span>
            </div>
            {flow && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
                <span className="text-ink-secondary">
                  Completadas: <strong className="text-ink-primary">{flow.resumen_ventas.ventas_completadas}</strong>
                </span>
                <span className="text-ink-secondary">
                  Anuladas: <strong className="text-ink-primary">{flow.resumen_ventas.ventas_anuladas}</strong>
                </span>
              </div>
            )}
          </div>

          {/* KPIs separados estrictamente por moneda (ocultos en cierre ciego para cajero) */}
          {flow ? (
            isBlindClose ? (
              <div
                role="status"
                className="rounded-lg border border-status-info-border bg-status-info-bg px-4 py-3.5 text-[13px] text-status-info"
              >
                <p className="font-bold">Cierre ciego activo</p>
                <p className="mt-0.5">
                  Los saldos esperados y diferencias están ocultos para tu rol. Cuenta el efectivo físico en bolívares y dólares e ingresa ambos montos al cerrar la caja; el encargado revisará el resultado.
                </p>
              </div>
            ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <MetricCard
                  label="Efectivo esperado (Bs)"
                  accent
                  value={
                    flow.totales_ves.efectivo_esperado !== null
                      ? formatVES(flow.totales_ves.efectivo_esperado)
                      : '—'
                  }
                  caption={`Inicial ${formatVES(flow.totales_ves.efectivo_inicial)}`}
                />
                <MetricCard
                  label="Efectivo esperado (USD)"
                  accent
                  value={
                    flow.totales_usd.efectivo_esperado !== null
                      ? formatUSD(flow.totales_usd.efectivo_esperado)
                      : '—'
                  }
                  caption={`Inicial ${formatUSD(flow.totales_usd.efectivo_inicial)}`}
                />
                <MetricCard
                  label="Otros métodos (Bs)"
                  value={
                    flow.totales_ves.otros_metodos_neto !== null
                      ? formatVES(flow.totales_ves.otros_metodos_neto)
                      : '—'
                  }
                  caption="Pago Móvil, Débito, Crédito, Biopago"
                />
                <MetricCard
                  label="Otros métodos (USD)"
                  value={
                    flow.totales_usd.otros_metodos_neto !== null
                      ? formatUSD(flow.totales_usd.otros_metodos_neto)
                      : '—'
                  }
                  caption="Zelle y pagos electrónicos USD"
                />
              </div>

              {/* Resumen fiscal del turno (desplegable) */}
              <details className="rounded-lg border border-line-subtle bg-surface">
                <summary className="flex min-h-[44px] cursor-pointer items-center justify-between px-4 py-2.5 text-[13px] font-semibold text-ink-primary">
                  <span>Resumen facturado e impuestos del turno</span>
                  <span className="text-[12px] font-medium text-ink-secondary tabular-nums">
                    {flow.resumen_ventas.total_facturado_usd !== null
                      ? formatUSD(flow.resumen_ventas.total_facturado_usd)
                      : '—'}
                  </span>
                </summary>
                <div className="grid grid-cols-1 gap-3 border-t border-line-subtle bg-canvas p-4 text-[13px] tabular-nums sm:grid-cols-3">
                  <div>
                    <p className="text-[12px] font-semibold text-ink-secondary">Total facturado</p>
                    <p className="font-bold text-ink-primary">
                      {flow.resumen_ventas.total_facturado_usd !== null
                        ? formatUSD(flow.resumen_ventas.total_facturado_usd)
                        : '—'}
                    </p>
                    <p className="text-[12px] text-ink-secondary">
                      {flow.resumen_ventas.total_facturado_ves !== null
                        ? formatVES(flow.resumen_ventas.total_facturado_ves)
                        : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[12px] font-semibold text-ink-secondary">IVA del turno</p>
                    <p className="font-bold text-ink-primary">
                      {flow.resumen_ventas.total_iva_usd !== null
                        ? formatUSD(flow.resumen_ventas.total_iva_usd)
                        : '—'}
                    </p>
                    <p className="text-[12px] text-ink-secondary">
                      {flow.resumen_ventas.total_iva_ves !== null
                        ? formatVES(flow.resumen_ventas.total_iva_ves)
                        : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[12px] font-semibold text-ink-secondary">IGTF del turno</p>
                    <p className="font-bold text-ink-primary">
                      {flow.resumen_ventas.total_igtf_usd !== null
                        ? formatUSD(flow.resumen_ventas.total_igtf_usd)
                        : '—'}
                    </p>
                    <p className="text-[12px] text-ink-secondary">
                      {flow.resumen_ventas.total_igtf_ves !== null
                        ? formatVES(flow.resumen_ventas.total_igtf_ves)
                        : '—'}
                    </p>
                  </div>
                </div>
              </details>
            </>
            )
          ) : (
            <StateView
              kind="warning"
              title="Resumen de flujo restringido"
              description="Tu rol no tiene permiso para consultar los totales ni las ventas de esta sesión."
            />
          )}

          {/* Flujo por método y moneda + movimientos manuales */}
          {flow && (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <section className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
                <div className="border-b border-line-subtle bg-subtle px-4 py-3">
                  <h2 id="cash-flow-heading" className="text-[14px] font-bold text-ink-primary">
                    Flujo neto por método y moneda
                  </h2>
                </div>
                {flow.flujo_por_metodo.length === 0 ? (
                  <p className="p-4 text-[13px] text-ink-secondary">
                    Aún no hay ventas completadas en esta sesión.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-1 gap-3 p-3 sm:hidden">
                      {flow.flujo_por_metodo.map((row) => {
                        const fmt = row.moneda === 'USD' ? formatUSD : formatVES;
                        const label =
                          PAYMENT_METHODS_META[row.metodo_pago]?.label ?? row.metodo_pago;
                        return (
                          <DataCard
                            key={`${row.moneda}-${row.metodo_pago}`}
                            title={label}
                            subtitle={`Moneda ${row.moneda}`}
                            badge={<StatusBadge variant="neutral">{fmt(row.monto_neto)}</StatusBadge>}
                            fields={[
                              { label: 'Entradas', value: fmt(row.total_entradas) },
                              {
                                label: 'Vueltos',
                                value: decIsPositive(row.total_salidas, 2)
                                  ? `−${fmt(row.total_salidas)}`
                                  : fmt('0.00'),
                              },
                            ]}
                          />
                        );
                      })}
                    </div>

                    <div className="hidden overflow-x-auto sm:block">
                      <table
                        aria-labelledby="cash-flow-heading"
                        className="w-full border-collapse text-left text-[13px]"
                      >
                        <thead>
                          <tr className="border-b border-line-subtle text-[12px] font-semibold text-ink-secondary">
                            <th scope="col" className="px-3 py-2.5">Método</th>
                            <th scope="col" className="px-3 py-2.5 text-right">Entradas</th>
                            <th scope="col" className="px-3 py-2.5 text-right">Vueltos</th>
                            <th scope="col" className="px-3 py-2.5 text-right">Neto</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line-subtle tabular-nums">
                          {flow.flujo_por_metodo.map((row) => {
                            const fmt = row.moneda === 'USD' ? formatUSD : formatVES;
                            const label =
                              PAYMENT_METHODS_META[row.metodo_pago]?.label ?? row.metodo_pago;
                            return (
                              <tr key={`${row.moneda}-${row.metodo_pago}`}>
                                <td className="px-3 py-2.5 font-medium text-ink-primary">
                                  {label}{' '}
                                  <span className="text-[11px] text-ink-secondary">
                                    ({row.moneda})
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 text-right text-ink-secondary">
                                  {fmt(row.total_entradas)}
                                </td>
                                <td className="px-3 py-2.5 text-right text-status-danger">
                                  {decIsPositive(row.total_salidas, 2)
                                    ? `−${fmt(row.total_salidas)}`
                                    : fmt('0.00')}
                                </td>
                                <td className="px-3 py-2.5 text-right font-bold text-ink-primary">
                                  {fmt(row.monto_neto)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </section>

              <section className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
                <div className="border-b border-line-subtle bg-subtle px-4 py-3">
                  <h2 className="text-[14px] font-bold text-ink-primary">
                    Movimientos manuales de efectivo
                  </h2>
                </div>
                {flow.movimientos_efectivo.length === 0 ? (
                  <p className="p-4 text-[13px] text-ink-secondary">
                    Sin ingresos o egresos manuales en este turno.
                  </p>
                ) : (
                  <ul className="divide-y divide-line-subtle">
                    {flow.movimientos_efectivo.map((mov) => {
                      const isIn = mov.tipo_movimiento === 'ingreso_efectivo';
                      const fmt = mov.moneda === 'USD' ? formatUSD : formatVES;
                      return (
                        <li
                          key={mov.id}
                          className="flex items-start justify-between gap-3 px-4 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="break-words text-[13px] font-semibold text-ink-primary">
                              {mov.motivo}
                            </p>
                            <p className="text-[11px] text-ink-secondary tabular-nums">
                              {mov.usuario_nombre} - {mov.creado_en}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 text-[13px] font-bold tabular-nums ${
                              isIn ? 'text-status-success' : 'text-status-danger'
                            }`}
                          >
                            {isIn ? '+' : '−'}
                            {fmt(mov.monto)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
          )}

          {/* Ventas de la sesión activa (solo si tiene permiso para ver flujo) */}
          {canViewFlow && (
            <section className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
              <div className="border-b border-line-subtle bg-subtle px-4 py-3">
                <h2 id="cash-sales-heading" className="text-[14px] font-bold text-ink-primary">
                  Ventas de la sesión #{activeSession.id}
                </h2>
              </div>

              {sales.length > 0 && (
                <SearchFilterBar
                  searchValue={salesSearch}
                  onSearchChange={setSalesSearch}
                  searchPlaceholder="Filtrar por número de ticket o cliente..."
                />
              )}

              {sales.length === 0 ? (
                <p className="p-4 text-[13px] text-ink-secondary">
                  No se han emitido ventas en esta sesión todavía.
                </p>
              ) : filteredSales.length === 0 ? (
                <p className="p-4 text-[13px] text-ink-secondary">
                  No hay ventas que coincidan con el filtro ingresado.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 p-3 sm:hidden">
                    {filteredSales.map((s) => {
                      const statusMeta = getSaleStatusMeta(s.estado);
                      return (
                        <DataCard
                          key={s.id}
                          title={s.numero_venta}
                          subtitle={s.cliente_nombre || 'Consumidor final'}
                          badge={
                            <StatusBadge variant={statusMeta.variant}>
                              {statusMeta.label}
                            </StatusBadge>
                          }
                          fields={[
                            { label: 'Total USD', value: formatUSD(s.total_usd) },
                            { label: 'Total Bs', value: formatVES(s.total_ves) },
                          ]}
                          actions={
                            <>
                              <Button
                                variant="secondary"
                                size="sm"
                                className="min-h-[44px]"
                                isLoading={loadingReceiptId === s.id}
                                disabled={loadingReceiptId !== null && loadingReceiptId !== s.id}
                                aria-label={`Ver ticket ${s.numero_venta}`}
                                leftIcon={<ReceiptIcon size={16} />}
                                onClick={() => void handleViewReceipt(s.id)}
                              >
                                Ticket
                              </Button>
                              {canVoidSale && s.estado === 'completada' && (
                                <Button
                                  variant="danger"
                                  size="sm"
                                  className="min-h-[44px]"
                                  aria-label={`Anular venta ${s.numero_venta}`}
                                  leftIcon={<BanIcon size={16} />}
                                  onClick={() => {
                                    setVoidTarget(s);
                                    setVoidReason('');
                                    setVoidError(null);
                                    setVoidFieldErrors({});
                                  }}
                                >
                                  Anular
                                </Button>
                              )}
                            </>
                          }
                        />
                      );
                    })}
                  </div>

                  <div className="hidden overflow-x-auto sm:block">
                    <table
                      aria-labelledby="cash-sales-heading"
                      className="w-full min-w-[680px] border-collapse text-left text-[13px]"
                    >
                      <thead>
                        <tr className="border-b border-line-subtle text-[12px] font-semibold text-ink-secondary">
                          <th scope="col" className="px-4 py-2.5">Ticket</th>
                          <th scope="col" className="px-4 py-2.5">Cliente</th>
                          <th scope="col" className="px-4 py-2.5">Estado</th>
                          <th scope="col" className="px-4 py-2.5 text-right">Total USD</th>
                          <th scope="col" className="px-4 py-2.5 text-right">Total Bs</th>
                          <th scope="col" className="px-4 py-2.5 text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line-subtle tabular-nums">
                        {filteredSales.map((s) => {
                          const statusMeta = getSaleStatusMeta(s.estado);
                          return (
                            <tr key={s.id} className="hover:bg-subtle/50">
                              <td className="px-4 py-2.5 font-mono font-semibold text-ink-primary">
                                {s.numero_venta}
                              </td>
                              <td className="px-4 py-2.5 text-ink-secondary">
                                {s.cliente_nombre || 'Consumidor final'}
                              </td>
                              <td className="px-4 py-2.5">
                                <StatusBadge variant={statusMeta.variant}>
                                  {statusMeta.label}
                                </StatusBadge>
                              </td>
                              <td className="px-4 py-2.5 text-right font-semibold text-ink-primary">
                                {formatUSD(s.total_usd)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-semibold text-status-info">
                                {formatVES(s.total_ves)}
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="min-h-[40px]"
                                    isLoading={loadingReceiptId === s.id}
                                    disabled={loadingReceiptId !== null && loadingReceiptId !== s.id}
                                    aria-label={`Ver ticket ${s.numero_venta}`}
                                    leftIcon={<ReceiptIcon size={16} />}
                                    onClick={() => void handleViewReceipt(s.id)}
                                  >
                                    Ticket
                                  </Button>
                                  {canVoidSale && s.estado === 'completada' && (
                                    <>
                                      <Button
                                        variant="secondary"
                                        size="sm"
                                        className="min-h-[40px]"
                                        aria-label={`Devoluciones y notas de ${s.numero_venta}`}
                                        onClick={() => setAdjustTarget(s)}
                                      >
                                        NC / ND
                                      </Button>
                                      <Button
                                        variant="danger"
                                        size="sm"
                                        className="min-h-[40px]"
                                        aria-label={`Anular venta ${s.numero_venta}`}
                                        leftIcon={<BanIcon size={16} />}
                                        onClick={() => {
                                          setVoidTarget(s);
                                          setVoidReason('');
                                          setVoidError(null);
                                          setVoidFieldErrors({});
                                        }}
                                      >
                                        Anular
                                      </Button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {totalSessionSales > sales.length && (
                    <div className="border-t border-line-subtle bg-canvas px-4 py-2.5 text-[12px] font-medium text-ink-secondary tabular-nums">
                      Mostrando las {sales.length} ventas más recientes de {totalSessionSales} en esta sesión.
                    </div>
                  )}
                </>
              )}
            </section>
          )}
        </>
      )}

      {/* Historial breve de cierres (filtrado por terminal) */}
      {closedHistory.length > 0 && (
        <section className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
          <div className="border-b border-line-subtle bg-subtle px-4 py-3">
            <h2 id="cash-history-heading" className="text-[14px] font-bold text-ink-primary">
              Últimos cierres de caja ({terminalCode})
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-3 p-3 sm:hidden">
            {closedHistory.map((h) => {
              const diffVes = decSub(
                h.efectivo_contado_ves ?? '0.00',
                h.efectivo_esperado_ves ?? '0.00',
                2,
              );
              const diffUsd = decSub(
                h.efectivo_contado_usd ?? '0.00',
                h.efectivo_esperado_usd ?? '0.00',
                2,
              );
              const hasDiff = !decIsZero(diffVes, 2) || !decIsZero(diffUsd, 2);
              return (
                <DataCard
                  key={h.id}
                  title={`Sesión #${h.id}`}
                  subtitle={h.cerrado_en ?? ''}
                  badge={
                    <StatusBadge variant={hasDiff ? 'warning' : 'success'}>
                      {hasDiff ? 'Con diferencia' : 'Cuadrada'}
                    </StatusBadge>
                  }
                  fields={[
                    { label: 'Dif. Bs', value: formatDiffText(diffVes, 'VES') },
                    { label: 'Dif. USD', value: formatDiffText(diffUsd, 'USD') },
                  ]}
                />
              );
            })}
          </div>

          <div className="hidden overflow-x-auto sm:block">
            <table
              aria-labelledby="cash-history-heading"
              className="w-full min-w-[760px] border-collapse text-left text-[13px]"
            >
              <thead>
                <tr className="border-b border-line-subtle text-[12px] font-semibold text-ink-secondary">
                  <th scope="col" className="px-4 py-2.5">Sesión</th>
                  <th scope="col" className="px-4 py-2.5">Cierre</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Contado Bs</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Dif. Bs</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Contado USD</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Dif. USD</th>
                  <th scope="col" className="px-4 py-2.5">Notas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle tabular-nums">
                {closedHistory.map((h) => {
                  const diffVes = decSub(
                    h.efectivo_contado_ves ?? '0.00',
                    h.efectivo_esperado_ves ?? '0.00',
                    2,
                  );
                  const diffUsd = decSub(
                    h.efectivo_contado_usd ?? '0.00',
                    h.efectivo_esperado_usd ?? '0.00',
                    2,
                  );
                  return (
                    <tr key={h.id}>
                      <td className="px-4 py-2.5 font-mono font-semibold text-ink-primary">
                        #{h.id}
                      </td>
                      <td className="px-4 py-2.5 text-ink-secondary">
                        <p>{h.cerrado_en}</p>
                        {h.cerrado_por_nombre && (
                          <p className="text-[11px] text-ink-secondary">{h.cerrado_por_nombre}</p>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-ink-primary">
                        {formatVES(h.efectivo_contado_ves ?? '0.00')}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-semibold ${
                          decIsZero(diffVes, 2)
                            ? 'text-status-success'
                            : 'text-status-warning'
                        }`}
                      >
                        {formatDiffText(diffVes, 'VES')}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-ink-primary">
                        {formatUSD(h.efectivo_contado_usd ?? '0.00')}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-semibold ${
                          decIsZero(diffUsd, 2)
                            ? 'text-status-success'
                            : 'text-status-warning'
                        }`}
                      >
                        {formatDiffText(diffUsd, 'USD')}
                      </td>
                      <td className="max-w-[200px] truncate px-4 py-2.5 text-[12px] text-ink-secondary" title={h.notas_cierre ?? undefined}>
                        {h.notas_cierre || 'Sin observaciones'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
      </div>

      {/* Modal Movimiento Manual */}
      <FormModal
        isOpen={movOpen}
        title="Registrar movimiento de efectivo"
        subtitle="Para inyecciones de sencillo, sangrías o gastos menores."
        onClose={() => {
          setMovOpen(false);
          resetMovementModal();
        }}
        onSubmit={handleAddMovement}
        submitLabel="Guardar movimiento"
        isSubmitting={movSaving}
        errorMessage={movError}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SelectField
            label="Tipo"
            value={movType}
            onChange={(e) => {
              setMovType(e.target.value as 'ingreso_efectivo' | 'egreso_efectivo');
              setMovFieldErrors((prev) => ({ ...prev, monto: '' }));
            }}
            options={[
              { value: 'ingreso_efectivo', label: 'Ingreso de efectivo' },
              { value: 'egreso_efectivo', label: 'Egreso / sangría' },
            ]}
          />
          <SelectField
            label="Moneda"
            value={movCurrency}
            onChange={(e) => {
              setMovCurrency(e.target.value as 'VES' | 'USD');
              setMovFieldErrors((prev) => ({ ...prev, monto: '' }));
            }}
            options={[
              { value: 'VES', label: 'Bolívares (VES)' },
              { value: 'USD', label: 'Dólares (USD)' },
            ]}
          />
        </div>
        <InputField
          label="Monto"
          hint={
            movType === 'egreso_efectivo' && availableDrawerCash !== null
              ? `Disponible en caja: ${movCurrency === 'USD' ? formatUSD(availableDrawerCash) : formatVES(availableDrawerCash)}`
              : 'Sin separador de miles, máximo 2 decimales'
          }
          inputMode="decimal"
          tabular
          value={movAmount}
          onChange={(e) => {
            setMovAmount(e.target.value);
            setMovFieldErrors((prev) => ({ ...prev, monto: '' }));
          }}
          error={movFieldErrors.monto || null}
          placeholder="0.00"
          required
        />
        <InputField
          label="Motivo"
          maxLength={200}
          value={movReason}
          onChange={(e) => {
            setMovReason(e.target.value);
            setMovFieldErrors((prev) => ({ ...prev, motivo: '' }));
          }}
          error={movFieldErrors.motivo || null}
          placeholder="Ej. sencillo para apertura o pago de agua"
          required
        />
      </FormModal>

      {/* Modal Cierre de Caja (conteo físico vacío al abrir) */}
      <FormModal
        isOpen={closeOpen}
        title="Cerrar sesión de caja"
        subtitle="Cuenta el efectivo físico por moneda e ingresa los montos exactos."
        onClose={() => setCloseOpen(false)}
        onSubmit={handleRequestCloseConfirm}
        submitLabel="Continuar al cierre"
        isSubmitting={closing}
        errorMessage={closeError}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <InputField
            label="Efectivo contado (Bs)"
            hint={
              flow && !isBlindClose && flow.totales_ves.efectivo_esperado !== null
                ? `Esperado: ${formatVES(flow.totales_ves.efectivo_esperado)}`
                : 'Ingresa el conteo físico en bolívares'
            }
            inputMode="decimal"
            tabular
            value={countedVes}
            onChange={(e) => {
              setCountedVes(e.target.value);
              setCloseFieldErrors((prev) => ({ ...prev, efectivo_contado_ves: '' }));
            }}
            error={closeFieldErrors.efectivo_contado_ves || null}
            placeholder="0.00"
            required
            autoFocus
          />
          <InputField
            label="Efectivo contado (USD)"
            hint={
              flow && !isBlindClose && flow.totales_usd.efectivo_esperado !== null
                ? `Esperado: ${formatUSD(flow.totales_usd.efectivo_esperado)}`
                : 'Ingresa el conteo físico en dólares'
            }
            inputMode="decimal"
            tabular
            value={countedUsd}
            onChange={(e) => {
              setCountedUsd(e.target.value);
              setCloseFieldErrors((prev) => ({ ...prev, efectivo_contado_usd: '' }));
            }}
            error={closeFieldErrors.efectivo_contado_usd || null}
            placeholder="0.00"
            required
          />
        </div>

        {liveCloseDiff && (
          <div
            role="status"
            className={`grid grid-cols-2 gap-3 rounded-lg border p-3 text-[13px] tabular-nums ${
              liveCloseDiff.hasVariance
                ? 'border-status-warning-border bg-status-warning-bg text-status-warning'
                : 'border-status-success-border bg-status-success-bg text-status-success'
            }`}
          >
            <div>
              <p className="text-[11px] font-semibold">Diferencia Bs</p>
              <p className="text-[15px] font-bold">
                {formatDiffText(liveCloseDiff.diffVes, 'VES')}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold">Diferencia USD</p>
              <p className="text-[15px] font-bold">
                {formatDiffText(liveCloseDiff.diffUsd, 'USD')}
              </p>
            </div>
          </div>
        )}

        <InputField
          label={
            liveCloseDiff?.hasVariance
              ? 'Notas de cierre (obligatorias por diferencia)'
              : 'Notas de cierre'
          }
          hint={
            liveCloseDiff?.hasVariance
              ? 'Explica brevemente el motivo del sobrante o faltante'
              : 'Observaciones del arqueo (opcional si cuadra exacto)'
          }
          maxLength={500}
          value={closeNotes}
          onChange={(e) => {
            setCloseNotes(e.target.value);
            setCloseFieldErrors((prev) => ({ ...prev, notas_cierre: '' }));
          }}
          error={closeFieldErrors.notas_cierre || null}
          placeholder="Ej. billete deteriorado o redondeo de vuelto"
          required={Boolean(liveCloseDiff?.hasVariance)}
        />
      </FormModal>

      {/* Confirmación irreversible de cierre */}
      <ConfirmDialog
        isOpen={closeConfirmOpen}
        title="Confirmar cierre de caja"
        description={
          liveCloseDiff?.hasVariance
            ? `Se cerrará la sesión #${activeSession?.id ?? ''} con diferencia de ${formatDiffText(liveCloseDiff.diffVes, 'VES')} en bolívares y ${formatDiffText(liveCloseDiff.diffUsd, 'USD')} en dólares. Esta acción no se puede revertir.`
            : `Se cerrará la sesión #${activeSession?.id ?? ''} de forma definitiva. Esta acción no se puede revertir.`
        }
        confirmLabel="Cerrar definitivamente"
        variant={liveCloseDiff?.hasVariance ? 'danger' : 'primary'}
        isConfirming={closing}
        onCancel={() => setCloseConfirmOpen(false)}
        onConfirm={() => void executeCloseSession()}
      />

      {/* Resumen persistente post-cierre */}
      <DialogShell
        isOpen={closedSummary !== null}
        title={`Resumen de cierre #${closedSummary?.sesion.id ?? ''}`}
        subtitle={
          closedSummary?.sesion.tasa_bcv_cierre
            ? `Tasa BCV al cierre: ${formatRateBCV(closedSummary.sesion.tasa_bcv_cierre)}`
            : undefined
        }
        headerBadge={
          <StatusBadge
            variant={
              closedSummary?.cierre_ciego_activo
                ? 'info'
                : summaryHasVariance
                  ? 'warning'
                  : 'success'
            }
          >
            {closedSummary?.cierre_ciego_activo
              ? 'Registrado'
              : summaryHasVariance
                ? 'Con diferencia'
                : 'Cuadrada'}
          </StatusBadge>
        }
        onClose={() => setClosedSummary(null)}
        maxWidthClass="max-w-[520px]"
      >
        <div className="space-y-3 p-5 tabular-nums">
          {closedSummary?.cierre_ciego_activo ? (
            <div className="space-y-3">
              <div
                role="status"
                className="rounded-lg border border-status-info-border bg-status-info-bg p-3.5 text-[13px] text-status-info"
              >
                <p className="font-bold">Cierre ciego registrado</p>
                <p className="mt-0.5">
                  Tu conteo físico fue guardado. El supervisor o administrador revisará el saldo esperado y las posibles diferencias.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-line-subtle bg-canvas p-3.5 text-[13px]">
                  <p className="font-semibold text-ink-secondary">Bolívares contados (VES)</p>
                  <p className="mt-1 text-[16px] font-bold text-ink-primary">
                    {formatVES(closedSummary.sesion.efectivo_contado_ves ?? '0.00')}
                  </p>
                </div>
                <div className="rounded-lg border border-line-subtle bg-canvas p-3.5 text-[13px]">
                  <p className="font-semibold text-ink-secondary">Dólares contados (USD)</p>
                  <p className="mt-1 text-[16px] font-bold text-ink-primary">
                    {formatUSD(closedSummary.sesion.efectivo_contado_usd ?? '0.00')}
                  </p>
                </div>
              </div>
            </div>
          ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-line-subtle bg-canvas p-3.5 text-[13px]">
              <p className="font-semibold text-ink-secondary">Bolívares (VES)</p>
              <p className="mt-1 text-ink-secondary">
                Esperado: <strong className="text-ink-primary">{formatVES(closedSummary?.sesion.efectivo_esperado_ves ?? '0.00')}</strong>
              </p>
              <p className="text-ink-secondary">
                Contado: <strong className="text-ink-primary">{formatVES(closedSummary?.sesion.efectivo_contado_ves ?? '0.00')}</strong>
              </p>
              {summaryDiffVes !== null && (
                <p className={`mt-1 font-bold ${decIsZero(summaryDiffVes, 2) ? 'text-status-success' : 'text-status-warning'}`}>
                  Diferencia: {formatDiffText(summaryDiffVes, 'VES')}
                </p>
              )}
            </div>
            <div className="rounded-lg border border-line-subtle bg-canvas p-3.5 text-[13px]">
              <p className="font-semibold text-ink-secondary">Dólares (USD)</p>
              <p className="mt-1 text-ink-secondary">
                Esperado: <strong className="text-ink-primary">{formatUSD(closedSummary?.sesion.efectivo_esperado_usd ?? '0.00')}</strong>
              </p>
              <p className="text-ink-secondary">
                Contado: <strong className="text-ink-primary">{formatUSD(closedSummary?.sesion.efectivo_contado_usd ?? '0.00')}</strong>
              </p>
              {summaryDiffUsd !== null && (
                <p className={`mt-1 font-bold ${decIsZero(summaryDiffUsd, 2) ? 'text-status-success' : 'text-status-warning'}`}>
                  Diferencia: {formatDiffText(summaryDiffUsd, 'USD')}
                </p>
              )}
            </div>
          </div>
          )}

          {closedSummary?.sesion.notas_cierre && (
            <div className="rounded-md border border-line-subtle bg-surface p-3 text-[13px]">
              <p className="text-[11px] font-semibold text-ink-secondary">Notas de cierre</p>
              <p className="mt-0.5 text-ink-primary">{closedSummary.sesion.notas_cierre}</p>
            </div>
          )}
        </div>
        <div className="flex justify-end border-t border-line-subtle bg-canvas px-5 py-3.5">
          <Button
            variant="primary"
            size="md"
            className="min-h-[44px]"
            onClick={() => setClosedSummary(null)}
          >
            Entendido
          </Button>
        </div>
      </DialogShell>

      {/* Modal Anular Venta (destructivo con contexto completo) */}
      <FormModal
        isOpen={Boolean(voidTarget)}
        title={`Anular ${voidTarget?.numero_venta ?? ''}`}
        subtitle="Esta acción revierte el inventario en Kardex y excluye el cobro del arqueo."
        onClose={() => setVoidTarget(null)}
        onSubmit={handleConfirmVoid}
        submitLabel="Confirmar anulación"
        submitVariant="danger"
        isSubmitting={voiding}
        errorMessage={voidError}
      >
        {voidTarget && (
          <div className="rounded-lg border border-status-warning-border bg-status-warning-bg p-3 text-[13px] text-status-warning">
            <p className="font-semibold text-ink-primary">
              {voidTarget.cliente_nombre || 'Consumidor final'}
            </p>
            <p className="mt-0.5 font-bold tabular-nums text-ink-primary">
              {formatUSD(voidTarget.total_usd)} / {formatVES(voidTarget.total_ves)}
            </p>
            <p className="mt-1 text-[12px]">
              Recuerda devolver físicamente el dinero o reversar el pago electrónico al cliente.
            </p>
          </div>
        )}
        <InputField
          label="Motivo de anulación"
          maxLength={255}
          value={voidReason}
          onChange={(e) => {
            setVoidReason(e.target.value);
            setVoidFieldErrors((prev) => ({ ...prev, motivo_anulacion: '' }));
          }}
          error={voidFieldErrors.motivo_anulacion || null}
          placeholder="Ej. error en cantidad facturada"
          required
          autoFocus
        />
      </FormModal>

      <ReceiptPreviewModal sale={receiptSale} onClose={() => setReceiptSale(null)} />

      <SaleAdjustmentsModal
        sale={adjustTarget}
        terminalCode={terminalCode}
        onClose={() => setAdjustTarget(null)}
        onUpdated={() => void loadAll({ silent: true })}
      />
    </div>
  );
}
