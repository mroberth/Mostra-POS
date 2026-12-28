import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ApiClientError } from '../../shared/api/client';
import {
  Button,
  ConfirmDialog,
  DataCard,
  InputField,
  MetricCard,
  RefreshIcon,
  ScreenHeader,
  StateView,
  StatusBadge,
  useToast,
} from '../../shared/components';
import { decCompare, decDiv, decIsPositive, decMul, decSub } from '../../shared/utils/decimal';
import {
  formatDateTimeVE,
  formatDateVE,
  formatDecimalVE,
  parseFlexibleDecimalInput,
} from '../../shared/utils/localeVe';
import { formatRateBCV } from '../../shared/utils/money';
import { settingsApi } from './settingsApi';
import type { ExchangeRateItem, SupportedCurrencyCode } from './types';

export interface ExchangeRatesViewProps {
  canUpdateRate: boolean;
  onRateChanged: (rate: ExchangeRateItem) => void;
}

const HISTORY_PAGE_SIZE = 20;
const HIGH_VARIANCE_THRESHOLD_PCT = '15.00';

function todayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function useIsDesktopSm(): boolean {
  const [matches, setMatches] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 640px)').matches : true,
  );

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 640px)');
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);
    setMatches(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return matches;
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof ApiClientError && err.code === 'REQUEST_ABORTED')
  );
}

function extractFieldErrors(err: unknown): Record<string, string> {
  if (!(err instanceof ApiClientError) || !err.details || typeof err.details !== 'object') {
    return {};
  }
  const map: Record<string, string> = {};
  for (const [k, v] of Object.entries(err.details)) {
    if (typeof v === 'string' && v.trim() !== '') {
      map[k] = v;
    }
  }
  return map;
}

function computeVariancePercent(previousRate: string, nextRate: string): string | null {
  if (!decIsPositive(previousRate, 4)) return null;
  const diff = decSub(nextRate, previousRate, 4);
  const ratio = decDiv(diff, previousRate, 6);
  return decMul(ratio, '100', 2);
}

function absDecimal(val: string): string {
  return val.startsWith('-') ? val.slice(1) : val;
}

