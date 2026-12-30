import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Button,
  ConfirmDialog,
  InputField,
  Modal,
  SearchIcon,
  SelectField,
  StateView,
  StatusBadge,
  useToast,
} from '../../design-system';
import { cashApi, type CashSession, type CashSessionFlow } from '../../shared/api/cashApi';
import { ApiClientError } from '../../shared/api/client';
import { settingsApi } from '../../shared/api/settingsApi';
import { decCompare, decIsPositive, decIsZero, decSub } from '../../shared/utils/decimal';
import {
  formatDateTimeVE,
  formatDateVE,
  parseFlexibleDecimalInput,
} from '../../shared/utils/localeVe';
import { formatRateBCVCompact, formatUSD, formatVES } from '../../shared/utils/money';
import { useAuth } from '../auth/AuthContext';
import { GestionLayout } from './GestionLayout';
import {
  ShiftReportModal,
  type ShiftReportMerchantInfo,
  type ShiftReportModalData,
} from './ShiftReportModal';

type SessionStatusFilter = 'todas' | 'abierta' | 'cerrada';

function nowLocalSqlTimestamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

function extractIsoDate(timestamp: string | null | undefined): string | null {
  if (!timestamp) return null;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(timestamp.trim());
  return match ? match[1] : null;
}

function formatShortTimeVE(timestamp: string | null | undefined): string {
  if (!timestamp) return '—';
  const match = /^\d{4}-\d{2}-\d{2}[ T](\d{2}):(\d{2})/.exec(timestamp.trim());
  if (!match) return timestamp;
  const hour24 = parseInt(match[1], 10);
  const suffix = hour24 >= 12 ? 'p. m.' : 'a. m.';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${String(hour12).padStart(2, '0')}:${match[2]} ${suffix}`;
}

function formatShortCashier(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]} ${parts[1][0]}.`;
  }
  return fullName.trim() || 'Cajero';
}

function formatSessionOptionLabel(session: CashSession, includeTerminal: boolean): string {
  const statusLabel = session.estado === 'abierta' ? 'Abierta' : 'Cerrada';
  const openDay = extractIsoDate(session.abierto_en);
  const closeDay = extractIsoDate(session.cerrado_en);

  let schedule = formatDateTimeVE(session.abierto_en);
  if (session.estado === 'cerrada' && session.cerrado_en) {
    schedule =
      openDay && closeDay && openDay === closeDay
        ? `${formatDateVE(session.abierto_en)} ${formatShortTimeVE(session.abierto_en)} – ${formatShortTimeVE(session.cerrado_en)}`
        : `${formatDateTimeVE(session.abierto_en)} – ${formatDateTimeVE(session.cerrado_en)}`;
  }

  const cashier = formatShortCashier(session.abierto_por_nombre);
  const prefix = includeTerminal ? `${session.terminal_codigo} · #${session.id}` : `#${session.id}`;
  return `${prefix} · ${statusLabel} · ${schedule} · ${cashier}`;
}

/**
 * Cuadre de caja — Corte X / Cierre Z (10-gestion-cuadre-caja.png).
 * Conciliación estrictamente separada: Gaveta USD vs Gaveta VES + referencias electrónicas aparte.
 */
