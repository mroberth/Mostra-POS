import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Button,
  ConfirmDialog,
  InputField,
  Modal,
  SelectField,
  StateView,
  StatusBadge,
  useToast,
} from '../../design-system';
import { cashApi, type CashSession, type CashSessionFlow } from '../../shared/api/cashApi';
import { ApiClientError } from '../../shared/api/client';
import { decCompare, decIsPositive, decIsZero, decSub } from '../../shared/utils/decimal';
import { formatDateTimeVE, parseFlexibleDecimalInput } from '../../shared/utils/localeVe';
import { formatRateBCVCompact, formatUSD, formatVES } from '../../shared/utils/money';
import { GestionLayout } from './GestionLayout';

const DEFAULT_TERMINAL = 'CAJA-01';

/**
 * Cuadre de caja — Corte X / Cierre Z (10-gestion-cuadre-caja.png).
 * Conciliación estrictamente separada: Gaveta USD vs Gaveta VES + referencias electrónicas aparte.
 */
export function CuadreCajaPage() {
  const { notify } = useToast();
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
      const res = await cashApi.listSessions(20, DEFAULT_TERMINAL);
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
      setConfirmCloseOpen(false);
      notify({
        variant: 'success',
        title: 'Turno cerrado (Cierre Z)',
        description: `Sesión #${flow.sesion.id} guardada con snapshot inmutable.`,
      });
      void loadSessions();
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
          {/* Cabecera del turno */}
          <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 min-w-0">
              <div className="w-[210px]">
                <SelectField
                  aria-label="Seleccionar turno de caja"
                  value={String(selectedSessionId ?? flow.sesion.id)}
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    setSelectedSessionId(id);
                    void loadFlow(id);
                  }}
                >
                  {sessions.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.terminal_nombre} · #{s.id} ({s.estado === 'abierta' ? 'Abierta' : 'Cerrada'})
                    </option>
                  ))}
                </SelectField>
              </div>

              <div className="text-[13px] text-ink-secondary">
                <span>Cajero: </span>
                <strong className="text-ink-primary">{flow.sesion.abierto_por_nombre}</strong>
                <span className="mx-2 text-ink-disabled">·</span>
                <span className="font-mono tabular-nums">
                  Apertura: {formatDateTimeVE(flow.sesion.abierto_en)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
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
              <Button
                variant="secondary"
                size="pos"
                onClick={() => window.print()}
              >
                Emitir Corte X (parcial)
              </Button>
              {isSessionOpen && (
                <Button
                  variant="primary"
                  size="pos"
                  onClick={() => setConfirmCloseOpen(true)}
                >
                  Cerrar turno (Cierre Z)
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
    </GestionLayout>
  );
}
