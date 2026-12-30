import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Button,
  InfoIcon,
  InputField,
  RefreshIcon,
  StateView,
  StatusBadge,
  useToast,
} from '../../design-system';
import { ApiClientError } from '../../shared/api/client';
import {
  settingsApi,
  type ExchangeRateItem,
  type TaxItem,
} from '../../shared/api/settingsApi';
import { decCompare, decIsPositive } from '../../shared/utils/decimal';
import {
  formatDateVE,
  formatDecimalVE,
  parseFlexibleDecimalInput,
} from '../../shared/utils/localeVe';
import { formatRateBCV } from '../../shared/utils/money';
import { HelpTip } from '../../shared/help';
import { GestionLayout } from './GestionLayout';

/**
 * Tasa BCV e impuestos (14-gestion-tasa-bcv-impuestos.png).
 * Consulta automática, respaldo manual offline, historial inmutable y switches IVA / IGTF.
 */
export function TasaBcvImpuestosPage() {
  const { notify } = useToast();
  const [activeRate, setActiveRate] = useState<ExchangeRateItem | null>(null);
  const [history, setHistory] = useState<ExchangeRateItem[]>([]);
  const [taxes, setTaxes] = useState<TaxItem[]>([]);
  const [igtfEnabled, setIgtfEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [manualRateInput, setManualRateInput] = useState('');
  const [savingRate, setSavingRate] = useState(false);
  const [syncingBcv, setSyncingBcv] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rateRes, histRes, settingsRes] = await Promise.all([
        settingsApi.getActiveRate(),
        settingsApi.listRatesHistoryPaged(12, 0),
        settingsApi.getAll(),
      ]);
      setActiveRate(rateRes.data);
      setHistory(histRes.data.items);
      setTaxes(settingsRes.data.impuestos);
      setIgtfEnabled(settingsRes.data.valores['fiscal.igtf_habilitado'] === true);
      if (rateRes.data?.tasa_ves) {
        setManualRateInput(formatDecimalVE(rateRes.data.tasa_ves, 4));
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo cargar la configuración de tasa e impuestos.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSyncBcv = async () => {
    if (syncingBcv) return;
    setSyncingBcv(true);
    try {
      const res = await settingsApi.syncFromBcv('USD');
      notify({
        variant: 'success',
        title: res.data.sin_cambios ? 'Tasa BCV ya estaba al día' : 'Tasa BCV actualizada',
        description: `${formatRateBCV(res.data.tasa_ves)} por 1 USD.`,
      });
      void loadData();
    } catch (err) {
      notify({
        variant: 'warning',
        title: 'No se pudo consultar el BCV',
        description:
          err instanceof ApiClientError
            ? err.message
            : 'Puedes fijar la tasa manualmente sin detener las cajas.',
      });
    } finally {
      setSyncingBcv(false);
    }
  };

  const parsedManualRate = parseFlexibleDecimalInput(manualRateInput, 4);
  const isManualRateValid = parsedManualRate !== null && decIsPositive(parsedManualRate, 4);
  const isSameAsActiveRate =
    isManualRateValid &&
    activeRate?.tasa_ves != null &&
    decCompare(parsedManualRate, activeRate.tasa_ves, 4) === 0;
  const canSaveManualRate = isManualRateValid && !isSameAsActiveRate && !savingRate;

  const handleSaveManualRate = async (event: FormEvent) => {
    event.preventDefault();
    if (savingRate) return;
    if (!isManualRateValid || parsedManualRate === null) {
      notify({ variant: 'error', title: 'Ingresa una tasa BCV válida mayor a 0' });
      return;
    }
    if (isSameAsActiveRate) {
      notify({
        variant: 'info',
        title: 'La tasa ya está aplicada',
        description: `${formatRateBCV(parsedManualRate)} ya es la tasa vigente en las cajas.`,
      });
      return;
    }

    setSavingRate(true);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const res = await settingsApi.registerManualRate(parsedManualRate, today, 'USD');
      notify({
        variant: res.data.sin_cambios ? 'info' : 'success',
        title: res.data.sin_cambios
          ? 'La tasa ya estaba aplicada'
          : 'Tasa aplicada a las cajas',
        description: `${formatRateBCV(res.data.tasa_ves)} por 1 USD.`,
      });
      void loadData();
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo guardar la tasa manual',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setSavingRate(false);
    }
  };

  const handleToggleTax = async (tax: TaxItem) => {
    setTogglingId(`tax-${tax.id}`);
    try {
      await settingsApi.updateTax(tax.id, {
        nombre: tax.nombre,
        tasa: tax.tasa,
        codigo_fiscal: tax.codigo_fiscal,
        por_defecto: tax.por_defecto,
        activo: !tax.activo,
      });
      notify({
        variant: 'success',
        title: `${tax.nombre} ${!tax.activo ? 'activado' : 'desactivado'}`,
      });
      void loadData();
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo actualizar el impuesto',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setTogglingId(null);
    }
  };

  const handleToggleIgtf = async () => {
    setTogglingId('igtf');
    try {
      await settingsApi.updateValues({ 'fiscal.igtf_habilitado': !igtfEnabled });
      setIgtfEnabled((prev) => !prev);
      notify({
        variant: 'success',
        title: `IGTF (3% divisas) ${!igtfEnabled ? 'activado' : 'desactivado'}`,
        description: 'Las cajas sincronizarán este cambio automáticamente.',
      });
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo actualizar el IGTF',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <GestionLayout
      title="Tasa BCV e impuestos"
      subtitle="Valor oficial del dólar, respaldo sin internet y reglas de IVA e IGTF"
    >
      {loading ? (
        <StateView status="loading" rows={5} />
      ) : error ? (
        <StateView status="error" description={error} onRetry={() => void loadData()} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_0.9fr] gap-5 items-start">
          {/* Columna izquierda: Tasa vigente + Historial */}
          <div className="space-y-4">
            <section className="rounded-[var(--radius-xl)] border border-border-subtle bg-surface p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[13px] font-medium text-ink-secondary">
                    Tasa vigente en cajas
                  </p>
                  <p className="mt-1 text-[34px] font-bold font-mono text-ink-primary tabular-nums leading-none">
                    {activeRate ? formatRateBCV(activeRate.tasa_ves) : 'Sin tasa'}{' '}
                    <span className="text-[16px] font-sans font-semibold text-ink-secondary">
                      por 1 USD
                    </span>
                  </p>
                </div>

                {activeRate && (
                  <StatusBadge
                    variant={activeRate.esta_vencida ? 'warning' : 'success'}
                    dot
                  >
                    {activeRate.origen === 'bcv_auto' ? 'Oficial BCV' : 'Manual'} ·{' '}
                    {formatDateVE(activeRate.fecha_vigencia)}
                  </StatusBadge>
                )}
              </div>

              <div className="rounded-[var(--radius-md)] border border-border-subtle bg-canvas px-4 py-2.5 text-[13px] text-ink-secondary">
                Si se cae internet, puedes ajustar la tasa a mano sin detener las cajas.
              </div>

              <form onSubmit={(e) => void handleSaveManualRate(e)} className="space-y-4">
                <InputField
                  label="Fijar tasa manual (Bs. por USD)"
                  mono
                  inputMode="decimal"
                  value={manualRateInput}
                  onChange={(e) => setManualRateInput(e.target.value)}
                  hint={
                    isSameAsActiveRate
                      ? 'Esta tasa ya está vigente en las cajas. Modifica el valor para aplicar una nueva.'
                      : undefined
                  }
                  rightAdornment={
                    <span className="text-[12px] font-mono text-ink-muted">Bs. / USD</span>
                  }
                  controlSize="pos"
                />

                <div className="flex flex-wrap items-center justify-end gap-2.5">
                  <Button
                    variant="secondary"
                    size="pos"
                    loading={syncingBcv}
                    leftIcon={<RefreshIcon size={16} />}
                    onClick={() => void handleSyncBcv()}
                  >
                    Consultar BCV ahora
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="pos"
                    loading={savingRate}
                    disabled={!canSaveManualRate}
                  >
                    {isSameAsActiveRate ? 'Tasa ya aplicada' : 'Guardar y aplicar a cajas'}
                  </Button>
                </div>
              </form>
            </section>

            {/* Historial inmutable */}
            <section className="rounded-[var(--radius-xl)] border border-border-subtle bg-surface overflow-hidden">
              <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between">
                <h2 className="text-[16px] font-bold text-ink-primary">Historial de tasas</h2>
                <span className="text-[12px] text-ink-muted tabular-nums">
                  Últimos {history.length} cambios
                </span>
              </div>

              <ul className="divide-y divide-border-subtle">
                {history.map((item) => (
                  <li
                    key={item.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 text-[13px]"
                  >
                    <span className="font-mono text-ink-secondary tabular-nums">
                      {formatDateVE(item.fecha_vigencia)}
                    </span>
                    <span className="font-mono font-bold text-ink-primary tabular-nums">
                      {formatRateBCV(item.tasa_ves)}
                    </span>
                    <StatusBadge
                      variant={item.origen === 'bcv_auto' ? 'success' : 'warning'}
                    >
                      {item.origen === 'bcv_auto'
                        ? 'Automática BCV'
                        : `Manual${item.creado_por_nombre ? ` (${item.creado_por_nombre.split(' ')[0]})` : ''}`}
                    </StatusBadge>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          {/* Columna derecha: Switches IVA / IGTF */}
          <section className="rounded-[var(--radius-xl)] border border-border-subtle bg-surface p-6 space-y-5">
            <h2 className="text-[17px] font-bold text-ink-primary">
              Impuestos en facturación (Venezuela)
            </h2>

            <div className="divide-y divide-border-subtle">
              {taxes.map((tax) => (
                <div
                  key={tax.id}
                  className="py-4 first:pt-0 flex items-center justify-between gap-4"
                >
                  <div>
                    <p className="text-[14px] font-bold text-ink-primary">
                      {tax.nombre} ({formatDecimalVE(tax.tasa, 0)}%)
                    </p>
                    <p className="text-[12px] text-ink-muted">
                      {tax.codigo === 'EXENTO'
                        ? 'Artículos exentos de IVA'
                        : 'Disponible por producto en el catálogo'}
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={tax.activo}
                    disabled={togglingId === `tax-${tax.id}`}
                    onClick={() => void handleToggleTax(tax)}
                    className={[
                      'h-7 w-12 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 disabled:opacity-50',
                      tax.activo ? 'bg-brand-interactive' : 'bg-border-strong',
                    ].join(' ')}
                  >
                    <span
                      className={[
                        'block h-6 w-6 rounded-full bg-surface transition-transform',
                        tax.activo ? 'translate-x-5' : 'translate-x-0',
                      ].join(' ')}
                    />
                  </button>
                </div>
              ))}

              {/* Switch IGTF (3% divisas) */}
              <div className="py-4 last:pb-0 flex items-center justify-between gap-4">
                <div>
                  <p className="inline-flex items-center gap-1.5 text-[14px] font-bold text-ink-primary">
                    <span>IGTF (3% en divisas)</span>
                    <HelpTip
                      title="IGTF (3% divisas)"
                      content="Cuando está activo, se cobra automáticamente solo sobre los pagos en moneda extranjera. Nunca se suma a pagos en bolívares."
                      example="Pago $20,00 USD → IGTF $0,60 → Total $20,60"
                      glossaryQuery="IGTF"
                    />
                  </p>
                  <p className="text-[12px] text-ink-muted">
                    Solo se suma sobre la parte pagada en dólares (Efectivo $ o Zelle).
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={igtfEnabled}
                  disabled={togglingId === 'igtf'}
                  onClick={() => void handleToggleIgtf()}
                  className={[
                    'h-7 w-12 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 disabled:opacity-50',
                    igtfEnabled ? 'bg-brand-interactive' : 'bg-border-strong',
                  ].join(' ')}
                >
                  <span
                    className={[
                      'block h-6 w-6 rounded-full bg-surface transition-transform',
                      igtfEnabled ? 'translate-x-5' : 'translate-x-0',
                    ].join(' ')}
                  />
                </button>
              </div>
            </div>

            <div className="rounded-[var(--radius-md)] border border-border-subtle bg-canvas p-3.5 flex items-start gap-2.5 text-[12px] text-ink-secondary">
              <InfoIcon size={16} className="text-brand-interactive shrink-0 mt-0.5" />
              <span>Cambiar la tasa o el impuesto nunca modifica ventas pasadas.</span>
            </div>
          </section>
        </div>
      )}
    </GestionLayout>
  );
}
