import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  DataCard,
  DataTable,
  MetricCard,
  StatusBadge,
  type DataTableColumn,
} from '../../design-system';
import { reportsApi, type DetailedFlowReport } from '../../shared/api/reportsApi';
import { salesApi, type SaleSummaryItem } from '../../shared/api/salesApi';
import { useLiveSync } from '../../shared/hooks/useLiveSync';
import { Link } from '../../shared/router/Router';
import { decAdd, decDiv, decIsPositive, decMul, decToUsd } from '../../shared/utils/decimal';
import { formatDateTimeVE } from '../../shared/utils/localeVe';
import { formatUSD, formatVES } from '../../shared/utils/money';
import { useAuth } from '../auth/AuthContext';
import { GestionLayout } from './GestionLayout';

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface MethodBarRow {
  key: string;
  label: string;
  primaryText: string;
  usdEquiv: string;
  colorClass: string;
}

/**
 * Resumen en vivo (08-gestion-resumen-en-vivo.png).
 * Conectado a useLiveSync (cada 4 s): recarga KPIs, desglose por método, cajas abiertas y últimas ventas.
 */
export function ResumenEnVivoPage() {
  const { branding } = useAuth();
  const [flowReport, setFlowReport] = useState<DetailedFlowReport | null>(null);
  const [recentSales, setRecentSales] = useState<SaleSummaryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const lastHashRef = useRef<string | null>(null);

  const loadLiveData = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    setError(null);
    const today = todayIso();
    try {
      const [flowRes, salesRes] = await Promise.all([
        reportsApi.getDetailedFlow({ desde: today, hasta: today }),
        salesApi.listSales({ limite: 8 }),
      ]);
      setFlowReport(flowRes.data);
      setRecentSales(salesRes.data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo cargar el resumen en vivo.',
      );
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, []);

  const liveSync = useLiveSync({
    mode: 'gestion',
    onPulseChange: (next) => {
      if (lastHashRef.current !== null && lastHashRef.current !== next.hash_pulso) {
        void loadLiveData(false);
      }
      lastHashRef.current = next.hash_pulso;
    },
  });

  useEffect(() => {
    void loadLiveData(true);
  }, [loadLiveData]);

  const activeBcvRate = liveSync.pulse?.tasa_bcv?.tasa_ves ?? '1.0000';
  const summary = liveSync.pulse?.resumen_hoy;
  const openSessions = liveSync.pulse?.cajas_abiertas ?? [];

  const ventasUsd = flowReport?.resumen.totales_usd.total_usd ?? summary?.ventas_total_usd ?? '0.00';
  const ventasVes = flowReport?.resumen.totales_ves.total_ves ?? summary?.ventas_total_ves ?? '0.00';
  const ticketsCount = flowReport?.resumen.ventas_completadas ?? summary?.ventas_cantidad ?? 0;
  const igtfUsd = flowReport?.resumen.totales_usd.igtf_usd ?? '0.00';
  const igtfVes = flowReport?.resumen.totales_ves.igtf_ves ?? '0.00';
  const avgTicketUsd =
    ticketsCount > 0 ? decDiv(ventasUsd, String(ticketsCount), 2) : '0.00';

  const methodBars = useMemo<MethodBarRow[]>(() => {
    const u = flowReport?.resumen.totales_usd;
    const v = flowReport?.resumen.totales_ves;
    if (!u || !v) return [];

    const rows: MethodBarRow[] = [
      {
        key: 'efectivo_usd',
        label: 'Efectivo $',
        primaryText: formatUSD(u.efectivo_usd_neto),
        usdEquiv: u.efectivo_usd_neto,
        colorClass: 'bg-brand-primary',
      },
      {
        key: 'pago_movil',
        label: 'Pago Móvil',
        primaryText: `${formatVES(v.pago_movil_ves)} / ${formatUSD(decToUsd(v.pago_movil_ves, activeBcvRate, 2))}`,
        usdEquiv: decToUsd(v.pago_movil_ves, activeBcvRate, 2),
        colorClass: 'bg-brand-interactive',
      },
      {
        key: 'debito',
        label: 'Punto Débito',
        primaryText: `${formatVES(v.debito_ves)} / ${formatUSD(decToUsd(v.debito_ves, activeBcvRate, 2))}`,
        usdEquiv: decToUsd(v.debito_ves, activeBcvRate, 2),
        colorClass: 'bg-brand-interactive',
      },
      {
        key: 'efectivo_ves',
        label: 'Efectivo Bs.',
        primaryText: `${formatVES(v.efectivo_ves_neto)} / ${formatUSD(decToUsd(v.efectivo_ves_neto, activeBcvRate, 2))}`,
        usdEquiv: decToUsd(v.efectivo_ves_neto, activeBcvRate, 2),
        colorClass: 'bg-brand-primary',
      },
      {
        key: 'biopago',
        label: 'Biopago',
        primaryText: `${formatVES(v.biopago_ves)} / ${formatUSD(decToUsd(v.biopago_ves, activeBcvRate, 2))}`,
        usdEquiv: decToUsd(v.biopago_ves, activeBcvRate, 2),
        colorClass: 'bg-brand-accent',
      },
      {
        key: 'zelle',
        label: 'Zelle',
        primaryText: formatUSD(u.zelle_usd),
        usdEquiv: u.zelle_usd,
        colorClass: 'bg-brand-accent',
      },
    ];

    if (decIsPositive(v.credito_ves, 2)) {
      rows.push({
        key: 'credito',
        label: 'Punto Crédito',
        primaryText: `${formatVES(v.credito_ves)} / ${formatUSD(decToUsd(v.credito_ves, activeBcvRate, 2))}`,
        usdEquiv: decToUsd(v.credito_ves, activeBcvRate, 2),
        colorClass: 'bg-brand-interactive',
      });
    }

    return rows;
  }, [flowReport, activeBcvRate]);

  const maxMethodUsd = useMemo(() => {
    let max = '1.00';
    for (const r of methodBars) {
      if (Number(r.usdEquiv) > Number(max)) {
        max = r.usdEquiv;
      }
    }
    return max;
  }, [methodBars]);

  const totalByMethodsUsd = useMemo(() => {
    let total = '0.00';
    for (const r of methodBars) {
      if (decIsPositive(r.usdEquiv, 2)) {
        total = decAdd(total, r.usdEquiv, 2);
      }
    }
    return total;
  }, [methodBars]);

  const columns: DataTableColumn<SaleSummaryItem>[] = [
    {
      key: 'numero_venta',
      header: 'Ticket',
      render: (row) => (
        <span className="font-mono font-bold text-ink-primary tabular-nums">
          #{row.numero_venta}
        </span>
      ),
    },
    {
      key: 'fecha',
      header: 'Fecha / hora',
      render: (row) => (
        <span className="text-[13px] text-ink-secondary font-mono tabular-nums">
          {formatDateTimeVE(row.creado_en)}
        </span>
      ),
    },
    {
      key: 'caja',
      header: 'Caja',
      render: (row) => (
        <span className="text-[13px] text-ink-secondary font-mono">{row.terminal_codigo}</span>
      ),
    },
    {
      key: 'cliente',
      header: 'Cliente',
      render: (row) => (
        <span className="text-[13px] font-medium text-ink-primary">
          {row.cliente_nombre || 'Consumidor final'}
        </span>
      ),
    },
    {
      key: 'total',
      header: 'Total USD / Bs.',
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums">
          <strong className="text-ink-primary">{formatUSD(row.total_usd)}</strong>{' '}
          <span className="text-[12px] text-ink-muted">({formatVES(row.total_ves)})</span>
        </span>
      ),
    },
    {
      key: 'estado',
      header: 'Estado',
      align: 'right',
      render: (row) => (
        <StatusBadge
          variant={
            row.estado === 'completada'
              ? 'success'
              : row.estado === 'anulada'
                ? 'danger'
                : 'warning'
          }
        >
          {row.estado === 'completada'
            ? 'Emitida'
            : row.estado === 'anulada'
              ? 'Anulada'
              : 'Reembolsada'}
        </StatusBadge>
      ),
    },
  ];

  return (
    <GestionLayout title="Resumen en vivo" subtitle={`Operación del día · ${branding.nombre}`}>
      <div className="space-y-5">
        {/* 4 KPIs (Ley de Miller) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricCard
            title="Ventas del día"
            value={formatUSD(ventasUsd)}
            subtitle={formatVES(ventasVes)}
            badge={{ label: 'Hoy', variant: 'success' }}
          />
          <MetricCard
            title="Tickets emitidos"
            value={String(ticketsCount)}
            subtitle={`Ticket prom. ${formatUSD(avgTicketUsd)}`}
          />
          <MetricCard
            title="IGTF cobrado (3%)"
            value={formatUSD(igtfUsd)}
            subtitle={formatVES(igtfVes)}
          />
          <MetricCard
            title="Créditos y abonos"
            value={String(summary?.creditos_pendientes_cantidad ?? 0)}
            subtitle="Pendientes por cobrar"
            subtitleTone={(summary?.creditos_pendientes_cantidad ?? 0) > 0 ? 'warning' : 'muted'}
          />
        </div>

        {/* Desglose métodos de pago + Cajas abiertas */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.55fr_1fr] gap-4">
          <section className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-bold text-ink-primary">
                Ventas por método de pago (hoy)
              </h2>
              <span className="text-[12px] font-mono text-ink-muted tabular-nums">
                Total {formatUSD(totalByMethodsUsd)}
              </span>
            </div>

            {methodBars.length === 0 ? (
              <p className="text-[13px] text-ink-muted py-4">
                Aún no hay cobros registrados hoy.
              </p>
            ) : (
              <div className="space-y-3">
                {methodBars.map((row) => {
                  const pct = decIsPositive(row.usdEquiv, 2)
                    ? Math.max(
                        3,
                        Math.min(
                          100,
                          Math.round(Number(decMul(decDiv(row.usdEquiv, maxMethodUsd, 4), '100', 0))),
                        ),
                      )
                    : 0;
                  return (
                    <div
                      key={row.key}
                      className="grid grid-cols-[110px_1fr_auto] items-center gap-3 text-[13px]"
                    >
                      <span className="font-medium text-ink-secondary truncate">{row.label}</span>
                      <div className="h-2.5 rounded-full bg-subtle overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${row.colorClass}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="font-mono font-semibold text-ink-primary tabular-nums text-right whitespace-nowrap text-[12px]">
                        {row.primaryText}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-bold text-ink-primary">Cajas abiertas</h2>
              <span className="text-[12px] font-mono text-ink-muted tabular-nums">
                {openSessions.length} {openSessions.length === 1 ? 'activa' : 'activas'}
              </span>
            </div>

            {openSessions.length === 0 ? (
              <div className="rounded-[var(--radius-lg)] border border-dashed border-border-strong bg-canvas p-4 space-y-2">
                <p className="text-[13px] font-semibold text-ink-primary">
                  Ninguna caja abierta
                </p>
                <p className="text-[12px] text-ink-muted">
                  Abre un turno en Caja (POS) para comenzar a emitir ventas.
                </p>
              </div>
            ) : (
              <ul className="space-y-3">
                {openSessions.map((session) => (
                  <li
                    key={session.sesion_id}
                    className="rounded-[var(--radius-lg)] border border-border-subtle bg-canvas p-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-bold text-ink-primary truncate">
                          {session.terminal_nombre} · {session.cajero_nombre.split(' ')[0]}
                        </span>
                        <StatusBadge variant="success">En línea</StatusBadge>
                      </div>
                      <p className="text-[12px] font-mono text-ink-muted tabular-nums">
                        {session.ventas_turno}{' '}
                        {session.ventas_turno === 1 ? 'venta' : 'ventas'} en turno
                      </p>
                    </div>

                    <Link to="/gestion/cuadre">
                      <Button variant="secondary" size="sm">
                        Ver cuadre
                      </Button>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Últimas ventas en vivo */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[16px] font-bold text-ink-primary">Últimas ventas en vivo</h2>
            <Link
              to="/gestion/ventas"
              className="text-[13px] font-semibold text-brand-interactive hover:text-brand-interactive-hover transition-colors"
            >
              Ver historial completo
            </Link>
          </div>

          <DataTable
            columns={columns}
            rows={recentSales}
            rowKey={(r) => r.id}
            loading={loading}
            error={error}
            onRetry={() => void loadLiveData(true)}
            emptyTitle="Aún no hay ventas registradas"
            emptyDescription="Las ventas que se emitan en Caja aparecerán aquí en tiempo real."
            renderMobileCard={(row) => (
              <DataCard
                title={`#${row.numero_venta} · ${row.cliente_nombre || 'Consumidor final'}`}
                subtitle={`${row.terminal_codigo} · ${formatDateTimeVE(row.creado_en)}`}
                badge={{
                  label: row.estado === 'completada' ? 'Emitida' : 'Anulada',
                  variant: row.estado === 'completada' ? 'success' : 'danger',
                }}
                facts={[
                  { label: 'USD', value: formatUSD(row.total_usd), mono: true },
                  { label: 'Bs.', value: formatVES(row.total_ves), mono: true },
                ]}
              />
            )}
          />
        </section>
      </div>
    </GestionLayout>
  );
}
