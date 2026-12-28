import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  DataTable,
  InputField,
  MetricCard,
  StateView,
  useToast,
  type DataTableColumn,
} from '../../design-system';
import { fiscalApi } from '../../shared/api/fiscalApi';
import {
  reportsApi,
  type DetailedFlowReport,
  type ProfitReport,
  type ProfitReportRow,
} from '../../shared/api/reportsApi';
import { formatPercentVE, formatQtyDisplay } from '../../shared/utils/localeVe';
import { formatUSD, formatVES } from '../../shared/utils/money';
import { GestionLayout } from './GestionLayout';

function firstDayOfMonthIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function ReportesPage() {
  const { notify } = useToast();
  const [desde, setDesde] = useState(firstDayOfMonthIso);
  const [hasta, setHasta] = useState(todayIso);
  const [tab, setTab] = useState<'resumen' | 'ganancias' | 'libros'>('resumen');

  const [flow, setFlow] = useState<DetailedFlowReport | null>(null);
  const [profit, setProfit] = useState<ProfitReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [flowRes, profitRes] = await Promise.all([
        reportsApi.getDetailedFlow({ desde, hasta }),
        reportsApi.getProfitReport({ desde, hasta }),
      ]);
      setFlow(flowRes.data);
      setProfit(profitRes.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar los reportes.');
    } finally {
      setLoading(false);
    }
  }, [desde, hasta]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const profitColumns: DataTableColumn<ProfitReportRow>[] = [
    {
      key: 'producto',
      header: 'Producto',
      render: (r) => (
        <div>
          <p className="font-semibold text-ink-primary">{r.nombre}</p>
          <p className="text-[11px] font-mono text-ink-muted">{r.sku}</p>
        </div>
      ),
    },
    {
      key: 'unidades',
      header: 'Unidades',
      align: 'right',
      render: (r) => <span className="font-mono tabular-nums">{formatQtyDisplay(r.unidades_vendidas)}</span>,
    },
    {
      key: 'ingreso',
      header: 'Ingreso neto',
      align: 'right',
      render: (r) => <span className="font-mono tabular-nums">{formatUSD(r.ingreso_neto_usd)}</span>,
    },
    {
      key: 'costo',
      header: 'Costo USD',
      align: 'right',
      render: (r) => <span className="font-mono tabular-nums text-ink-secondary">{formatUSD(r.costo_total_usd)}</span>,
    },
    {
      key: 'utilidad',
      header: 'Ganancia',
      align: 'right',
      render: (r) => (
        <span className="font-mono font-bold text-status-success tabular-nums">
          {formatUSD(r.utilidad_bruta_usd)}
        </span>
      ),
    },
    {
      key: 'margen',
      header: 'Margen',
      align: 'right',
      render: (r) => <span className="font-mono tabular-nums">{formatPercentVE(r.margen_porcentaje)}</span>,
    },
  ];

  const handleExport = async (fn: () => Promise<void>, label: string) => {
    try {
      await fn();
      notify({ variant: 'success', title: `${label} descargado` });
    } catch (err) {
      notify({
        variant: 'error',
        title: `No se pudo exportar ${label}`,
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    }
  };

  return (
    <GestionLayout
      title="Reportes"
      subtitle="Flujo detallado, ganancias y libros fiscales SENIAT"
    >
      <div className="space-y-4">
        <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface p-4 flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <InputField label="Desde" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
            <InputField label="Hasta" type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
            <Button variant="secondary" onClick={() => void loadReports()}>
              Actualizar
            </Button>
          </div>

          <div className="flex items-center gap-1 rounded-[var(--radius-md)] border border-border-subtle bg-canvas p-1">
            {([
              { id: 'resumen', label: 'Flujo detallado' },
              { id: 'ganancias', label: 'Ganancias' },
              { id: 'libros', label: 'Libros fiscales' },
            ] as const).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={[
                  'px-3 py-1.5 rounded-[var(--radius-sm)] text-[13px] font-semibold cursor-pointer transition-colors',
                  tab === t.id
                    ? 'bg-brand-primary text-brand-primary-fg'
                    : 'text-ink-secondary hover:text-ink-primary',
                ].join(' ')}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <StateView status="loading" rows={4} />
        ) : error ? (
          <StateView status="error" description={error} onRetry={() => void loadReports()} />
        ) : tab === 'resumen' && flow ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <MetricCard
                title="Facturado USD"
                value={formatUSD(flow.resumen.totales_usd.total_usd)}
                subtitle={formatVES(flow.resumen.totales_ves.total_ves)}
              />
              <MetricCard
                title="Ganancia bruta"
                value={formatUSD(flow.resumen.totales_usd.utilidad_bruta_usd)}
                subtitle={`Costo ${formatUSD(flow.resumen.totales_usd.costo_total_usd)}`}
              />
              <MetricCard
                title="IVA recaudado"
                value={formatUSD(flow.resumen.totales_usd.impuesto_iva_usd)}
                subtitle={formatVES(flow.resumen.totales_ves.impuesto_iva_ves)}
              />
              <MetricCard
                title="IGTF (3% divisas)"
                value={formatUSD(flow.resumen.totales_usd.igtf_usd)}
                subtitle={formatVES(flow.resumen.totales_ves.igtf_ves)}
              />
            </div>

            <div className="flex justify-end">
              <Button
                variant="primary"
                onClick={() =>
                  void handleExport(
                    () => reportsApi.exportDetailedFlowCsv({ desde, hasta }),
                    'Flujo detallado CSV',
                  )
                }
              >
                Exportar Flujo CSV
              </Button>
            </div>
          </div>
        ) : tab === 'ganancias' && profit ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[13px] text-ink-secondary tabular-nums">
                Margen global:{' '}
                <strong className="font-mono text-ink-primary">
                  {formatPercentVE(profit.resumen.margen_porcentaje)}
                </strong>
              </p>
              <Button
                variant="primary"
                onClick={() =>
                  void handleExport(
                    () => reportsApi.exportProfitCsv({ desde, hasta }),
                    'Ganancias CSV',
                  )
                }
              >
                Exportar Ganancias CSV
              </Button>
            </div>
            <DataTable
              columns={profitColumns}
              rows={profit.items}
              rowKey={(r) => r.producto_id}
              emptyTitle="Sin ventas en este período"
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <section className="rounded-[var(--radius-xl)] border border-border-subtle bg-surface p-6 space-y-4">
              <h2 className="text-[17px] font-bold text-ink-primary">Libro de Ventas (SENIAT)</h2>
              <p className="text-[13px] text-ink-secondary">
                Exportación en Bolívares con snapshot histórico BCV y referencia opcional en USD.
              </p>
              <div className="flex flex-wrap gap-2.5">
                <Button
                  variant="primary"
                  onClick={() =>
                    void handleExport(
                      () => fiscalApi.downloadBookExport('ventas', 'csv', desde, hasta, true),
                      'Libro de Ventas CSV',
                    )
                  }
                >
                  Descargar CSV
                </Button>
                <Button
                  variant="secondary"
                  onClick={() =>
                    void handleExport(
                      () => fiscalApi.downloadBookExport('ventas', 'txt', desde, hasta, true),
                      'Libro de Ventas TXT',
                    )
                  }
                >
                  Descargar TXT
                </Button>
              </div>
            </section>

            <section className="rounded-[var(--radius-xl)] border border-border-subtle bg-surface p-6 space-y-4">
              <h2 className="text-[17px] font-bold text-ink-primary">Libro de Compras (SENIAT)</h2>
              <p className="text-[13px] text-ink-secondary">
                Registro fiscal de facturas de proveedores recibidas en el período seleccionado.
              </p>
              <div className="flex flex-wrap gap-2.5">
                <Button
                  variant="primary"
                  onClick={() =>
                    void handleExport(
                      () => fiscalApi.downloadBookExport('compras', 'csv', desde, hasta, true),
                      'Libro de Compras CSV',
                    )
                  }
                >
                  Descargar CSV
                </Button>
                <Button
                  variant="secondary"
                  onClick={() =>
                    void handleExport(
                      () => fiscalApi.downloadBookExport('compras', 'txt', desde, hasta, true),
                      'Libro de Compras TXT',
                    )
                  }
                >
                  Descargar TXT
                </Button>
              </div>
            </section>
          </div>
        )}
      </div>
    </GestionLayout>
  );
}
