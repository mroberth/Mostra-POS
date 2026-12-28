import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiClientError } from '../../shared/api/client';
import {
  BrandAttribution,
  Button,
  CopyIcon,
  DataCard,
  DialogShell,
  InputField,
  MetricCard,
  RefreshIcon,
  ScreenHeader,
  SearchFilterBar,
  SelectField,
  ShieldCheckIcon,
  StateView,
  StatusBadge,
  useToast,
} from '../../shared/components';
import {
  diagnosticsApi,
  type DiagnosticErrorDetail,
  type DiagnosticErrorStatus,
  type DiagnosticErrorSummary,
  type DiagnosticJsonlResponse,
  type DiagnosticSelfTestResult,
  type DiagnosticsOverview,
} from './diagnosticsApi';

export interface SystemDiagnosticsViewProps {
  latencyMs: number | null;
}

type DiagnosticsTab = 'resumen' | 'errores' | 'logs' | 'selftest';

const SEVERITY_BADGE: Record<
  string,
  { label: string; variant: 'danger' | 'warning' | 'info' | 'neutral' }
> = {
  critico: { label: 'Crítico', variant: 'danger' },
  error: { label: 'Error', variant: 'danger' },
  advertencia: { label: 'Advertencia', variant: 'warning' },
  info: { label: 'Info', variant: 'info' },
};

const STATUS_BADGE: Record<
  DiagnosticErrorStatus,
  { label: string; variant: 'warning' | 'success' | 'neutral' }
> = {
  abierto: { label: 'Abierto', variant: 'warning' },
  resuelto: { label: 'Resuelto', variant: 'success' },
  ignorado: { label: 'Ignorado', variant: 'neutral' },
};

const CHECK_BADGE: Record<
  string,
  { label: string; variant: 'success' | 'warning' | 'danger' }
