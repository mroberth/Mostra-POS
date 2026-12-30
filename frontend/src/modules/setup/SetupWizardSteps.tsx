import { useEffect, useState, type FormEvent } from 'react';
import {
  Button,
  CheckIcon,
  InputField,
  PlusIcon,
  RefreshIcon,
  SelectField,
  StatusBadge,
  useToast,
} from '../../design-system';
import { catalogApi } from '../../shared/api/catalogApi';
import { ApiClientError } from '../../shared/api/client';
import {
  getStationPrintAgentUrl,
  getStationTerminalCode,
  saveStationConfig,
} from '../../shared/config/stationConfig';
import {
  settingsApi,
  type ExchangeRateItem,
  type TaxItem,
} from '../../shared/api/settingsApi';
import {
  formatDateVE,
  formatDecimalVE,
  parseFlexibleDecimalInput,
} from '../../shared/utils/localeVe';
import { formatRateBCV } from '../../shared/utils/money';

export interface SetupStep2Props {
  isAdmin: boolean;
  onNext: () => void;
}

export function SetupStep2BcvTaxes({ isAdmin, onNext }: SetupStep2Props) {
  const { notify } = useToast();
  const [activeRate, setActiveRate] = useState<ExchangeRateItem | null>(null);
  const [taxes, setTaxes] = useState<TaxItem[]>([]);
  const [igtfEnabled, setIgtfEnabled] = useState(false);
  const [manualRate, setManualRate] = useState('');
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    void Promise.all([settingsApi.getActiveRate(), settingsApi.getAll()])
      .then(([rateRes, setRes]) => {
        setActiveRate(rateRes.data);
        setTaxes(setRes.data.impuestos);
        setIgtfEnabled(setRes.data.valores['fiscal.igtf_habilitado'] === true);
        if (rateRes.data?.tasa_ves) {
          setManualRate(formatDecimalVE(rateRes.data.tasa_ves, 4));
        }
      })
      .catch(() => {});
  }, [isAdmin]);

  const handleSyncBcv = async () => {
    setSyncing(true);
    try {
      const res = await settingsApi.syncFromBcv('USD');
      setActiveRate(res.data);
      setManualRate(formatDecimalVE(res.data.tasa_ves, 4));
      notify({
        variant: 'success',
        title: res.data.sin_cambios ? 'Tasa BCV al día' : 'Tasa BCV actualizada',
        description: `${formatRateBCV(res.data.tasa_ves)} por 1 USD`,
      });
    } catch (err) {
      notify({
        variant: 'warning',
        title: 'No se pudo consultar el BCV',
        description:
          err instanceof ApiClientError
            ? err.message
            : 'Ingresa la tasa manualmente para continuar.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!isAdmin) {
      onNext();
      return;
    }

    try {
      const clean = parseFlexibleDecimalInput(manualRate, 4);
      if (clean !== null && Number(clean) > 0) {
        const currentClean = activeRate?.tasa_ves;
        if (!currentClean || Number(clean) !== Number(currentClean)) {
          await settingsApi.registerManualRate(clean, new Date().toISOString().slice(0, 10), 'USD');
        }
      }
      await settingsApi.updateValues({ 'fiscal.igtf_habilitado': igtfEnabled });
      notify({ variant: 'success', title: 'Tasa BCV e impuestos guardados' });
      onNext();
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo guardar',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    }
  };

  const handleToggleTax = async (tax: TaxItem) => {
    try {
      await settingsApi.updateTax(tax.id, {
        nombre: tax.nombre,
        tasa: tax.tasa,
        codigo_fiscal: tax.codigo_fiscal,
        por_defecto: tax.por_defecto,
        activo: !tax.activo,
      });
      setTaxes((prev) =>
        prev.map((t) => (t.id === tax.id ? { ...t, activo: !t.activo } : t)),
      );
    } catch (err) {
      notify({
        variant: 'error',
        title: 'Error al actualizar impuesto',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    }
  };

  return (
    <form
      id="setup-step-2-form"
      onSubmit={(e) => void handleSubmit(e)}
      className="max-w-3xl mx-auto rounded-[var(--radius-xl)] border border-border-subtle bg-surface p-6 sm:p-7 space-y-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold text-ink-primary">Tasa BCV e impuestos</h1>
          <p className="mt-1 text-[13px] text-ink-secondary">
            Define la tasa oficial de cambio y activa los impuestos aplicables a tu negocio.
          </p>
        </div>
        {activeRate && (
          <StatusBadge variant="success" dot>
            Vigente: {formatRateBCV(activeRate.tasa_ves)} ({formatDateVE(activeRate.fecha_vigencia)})
          </StatusBadge>
        )}
      </div>

      {!isAdmin && (
        <div className="rounded-[var(--radius-md)] border border-status-info-border bg-status-info-bg px-4 py-3 text-[13px] text-status-info">
          Inicia sesión como Administrador para sincronizar la tasa y editar impuestos en el servidor.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end">
        <InputField
          label="Tasa oficial (Bs. por 1 USD)"
          mono
          disabled={!isAdmin}
          inputMode="decimal"
          placeholder="ej. 40,0000"
          value={manualRate}
          onChange={(e) => setManualRate(e.target.value)}
          controlSize="pos"
        />
        <Button
          variant="secondary"
          size="pos"
          disabled={!isAdmin}
          loading={syncing}
          leftIcon={<RefreshIcon size={16} />}
          onClick={() => void handleSyncBcv()}
        >
          Consultar BCV
        </Button>
      </div>

      <div className="divide-y divide-border-subtle rounded-[var(--radius-lg)] border border-border-subtle px-4">
        {taxes.map((tax) => (
          <div key={tax.id} className="py-3.5 flex items-center justify-between gap-4">
            <div>
              <p className="text-[14px] font-semibold text-ink-primary">
                {tax.nombre} ({formatDecimalVE(tax.tasa, 0)}%)
              </p>
              <p className="text-[12px] text-ink-muted">Código {tax.codigo}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={tax.activo}
              disabled={!isAdmin}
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

        <div className="py-3.5 flex items-center justify-between gap-4">
          <div>
            <p className="text-[14px] font-semibold text-ink-primary">IGTF (3% divisas)</p>
            <p className="text-[12px] text-ink-muted">
              Aplica solo sobre la parte pagada en dólares (Efectivo $ o Zelle).
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={igtfEnabled}
            disabled={!isAdmin}
            onClick={() => setIgtfEnabled((prev) => !prev)}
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

      <input type="submit" hidden />
    </form>
  );
}

export interface SetupStep3Props {
  isAdmin: boolean;
  adminName: string;
  onNext: () => void;
}

export function SetupStep3AdminCash({ isAdmin, adminName, onNext }: SetupStep3Props) {
  const { notify } = useToast();
  const [blindClosing, setBlindClosing] = useState(false);
  const [roundingStep, setRoundingStep] = useState('0');
  const [alertHours, setAlertHours] = useState('24');

  useEffect(() => {
    if (!isAdmin) return;
    void settingsApi
      .getAll()
      .then((res) => {
        const v = res.data.valores;
        setBlindClosing(v['caja.cierre_ciego'] === true);
        setRoundingStep(String(v['caja.redondeo_efectivo_ves'] ?? '0'));
        setAlertHours(String(v['tasas.alerta_horas_vencimiento'] ?? '24'));
      })
      .catch(() => {});
  }, [isAdmin]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!isAdmin) {
      onNext();
      return;
    }
    try {
      await settingsApi.updateValues({
        'caja.cierre_ciego': blindClosing,
        'caja.redondeo_efectivo_ves': Number(roundingStep),
        'tasas.alerta_horas_vencimiento': Math.max(1, Number(alertHours) || 24),
      });
      notify({ variant: 'success', title: 'Reglas de caja guardadas' });
      onNext();
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo guardar',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    }
  };

  const activeTerminalCode = getStationTerminalCode();
  return (
    <form
      id="setup-step-3-form"
      onSubmit={(e) => void handleSubmit(e)}
      className="max-w-3xl mx-auto rounded-[var(--radius-xl)] border border-border-subtle bg-surface p-6 sm:p-7 space-y-6"
    >
      <div>
        <h1 className="text-[22px] font-bold text-ink-primary">Admin y caja</h1>
        <p className="mt-1 text-[13px] text-ink-secondary">
          Configura cómo opera tu terminal {activeTerminalCode} y el cuadre de turno.
        </p>
      </div>

      <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-canvas p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[14px] font-bold text-ink-primary">Administrador activo</p>
          <p className="text-[13px] text-ink-secondary">{adminName || 'Sesión no iniciada'}</p>
        </div>
        <StatusBadge variant="brand">Terminal {activeTerminalCode}</StatusBadge>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <SelectField
          label="Redondeo práctico en efectivo Bs."
          disabled={!isAdmin}
          value={roundingStep}
          onChange={(e) => setRoundingStep(e.target.value)}
        >
          <option value="0">Sin redondeo (exacto)</option>
          <option value="1">Múltiplos de 1 Bs.</option>
          <option value="5">Múltiplos de 5 Bs.</option>
          <option value="10">Múltiplos de 10 Bs.</option>
        </SelectField>

        <InputField
          label="Alerta tasa BCV vencida (horas)"
          mono
          disabled={!isAdmin}
          inputMode="numeric"
          value={alertHours}
          onChange={(e) => setAlertHours(e.target.value.replace(/\D/g, ''))}
        />
      </div>

      <label className="flex items-start gap-3 rounded-[var(--radius-lg)] border border-border-subtle bg-canvas p-4 cursor-pointer">
        <input
          type="checkbox"
          className="mt-1"
          disabled={!isAdmin}
          checked={blindClosing}
          onChange={(e) => setBlindClosing(e.target.checked)}
        />
        <div>
          <p className="text-[14px] font-semibold text-ink-primary">Activar cierre ciego</p>
          <p className="text-[12px] text-ink-secondary">
            El cajero ingresa lo que cuenta en gaveta sin ver el monto esperado antes de cerrar el turno.
          </p>
        </div>
      </label>

      <input type="submit" hidden />
    </form>
  );
}

export interface SetupStep4Props {
  isAdmin: boolean;
  onNext: () => void;
}

export function SetupStep4Printer({ isAdmin, onNext }: SetupStep4Props) {
  const { notify } = useToast();
  const [columns, setColumns] = useState('42');
  const [agentUrl, setAgentUrl] = useState(getStationPrintAgentUrl);
  const [checking, setChecking] = useState(false);
  const [agentState, setAgentState] = useState<'idle' | 'online' | 'offline'>('idle');

  useEffect(() => {
    if (!isAdmin) return;
    void settingsApi
      .getAll()
      .then((res) => {
        const cols = res.data.valores['impresion.columnas_ticket'];
        if (cols === 32 || cols === '32') setColumns('32');
        else setColumns('42');
      })
      .catch(() => {});
  }, [isAdmin]);

  const handleCheckAgent = async () => {
    setChecking(true);
    try {
      const res = await fetch(`${agentUrl.replace(/\/+$/, '')}/health`, {
        signal: AbortSignal.timeout(2500),
      });
      setAgentState(res.ok ? 'online' : 'offline');
      if (res.ok) {
        saveStationConfig({ printAgentUrl: agentUrl });
      }
      notify({
        variant: res.ok ? 'success' : 'warning',
        title: res.ok ? 'Agente de impresión en línea' : 'Agente sin respuesta',
      });
    } catch {
      setAgentState('offline');
      notify({
        variant: 'warning',
        title: 'No se detectó el agente de impresión',
        description: 'Puedes omitir este paso y usar impresión PDF en el navegador.',
      });
    } finally {
      setChecking(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isAdmin) {
      try {
        await settingsApi.updateValues({
          'impresion.columnas_ticket': Number(columns),
        });
      } catch {
        // Opcional, no bloquea flujo
      }
    }
    onNext();
  };

  return (
    <form
      id="setup-step-4-form"
      onSubmit={(e) => void handleSubmit(e)}
      className="max-w-3xl mx-auto rounded-[var(--radius-xl)] border border-border-subtle bg-surface p-6 sm:p-7 space-y-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold text-ink-primary">Impresora térmica (Opcional)</h1>
          <p className="mt-1 text-[13px] text-ink-secondary">
            Puedes usar impresión térmica POS-80C/58 mm con el agente local o solo PDF.
          </p>
        </div>
        {agentState === 'online' && <StatusBadge variant="success" dot>Conectada</StatusBadge>}
        {agentState === 'offline' && <StatusBadge variant="warning" dot>No detectada</StatusBadge>}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <SelectField
          label="Ancho de papel térmico"
          value={columns}
          onChange={(e) => setColumns(e.target.value)}
        >
          <option value="42">80 mm · POS-80C (42 columnas)</option>
          <option value="32">58 mm (32 columnas)</option>
        </SelectField>

        <InputField
          label="URL agente de impresión local"
          mono
          value={agentUrl}
          onChange={(e) => setAgentUrl(e.target.value)}
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          loading={checking}
          onClick={() => void handleCheckAgent()}
        >
          Probar conexión con impresora
        </Button>
        <span className="text-[12px] text-ink-muted">
          Si aún no conectas la impresora, pulsa Siguiente para continuar.
        </span>
      </div>

      <input type="submit" hidden />
    </form>
  );
}

export interface SetupStep5Props {
  isAdmin: boolean;
  storeName: string;
  onFinish: () => void;
}

export function SetupStep5Products({ isAdmin, storeName, onFinish }: SetupStep5Props) {
  const { notify } = useToast();
  const [totalProducts, setTotalProducts] = useState<number | null>(null);
  const [quickName, setQuickName] = useState('');
  const [quickSku, setQuickSku] = useState('');
  const [quickPrice, setQuickPrice] = useState('');
  const [adding, setAdding] = useState(false);
  const [defaultTaxId, setDefaultTaxId] = useState<number | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    void Promise.all([
      catalogApi.listProducts({ limite: 1 }),
      settingsApi.listTaxes(true),
    ])
      .then(([pRes, tRes]) => {
        setTotalProducts(pRes.data.total);
        const def = tRes.data.find((t) => t.por_defecto) ?? tRes.data[0];
        if (def) setDefaultTaxId(def.id);
      })
      .catch(() => {});
  }, [isAdmin]);

  const handleQuickAdd = async () => {
    if (!isAdmin || !defaultTaxId) return;
    const cleanPrice = parseFlexibleDecimalInput(quickPrice, 4);
    if (!quickName.trim() || !quickSku.trim() || cleanPrice === null) {
      notify({ variant: 'error', title: 'Completa nombre, código y precio USD válido' });
      return;
    }

    setAdding(true);
    try {
      await catalogApi.createProduct({
        categoria_id: null,
        impuesto_id: defaultTaxId,
        sku: quickSku.trim(),
        codigo_barras: null,
        nombre: quickName.trim(),
        unidad_medida: 'UND',
        permite_cantidad_decimal: false,
        precio_detal_usd: cleanPrice,
        precio_mayor_usd: null,
        cantidad_minima_mayor: null,
        controla_inventario: true,
        activo: true,
        alerta_inventario_minimo: '5',
      });
      setTotalProducts((prev) => (prev ?? 0) + 1);
      setQuickName('');
      setQuickSku('');
      setQuickPrice('');
      notify({ variant: 'success', title: 'Producto agregado al catálogo' });
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo agregar',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto rounded-[var(--radius-xl)] border border-border-subtle bg-surface p-6 sm:p-7 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold text-ink-primary">
            Productos iniciales (Opcional)
          </h1>
          <p className="mt-1 text-[13px] text-ink-secondary">
            {storeName} ya está casi listo. Puedes cargar tu primer producto ahora o empezar de inmediato.
          </p>
        </div>
        {totalProducts !== null && (
          <StatusBadge variant="mint" dot>
            {totalProducts} productos en catálogo
          </StatusBadge>
        )}
      </div>

      {isAdmin && (
        <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-canvas p-4 space-y-3">
          <p className="text-[13px] font-bold text-ink-primary">Agregar un producto rápido</p>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px_120px] gap-3">
            <InputField
              placeholder="Nombre (ej. Harina P.A.N. 1kg)"
              value={quickName}
              onChange={(e) => setQuickName(e.target.value)}
            />
            <InputField
              placeholder="Código"
              mono
              value={quickSku}
              onChange={(e) => setQuickSku(e.target.value)}
            />
            <InputField
              placeholder="USD (ej. 1,35)"
              mono
              inputMode="decimal"
              value={quickPrice}
              onChange={(e) => setQuickPrice(e.target.value)}
            />
          </div>
          <div className="flex justify-end">
            <Button
              variant="secondary"
              size="sm"
              loading={adding}
              leftIcon={<PlusIcon size={14} />}
              onClick={() => void handleQuickAdd()}
            >
              Agregar producto
            </Button>
          </div>
        </div>
      )}

      <div className="rounded-[var(--radius-lg)] border border-status-success-border bg-status-success-bg/60 p-4 flex items-start gap-3 text-[13px] text-status-success">
        <CheckIcon size={18} className="shrink-0 mt-0.5" />
        <p>
          Al finalizar, el asistente inicial quedará bloqueado para proteger tu configuración. Siempre
          podrás editar datos, tasa BCV, impuestos, impresoras y productos desde <strong>Gestión → Configuración</strong>.
        </p>
      </div>

      <div className="flex justify-end">
        <Button
          variant="primary"
          size="pos"
          leftIcon={<CheckIcon size={16} />}
          onClick={onFinish}
        >
          Finalizar y entrar a Mostra
        </Button>
      </div>
    </div>
  );
}