export function ExchangeRatesView({
  canUpdateRate,
  onRateChanged,
}: ExchangeRatesViewProps) {
  const { showToast } = useToast();
  const isDesktop = useIsDesktopSm();

  const [selectedCurrency, setSelectedCurrency] = useState<SupportedCurrencyCode>('USD');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeRate, setActiveRate] = useState<ExchangeRateItem | null>(null);
  const [history, setHistory] = useState<ExchangeRateItem[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);

  const [manualRate, setManualRate] = useState('');
  const [effectiveDate, setEffectiveDate] = useState(todayIsoDate());
  const [rateError, setRateError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [savingManual, setSavingManual] = useState(false);
  const [syncingBcv, setSyncingBcv] = useState(false);

  const [pendingManualConfirm, setPendingManualConfirm] = useState<{
    normalizedRate: string;
    date: string;
    variancePct: string;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const loadData = useCallback(
    async (silent = false) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (!silent) {
        setLoading(true);
      }
      setError(null);
      try {
        const [activeRes, historyRes] = await Promise.all([
          settingsApi.getActiveRate(controller.signal, selectedCurrency),
          settingsApi.listRatesHistoryPaged(
            HISTORY_PAGE_SIZE,
            0,
            controller.signal,
            selectedCurrency,
          ),
        ]);
        if (controller.signal.aborted || abortRef.current !== controller) return;
        setActiveRate(activeRes.data);
        setHistory(historyRes.data.items);
        setHistoryTotal(historyRes.data.total);
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted || abortRef.current !== controller) {
          return;
        }
        if (!silent) {
          setError(
            err instanceof ApiClientError
              ? err.message
              : 'No fue posible consultar el historial de tasas BCV.',
          );
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          if (!silent) {
            setLoading(false);
          }
        }
      }
    },
    [selectedCurrency],
  );

  useEffect(() => {
    void loadData(false);
    return () => {
      abortRef.current?.abort();
    };
  }, [loadData]);

  const handleLoadMore = async () => {
    setLoadingMore(true);
    try {
      const res = await settingsApi.listRatesHistoryPaged(
        HISTORY_PAGE_SIZE,
        history.length,
        undefined,
        selectedCurrency,
      );
      setHistory((prev) => [...prev, ...res.data.items]);
      setHistoryTotal(res.data.total);
    } catch (err) {
      showToast(
        err instanceof ApiClientError
          ? err.message
          : 'No fue posible cargar más registros del historial.',
        'error',
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const validateRateInput = (value: string): { normalized: string | null; error: string | null } => {
    if (value.trim() === '') {
      return {
        normalized: null,
        error: `Ingresa la tasa oficial en bolívares por 1 ${selectedCurrency}.`,
      };
    }
    const normalized = parseFlexibleDecimalInput(value, 4);
    if (normalized === null) {
      return {
        normalized: null,
        error: 'Usa un número válido con hasta 4 decimales (ej. 52,1893 o 1.250,45).',
      };
    }
    if (!decIsPositive(normalized, 4)) {
      return { normalized: null, error: 'La tasa debe ser mayor a cero.' };
    }
    if (decCompare(normalized, '9999999999.9999', 4) > 0) {
      return { normalized: null, error: 'La tasa excede el máximo permitido.' };
    }
    return { normalized, error: null };
  };

  const executeManualSubmit = async (normalized: string, date: string) => {
    setSavingManual(true);
    setDateError(null);
    try {
      const response = await settingsApi.registerManualRate(normalized, date, selectedCurrency);
      const saved = response.data;
      setPendingManualConfirm(null);
      setManualRate('');
      setRateError(null);
      if (saved.activo) {
        setActiveRate(saved);
        if (saved.codigo_moneda === 'USD') {
          onRateChanged(saved);
        }
        showToast(`Tasa ${selectedCurrency} registrada y vigente`, 'success');
      } else if (saved.programada) {
        showToast(
          `Tasa programada para el ${formatDateVE(saved.fecha_vigencia)}. La tasa actual sigue vigente.`,
          'info',
        );
      } else {
        showToast('Tasa histórica registrada sin afectar la tasa vigente.', 'info');
      }
      await loadData(true);
    } catch (err) {
      const fields = extractFieldErrors(err);
      if (fields.tasa_ves) setRateError(fields.tasa_ves);
      if (fields.fecha_vigencia) setDateError(fields.fecha_vigencia);
      showToast(
        err instanceof ApiClientError
          ? err.message
          : 'No fue posible registrar la tasa de cambio.',
        'error',
      );
    } finally {
      setSavingManual(false);
    }
  };

  const handleManualSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { normalized, error: validationErr } = validateRateInput(manualRate);
    setRateError(validationErr);
    setDateError(null);
    if (validationErr || normalized === null) {
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
      setDateError('Selecciona una fecha válida.');
      return;
    }

    if (activeRate) {
      const variance = computeVariancePercent(activeRate.tasa_ves, normalized);
      if (variance !== null && decCompare(absDecimal(variance), HIGH_VARIANCE_THRESHOLD_PCT, 2) > 0) {
        setPendingManualConfirm({
          normalizedRate: normalized,
          date: effectiveDate,
          variancePct: variance,
        });
        return;
      }
    }

    await executeManualSubmit(normalized, effectiveDate);
  };

  const handleSyncBcv = async () => {
    setSyncingBcv(true);
    try {
      const response = await settingsApi.syncFromBcv(selectedCurrency);
      const saved = response.data;
      const sourceLabel =
        saved.fuente_api === 'dolarapi' ? 'DolarApi (oficial BCV)' : 'portal BCV';
      if (saved.sin_cambios) {
        showToast(
          `La tasa ${selectedCurrency} del ${formatDateVE(saved.fecha_vigencia)} (${formatRateBCV(saved.tasa_ves)}) ya estaba registrada. Sin cambios.`,
          'info',
        );
      } else if (saved.activo) {
        setActiveRate(saved);
        if (saved.codigo_moneda === 'USD') {
          onRateChanged(saved);
        }
        showToast(`Tasa ${selectedCurrency} sincronizada desde ${sourceLabel}`, 'success');
      } else if (saved.programada) {
        showToast(
          `Se publicó la tasa ${selectedCurrency} del ${formatDateVE(saved.fecha_vigencia)} (${formatRateBCV(saved.tasa_ves)}) desde ${sourceLabel}. Se mantiene la vigente hasta esa fecha.`,
          'info',
        );
      } else {
        showToast('Consulta completada.', 'success');
      }
      await loadData(true);
    } catch (err) {
      showToast(
        err instanceof ApiClientError
          ? err.message
          : `No hay acceso a las fuentes de tasa ${selectedCurrency}. Registra la tasa manualmente.`,
        'warning',
      );
    } finally {
      setSyncingBcv(false);
    }
  };

  const scheduledRate = useMemo(
    () => history.find((item) => item.programada) ?? null,
    [history],
  );

  const renderRateStatus = (item: ExchangeRateItem) => {
    if (item.programada) {
      return <StatusBadge variant="info">Programada</StatusBadge>;
    }
    if (item.activo) {
      return <StatusBadge variant="success">Vigente</StatusBadge>;
    }
    return <StatusBadge variant="neutral">Histórica</StatusBadge>;
  };

  return (
    <div className="flex flex-col gap-5">
      <div data-tour="rates-header">
        <ScreenHeader
          title="Tasas de cambio BCV"
          subtitle="Sincronización automática vía DolarApi con respaldo directo del BCV y carga manual offline. Las ventas anteriores conservan su tasa histórica."
          subTabs={[
            { id: 'USD', label: 'Dólar (USD)' },
            { id: 'EUR', label: 'Euro (EUR)' },
          ]}
          activeSubTab={selectedCurrency}
          onSelectSubTab={(id) => {
            setManualRate('');
            setRateError(null);
            setDateError(null);
            setSelectedCurrency(id === 'EUR' ? 'EUR' : 'USD');
          }}
        action={
          canUpdateRate ? (
            <Button
              variant="secondary"
              size="md"
              className="min-h-[44px]"
              onClick={() => void handleSyncBcv()}
              isLoading={syncingBcv}
              leftIcon={
                <RefreshIcon size={16} className={syncingBcv ? 'animate-spin' : ''} />
              }
            >
              {`Sincronizar ${selectedCurrency}`}
            </Button>
          ) : undefined
        }
      />
      </div>

      {loading && (
        <StateView
          kind="loading"
          title="Cargando tasas de cambio"
          skeletonLines={3}
        />
      )}

      {!loading && error && (
        <StateView
          kind="error"
          title="No se pudo cargar la tasa de cambio"
          description={error}
          actionLabel="Reintentar"
          onAction={() => void loadData(false)}
        />
      )}

      {!loading && !error && (
        <>
          {activeRate?.esta_vencida && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-status-warning-border bg-status-warning-bg px-4 py-3 text-[13px] text-status-warning"
            >
              <span>
                Esta tasa BCV lleva{' '}
                <strong className="tabular-nums">
                  {activeRate.horas_sin_actualizar ?? 24} horas
                </strong>{' '}
                sin actualizarse (umbral configurado: {activeRate.umbral_alerta_horas ?? 24} h). El BCV suele publicar diariamente a las 4:00 p. m.
              </span>
              <StatusBadge variant="warning">Revisar tasa</StatusBadge>
            </div>
          )}

          {scheduledRate && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line-subtle bg-status-info-bg px-4 py-3 text-[13px] text-status-info"
            >
              <span>
                Tasa programada para el{' '}
                <strong className="tabular-nums">
                  {formatDateVE(scheduledRate.fecha_vigencia)}
                </strong>
                :{' '}
                <strong className="tabular-nums">
                  {formatRateBCV(scheduledRate.tasa_ves)}
                </strong>
                . Viernes, sábado y domingo mantienen la tasa vigente actual.
              </span>
              <StatusBadge variant="info">Programada</StatusBadge>
            </div>
          )}

          <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <MetricCard
              label={`Tasa ${selectedCurrency} vigente`}
              accent
              value={activeRate ? formatRateBCV(activeRate.tasa_ves) : 'Sin definir'}
              caption={
                activeRate
                  ? `Equivalente por 1,00 ${selectedCurrency}`
                  : 'Registra una tasa para mostrar precios en bolívares'
              }
              badge={
                activeRate ? (
                  <StatusBadge variant="success">Vigente</StatusBadge>
                ) : (
                  <StatusBadge variant="warning">Pendiente</StatusBadge>
                )
              }
            />

            <MetricCard
              label="Origen del registro"
              value={
                activeRate
                  ? activeRate.origen === 'bcv_auto'
                    ? 'BCV automático'
                    : 'Registro manual'
                  : '—'
              }
              caption={
                activeRate?.creado_por_nombre
                  ? `Actualizada por ${activeRate.creado_por_nombre}`
                  : 'Sin registros todavía'
              }
            />

            <MetricCard
              label="Fecha de vigencia"
              value={activeRate ? formatDateVE(activeRate.fecha_vigencia) : '—'}
              caption={
                activeRate
                  ? `Registrada el ${formatDateTimeVE(activeRate.creado_en)}`
                  : '—'
              }
            />
          </section>

          {canUpdateRate && (
            <section className="rounded-lg border border-line-subtle bg-surface p-5">
              <div className="border-b border-line-subtle pb-3">
                <h2 className="text-[16px] font-bold text-ink-primary">
                  Registrar tasa manual
                </h2>
                <p className="mt-0.5 text-[13px] text-ink-secondary">
                  Cada registro crea una nueva entrada sin modificar ventas ni tasas anteriores. Las tasas con fecha futura quedan programadas hasta ese día.
                </p>
              </div>

              <form
                onSubmit={(e) => void handleManualSubmit(e)}
                className="mt-4 grid max-w-3xl grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-start"
                noValidate
              >
                <InputField
                  label="Tasa en bolívares (VES)"
                  placeholder="Ej. 52,1893"
                  inputMode="decimal"
                  maxLength={18}
                  tabular
                  value={manualRate}
                  onChange={(event) => {
                    const nextVal = event.target.value;
                    setManualRate(nextVal);
                    if (nextVal.trim() === '') {
                      setRateError(null);
                    } else {
                      setRateError(validateRateInput(nextVal).error);
                    }
                  }}
                  onBlur={() => {
                    if (manualRate.trim() !== '') {
                      setRateError(validateRateInput(manualRate).error);
                    }
                  }}
                  error={rateError}
                  hint="Acepta coma o punto decimal (ej. 1.250,45 o 52.1893)"
                />

                <InputField
                  label="Fecha de vigencia"
                  type="date"
                  tabular
                  value={effectiveDate}
                  onChange={(event) => {
                    const nextDate = event.target.value;
                    setEffectiveDate(nextDate);
                    if (nextDate && !/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
                      setDateError('Selecciona una fecha válida.');
                    } else {
                      setDateError(null);
                    }
                  }}
                  error={dateError}
                />

                <div className="sm:mt-6">
                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    isLoading={savingManual}
                    disabled={Boolean(rateError || dateError)}
                    className="min-h-[44px] w-full sm:w-auto"
                  >
                    Registrar tasa
                  </Button>
                </div>
              </form>
            </section>
          )}

          <section className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle bg-subtle px-5 py-3">
              <h2 className="text-[15px] font-semibold text-ink-primary">
                Historial de tasas
              </h2>
              {historyTotal > 0 && (
                <span className="text-[12px] text-ink-secondary tabular-nums">
                  Mostrando {history.length} de {historyTotal}
                </span>
              )}
            </div>

            {history.length === 0 ? (
              <div className="p-6">
                <StateView
                  kind="empty"
                  title="Aún no hay tasas de cambio registradas"
                  description="Registra la tasa oficial del día de forma manual o sincronízala desde el BCV para calcular equivalentes en bolívares."
                />
              </div>
            ) : (
              <>
                {isDesktop ? (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-[14px]">
                      <thead>
                        <tr className="border-b border-line-subtle bg-subtle text-[12px] font-semibold text-ink-secondary">
                          <th scope="col" className="px-4 py-3">Fecha vigencia</th>
                          <th scope="col" className="px-4 py-3 text-right">Tasa BCV (VES)</th>
                          <th scope="col" className="px-4 py-3">Origen</th>
                          <th scope="col" className="px-4 py-3">Registrada por</th>
                          <th scope="col" className="px-4 py-3">Estado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line-subtle">
                        {history.map((item) => (
                          <tr key={item.id} className="h-12 hover:bg-canvas">
                            <td className="px-4 py-2.5 font-medium text-ink-primary tabular-nums">
                              {formatDateVE(item.fecha_vigencia)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-semibold text-ink-primary tabular-nums">
                              {formatRateBCV(item.tasa_ves)}
                            </td>
                            <td className="px-4 py-2.5 text-ink-secondary">
                              {item.origen === 'bcv_auto' ? 'BCV automático' : 'Manual'}
                            </td>
                            <td className="px-4 py-2.5 text-ink-secondary">
                              {item.creado_por_nombre ?? 'Sistema'}
                            </td>
                            <td className="px-4 py-2.5">{renderRateStatus(item)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 p-3">
                    {history.map((item) => (
                      <DataCard
                        key={item.id}
                        title={formatRateBCV(item.tasa_ves)}
                        subtitle={formatDateVE(item.fecha_vigencia)}
                        badge={renderRateStatus(item)}
                        fields={[
                          {
                            label: 'Origen',
                            value: item.origen === 'bcv_auto' ? 'BCV automático' : 'Manual',
                          },
                          {
                            label: 'Por',
                            value: item.creado_por_nombre ?? 'Sistema',
                            alignRight: true,
                          },
                        ]}
                      />
                    ))}
                  </div>
                )}

                {history.length < historyTotal && (
                  <div className="flex justify-center border-t border-line-subtle px-4 py-3">
                    <Button
                      variant="secondary"
                      size="md"
                      className="min-h-[44px]"
                      isLoading={loadingMore}
                      onClick={() => void handleLoadMore()}
                    >
                      Cargar más registros
                    </Button>
                  </div>
                )}
              </>
            )}
          </section>
        </>
      )}

      <ConfirmDialog
        isOpen={pendingManualConfirm !== null}
        title="Confirmar variación alta de tasa"
        description={
          pendingManualConfirm && activeRate
            ? `La nueva tasa (${formatRateBCV(pendingManualConfirm.normalizedRate)}) varía ${pendingManualConfirm.variancePct.startsWith('-') ? '' : '+'}${formatDecimalVE(pendingManualConfirm.variancePct, 2)}% respecto a la tasa vigente (${formatRateBCV(activeRate.tasa_ves)}). Verifica que no haya un cero de más o un separador mal colocado antes de continuar.`
            : ''
        }
        confirmLabel="Sí, registrar tasa"
        variant="danger"
        isConfirming={savingManual}
        onCancel={() => setPendingManualConfirm(null)}
        onConfirm={() => {
          if (pendingManualConfirm) {
            void executeManualSubmit(
              pendingManualConfirm.normalizedRate,
              pendingManualConfirm.date,
            );
          }
        }}
      />
    </div>
  );
}