> = {
  ok: { label: 'OK', variant: 'success' },
  advertencia: { label: 'Revisar', variant: 'warning' },
  fallo: { label: 'Fallo', variant: 'danger' },
};

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SystemDiagnosticsView({ latencyMs }: SystemDiagnosticsViewProps) {
  const { showToast } = useToast();
  const [tab, setTab] = useState<DiagnosticsTab>('resumen');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [overview, setOverview] = useState<DiagnosticsOverview | null>(null);
  const [errors, setErrors] = useState<DiagnosticErrorSummary[]>([]);
  const [totalErrors, setTotalErrors] = useState(0);
  const [filterStatus, setFilterStatus] = useState('abierto');
  const [filterOrigin, setFilterOrigin] = useState('');
  const [filterSeverity, setFilterSeverity] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingErrors, setLoadingErrors] = useState(false);

  const [detailError, setDetailError] = useState<DiagnosticErrorDetail | null>(null);
  const [resolutionNote, setResolutionNote] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);

  const [jsonlData, setJsonlData] = useState<DiagnosticJsonlResponse | null>(null);
  const [selectedLogDate, setSelectedLogDate] = useState('');
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logViewMode, setLogViewMode] = useState<'estructurado' | 'json'>('estructurado');

  const [selfTest, setSelfTest] = useState<DiagnosticSelfTestResult | null>(null);
  const [runningSelfTest, setRunningSelfTest] = useState(false);
  const [copyingReport, setCopyingReport] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await diagnosticsApi.getOverview(7);
      setOverview(res.data);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'No fue posible cargar el resumen de diagnóstico.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const loadErrors = useCallback(async () => {
    setLoadingErrors(true);
    try {
      const res = await diagnosticsApi.listErrors({
        estado: filterStatus || undefined,
        origen: filterOrigin || undefined,
        severidad: filterSeverity || undefined,
        q: searchQuery.trim() || undefined,
        limite: 40,
      });
      setErrors(res.data.items);
      setTotalErrors(res.data.total);
    } catch (err) {
      showToast(
        err instanceof ApiClientError ? err.message : 'No se pudieron consultar los errores.',
        'error',
      );
    } finally {
      setLoadingErrors(false);
    }
  }, [filterOrigin, filterSeverity, filterStatus, searchQuery, showToast]);

  const loadJsonlLogs = useCallback(
    async (dateOverride?: string) => {
      setLoadingLogs(true);
      try {
        const res = await diagnosticsApi.listJsonlLogs(dateOverride || selectedLogDate || undefined, 120);
        setJsonlData(res.data);
        if (!selectedLogDate && res.data.fecha_activa) {
          setSelectedLogDate(res.data.fecha_activa);
        }
      } catch (err) {
        showToast(
          err instanceof ApiClientError ? err.message : 'No se pudieron leer los logs JSONL.',
          'error',
        );
      } finally {
        setLoadingLogs(false);
      }
    },
    [selectedLogDate, showToast],
  );

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (tab === 'errores') {
      void loadErrors();
    } else if (tab === 'logs') {
      void loadJsonlLogs();
    }
  }, [tab, loadErrors, loadJsonlLogs]);

  const handleRunSelfTest = useCallback(async () => {
    setRunningSelfTest(true);
    try {
      const res = await diagnosticsApi.runSelfTest();
      setSelfTest(res.data);
      setTab('selftest');
      showToast('Auto-prueba de salud completada.', 'success');
    } catch (err) {
      showToast(
        err instanceof ApiClientError ? err.message : 'No se pudo ejecutar la auto-prueba.',
        'error',
      );
    } finally {
      setRunningSelfTest(false);
    }
  }, [showToast]);

  const handleOpenDetail = useCallback(
    async (id: number) => {
      try {
        const res = await diagnosticsApi.getErrorDetail(id);
        setDetailError(res.data);
        setResolutionNote(res.data.nota_resolucion ?? '');
      } catch (err) {
        showToast(
          err instanceof ApiClientError ? err.message : 'No se pudo abrir el detalle técnico.',
          'error',
        );
      }
    },
    [showToast],
  );

  const handleUpdateStatus = useCallback(
    async (nextStatus: DiagnosticErrorStatus) => {
      if (!detailError) return;
      setSavingStatus(true);
      try {
        const res = await diagnosticsApi.updateErrorStatus(
          detailError.id,
          nextStatus,
          resolutionNote.trim() || undefined,
        );
        setDetailError(res.data);
        void loadErrors();
        void loadOverview();
        showToast(`Error marcado como ${nextStatus}.`, 'success');
      } catch (err) {
        showToast(
          err instanceof ApiClientError ? err.message : 'No se pudo actualizar el estado.',
          'error',
        );
      } finally {
        setSavingStatus(false);
      }
    },
    [detailError, loadErrors, loadOverview, resolutionNote, showToast],
  );

  const handleCopyAiReport = useCallback(
    async (errorId?: number) => {
      setCopyingReport(true);
      try {
        const res = await diagnosticsApi.buildAiReport(errorId);
        if (navigator.clipboard) {
          await navigator.clipboard.writeText(res.data.markdown);
          showToast(
            errorId ? 'Reporte del error copiado.' : 'Reporte del sistema copiado.',
            'success',
          );
        } else {
          showToast('Portapapeles no disponible en este navegador.', 'error');
        }
      } catch (err) {
        showToast(
          err instanceof ApiClientError ? err.message : 'No se pudo generar el reporte Markdown.',
          'error',
        );
      } finally {
        setCopyingReport(false);
      }
    },
    [showToast],
  );

  const maxHourlyCount = useMemo(() => {
    const list = overview?.metricas.errores_por_hora ?? [];
    return Math.max(1, ...list.map((p) => p.cantidad));
  }, [overview]);

  const maxDailyCount = useMemo(() => {
    const list = overview?.metricas.errores_por_dia ?? [];
    return Math.max(1, ...list.map((p) => p.cantidad));
  }, [overview]);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 pb-6">
      <ScreenHeader
        title="Diagnóstico del sistema"
        subtitle="Consola técnica aislada (rol soporte). Sin acceso a ventas, costos ni datos privados del comercio."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleCopyAiReport()}
              disabled={copyingReport}
            >
              <CopyIcon size={16} />
              <span>Copiar reporte</span>
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void handleRunSelfTest()}
              disabled={runningSelfTest}
            >
              <ShieldCheckIcon size={16} />
              <span>{runningSelfTest ? 'Probando...' : 'Ejecutar auto-prueba'}</span>
            </Button>
          </div>
        }
        subTabs={[
          { id: 'resumen', label: 'Resumen' },
          { id: 'errores', label: `Errores (${overview?.metricas.abiertos ?? totalErrors})` },
          { id: 'logs', label: 'Logs JSONL' },
          { id: 'selftest', label: 'Auto-prueba' },
        ]}
        activeSubTab={tab}
        onSelectSubTab={(id) => setTab(id as DiagnosticsTab)}
      />

      {loading && !overview ? (
        <StateView kind="loading" title="Consultando estado técnico" description="Reuniendo métricas de estabilidad, disco y periféricos." />
      ) : error && !overview ? (
        <StateView
          kind="error"
          title="No se pudo cargar el diagnóstico"
          description={error}
          actionLabel="Reintentar"
          onAction={() => void loadOverview()}
        />
      ) : (
        <>
          {tab === 'resumen' && overview && (
            <div className="flex flex-col gap-4">
              {overview.metricas.fuente_respaldo_jsonl && (
                <div className="rounded-lg border border-status-warning-border bg-status-warning-bg px-4 py-3 text-[13px] text-status-warning">
                  MariaDB no respondió; las métricas mostradas provienen del respaldo local JSONL en disco.
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <MetricCard
                  label="Errores abiertos"
                  value={String(overview.metricas.abiertos)}
                  caption={`${overview.metricas.total_ocurrencias} ocurrencias totales`}
                  accent={overview.metricas.abiertos > 0}
                />
                <MetricCard
                  label="Proporción 5xx vs 4xx"
                  value={`${overview.metricas.porcentaje_5xx}%`}
                  caption={`${overview.metricas.total_5xx} servidor / ${overview.metricas.total_4xx} cliente`}
                />
                <MetricCard
                  label="Latencia LAN / BD"
                  value={latencyMs !== null ? `${latencyMs} ms` : '—'}
                  caption={
                    overview.base_datos.conectada
                      ? `MariaDB ${overview.base_datos.latencia_ms ?? 0} ms`
                      : 'MariaDB sin conexión'
                  }
                />
                <MetricCard
                  label="Disco libre"
                  value={
                    overview.entorno.disco.libre_gb !== null
                      ? `${overview.entorno.disco.libre_gb} GB`
                      : '—'
                  }
                  caption={
                    overview.entorno.disco.total_gb !== null
                      ? `de ${overview.entorno.disco.total_gb} GB (${overview.entorno.disco.uso_porcentaje}% uso)`
                      : 'Espacio no disponible'
                  }
                />
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <section className="rounded-lg border border-line-subtle bg-surface p-4">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h2 className="text-[14px] font-bold text-ink-primary">Ocurrencias últimas 24 horas</h2>
                    <button
                      type="button"
                      onClick={() => void loadOverview()}
                      className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-md border border-line-subtle bg-canvas px-2.5 text-[12px] font-medium text-ink-secondary hover:bg-subtle"
                    >
                      <RefreshIcon size={16} />
                      Actualizar
                    </button>
                  </div>
                  {overview.metricas.errores_por_hora.length === 0 ? (
                    <p className="py-6 text-center text-[13px] text-ink-muted">
                      Sin incidentes registrados en las últimas 24 horas.
                    </p>
                  ) : (
                    <div className="flex h-36 items-end gap-1.5 overflow-x-auto pb-1">
                      {overview.metricas.errores_por_hora.map((point) => {
                        const heightPct = Math.max(8, Math.round((point.cantidad / maxHourlyCount) * 100));
                        return (
                          <div key={point.etiqueta} className="flex min-w-[28px] flex-1 flex-col items-center gap-1">
                            <span className="font-mono text-[10px] text-ink-secondary tabular-nums">
                              {point.cantidad}
                            </span>
                            <div
                              className="w-full rounded-t-xs bg-brand-interactive"
                              style={{ height: `${heightPct}%` }}
                              title={`${point.etiqueta}: ${point.cantidad}`}
                            />
                            <span className="font-mono text-[10px] text-ink-muted tabular-nums">
                              {point.etiqueta.slice(11, 13)}h
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="rounded-lg border border-line-subtle bg-surface p-4">
                  <h2 className="mb-3 text-[14px] font-bold text-ink-primary">Errores últimos 7 días</h2>
                  {overview.metricas.errores_por_dia.length === 0 ? (
                    <p className="py-6 text-center text-[13px] text-ink-muted">
                      Sin errores registrados en el período seleccionado.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {overview.metricas.errores_por_dia.map((point) => {
                        const widthPct = Math.max(4, Math.round((point.cantidad / maxDailyCount) * 100));
                        return (
                          <div key={point.etiqueta} className="grid grid-cols-[90px_1fr_44px] items-center gap-2 text-[12px]">
                            <span className="font-mono text-ink-secondary tabular-nums">{point.etiqueta}</span>
                            <div className="h-2.5 w-full overflow-hidden rounded-full bg-subtle">
                              <div
                                className="h-full rounded-full bg-brand-primary"
                                style={{ width: `${widthPct}%` }}
                              />
                            </div>
                            <span className="text-right font-mono font-semibold text-ink-primary tabular-nums">
                              {point.cantidad}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <section className="rounded-lg border border-line-subtle bg-surface p-4">
                  <h2 className="mb-3 text-[14px] font-bold text-ink-primary">Top 5 módulos con errores abiertos</h2>
                  {overview.metricas.top_modulos.length === 0 ? (
                    <p className="text-[13px] text-ink-muted">No hay módulos con incidentes abiertos.</p>
                  ) : (
                    <ul className="flex flex-col divide-y divide-line-subtle">
                      {overview.metricas.top_modulos.map((mod) => (
                        <li key={mod.modulo} className="flex items-center justify-between py-2 text-[13px]">
                          <span className="font-mono font-medium text-ink-primary">{mod.modulo}</span>
                          <span className="font-mono text-ink-secondary tabular-nums">
                            {mod.ocurrencias} ({mod.grupos} grupos)
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="rounded-lg border border-line-subtle bg-surface p-4">
                  <h2 className="mb-3 text-[14px] font-bold text-ink-primary">Top 5 endpoints afectados</h2>
                  {overview.metricas.top_rutas.length === 0 ? (
                    <p className="text-[13px] text-ink-muted">Sin endpoints con errores abiertos.</p>
                  ) : (
                    <ul className="flex flex-col divide-y divide-line-subtle">
                      {overview.metricas.top_rutas.map((rt) => (
                        <li key={rt.ruta} className="flex items-center justify-between gap-2 py-2 text-[13px]">
                          <span className="truncate font-mono text-ink-primary">{rt.ruta}</span>
                          <div className="flex shrink-0 items-center gap-2">
                            {rt.ultimo_estado_http && (
                              <StatusBadge
                                variant={rt.ultimo_estado_http >= 500 ? 'danger' : 'warning'}
                              >
                                {String(rt.ultimo_estado_http)}
                              </StatusBadge>
                            )}
                            <span className="font-mono text-ink-secondary tabular-nums">{rt.ocurrencias}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <section className="rounded-lg border border-line-subtle bg-surface p-4">
                  <h2 className="mb-2 text-[14px] font-bold text-ink-primary">Runtime PHP {overview.entorno.php_version}</h2>
                  <p className="mb-3 text-[12px] text-ink-secondary">
                    Entorno: <span className="font-mono">{overview.entorno.app_env}</span> · Debug:{' '}
                    <span className="font-mono">{overview.entorno.app_debug ? 'on' : 'off'}</span>
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(overview.entorno.extensiones.requeridas).map(([ext, loaded]) => (
                      <StatusBadge
                        key={ext}
                        variant={loaded ? 'success' : 'danger'}
                      >
                        {`${ext}: ${loaded ? 'OK' : 'Falta'}`}
                      </StatusBadge>
                    ))}
                  </div>
                </section>

                <section className="rounded-lg border border-line-subtle bg-surface p-4">
                  <h2 className="mb-2 text-[14px] font-bold text-ink-primary">Migraciones y respaldos</h2>
                  <div className="flex flex-col gap-2 text-[13px]">
                    <div className="flex items-center justify-between">
                      <span className="text-ink-secondary">Migraciones pendientes</span>
                      <StatusBadge
                        variant={overview.migraciones.pendientes_total === 0 ? 'success' : 'warning'}
                      >
                        {String(overview.migraciones.pendientes_total)}
                      </StatusBadge>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-ink-secondary">Último respaldo</span>
                      <StatusBadge
                        variant={
                          overview.respaldo.estado === 'al_dia' ? 'success' : 'warning'
                        }
                      >
                        {overview.respaldo.estado === 'al_dia'
                          ? 'Al día'
                          : overview.respaldo.estado === 'pendiente'
                            ? 'Pendiente'
                            : 'Sin registro'}
                      </StatusBadge>
                    </div>
                    {overview.respaldo.ultimo_exitoso_en && (
                      <p className="font-mono text-[12px] text-ink-muted tabular-nums">
                        {overview.respaldo.ultimo_exitoso_en} · {formatBytes(overview.respaldo.tamano_bytes)}
                      </p>
                    )}
                  </div>
                </section>

                <section className="rounded-lg border border-line-subtle bg-surface p-4">
                  <h2 className="mb-2 text-[14px] font-bold text-ink-primary">Periféricos y cola fiscal</h2>
                  <div className="flex flex-col gap-2 text-[13px]">
                    {overview.print_agent.map((agent) => (
                      <div key={agent.url} className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-[12px] text-ink-secondary">{agent.url}</span>
                        <StatusBadge
                          variant={agent.en_linea ? 'success' : 'warning'}
                        >
                          {agent.en_linea ? `${agent.latencia_ms ?? 0} ms` : 'Offline'}
                        </StatusBadge>
                      </div>
                    ))}
                    <div className="mt-1 flex items-center justify-between border-t border-line-subtle pt-2">
                      <span className="text-ink-secondary">Cola fiscal con error</span>
                      <StatusBadge
                        variant={overview.cola_fiscal.con_error > 0 ? 'danger' : 'success'}
                      >
                        {String(overview.cola_fiscal.con_error)}
                      </StatusBadge>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-ink-secondary">Contingencia pendiente</span>
                      <StatusBadge
                        variant={overview.cola_fiscal.contingencia_pendiente > 0 ? 'warning' : 'neutral'}
                      >
                        {String(overview.cola_fiscal.contingencia_pendiente)}
                      </StatusBadge>
                    </div>
                  </div>
                </section>
              </div>
            </div>
          )}

          {tab === 'errores' && (
            <div className="flex flex-col gap-3">
              <SearchFilterBar
                searchValue={searchQuery}
                onSearchChange={setSearchQuery}
                searchPlaceholder="Buscar por mensaje, código, módulo o ruta..."
                filters={
                  <div className="flex flex-wrap gap-2">
                    <div className="w-40">
                      <SelectField
                        label="Estado"
                        value={filterStatus}
                        onChange={(e) => setFilterStatus(e.target.value)}
                        options={[
                          { value: 'abierto', label: 'Abiertos' },
                          { value: 'resuelto', label: 'Resueltos' },
                          { value: 'ignorado', label: 'Ignorados' },
                          { value: '', label: 'Todos' },
                        ]}
                      />
                    </div>
                    <div className="w-40">
                      <SelectField
                        label="Origen"
                        value={filterOrigin}
                        onChange={(e) => setFilterOrigin(e.target.value)}
                        options={[
                          { value: '', label: 'Todos' },
                          { value: 'backend', label: 'Backend PHP' },
                          { value: 'frontend', label: 'Frontend React' },
                          { value: 'periferico', label: 'Periférico' },
                          { value: 'fiscal', label: 'Fiscal' },
                        ]}
                      />
                    </div>
                    <div className="w-40">
                      <SelectField
                        label="Severidad"
                        value={filterSeverity}
                        onChange={(e) => setFilterSeverity(e.target.value)}
                        options={[
                          { value: '', label: 'Todas' },
                          { value: 'critico', label: 'Crítico' },
                          { value: 'error', label: 'Error' },
                          { value: 'advertencia', label: 'Advertencia' },
                        ]}
                      />
                    </div>
                  </div>
                }
              />

              {loadingErrors ? (
                <StateView kind="loading" title="Cargando incidentes" description="Consultando registros agrupados por huella." />
              ) : errors.length === 0 ? (
                <StateView
                  kind="empty"
                  title="Sin errores para estos filtros"
                  description="Cuando ocurra un fallo en backend, interfaz o periféricos aparecerá agrupado aquí."
                />
              ) : (
                <>
                  {/* Tabla escritorio (>= 640px) */}
                  <div className="hidden overflow-x-auto rounded-lg border border-line-subtle bg-surface sm:block">
                    <table className="w-full border-collapse text-left text-[13px]">
                      <thead className="border-b border-line-subtle bg-subtle text-[12px] font-semibold text-ink-secondary">
                        <tr>
                          <th className="px-3 py-2.5">Severidad</th>
                          <th className="px-3 py-2.5">Origen / Módulo</th>
                          <th className="px-3 py-2.5">Mensaje</th>
                          <th className="px-3 py-2.5 text-right">Ocurrencias</th>
                          <th className="px-3 py-2.5">Última vez</th>
                          <th className="px-3 py-2.5">Estado</th>
                          <th className="px-3 py-2.5 text-right">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line-subtle">
                        {errors.map((item) => {
                          const sev = SEVERITY_BADGE[item.severidad] ?? SEVERITY_BADGE.error;
                          const st = STATUS_BADGE[item.estado] ?? STATUS_BADGE.abierto;
                          return (
                            <tr key={item.id} className="hover:bg-canvas">
                              <td className="px-3 py-2.5">
                                <StatusBadge variant={sev.variant}>{sev.label}</StatusBadge>
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="font-mono text-[12px] font-semibold text-ink-primary">{item.modulo}</div>
                                <div className="text-[11px] text-ink-muted">{item.origen}</div>
                              </td>
                              <td className="max-w-xs px-3 py-2.5">
                                <div className="truncate font-medium text-ink-primary">{item.mensaje}</div>
                                {(item.ruta || item.codigo_error) && (
                                  <div className="truncate font-mono text-[11px] text-ink-muted">
                                    {item.estado_http ? `${item.estado_http} ` : ''}
                                    {item.ruta ?? item.codigo_error}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono font-semibold text-ink-primary tabular-nums">
                                {item.ocurrencias}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[12px] text-ink-secondary tabular-nums">
                                {item.ultima_vez}
                              </td>
                              <td className="px-3 py-2.5">
                                <StatusBadge variant={st.variant}>{st.label}</StatusBadge>
                              </td>
                              <td className="px-3 py-2.5 text-right">
                                <Button variant="secondary" size="sm" onClick={() => void handleOpenDetail(item.id)}>
                                  Ver detalle
                                </Button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Tarjetas móvil (< 640px) */}
                  <div className="flex flex-col gap-2 sm:hidden">
                    {errors.map((item) => {
                      const sev = SEVERITY_BADGE[item.severidad] ?? SEVERITY_BADGE.error;
                      const st = STATUS_BADGE[item.estado] ?? STATUS_BADGE.abierto;
                      return (
                        <DataCard
                          key={item.id}
                          title={item.modulo}
                          subtitle={`${item.origen} (${st.label})`}
                          badge={<StatusBadge variant={sev.variant}>{sev.label}</StatusBadge>}
                          fields={[
                            { label: 'Mensaje', value: item.mensaje },
                            { label: 'Ocurrencias', value: String(item.ocurrencias), alignRight: true },
                          ]}
                          actions={
                            <Button variant="secondary" size="sm" onClick={() => void handleOpenDetail(item.id)}>
                              Ver detalle
                            </Button>
                          }
                        />
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'logs' && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line-subtle bg-surface p-3">
                <div className="w-56">
                  <SelectField
                    label="Archivo diario"
                    value={selectedLogDate}
                    onChange={(e) => {
                      setSelectedLogDate(e.target.value);
                      void loadJsonlLogs(e.target.value);
                    }}
                    options={
                      (jsonlData?.fechas_disponibles ?? []).length > 0
                        ? (jsonlData?.fechas_disponibles ?? []).map((d) => ({
                            value: d,
                            label: `errores-${d}.jsonl`,
                          }))
                        : [{ value: '', label: 'Sin archivos JSONL' }]
                    }
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex overflow-hidden rounded-md border border-line-subtle bg-canvas">
                    <button
                      type="button"
                      onClick={() => setLogViewMode('estructurado')}
                      className={`min-h-[38px] cursor-pointer px-3 text-[12px] font-semibold transition-colors ${
                        logViewMode === 'estructurado'
                          ? 'bg-brand-primary text-brand-primary-fg'
                          : 'text-ink-secondary hover:bg-subtle hover:text-ink-primary'
                      }`}
                    >
                      Vista legible
                    </button>
                    <button
                      type="button"
                      onClick={() => setLogViewMode('json')}
                      className={`min-h-[38px] cursor-pointer border-l border-line-subtle px-3 text-[12px] font-semibold transition-colors ${
                        logViewMode === 'json'
                          ? 'bg-brand-primary text-brand-primary-fg'
                          : 'text-ink-secondary hover:bg-subtle hover:text-ink-primary'
                      }`}
                    >
                      JSON formateado
                    </button>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => void loadJsonlLogs()}>
                    <RefreshIcon size={16} />
                    <span>Recargar logs</span>
                  </Button>
                </div>
              </div>

              {loadingLogs ? (
                <StateView kind="loading" title="Leyendo archivo JSONL" description="Cargando las últimas líneas sanitizadas." />
              ) : (jsonlData?.entradas ?? []).length === 0 ? (
                <StateView
                  kind="empty"
                  title="Sin registros en JSONL"
                  description="Todavía no hay errores escritos en backend/storage/logs/ para esta fecha."
                />
              ) : logViewMode === 'json' ? (
                <div className="rounded-lg border border-line-subtle bg-surface p-4">
                  <pre className="max-h-[520px] overflow-auto font-mono text-[12px] leading-relaxed text-ink-primary">
                    {JSON.stringify(jsonlData?.entradas ?? [], null, 2)}
                  </pre>
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {(jsonlData?.entradas ?? []).map((entry, idx) => {
                    const sevKey = String(entry.severidad ?? 'error');
                    const sev = SEVERITY_BADGE[sevKey] ?? SEVERITY_BADGE.error;
                    const fecha = String(entry.fecha ?? '—');
                    const origen = String(entry.origen ?? '—');
                    const modulo = String(entry.modulo ?? '—');
                    const mensaje = String(entry.mensaje ?? 'Sin mensaje');
                    const metodo = entry.metodo_http ? String(entry.metodo_http) : '';
                    const ruta = entry.ruta ? String(entry.ruta) : '';
                    const estadoHttp = entry.estado_http ? String(entry.estado_http) : '';
                    const codigo = entry.codigo_error ? String(entry.codigo_error) : '';
                    const key = `${String(entry.huella_hash ?? idx)}-${fecha}-${idx}`;

                    return (
                      <article
                        key={key}
                        className="overflow-hidden rounded-lg border border-line-subtle bg-surface"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle/60 bg-canvas/60 px-4 py-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusBadge variant={sev.variant}>{sev.label}</StatusBadge>
                            <span className="font-mono text-[12px] font-semibold text-ink-primary">
                              {origen} / {modulo}
                            </span>
                            {codigo && (
                              <span className="rounded-xs border border-line-subtle bg-surface px-1.5 py-0.5 font-mono text-[11px] text-ink-secondary">
                                {codigo}
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[12px] text-ink-muted tabular-nums">
                            {fecha}
                          </span>
                        </div>

                        <div className="flex flex-col gap-2 px-4 py-3">
                          <p className="text-[13px] font-medium text-ink-primary">{mensaje}</p>
                          {(metodo || ruta || estadoHttp) && (
                            <p className="font-mono text-[12px] text-ink-secondary">
                              {[metodo, ruta, estadoHttp ? `(HTTP ${estadoHttp})` : '']
                                .filter(Boolean)
                                .join(' ')}
                            </p>
                          )}

                          <details className="mt-1">
                            <summary className="cursor-pointer select-none text-[12px] font-semibold text-brand-interactive hover:underline">
                              Ver JSON completo
                            </summary>
                            <pre className="mt-2 max-h-72 overflow-auto rounded-md border border-line-subtle bg-canvas p-3 font-mono text-[11px] leading-relaxed text-ink-secondary">
                              {JSON.stringify(entry, null, 2)}
                            </pre>
                          </details>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              <section className="rounded-lg border border-line-subtle bg-surface p-4">
                <h2 className="mb-2 text-[14px] font-bold text-ink-primary">
                  Últimas líneas de error.log del servidor
                </h2>
                {overview?.php_error_log.disponible ? (
                  <>
                    <p className="mb-2 font-mono text-[12px] text-ink-muted">
                      Origen: {overview.php_error_log.origen}
                    </p>
                    <pre className="max-h-64 overflow-auto rounded-md border border-line-subtle bg-canvas p-3 font-mono text-[11px] leading-relaxed text-ink-secondary">
                      {overview.php_error_log.lineas.join('\n')}
                    </pre>
                  </>
                ) : (
                  <p className="text-[13px] text-ink-muted">
                    No se detectó un archivo error.log legible de PHP/Apache en este equipo.
                  </p>
                )}
              </section>
            </div>
          )}

          {tab === 'selftest' && (
            <div className="flex flex-col gap-3">
              {!selfTest ? (
                <StateView
                  kind="empty"
                  title="Auto-prueba no ejecutada"
                  description="Ejecuta verificaciones rápidas de solo lectura sobre MariaDB, extensiones PHP, disco, migraciones, respaldos y print-agent."
                  actionLabel="Ejecutar auto-prueba"
                  onAction={() => void handleRunSelfTest()}
                />
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <MetricCard label="Estado global" value={selfTest.estado_global.toUpperCase()} />
                    <MetricCard label="Correctos" value={String(selfTest.resumen.ok)} />
                    <MetricCard label="Advertencias" value={String(selfTest.resumen.advertencias)} />
                    <MetricCard label="Fallos" value={String(selfTest.resumen.fallos)} />
                  </div>
                  <div className="rounded-lg border border-line-subtle bg-surface">
                    <ul className="divide-y divide-line-subtle">
                      {selfTest.checks.map((chk) => {
                        const badge = CHECK_BADGE[chk.estado] ?? CHECK_BADGE.advertencia;
                        return (
                          <li key={chk.codigo} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                            <div className="min-w-0 flex-1">
                              <div className="text-[13px] font-semibold text-ink-primary">{chk.nombre}</div>
                              <div className="text-[12px] text-ink-secondary">{chk.detalle}</div>
                            </div>
                            <StatusBadge variant={badge.variant}>{badge.label}</StatusBadge>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <div className="pt-2">
        <BrandAttribution />
      </div>

      {detailError && (
        <DialogShell
          isOpen
          title={`Detalle técnico #${detailError.id}`}
          subtitle={`${detailError.origen} (${detailError.modulo}) · ${detailError.ocurrencias} ocurrencia(s)`}
          onClose={() => setDetailError(null)}
          maxWidthClass="max-w-2xl"
        >
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge
                variant={(SEVERITY_BADGE[detailError.severidad] ?? SEVERITY_BADGE.error).variant}
              >
                {(SEVERITY_BADGE[detailError.severidad] ?? SEVERITY_BADGE.error).label}
              </StatusBadge>
              <StatusBadge
                variant={(STATUS_BADGE[detailError.estado] ?? STATUS_BADGE.abierto).variant}
              >
                {(STATUS_BADGE[detailError.estado] ?? STATUS_BADGE.abierto).label}
              </StatusBadge>
              <span className="font-mono text-[11px] text-ink-muted">
                huella: {detailError.huella_hash.slice(0, 16)}
              </span>
            </div>

            <div className="rounded-md border border-line-subtle bg-canvas p-3 text-[13px] font-medium text-ink-primary">
              {detailError.mensaje}
            </div>

            <div className="grid grid-cols-1 gap-2 rounded-md border border-line-subtle bg-surface p-3 text-[12px] sm:grid-cols-2">
              <div>
                <span className="text-ink-muted">HTTP: </span>
                <span className="font-mono text-ink-primary">
                  {detailError.metodo_http ?? '—'} {detailError.ruta ?? '—'} ({detailError.estado_http ?? '—'})
                </span>
              </div>
              <div>
                <span className="text-ink-muted">Archivo: </span>
                <span className="font-mono text-ink-primary">
                  {detailError.archivo ? `${detailError.archivo}:${detailError.linea ?? 0}` : '—'}
                </span>
              </div>
              <div>
                <span className="text-ink-muted">Primera vez: </span>
                <span className="font-mono text-ink-primary tabular-nums">{detailError.primera_vez}</span>
              </div>
              <div>
                <span className="text-ink-muted">Última vez: </span>
                <span className="font-mono text-ink-primary tabular-nums">{detailError.ultima_vez}</span>
              </div>
            </div>

            {detailError.traza_sanitizada && (
              <div>
                <h3 className="mb-1.5 text-[12px] font-semibold text-ink-secondary">Traza sanitizada</h3>
                <pre className="max-h-48 overflow-auto rounded-md border border-line-subtle bg-canvas p-3 font-mono text-[11px] leading-relaxed text-ink-secondary">
                  {detailError.traza_sanitizada}
                </pre>
              </div>
            )}

            {detailError.contexto && (
              <div>
                <h3 className="mb-1.5 text-[12px] font-semibold text-ink-secondary">Contexto sanitizado</h3>
                <pre className="max-h-44 overflow-auto rounded-md border border-line-subtle bg-canvas p-3 font-mono text-[11px] leading-relaxed text-ink-secondary">
                  {JSON.stringify(detailError.contexto, null, 2)}
                </pre>
              </div>
            )}

            <InputField
              label="Nota técnica de resolución"
              value={resolutionNote}
              onChange={(e) => setResolutionNote(e.target.value)}
              placeholder="Ej. Corregido en commit o verificado con print-agent"
            />
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line-subtle bg-canvas/60 px-5 py-3.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleCopyAiReport(detailError.id)}
              disabled={copyingReport}
            >
              <CopyIcon size={16} />
              <span>Copiar reporte</span>
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={savingStatus || detailError.estado === 'ignorado'}
                onClick={() => void handleUpdateStatus('ignorado')}
              >
                Ignorar
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={savingStatus || detailError.estado === 'abierto'}
                onClick={() => void handleUpdateStatus('abierto')}
              >
                Reabrir
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={savingStatus || detailError.estado === 'resuelto'}
                onClick={() => void handleUpdateStatus('resuelto')}
              >
                Marcar resuelto
              </Button>
            </div>
          </div>
        </DialogShell>
      )}
    </div>
  );
}
