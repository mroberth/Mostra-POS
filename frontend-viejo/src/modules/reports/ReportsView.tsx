import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiClientError } from '../../shared/api/client';
import {
  Button,
  DataCard,
  DownloadIcon,
  MetricCard,
  PrinterIcon,
  RefreshIcon,
  ScreenHeader,
  StateView,
  StatusBadge,
  useToast,
} from '../../shared/components';
import { decIsNegative } from '../../shared/utils/decimal';
import {
  formatDateTimeVE,
  formatDateVE,
  formatDecimalVE,
  formatPercentVE,
} from '../../shared/utils/localeVe';
import { formatRateBCV, formatUSD, formatVES } from '../../shared/utils/money';
import {
  reportsApi,
  type DetailedFlowReport,
  type DetailedFlowRow,
  type ProfitReport,
} from './reportsApi';

type ReportTab = 'flujo' | 'ganancias';

const PAGE_SIZE = 50;

function toLocalIso(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function todayLocalIso(): string {
  return toLocalIso(new Date());
}

function firstDayOfMonthIso(): string {
  const now = new Date();
  return toLocalIso(new Date(now.getFullYear(), now.getMonth(), 1));
}

function shiftDaysIso(daysOffset: number): string {
  const now = new Date();
  now.setDate(now.getDate() + daysOffset);
  return toLocalIso(now);
}

function prevMonthRange(): { from: string; to: string } {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const last = new Date(now.getFullYear(), now.getMonth(), 0);
  return { from: toLocalIso(first), to: toLocalIso(last) };
}

function formatQtyCompact(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d+\.000$/.test(trimmed)) {
    return formatDecimalVE(trimmed.slice(0, -4), 0);
  }
  return formatDecimalVE(trimmed, 3);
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

function renderSaleStatusBadge(estado: DetailedFlowRow['estado']) {
  if (estado === 'completada') {
    return <StatusBadge variant="success">Completada</StatusBadge>;
  }
  if (estado === 'reembolsada') {
    return <StatusBadge variant="warning">Reembolsada</StatusBadge>;
  }
  return <StatusBadge variant="danger">Anulada</StatusBadge>;
}

export function ReportsView() {
  const { showToast } = useToast();
  const isDesktop = useIsDesktopSm();

  const [tab, setTab] = useState<ReportTab>('flujo');
  const [desde, setDesde] = useState(firstDayOfMonthIso);
  const [hasta, setHasta] = useState(todayLocalIso);
  const [estado, setEstado] = useState('');
  const [filterError, setFilterError] = useState<string | null>(null);
  const [page, setPage] = useState(0);

  const [flowReport, setFlowReport] = useState<DetailedFlowReport | null>(null);
  const [profitReport, setProfitReport] = useState<ProfitReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const validateDates = useCallback((from: string, to: string): string | null => {
    if (!from || !to) {
      return 'Selecciona ambas fechas para consultar el reporte.';
    }
    if (from > to) {
      return 'La fecha "Desde" no puede ser mayor que la fecha "Hasta".';
    }
    const d1 = new Date(`${from}T00:00:00`);
    const d2 = new Date(`${to}T00:00:00`);
    const diffDays = Math.round((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays > 366) {
      return 'El rango máximo permitido es de 366 días.';
    }
    return null;
  }, []);

  const loadReport = useCallback(async () => {
    const validationErr = validateDates(desde, hasta);
    setFilterError(validationErr);
    if (validationErr) {
      setLoading(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    try {
      if (tab === 'flujo') {
        const res = await reportsApi.getDetailedFlow(
          { desde, hasta, estado: estado || undefined },
          controller.signal,
        );
        if (controller.signal.aborted || abortRef.current !== controller) return;
        setFlowReport(res.data);
      } else {
        const res = await reportsApi.getProfitReport({ desde, hasta }, controller.signal);
        if (controller.signal.aborted || abortRef.current !== controller) return;
        setProfitReport(res.data);
      }
      setPage(0);
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted || abortRef.current !== controller) {
        return;
      }
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'No fue posible generar el reporte solicitado.',
      );
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  }, [tab, desde, hasta, estado, validateDates]);

  useEffect(() => {
    void loadReport();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadReport]);

  const handleExportCsv = async () => {
    const validationErr = validateDates(desde, hasta);
    setFilterError(validationErr);
    if (validationErr) return;

    setExporting(true);
    try {
      if (tab === 'flujo') {
        await reportsApi.exportDetailedFlowCsv({
          desde,
          hasta,
          estado: estado || undefined,
        });
      } else {
        await reportsApi.exportProfitCsv({ desde, hasta });
      }
      showToast('Archivo CSV descargado', 'success');
    } catch (err) {
      showToast(
        err instanceof ApiClientError ? err.message : 'No fue posible exportar el archivo CSV.',
        'error',
      );
    } finally {
      setExporting(false);
    }
  };

  const applyPreset = (from: string, to: string) => {
    setDesde(from);
    setHasta(to);
  };

  useEffect(() => {
    return () => {
      delete document.documentElement.dataset.printMode;
      document.getElementById('pos-report-print-page')?.remove();
    };
  }, []);

  const handlePrintReport = () => {
    const styleId = 'pos-report-print-page';
    document.getElementById(styleId)?.remove();

    const styleEl = document.createElement('style');
    styleEl.id = styleId;
    styleEl.textContent = '@media print { @page { size: letter landscape; margin: 10mm; } }';
    document.head.appendChild(styleEl);
    document.documentElement.dataset.printMode = 'report';
    setPrinting(true);

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      delete document.documentElement.dataset.printMode;
      document.getElementById(styleId)?.remove();
      setPrinting(false);
      window.removeEventListener('afterprint', cleanup);
    };

    window.addEventListener('afterprint', cleanup, { once: true });

    // Esperar un frame para que React renderice todas las filas antes de abrir el diálogo PDF
    window.setTimeout(() => {
      window.print();
      window.setTimeout(cleanup, 300);
    }, 60);
  };

  const visibleFlowItems = useMemo(() => {
    const items = flowReport?.items ?? [];
    return printing ? items : items.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  }, [flowReport, page, printing]);

  const visibleProfitItems = useMemo(() => {
    const items = profitReport?.items ?? [];
    return printing ? items : items.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  }, [profitReport, page, printing]);

  const totalItems =
    tab === 'flujo' ? (flowReport?.items.length ?? 0) : (profitReport?.items.length ?? 0);
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));

  const profitIsNegative = (val: string) => decIsNegative(val, 2);

  return (
    <div className="flex flex-col gap-5">
      <div className="print:hidden" data-print-hide data-tour="reports-header">
        <ScreenHeader
          title="Reportes administrativos"
          subtitle="Ventas por factura y ganancias calculadas con el costo guardado en cada venta."
          subTabs={[
            { id: 'flujo', label: 'Flujo detallado' },
            { id: 'ganancias', label: 'Ganancias por producto' },
          ]}
          activeSubTab={tab}
          onSelectSubTab={(id) => setTab(id as ReportTab)}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="md"
                className="min-h-[44px]"
                leftIcon={<PrinterIcon size={16} />}
                onClick={handlePrintReport}
                disabled={loading || Boolean(error)}
              >
                Imprimir / PDF
              </Button>
              <Button
                variant="primary"
                size="md"
                className="min-h-[44px]"
                isLoading={exporting}
                leftIcon={<DownloadIcon size={16} />}
                onClick={() => void handleExportCsv()}
              >
                Exportar CSV
              </Button>
            </div>
          }
        />
      </div>

      {/* Barra de filtros por fecha */}
      <div
        data-print-hide
        className="flex flex-col gap-3 rounded-lg border border-line-subtle bg-surface p-3.5 print:hidden"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-[44px]"
            onClick={() => applyPreset(todayLocalIso(), todayLocalIso())}
          >
            Hoy
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-[44px]"
            onClick={() => applyPreset(shiftDaysIso(-1), shiftDaysIso(-1))}
          >
            Ayer
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-[44px]"
            onClick={() => applyPreset(shiftDaysIso(-6), todayLocalIso())}
          >
            7 días
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-[44px]"
            onClick={() => applyPreset(firstDayOfMonthIso(), todayLocalIso())}
          >
            Este mes
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-[44px]"
            onClick={() => {
              const range = prevMonthRange();
              applyPreset(range.from, range.to);
            }}
          >
            Mes anterior
          </Button>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="flex w-full flex-col gap-1 text-[12px] font-semibold text-ink-secondary sm:w-auto">
            <span>Desde</span>
            <input
              type="date"
              value={desde}
              max={hasta || undefined}
              onChange={(e) => setDesde(e.target.value)}
              className="min-h-[44px] rounded-md border border-line-strong bg-surface px-3 text-[13px] text-ink-primary tabular-nums"
            />
          </label>
          <label className="flex w-full flex-col gap-1 text-[12px] font-semibold text-ink-secondary sm:w-auto">
            <span>Hasta</span>
            <input
              type="date"
              value={hasta}
              min={desde || undefined}
              onChange={(e) => setHasta(e.target.value)}
              className="min-h-[44px] rounded-md border border-line-strong bg-surface px-3 text-[13px] text-ink-primary tabular-nums"
            />
          </label>
          {tab === 'flujo' && (
            <label className="flex w-full flex-col gap-1 text-[12px] font-semibold text-ink-secondary sm:w-auto">
              <span>Estado</span>
              <select
                value={estado}
                onChange={(e) => setEstado(e.target.value)}
                className="min-h-[44px] rounded-md border border-line-strong bg-surface px-3 text-[13px] text-ink-primary"
              >
                <option value="">Todas</option>
                <option value="completada">Completadas</option>
                <option value="reembolsada">Reembolsadas</option>
                <option value="anulada">Anuladas</option>
              </select>
            </label>
          )}
          <Button
            variant="secondary"
            size="md"
            className="min-h-[44px] w-full sm:w-auto"
            leftIcon={<RefreshIcon size={16} />}
            onClick={() => void loadReport()}
          >
            Actualizar
          </Button>
        </div>

        {filterError && (
          <p role="alert" className="text-[13px] font-medium text-status-danger">
            {filterError}
          </p>
        )}
      </div>

      {/* Área imprimible (Carta horizontal) */}
      <div data-print-report className="flex flex-col gap-5">
        <div className="hidden border-b border-line-subtle pb-2 print:block">
          <h1 className="text-[18px] font-bold text-ink-primary">
            {tab === 'flujo' ? 'Reporte de flujo detallado' : 'Reporte de ganancias por producto'}
          </h1>
          <p className="text-[12px] text-ink-secondary tabular-nums">
            Período: {formatDateVE(desde)} al {formatDateVE(hasta)}
          </p>
        </div>

        {loading ? (
          <StateView
            kind="loading"
            title="Generando reporte"
            description="Consultando ventas y costos del período seleccionado."
          />
        ) : error ? (
          <StateView
            kind="error"
            title="Error en el reporte"
            description={error}
            actionLabel="Reintentar"
            onAction={() => void loadReport()}
          />
        ) : tab === 'flujo' && flowReport ? (
          <>
            {(flowReport.resumen.incluye_sesion_abierta ||
              (flowReport.resumen.ventas_sin_stock ?? 0) > 0) && (
              <div className="flex flex-wrap gap-2 print:hidden">
                {flowReport.resumen.incluye_sesion_abierta && (
                  <StatusBadge variant="info">Incluye ventas de caja abierta</StatusBadge>
                )}
                {(flowReport.resumen.ventas_sin_stock ?? 0) > 0 && (
                  <StatusBadge variant="warning">
                    {flowReport.resumen.ventas_sin_stock} factura(s) con productos sin stock
                  </StatusBadge>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard
                label="Total facturado (USD)"
                accent
                value={formatUSD(flowReport.resumen.totales_usd.total_usd)}
                caption={`Comp: ${flowReport.resumen.ventas_completadas} · Reemb: ${flowReport.resumen.ventas_reembolsadas ?? 0} · Anul: ${flowReport.resumen.ventas_anuladas}`}
              />
              <MetricCard
                label="Total Bs. (tasa actual)"
                value={
                  flowReport.resumen.total_ves_a_tasa_actual
                    ? formatVES(flowReport.resumen.total_ves_a_tasa_actual)
                    : formatVES(flowReport.resumen.totales_ves.total_ves)
                }
                caption={
                  flowReport.resumen.tasa_bcv_actual
                    ? `Tasa hoy ${formatRateBCV(flowReport.resumen.tasa_bcv_actual)} · Nominal ${formatVES(flowReport.resumen.totales_ves.total_ves)}`
                    : 'Suma nominal de bolívares cobrados'
                }
              />
              <MetricCard
                label="Utilidad bruta (USD)"
                value={formatUSD(flowReport.resumen.totales_usd.utilidad_bruta_usd)}
                caption={`Costo histórico ${formatUSD(flowReport.resumen.totales_usd.costo_total_usd)}`}
              />
              <MetricCard
                label="Efectivo neto por ventas"
                value={formatUSD(flowReport.resumen.totales_usd.efectivo_usd_neto)}
                caption={`Bs: ${formatVES(flowReport.resumen.totales_ves.efectivo_ves_neto)} (sin retiros manuales)`}
              />
            </div>

            {/* Desglose de métodos de pago e impuestos */}
            <section className="rounded-lg border border-line-subtle bg-surface p-4">
              <h2 className="mb-3 text-[13px] font-semibold text-ink-primary">
                Desglose por método de pago e impuestos (ventas completadas)
              </h2>
              <div className="grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-4 lg:grid-cols-8 tabular-nums">
                <div>
                  <p className="text-[11px] text-ink-secondary">Zelle</p>
                  <p className="font-semibold text-ink-primary">
                    {formatUSD(flowReport.resumen.totales_usd.zelle_usd)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-ink-secondary">Pago Móvil</p>
                  <p className="font-semibold text-ink-primary">
                    {formatVES(flowReport.resumen.totales_ves.pago_movil_ves)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-ink-secondary">Débito</p>
                  <p className="font-semibold text-ink-primary">
                    {formatVES(flowReport.resumen.totales_ves.debito_ves)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-ink-secondary">Crédito</p>
                  <p className="font-semibold text-ink-primary">
                    {formatVES(flowReport.resumen.totales_ves.credito_ves)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-ink-secondary">Biopago</p>
                  <p className="font-semibold text-ink-primary">
                    {formatVES(flowReport.resumen.totales_ves.biopago_ves)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-ink-secondary">Descuentos</p>
                  <p className="font-semibold text-ink-primary">
                    {formatUSD(flowReport.resumen.totales_usd.descuento_usd ?? '0.00')}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-ink-secondary">IVA</p>
                  <p className="font-semibold text-ink-primary">
                    {formatUSD(flowReport.resumen.totales_usd.impuesto_iva_usd)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-ink-secondary">IGTF</p>
                  <p className="font-semibold text-ink-primary">
                    {formatUSD(flowReport.resumen.totales_usd.igtf_usd)}
                  </p>
                </div>
              </div>
            </section>

            <div className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle bg-subtle px-4 py-2.5 text-[12px] text-ink-secondary print:hidden">
                <span aria-live="polite" className="tabular-nums">
                  {flowReport.items.length} factura(s) encontrada(s)
                </span>
                {totalPages > 1 && (
                  <span className="tabular-nums">
                    Página {page + 1} de {totalPages}
                  </span>
                )}
              </div>

              {flowReport.items.length === 0 ? (
                <div className="p-6">
                  <StateView
                    kind="empty"
                    title="Sin facturas en el período"
                    description="Ajusta el rango de fechas para consultar movimientos."
                    actionLabel="Ver este mes"
                    onAction={() => applyPreset(firstDayOfMonthIso(), todayLocalIso())}
                  />
                </div>
              ) : isDesktop ? (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-[12px]">
                    <caption className="sr-only">
                      Flujo detallado de ventas del {formatDateVE(desde)} al {formatDateVE(hasta)}
                    </caption>
                    <thead>
                      <tr className="border-b border-line-subtle bg-subtle font-semibold text-ink-secondary">
                        <th scope="col" className="px-3 py-2.5">Ticket</th>
                        <th scope="col" className="px-3 py-2.5">Fecha</th>
                        <th scope="col" className="px-3 py-2.5">Cliente</th>
                        <th scope="col" className="px-3 py-2.5">Estado</th>
                        <th scope="col" className="px-3 py-2.5 text-right">Tasa BCV</th>
                        <th scope="col" className="px-3 py-2.5 text-right">Total USD</th>
                        <th scope="col" className="px-3 py-2.5 text-right">Total Bs.</th>
                        <th scope="col" className="px-3 py-2.5 text-right">Costo</th>
                        <th scope="col" className="px-3 py-2.5 text-right">Utilidad</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-subtle tabular-nums">
                      {visibleFlowItems.map((row) => {
                        const isCompleted = row.estado === 'completada';
                        const negProfit = isCompleted && profitIsNegative(row.utilidad_bruta_usd);
                        return (
                          <tr key={row.id} className="hover:bg-canvas">
                            <td className="px-3 py-2.5 font-mono font-semibold text-ink-primary whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <span>{row.numero_venta}</span>
                                {row.tiene_sin_stock && (
                                  <StatusBadge variant="warning">Sin stock</StatusBadge>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-ink-secondary whitespace-nowrap">
                              {formatDateTimeVE(row.creado_en)}
                            </td>
                            <td className="px-3 py-2.5 text-ink-primary">{row.cliente_nombre}</td>
                            <td className="px-3 py-2.5">{renderSaleStatusBadge(row.estado)}</td>
                            <td className="px-3 py-2.5 text-right text-ink-secondary whitespace-nowrap">
                              {formatRateBCV(row.tasa_bcv)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold text-ink-primary whitespace-nowrap">
                              {formatUSD(row.total_usd)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold text-status-info whitespace-nowrap">
                              {formatVES(row.total_ves)}
                            </td>
                            <td className="px-3 py-2.5 text-right text-ink-secondary whitespace-nowrap">
                              {isCompleted ? formatUSD(row.costo_total_usd) : '—'}
                            </td>
                            <td
                              className={`px-3 py-2.5 text-right font-bold whitespace-nowrap ${
                                !isCompleted
                                  ? 'text-ink-secondary'
                                  : negProfit
                                    ? 'text-status-danger'
                                    : 'text-status-success'
                              }`}
                            >
                              {isCompleted ? formatUSD(row.utilidad_bruta_usd) : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-line-strong bg-subtle font-bold text-ink-primary tabular-nums">
                        <td colSpan={5} className="px-3 py-2.5">
                          Totales ventas completadas ({flowReport.resumen.ventas_completadas})
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          {formatUSD(flowReport.resumen.totales_usd.total_usd)}
                        </td>
                        <td className="px-3 py-2.5 text-right text-status-info whitespace-nowrap">
                          {flowReport.resumen.total_ves_a_tasa_actual
                            ? formatVES(flowReport.resumen.total_ves_a_tasa_actual)
                            : formatVES(flowReport.resumen.totales_ves.total_ves)}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          {formatUSD(flowReport.resumen.totales_usd.costo_total_usd)}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right whitespace-nowrap ${
                            profitIsNegative(flowReport.resumen.totales_usd.utilidad_bruta_usd)
                              ? 'text-status-danger'
                              : 'text-status-success'
                          }`}
                        >
                          {formatUSD(flowReport.resumen.totales_usd.utilidad_bruta_usd)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 p-3">
                  {visibleFlowItems.map((row) => (
                    <DataCard
                      key={row.id}
                      title={row.numero_venta}
                      subtitle={`${row.cliente_nombre} · ${formatDateVE(row.creado_en)} · ${formatRateBCV(row.tasa_bcv)}`}
                      badge={renderSaleStatusBadge(row.estado)}
                      fields={[
                        { label: 'Total USD', value: formatUSD(row.total_usd) },
                        { label: 'Total Bs.', value: formatVES(row.total_ves), alignRight: true },
                      ]}
                    />
                  ))}
                </div>
              )}

              {totalPages > 1 && (
                <div className="flex items-center justify-end gap-2 border-t border-line-subtle px-4 py-3 print:hidden">
                  <Button
                    variant="secondary"
                    size="md"
                    className="min-h-[44px]"
                    disabled={page === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                  >
                    Anterior
                  </Button>
                  <Button
                    variant="secondary"
                    size="md"
                    className="min-h-[44px]"
                    disabled={page + 1 >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  >
                    Siguiente
                  </Button>
                </div>
              )}
            </div>
          </>
        ) : tab === 'ganancias' && profitReport ? (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard
                label="Ingreso neto (sin IVA)"
                value={formatUSD(profitReport.resumen.ingreso_neto_usd)}
              />
              <MetricCard
                label="Costo histórico total"
                value={formatUSD(profitReport.resumen.costo_total_usd)}
              />
              <MetricCard
                label="Utilidad bruta"
                accent
                value={formatUSD(profitReport.resumen.utilidad_bruta_usd)}
              />
              <MetricCard
                label="Margen bruto"
                value={formatPercentVE(profitReport.resumen.margen_porcentaje, 2)}
              />
            </div>

            <div className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle bg-subtle px-4 py-2.5 text-[12px] text-ink-secondary print:hidden">
                <span aria-live="polite" className="tabular-nums">
                  {profitReport.items.length} producto(s) vendido(s) (sin incluir IGTF)
                </span>
                {totalPages > 1 && (
                  <span className="tabular-nums">
                    Página {page + 1} de {totalPages}
                  </span>
                )}
              </div>

              {profitReport.items.length === 0 ? (
                <div className="p-6">
                  <StateView
                    kind="empty"
                    title="Sin ventas en el período"
                    description="No existen ventas completadas en el rango seleccionado."
                    actionLabel="Ver este mes"
                    onAction={() => applyPreset(firstDayOfMonthIso(), todayLocalIso())}
                  />
                </div>
              ) : isDesktop ? (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-[13px]">
                    <caption className="sr-only">
                      Ganancias por producto del {formatDateVE(desde)} al {formatDateVE(hasta)}
                    </caption>
                    <thead>
                      <tr className="border-b border-line-subtle bg-subtle text-[12px] font-semibold text-ink-secondary">
                        <th scope="col" className="px-4 py-3">SKU</th>
                        <th scope="col" className="px-4 py-3">Producto</th>
                        <th scope="col" className="px-4 py-3 text-right">Unidades</th>
                        <th scope="col" className="px-4 py-3 text-right">Ingreso neto</th>
                        <th scope="col" className="px-4 py-3 text-right">Costo total</th>
                        <th scope="col" className="px-4 py-3 text-right">Utilidad</th>
                        <th scope="col" className="px-4 py-3 text-right">Margen</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-subtle tabular-nums">
                      {visibleProfitItems.map((item) => {
                        const rowKey = `${item.producto_id}-${item.sku}-${item.nombre}`;
                        const negProfit = profitIsNegative(item.utilidad_bruta_usd);
                        return (
                          <tr key={rowKey} className="hover:bg-canvas">
                            <td className="px-4 py-2.5 font-mono text-[12px] font-semibold text-ink-primary whitespace-nowrap">
                              {item.sku}
                            </td>
                            <td className="px-4 py-2.5 font-medium text-ink-primary">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span>{item.nombre}</span>
                                {item.sin_costo && (
                                  <StatusBadge variant="warning">Sin costo</StatusBadge>
                                )}
                                {item.tiene_sin_stock && (
                                  <StatusBadge variant="warning">Sin stock</StatusBadge>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-right text-ink-secondary">
                              {formatQtyCompact(item.unidades_vendidas)}
                            </td>
                            <td className="px-4 py-2.5 text-right text-ink-primary whitespace-nowrap">
                              {formatUSD(item.ingreso_neto_usd)}
                            </td>
                            <td className="px-4 py-2.5 text-right text-ink-secondary whitespace-nowrap">
                              {formatUSD(item.costo_total_usd)}
                            </td>
                            <td
                              className={`px-4 py-2.5 text-right font-bold whitespace-nowrap ${
                                negProfit ? 'text-status-danger' : 'text-status-success'
                              }`}
                            >
                              {formatUSD(item.utilidad_bruta_usd)}
                            </td>
                            <td
                              className={`px-4 py-2.5 text-right font-semibold whitespace-nowrap ${
                                negProfit ? 'text-status-danger' : 'text-ink-primary'
                              }`}
                            >
                              {formatPercentVE(item.margen_porcentaje, 2)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-line-strong bg-subtle font-bold text-ink-primary tabular-nums">
                        <td colSpan={3} className="px-4 py-2.5">
                          Totales del período
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          {formatUSD(profitReport.resumen.ingreso_neto_usd)}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          {formatUSD(profitReport.resumen.costo_total_usd)}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right whitespace-nowrap ${
                            profitIsNegative(profitReport.resumen.utilidad_bruta_usd)
                              ? 'text-status-danger'
                              : 'text-status-success'
                          }`}
                        >
                          {formatUSD(profitReport.resumen.utilidad_bruta_usd)}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          {formatPercentVE(profitReport.resumen.margen_porcentaje, 2)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 p-3">
                  {visibleProfitItems.map((item) => {
                    const rowKey = `${item.producto_id}-${item.sku}-${item.nombre}`;
                    const negProfit = profitIsNegative(item.utilidad_bruta_usd);
                    return (
                      <DataCard
                        key={rowKey}
                        title={item.nombre}
                        subtitle={`${item.sku} · ${formatQtyCompact(item.unidades_vendidas)} und.${item.sin_costo ? ' · Sin costo' : ''}`}
                        badge={
                          <StatusBadge variant={negProfit ? 'danger' : item.sin_costo ? 'warning' : 'success'}>
                            {formatPercentVE(item.margen_porcentaje, 2)}
                          </StatusBadge>
                        }
                        fields={[
                          { label: 'Ingreso neto', value: formatUSD(item.ingreso_neto_usd) },
                          {
                            label: 'Utilidad',
                            value: formatUSD(item.utilidad_bruta_usd),
                            alignRight: true,
                          },
                        ]}
                      />
                    );
                  })}
                </div>
              )}

              {totalPages > 1 && (
                <div className="flex items-center justify-end gap-2 border-t border-line-subtle px-4 py-3 print:hidden">
                  <Button
                    variant="secondary"
                    size="md"
                    className="min-h-[44px]"
                    disabled={page === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                  >
                    Anterior
                  </Button>
                  <Button
                    variant="secondary"
                    size="md"
                    className="min-h-[44px]"
                    disabled={page + 1 >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  >
                    Siguiente
                  </Button>
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