export function CuadreCajaPage() {
  const { notify } = useToast();
  const { branding } = useAuth();
  const [sessions, setSessions] = useState<CashSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [flow, setFlow] = useState<CashSessionFlow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [countedUsd, setCountedUsd] = useState('');
  const [countedVes, setCountedVes] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [closing, setClosing] = useState(false);

  // Filtros de búsqueda de turnos
  const [statusFilter, setStatusFilter] = useState<SessionStatusFilter>('todas');
  const [terminalFilter, setTerminalFilter] = useState<string>('todas');
  const [dateFilter, setDateFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Datos de comercio y tasa para vista previa / impresión térmica de Corte X y Cierre Z
  const [merchantInfo, setMerchantInfo] = useState<ShiftReportMerchantInfo>({
    nombre: branding.nombre,
    rif: branding.rif,
    direccion: branding.direccion || null,
    telefono: branding.telefono || null,
    pie_ticket: branding.pie_ticket || null,
  });
  const [ticketColumns, setTicketColumns] = useState(42);
  const [activeRateBcv, setActiveRateBcv] = useState<string | null>(null);
  const [activeReport, setActiveReport] = useState<ShiftReportModalData | null>(null);

  // Modal ingreso / egreso manual de efectivo
  const [movementOpen, setMovementOpen] = useState(false);
  const [movType, setMovType] = useState<'ingreso_efectivo' | 'egreso_efectivo'>('ingreso_efectivo');
  const [movCurrency, setMovCurrency] = useState<'USD' | 'VES'>('USD');
  const [movAmount, setMovAmount] = useState('');
  const [movReason, setMovReason] = useState('');
  const [movSaving, setMovSaving] = useState(false);

  const loadFlow = useCallback(async (sessionId: number) => {
    setError(null);
    try {
      const res = await cashApi.getSessionFlow(sessionId);
      setFlow(res.data);
      if (res.data.sesion.estado === 'abierta') {
        setCountedUsd(res.data.totales_usd.efectivo_esperado ?? '');
        setCountedVes(res.data.totales_ves.efectivo_esperado ?? '');
        setNotes('');
      } else {
        setCountedUsd(res.data.sesion.efectivo_contado_usd ?? '0.00');
        setCountedVes(res.data.sesion.efectivo_contado_ves ?? '0.00');
        setNotes(res.data.sesion.notas_cierre ?? '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el cuadre de caja.');
    }
  }, []);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await cashApi.listSessions(100);
      setSessions(res.data);
      const open = res.data.find((s) => s.estado === 'abierta') ?? res.data[0];
      if (open) {
        setSelectedSessionId(open.id);
        await loadFlow(open.id);
      } else {
        setFlow(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron consultar los turnos.');
    } finally {
      setLoading(false);
    }
  }, [loadFlow]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    const controller = new AbortController();
    settingsApi
      .getAll(controller.signal)
      .then((res) => {
        const v = res.data.valores;
        setMerchantInfo({
          nombre: String(v['comercio.nombre'] ?? branding.nombre),
          rif: String(v['comercio.rif'] ?? branding.rif),
          direccion: v['comercio.direccion'] ? String(v['comercio.direccion']) : branding.direccion || null,
          telefono: v['comercio.telefono'] ? String(v['comercio.telefono']) : branding.telefono || null,
          pie_ticket: v['impresion.pie_ticket']
            ? String(v['impresion.pie_ticket'])
            : branding.pie_ticket || null,
        });
        const cols = Number(v['impresion.columnas_ticket'] ?? 42);
        if (cols === 32 || cols === 42) {
          setTicketColumns(cols);
        }
      })
      .catch(() => {
        // Mantener fallback desde branding cacheado
      });

    settingsApi
      .getActiveRate(controller.signal, 'USD')
      .then((res) => {
        if (res.data?.tasa_ves) {
          setActiveRateBcv(res.data.tasa_ves);
        }
      })
      .catch(() => {
        // Opcional en vista previa cuando no hay tasa vigente
      });

    return () => controller.abort();
  }, [branding.direccion, branding.nombre, branding.pie_ticket, branding.rif, branding.telefono]);

  const terminalOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sessions) {
      if (!map.has(s.terminal_codigo)) {
        map.set(s.terminal_codigo, s.terminal_nombre);
      }
    }
    return Array.from(map.entries()).map(([codigo, nombre]) => ({ codigo, nombre }));
  }, [sessions]);

  const hasMultipleTerminals = terminalOptions.length > 1;

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sessions.filter((s) => {
      if (statusFilter !== 'todas' && s.estado !== statusFilter) return false;
      if (terminalFilter !== 'todas' && s.terminal_codigo !== terminalFilter) return false;
      if (dateFilter) {
        const openDay = extractIsoDate(s.abierto_en);
        const closeDay = extractIsoDate(s.cerrado_en);
        if (openDay !== dateFilter && closeDay !== dateFilter) return false;
      }
      if (q) {
        const cleanQuery = q.replace(/^#/, '');
        const matchesId = String(s.id).includes(cleanQuery);
        const matchesCashier =
          s.abierto_por_nombre.toLowerCase().includes(q) ||
          (s.cerrado_por_nombre?.toLowerCase().includes(q) ?? false);
        const matchesTerminal =
          s.terminal_codigo.toLowerCase().includes(q) ||
          s.terminal_nombre.toLowerCase().includes(q);
        if (!matchesId && !matchesCashier && !matchesTerminal) return false;
      }
      return true;
    });
  }, [sessions, statusFilter, terminalFilter, dateFilter, searchQuery]);

  const hasActiveFilters =
    statusFilter !== 'todas' ||
    terminalFilter !== 'todas' ||
    dateFilter !== '' ||
    searchQuery.trim() !== '';

  const clearFilters = () => {
    setStatusFilter('todas');
    setTerminalFilter('todas');
    setDateFilter('');
    setSearchQuery('');
  };

  useEffect(() => {
    if (loading || activeReport !== null || filteredSessions.length === 0) {
      return;
    }
    if (!filteredSessions.some((s) => s.id === selectedSessionId)) {
      const next = filteredSessions[0];
      setSelectedSessionId(next.id);
      void loadFlow(next.id);
    }
  }, [loading, activeReport, filteredSessions, selectedSessionId, loadFlow]);

  const electronicRefs = useMemo(() => {
    if (!flow) return { zelle: '0.00', pagoMovil: '0.00', debito: '0.00', credito: '0.00', biopago: '0.00' };
    const get = (method: string) =>
      flow.flujo_por_metodo.find((r) => r.metodo_pago === method)?.monto_neto ?? '0.00';
    return {
      zelle: get('zelle'),
      pagoMovil: get('pago_movil'),
      debito: get('debito'),
      credito: get('credito'),
      biopago: get('biopago'),
    };
  }, [flow]);

  const diffUsd = useMemo(() => {
    if (!flow || flow.totales_usd.efectivo_esperado === null) return null;
    const clean = parseFlexibleDecimalInput(countedUsd || '0', 2);
    if (clean === null) return null;
    return decSub(clean, flow.totales_usd.efectivo_esperado, 2);
  }, [flow, countedUsd]);

  const diffVes = useMemo(() => {
    if (!flow || flow.totales_ves.efectivo_esperado === null) return null;
    const clean = parseFlexibleDecimalInput(countedVes || '0', 2);
    if (clean === null) return null;
    return decSub(clean, flow.totales_ves.efectivo_esperado, 2);
  }, [flow, countedVes]);

  const handleCloseSession = async () => {
    if (!flow || closing) return;
    const cleanUsd = parseFlexibleDecimalInput(countedUsd || '0', 2);
    const cleanVes = parseFlexibleDecimalInput(countedVes || '0', 2);
    if (cleanUsd === null || cleanVes === null) {
      notify({
        variant: 'error',
        title: 'Montos inválidos',
        description: 'Revisa el efectivo contado en USD y Bs. antes de cerrar.',
      });
      return;
    }

    setClosing(true);
    try {
      const res = await cashApi.closeSession(flow.sesion.id, {
        efectivo_contado_usd: cleanUsd,
        efectivo_contado_ves: cleanVes,
        notas_cierre: notes.trim() || undefined,
      });
      setFlow(res.data);
      setCountedUsd(res.data.sesion.efectivo_contado_usd ?? cleanUsd);
      setCountedVes(res.data.sesion.efectivo_contado_ves ?? cleanVes);
      setNotes(res.data.sesion.notas_cierre ?? '');
      setConfirmCloseOpen(false);
      if (statusFilter === 'abierta') {
        setStatusFilter('todas');
      }
      setActiveReport({
        kind: 'cierre_caja',
        flow: res.data,
        generatedAt: nowLocalSqlTimestamp(),
      });
      notify({
        variant: 'success',
        title: 'Turno cerrado (Cierre Z)',
        description: `Sesión #${flow.sesion.id} guardada con snapshot inmutable.`,
      });
      void cashApi
        .listSessions(100)
        .then((listRes) => setSessions(listRes.data))
        .catch(() => {});
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo cerrar el turno',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setClosing(false);
    }
  };

  const handleSaveMovement = async (event: FormEvent) => {
    event.preventDefault();
    if (!flow || movSaving) return;
    const cleanAmt = parseFlexibleDecimalInput(movAmount, 2);
    if (cleanAmt === null || !decIsPositive(cleanAmt, 2)) {
      notify({ variant: 'error', title: 'Ingresa un monto mayor a 0' });
      return;
    }
    if (!movReason.trim()) {
      notify({ variant: 'error', title: 'Indica el motivo del movimiento' });
      return;
    }

    setMovSaving(true);
    try {
      const res = await cashApi.createMovement(flow.sesion.id, {
        tipo_movimiento: movType,
        moneda: movCurrency,
        monto: cleanAmt,
        motivo: movReason.trim(),
      });
      setFlow(res.data);
      setMovementOpen(false);
      setMovAmount('');
      setMovReason('');
      notify({ variant: 'success', title: 'Movimiento registrado en gaveta' });
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo registrar el movimiento',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setMovSaving(false);
    }
  };

  const isSessionOpen = flow?.sesion.estado === 'abierta';

  return (
    <GestionLayout
      title="Cuadre de caja (Corte X / Cierre Z)"
      subtitle="Conciliación estrictamente separada por moneda"
    >
      {loading ? (
        <StateView status="loading" rows={5} />
      ) : error ? (
        <StateView status="error" description={error} onRetry={() => void loadSessions()} />
      ) : !flow ? (
        <StateView
          status="empty"
          title="No hay turnos registrados"
          description="Abre un turno desde Caja (POS) para comenzar a conciliar gavetas USD y Bs."
        />
      ) : (
        <div className="space-y-4">
          {/* Cabecera y buscador de turnos */}
          <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface px-4 py-3.5 space-y-3">
            {/* Fila 1: Filtros */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex-1 min-w-[200px] max-w-[300px]">
                <InputField
                  aria-label="Buscar turno por número o cajero"
                  placeholder="Buscar por #turno o cajero…"
                  leftAdornment={<SearchIcon size={16} className="text-ink-muted" />}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div
                role="group"
                aria-label="Filtrar por estado"
                className="inline-flex items-center rounded-[var(--radius-md)] border border-border-subtle bg-canvas p-0.5"
              >
                {([
                  { id: 'todas', label: 'Todas' },
                  { id: 'abierta', label: 'Abiertas' },
                  { id: 'cerrada', label: 'Cerradas' },
                ] as const).map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setStatusFilter(option.id)}
                    className={[
                      'px-3 py-1.5 rounded-[var(--radius-sm)] text-[12px] font-semibold cursor-pointer transition-colors',
                      statusFilter === option.id
                        ? 'bg-brand-primary text-brand-primary-fg'
                        : 'text-ink-secondary hover:text-ink-primary',
                    ].join(' ')}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <div className="w-[162px]">
                <InputField
                  aria-label="Filtrar por fecha"
                  type="date"
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                />
              </div>

              {hasMultipleTerminals && (
                <div className="w-[180px]">
                  <SelectField
                    aria-label="Filtrar por caja"
                    value={terminalFilter}
                    onChange={(e) => setTerminalFilter(e.target.value)}
                  >
                    <option value="todas">Todas las cajas</option>
                    {terminalOptions.map((t) => (
                      <option key={t.codigo} value={t.codigo}>
                        {t.nombre} ({t.codigo})
                      </option>
                    ))}
                  </SelectField>
                </div>
              )}

              {hasActiveFilters && (
                <Button variant="ghost" size="sm" onClick={clearFilters}>
                  Limpiar
                </Button>
              )}

              <span className="ml-auto text-[12px] font-mono text-ink-muted tabular-nums">
                {filteredSessions.length} de {sessions.length}{' '}
                {sessions.length === 1 ? 'turno' : 'turnos'}
              </span>
            </div>

            {/* Fila 2: Selector detallado + metadatos del turno activo */}
            <div className="pt-2.5 border-t border-border-subtle flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0">
                {filteredSessions.length > 0 ? (
                  <div className="w-full sm:w-auto sm:min-w-[360px] max-w-[540px]">
                    <SelectField
                      aria-label="Seleccionar turno de caja"
                      value={String(selectedSessionId ?? flow.sesion.id)}
                      onChange={(e) => {
                        const id = Number(e.target.value);
                        setSelectedSessionId(id);
                        void loadFlow(id);
                      }}
                    >
                      {filteredSessions.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {formatSessionOptionLabel(s, hasMultipleTerminals)}
                        </option>
                      ))}
                    </SelectField>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-[13px] text-ink-secondary">
                    <span>Ningún turno coincide con los filtros.</span>
                    <Button variant="ghost" size="sm" onClick={clearFilters}>
                      Ver todos
                    </Button>
                  </div>
                )}

                <div className="text-[12px] text-ink-secondary flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                  <span>
                    {flow.sesion.terminal_nombre} ({flow.sesion.terminal_codigo})
                  </span>
                  <span className="text-ink-disabled">·</span>
                  <span>
                    Cajero: <strong className="text-ink-primary">{flow.sesion.abierto_por_nombre}</strong>
                  </span>
                  <span className="text-ink-disabled">·</span>
                  <span className="font-mono">
                    Apertura: {formatDateTimeVE(flow.sesion.abierto_en)}
                  </span>
                  {flow.sesion.cerrado_en && (
                    <>
                      <span className="text-ink-disabled">·</span>
                      <span className="font-mono">
                        Cierre: {formatDateTimeVE(flow.sesion.cerrado_en)}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isSessionOpen && (
                  <Button variant="secondary" size="sm" onClick={() => setMovementOpen(true)}>
                    Ingreso / Egreso
                  </Button>
                )}
                <StatusBadge variant={isSessionOpen ? 'success' : 'neutral'} dot>
                  {isSessionOpen ? 'Turno abierto' : 'Turno cerrado'}
                </StatusBadge>
                {flow.sesion.tasa_bcv_cierre && (
                  <StatusBadge variant="neutral" mono>
                    Tasa cierre {formatRateBCVCompact(flow.sesion.tasa_bcv_cierre)}
                  </StatusBadge>
                )}
              </div>
            </div>
          </div>

          {/* 2 Gavetas estrictamente separadas: USD vs VES */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Gaveta USD */}
            <section className="rounded-[var(--radius-xl)] border border-border-subtle bg-surface p-5 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[17px] font-bold text-ink-primary">
                    Gaveta en Dólares (USD)
                  </h2>
                  <StatusBadge variant="neutral">USD Efectivo</StatusBadge>
                </div>

                <div className="space-y-2 text-[14px] tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-ink-secondary">Fondo inicial</span>
                    <span className="font-mono font-semibold text-ink-primary">
                      {formatUSD(flow.totales_usd.efectivo_inicial)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-secondary">Cobros Efectivo $</span>
                    <span className="font-mono font-semibold text-status-success">
                      +{formatUSD(flow.totales_usd.ventas_efectivo_entradas ?? '0')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-secondary">Vueltos entregados $</span>
                    <span className="font-mono font-semibold text-status-danger">
                      -{formatUSD(flow.totales_usd.ventas_efectivo_salidas ?? '0')}
                    </span>
                  </div>
                </div>

                <div className="pt-3 border-t border-border-subtle flex items-baseline justify-between">
                  <span className="text-[14px] font-bold text-ink-primary">Esperado en caja</span>
                  <span className="text-[24px] font-bold font-mono text-ink-primary tabular-nums">
                    {flow.totales_usd.efectivo_esperado !== null
                      ? formatUSD(flow.totales_usd.efectivo_esperado)
                      : 'Oculto (cierre ciego)'}
                  </span>
                </div>

                <InputField
                  label="Contado en caja (USD)"
                  mono
                  inputMode="decimal"
                  disabled={!isSessionOpen}
                  value={countedUsd}
                  onChange={(e) => setCountedUsd(e.target.value)}
                  leftAdornment={<span className="font-mono font-bold text-ink-muted">$</span>}
                  rightAdornment={
                    diffUsd !== null ? (
                      <StatusBadge
                        variant={
                          decIsZero(diffUsd, 2)
                            ? 'success'
                            : decCompare(diffUsd, '0', 2) < 0
                              ? 'danger'
                              : 'warning'
                        }
                        mono
                      >
                        {decIsZero(diffUsd, 2)
                          ? 'Cuadrado'
                          : `Dif. ${formatUSD(diffUsd)}`}
                      </StatusBadge>
                    ) : undefined
                  }
                  controlSize="pos"
                />
              </div>

              <div className="rounded-[var(--radius-md)] border border-border-subtle bg-canvas px-4 py-3 flex items-center justify-between gap-2 text-[13px]">
                <span className="text-ink-muted">Referencia aparte (no entra en gaveta)</span>
                <span className="font-mono font-semibold text-ink-primary tabular-nums">
                  Zelle: {formatUSD(electronicRefs.zelle)}
                </span>
              </div>
            </section>

            {/* Gaveta VES */}
            <section className="rounded-[var(--radius-xl)] border border-border-subtle bg-surface p-5 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[17px] font-bold text-ink-primary">
                    Gaveta en Bolívares (VES)
                  </h2>
                  <StatusBadge variant="neutral">VES Efectivo</StatusBadge>
                </div>

                <div className="space-y-2 text-[14px] tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-ink-secondary">Fondo inicial</span>
                    <span className="font-mono font-semibold text-ink-primary">
                      {formatVES(flow.totales_ves.efectivo_inicial)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-secondary">Cobros Efectivo Bs.</span>
                    <span className="font-mono font-semibold text-status-success">
                      +{formatVES(flow.totales_ves.ventas_efectivo_entradas ?? '0')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-secondary">Vueltos entregados Bs.</span>
                    <span className="font-mono font-semibold text-status-danger">
                      -{formatVES(flow.totales_ves.ventas_efectivo_salidas ?? '0')}
                    </span>
                  </div>
                </div>

                <div className="pt-3 border-t border-border-subtle flex items-baseline justify-between">
                  <span className="text-[14px] font-bold text-ink-primary">Esperado en gaveta</span>
                  <span className="text-[24px] font-bold font-mono text-ink-primary tabular-nums">
                    {flow.totales_ves.efectivo_esperado !== null
                      ? formatVES(flow.totales_ves.efectivo_esperado)
                      : 'Oculto (cierre ciego)'}
                  </span>
                </div>

                <InputField
                  label="Contado en caja (Bs.)"
                  mono
                  inputMode="decimal"
                  disabled={!isSessionOpen}
                  value={countedVes}
                  onChange={(e) => setCountedVes(e.target.value)}
                  leftAdornment={<span className="font-mono font-bold text-ink-muted">Bs.</span>}
                  rightAdornment={
                    diffVes !== null ? (
                      <StatusBadge
                        variant={
                          decIsZero(diffVes, 2)
                            ? 'success'
                            : decCompare(diffVes, '0', 2) < 0
                              ? 'danger'
                              : 'warning'
                        }
                        mono
                      >
                        {decIsZero(diffVes, 2)
                          ? 'Cuadrado'
                          : `Dif. ${formatVES(diffVes)}`}
                      </StatusBadge>
                    ) : undefined
                  }
                  controlSize="pos"
                />
              </div>

              <div className="rounded-[var(--radius-md)] border border-border-subtle bg-canvas px-4 py-3 space-y-1 text-[12px]">
                <p className="font-semibold text-ink-secondary">
                  Referencia electrónica (por conciliar)
                </p>
                <p className="font-mono text-ink-primary tabular-nums">
                  Pago Móvil {formatVES(electronicRefs.pagoMovil)} · Débito{' '}
                  {formatVES(electronicRefs.debito)} · Biopago {formatVES(electronicRefs.biopago)}
                </p>
              </div>
            </section>
          </div>

          {/* Barra de observaciones y acciones Corte X / Cierre Z */}
          <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex-1 space-y-1.5">
              <InputField
                placeholder="Observaciones del cierre (opcional)…"
                disabled={!isSessionOpen}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
              <p className="text-[12px] font-mono text-ink-muted tabular-nums">
                {flow.resumen_ventas.ventas_completadas} ventas ·{' '}
                {flow.resumen_ventas.ventas_anuladas} anuladas
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {isSessionOpen ? (
                <>
                  <Button
                    variant="secondary"
                    size="pos"
                    onClick={() =>
                      setActiveReport({
                        kind: 'corte_parcial',
                        flow,
                        generatedAt: nowLocalSqlTimestamp(),
                        notesOverride: notes,
                      })
                    }
                  >
                    Emitir Corte X (parcial)
                  </Button>
                  <Button
                    variant="primary"
                    size="pos"
                    onClick={() => setConfirmCloseOpen(true)}
                  >
                    Cerrar turno (Cierre Z)
                  </Button>
                </>
              ) : (
                <Button
                  variant="primary"
                  size="pos"
                  onClick={() =>
                    setActiveReport({
                      kind: 'cierre_caja',
                      flow,
                      generatedAt: nowLocalSqlTimestamp(),
                    })
                  }
                >
                  Emitir Cierre Z
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirmación de cierre Z */}
      <ConfirmDialog
        open={confirmCloseOpen}
        onClose={() => setConfirmCloseOpen(false)}
        onConfirm={handleCloseSession}
        title="Confirmar Cierre Z"
        description="Una vez cerrado este turno, no se podrán anular ventas ni registrar movimientos dentro de él."
        confirmLabel="Confirmar cierre"
        loading={closing}
      >
        <div className="rounded-[var(--radius-md)] border border-border-subtle bg-canvas p-3.5 grid grid-cols-2 gap-3 font-mono tabular-nums text-[13px]">
          <div>
            <p className="text-[11px] font-sans text-ink-muted">Contado USD</p>
            <p className="font-bold text-ink-primary">{formatUSD(countedUsd || '0')}</p>
          </div>
          <div>
            <p className="text-[11px] font-sans text-ink-muted">Contado Bs.</p>
            <p className="font-bold text-ink-primary">{formatVES(countedVes || '0')}</p>
          </div>
        </div>
      </ConfirmDialog>

      {/* Modal ingreso / egreso manual de efectivo */}
      <Modal
        open={movementOpen}
        onClose={() => setMovementOpen(false)}
        title="Movimiento manual de efectivo"
        description="Registra ingresos de sencillo o egresos menores sin salir del turno activo."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setMovementOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" form="cash-mov-form" variant="primary" loading={movSaving}>
              Registrar movimiento
            </Button>
          </>
        }
      >
        <form id="cash-mov-form" onSubmit={(e) => void handleSaveMovement(e)} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <SelectField
              label="Tipo"
              value={movType}
              onChange={(e) =>
                setMovType(e.target.value as 'ingreso_efectivo' | 'egreso_efectivo')
              }
            >
              <option value="ingreso_efectivo">Ingreso efectivo</option>
              <option value="egreso_efectivo">Egreso / Sangría</option>
            </SelectField>
            <SelectField
              label="Moneda"
              value={movCurrency}
              onChange={(e) => setMovCurrency(e.target.value as 'USD' | 'VES')}
            >
              <option value="USD">Dólares ($)</option>
              <option value="VES">Bolívares (Bs.)</option>
            </SelectField>
          </div>
          <InputField
            label="Monto"
            required
            mono
            inputMode="decimal"
            value={movAmount}
            onChange={(e) => setMovAmount(e.target.value)}
          />
          <InputField
            label="Motivo"
            required
            placeholder="ej. Sencillo para vuelto"
            value={movReason}
            onChange={(e) => setMovReason(e.target.value)}
          />
        </form>
      </Modal>

      <ShiftReportModal
        report={activeReport}
        merchant={merchantInfo}
        columns={ticketColumns}
        activeRateBcv={activeRateBcv}
        onClose={() => setActiveReport(null)}
      />
    </GestionLayout>
  );
}
