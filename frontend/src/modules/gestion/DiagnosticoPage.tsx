import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  DataTable,
  DmrAttribution,
  LogOutIcon,
  MetricCard,
  StateView,
  StatusBadge,
  useToast,
  type DataTableColumn,
} from '../../design-system';
import {
  diagnosticsApi,
  type DiagnosticErrorSummary,
  type DiagnosticSelfTestResult,
  type DiagnosticsOverview,
} from '../../shared/api/diagnosticsApi';
import { useRouter } from '../../shared/router/Router';
import { formatDateTimeVE } from '../../shared/utils/localeVe';
import { useAuth } from '../auth/AuthContext';

/**
 * Consola aislada de Diagnóstico exclusiva del rol técnico 'soporte'.
 */
export function DiagnosticoPage() {
  const { logout } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [overview, setOverview] = useState<DiagnosticsOverview | null>(null);
  const [errors, setErrors] = useState<DiagnosticErrorSummary[]>([]);
  const [selfTest, setSelfTest] = useState<DiagnosticSelfTestResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ovRes, errRes] = await Promise.all([
        diagnosticsApi.getOverview(7),
        diagnosticsApi.listErrors('abierto'),
      ]);
      setOverview(ovRes.data);
      setErrors(errRes.data.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar la consola de diagnóstico.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSelfTest = async () => {
    setTesting(true);
    try {
      const res = await diagnosticsApi.runSelfTest();
      setSelfTest(res.data);
      notify({
        variant: res.data.estado_global === 'ok' ? 'success' : 'warning',
        title: `Auto-prueba: ${res.data.estado_global.toUpperCase()}`,
      });
    } catch {
      notify({ variant: 'error', title: 'No se pudo ejecutar la auto-prueba' });
    } finally {
      setTesting(false);
    }
  };

  const handleCopyReport = async (errorId?: number) => {
    try {
      const res = await diagnosticsApi.buildAiReport(errorId);
      await navigator.clipboard.writeText(res.data.markdown);
      notify({ variant: 'success', title: 'Reporte sanitizado copiado al portapapeles' });
    } catch {
      notify({ variant: 'error', title: 'No se pudo copiar el reporte' });
    }
  };

  const columns: DataTableColumn<DiagnosticErrorSummary>[] = [
    {
      key: 'modulo',
      header: 'Módulo / Origen',
      render: (r) => (
        <div>
          <p className="font-mono font-bold text-ink-primary">{r.modulo}</p>
          <p className="text-[11px] text-ink-muted">{r.origen}</p>
        </div>
      ),
    },
    {
      key: 'mensaje',
      header: 'Mensaje',
      render: (r) => (
        <span className="text-[13px] text-ink-primary line-clamp-2">{r.mensaje}</span>
      ),
    },
    {
      key: 'ocurrencias',
      header: 'Veces',
      align: 'right',
      render: (r) => <span className="font-mono font-bold tabular-nums">{r.ocurrencias}</span>,
    },
    {
      key: 'ultima',
      header: 'Última vez',
      render: (r) => (
        <span className="font-mono text-[12px] text-ink-secondary tabular-nums">
          {formatDateTimeVE(r.ultima_vez)}
        </span>
      ),
    },
    {
      key: 'accion',
      header: 'Acción',
      align: 'right',
      render: (r) => (
        <div className="inline-flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => void handleCopyReport(r.id)}>
            Copiar reporte
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              void diagnosticsApi.updateErrorStatus(r.id, 'resuelto').then(() => loadData());
            }}
          >
            Resolver
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="min-h-screen bg-canvas flex flex-col">
      <header className="h-16 bg-surface border-b border-border-subtle px-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <StatusBadge variant="brand">Soporte técnico</StatusBadge>
          <h1 className="text-[18px] font-bold text-ink-primary">Diagnóstico de Mostra</h1>
        </div>

        <div className="flex items-center gap-2.5">
          <Button variant="secondary" size="sm" loading={testing} onClick={() => void handleSelfTest()}>
            Auto-prueba
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void handleCopyReport()}>
            Copiar reporte general
          </Button>
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<LogOutIcon size={14} />}
            onClick={() => {
              logout();
              navigate('/login', { replace: true });
            }}
          >
            Salir
          </Button>
        </div>
      </header>

      <main className="flex-1 max-w-[1280px] w-full mx-auto p-6 space-y-5">
        {loading ? (
          <StateView status="loading" rows={4} />
        ) : error ? (
          <StateView status="error" description={error} onRetry={() => void loadData()} />
        ) : (
          <>
            {overview && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <MetricCard
                  title="Base de datos"
                  value={overview.base_datos.conectada ? 'Conectada' : 'Sin conexión'}
                  subtitle={
                    overview.base_datos.latencia_ms !== null
                      ? `Latencia ${overview.base_datos.latencia_ms} ms`
                      : undefined
                  }
                />
                <MetricCard
                  title="Errores abiertos"
                  value={String(overview.metricas.abiertos)}
                  subtitle={`${overview.metricas.total_ocurrencias} ocurrencias`}
                />
                <MetricCard
                  title="Migraciones pendientes"
                  value={String(overview.migraciones.pendientes_total)}
                  subtitle="Esquema MariaDB"
                />
                <MetricCard
                  title="Respaldo"
                  value={overview.respaldo.estado}
                  subtitle={overview.respaldo.ultimo_exitoso_en ?? 'Sin respaldo'}
                />
              </div>
            )}

            {selfTest && (
              <section className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface p-5 space-y-2.5">
                <h2 className="text-[15px] font-bold text-ink-primary">
                  Resultado auto-prueba ({selfTest.estado_global})
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[13px]">
                  {selfTest.checks.map((c) => (
                    <div
                      key={c.codigo}
                      className="rounded-[var(--radius-md)] border border-border-subtle bg-canvas px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <span className="font-medium text-ink-primary">{c.nombre}</span>
                      <StatusBadge
                        variant={
                          c.estado === 'ok'
                            ? 'success'
                            : c.estado === 'advertencia'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {c.estado}
                      </StatusBadge>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <DataTable
              columns={columns}
              rows={errors}
              rowKey={(r) => r.id}
              emptyTitle="Sin errores abiertos"
              emptyDescription="No hay incidencias pendientes registradas en el servidor."
            />
          </>
        )}
      </main>

      <footer className="py-4 px-6 text-center border-t border-border-subtle bg-surface">
        <DmrAttribution prefix="Mostra v2.0 · Consola aislada de soporte" />
      </footer>
    </div>
  );
}
