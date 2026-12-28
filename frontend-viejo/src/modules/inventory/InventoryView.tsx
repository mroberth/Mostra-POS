import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { ApiClientError } from '../../shared/api/client';
import {
  Button,
  ConfirmDialog,
  DataCard,
  EditIcon,
  FormModal,
  InputField,
  PlusIcon,
  ScreenHeader,
  SearchFilterBar,
  SelectField,
  StateView,
  StatusBadge,
  TransferIcon,
  useToast,
} from '../../shared/components';
import {
  decAdd,
  decCompare,
  decIsNegative,
  decIsZero,
  decRound,
  decSub,
} from '../../shared/utils/decimal';
import { formatUnitCostUSD, formatUSD } from '../../shared/utils/money';
import {
  inventoryApi,
  type KardexItem,
  type KardexMovementType,
  type StockLevelItem,
  type WarehouseItem,
} from './inventoryApi';

export interface InventoryViewProps {
  isAdmin: boolean;
  canAdjust: boolean;
  canManageWarehouses: boolean;
}

type InventoryTab = 'existencias' | 'kardex' | 'almacenes';

const PAGE_SIZE = 50;
const MAX_DECIMAL_12_3 = '999999999.999';
const MAX_DECIMAL_14_4 = '9999999999.9999';

const KARDEX_LABELS: Record<KardexMovementType, string> = {
  venta: 'Venta',
  anulacion_venta: 'Anulación venta',
  entrada_compra: 'Entrada compra',
  entrada_manual: 'Entrada manual',
  salida_manual: 'Salida manual',
  entrada_traspaso: 'Entrada traspaso',
  salida_traspaso: 'Salida traspaso',
  ajuste: 'Ajuste físico',
};

function getKardexBadgeVariant(type: KardexMovementType): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (type) {
    case 'entrada_compra':
    case 'entrada_manual':
    case 'entrada_traspaso':
      return 'success';
    case 'venta':
      return 'info';
    case 'salida_traspaso':
    case 'ajuste':
      return 'warning';
    case 'salida_manual':
    case 'anulacion_venta':
      return 'danger';
    default:
      return 'neutral';
  }
}

function useIsDesktopSm(): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 640px)').matches
      : true,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 640px)');
    const onChange = (e: MediaQueryListEvent) => setMatches(e.matches);
    setMatches(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return matches;
}

function validateStrictQty(
  raw: string,
  allowDecimal: boolean,
  options?: { allowZero?: boolean; allowNegative?: boolean },
): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: false, error: 'Ingresa una cantidad.' };
  if (
    (trimmed.includes('.') && trimmed.includes(',')) ||
    (trimmed.match(/\./g)?.length ?? 0) > 1 ||
    (trimmed.match(/,/g)?.length ?? 0) > 1
  ) {
    return { ok: false, error: 'Usa un solo punto o coma decimal, sin separador de miles.' };
  }
  const normalized = trimmed.replace(',', '.');
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) {
    return { ok: false, error: 'Ingresa solo números válidos.' };
  }
  const dotIdx = normalized.indexOf('.');
  if (dotIdx !== -1) {
    const frac = normalized.slice(dotIdx + 1);
    if (frac.length > 3) return { ok: false, error: 'Máximo 3 decimales.' };
    if (!allowDecimal && frac.replace(/0+$/, '') !== '') {
      return { ok: false, error: 'Este producto solo acepta cantidades enteras.' };
    }
  }
  const rounded = decRound(normalized, 3);
  if (decCompare(rounded.replace('-', ''), MAX_DECIMAL_12_3, 3) > 0) {
    return { ok: false, error: 'Supera el límite máximo permitido.' };
  }
  if (!options?.allowZero && decIsZero(rounded, 3)) {
    return { ok: false, error: 'La cantidad debe ser distinta de cero.' };
  }
  if (!options?.allowNegative && decIsNegative(rounded, 3)) {
    return { ok: false, error: 'La cantidad no puede ser negativa.' };
  }
  return { ok: true, value: rounded };
}

function validateStrictCost(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (
    (trimmed.includes('.') && trimmed.includes(',')) ||
    (trimmed.match(/\./g)?.length ?? 0) > 1 ||
    (trimmed.match(/,/g)?.length ?? 0) > 1
  ) {
    return { ok: false, error: 'Usa un solo punto o coma decimal.' };
  }
  const normalized = trimmed.replace(',', '.');
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) {
    return { ok: false, error: 'Costo inválido.' };
  }
  const dotIdx = normalized.indexOf('.');
  if (dotIdx !== -1 && normalized.length - dotIdx - 1 > 4) {
    return { ok: false, error: 'Máximo 4 decimales.' };
  }
  const rounded = decRound(normalized, 4);
  if (decIsNegative(rounded, 4)) return { ok: false, error: 'No puede ser negativo.' };
  if (decCompare(rounded, MAX_DECIMAL_14_4, 4) > 0) {
    return { ok: false, error: 'Supera el límite máximo.' };
  }
  return { ok: true, value: rounded };
}

function extractFieldErrors(details: Record<string, unknown> | undefined): Record<string, string> {
  if (!details) return {};
  const mapped: Record<string, string> = {};
  for (const [key, value] of Object.entries(details)) {
    if (typeof value === 'string' && value.trim() !== '') {
      mapped[key] = value;
    }
  }
  return mapped;
}

function formatQty(val: string, allowDecimal: boolean): string {
  return allowDecimal ? val : decRound(val, 0);
}

function formatVariation(val: string): string {
  if (decIsZero(val, 3)) return '0.000';
  if (decIsNegative(val, 3)) return `−${val.slice(1)}`;
  return `+${val}`;
}

export function InventoryView({
  isAdmin,
  canAdjust,
  canManageWarehouses,
}: InventoryViewProps) {
  const { showToast } = useToast();
  const isSmUp = useIsDesktopSm();
  const inFlightRef = useRef(false);

  const [tab, setTab] = useState<InventoryTab>('existencias');
  const [warehouses, setWarehouses] = useState<WarehouseItem[]>([]);
  const [warehousesLoaded, setWarehousesLoaded] = useState(false);
  const [warehousesError, setWarehousesError] = useState<string | null>(null);

  // Estados separados por pestaña para evitar selector roto entre Kardex y Existencias
  const [stockWarehouseId, setStockWarehouseId] = useState<string>('');
  const [kardexWarehouseId, setKardexWarehouseId] = useState<string>('');

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const [onlyNegative, setOnlyNegative] = useState(false);

  const [stocks, setStocks] = useState<StockLevelItem[]>([]);
  const [stocksTotal, setStocksTotal] = useState(0);
  const [stocksOffset, setStocksOffset] = useState(0);

  const [kardex, setKardex] = useState<KardexItem[]>([]);
  const [kardexTotal, setKardexTotal] = useState(0);
  const [kardexOffset, setKardexOffset] = useState(0);
  const [kardexType, setKardexType] = useState('');
  const [kardexFrom, setKardexFrom] = useState('');
  const [kardexTo, setKardexTo] = useState('');
  const [kardexProductId, setKardexProductId] = useState<number | null>(null);
  const [kardexProductLabel, setKardexProductLabel] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modal movimiento manual / ajuste
  const [movOpen, setMovOpen] = useState(false);
  const [movProduct, setMovProduct] = useState<StockLevelItem | null>(null);
  const [movType, setMovType] = useState<'entrada_compra' | 'entrada_manual' | 'salida_manual' | 'ajuste'>('entrada_compra');
  const [movQty, setMovQty] = useState('');
  const [movCost, setMovCost] = useState('');
  const [movAlert, setMovAlert] = useState('');
  const [movNote, setMovNote] = useState('');
  const [movSaving, setMovSaving] = useState(false);
  const [movError, setMovError] = useState<string | null>(null);
  const [movFieldErrors, setMovFieldErrors] = useState<Record<string, string>>({});

  // Modal traspaso
  const [trfOpen, setTrfOpen] = useState(false);
  const [trfProduct, setTrfProduct] = useState<StockLevelItem | null>(null);
  const [trfDestId, setTrfDestId] = useState('');
  const [trfQty, setTrfQty] = useState('');
  const [trfNote, setTrfNote] = useState('');
  const [trfSaving, setTrfSaving] = useState(false);
  const [trfError, setTrfError] = useState<string | null>(null);
  const [trfFieldErrors, setTrfFieldErrors] = useState<Record<string, string>>({});

  // Modal almacén (crear / editar)
  const [whOpen, setWhOpen] = useState(false);
  const [editingWarehouse, setEditingWarehouse] = useState<WarehouseItem | null>(null);
  const [whCode, setWhCode] = useState('');
  const [whName, setWhName] = useState('');
  const [whDefault, setWhDefault] = useState(false);
  const [whActive, setWhActive] = useState(true);
  const [whSaving, setWhSaving] = useState(false);
  const [whError, setWhError] = useState<string | null>(null);
  const [whFieldErrors, setWhFieldErrors] = useState<Record<string, string>>({});
  const [confirmDeactivateWh, setConfirmDeactivateWh] = useState(false);

  const activeWarehouses = useMemo(() => warehouses.filter((w) => w.activo), [warehouses]);

  // Asegurar que Kardex nunca sea accesible si pierde permiso
  useEffect(() => {
    if (!canAdjust && tab === 'kardex') {
      setTab('existencias');
    }
  }, [canAdjust, tab]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setDebouncedSearch(search);
      setStocksOffset(0);
    }, 200);
    return () => window.clearTimeout(id);
  }, [search]);

  const loadWarehouses = useCallback(async (signal?: AbortSignal) => {
    setWarehousesError(null);
    try {
      const res = await inventoryApi.listWarehouses(true, signal);
      if (signal?.aborted) return;
      setWarehouses(res.data);
      setStockWarehouseId((prev) => {
        if (prev && res.data.some((w) => w.activo && String(w.id) === prev)) return prev;
        const def = res.data.find((w) => w.por_defecto && w.activo) ?? res.data.find((w) => w.activo);
        return def ? String(def.id) : '';
      });
    } catch (err) {
      if (signal?.aborted) return;
      setWarehousesError(
        err instanceof ApiClientError
          ? err.message
          : 'No fue posible consultar los almacenes.',
      );
    } finally {
      if (!signal?.aborted) {
        setWarehousesLoaded(true);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadWarehouses(controller.signal);
    return () => controller.abort();
  }, [loadWarehouses]);

  const loadTabData = useCallback(
    async (signal?: AbortSignal) => {
      if (tab === 'existencias' && !warehousesLoaded) return;
      setLoading(true);
      setError(null);
      try {
        if (tab === 'existencias') {
          const whId = stockWarehouseId ? Number(stockWarehouseId) : undefined;
          const res = await inventoryApi.listStockLevels({
            q: debouncedSearch,
            almacen_id: whId,
            solo_bajo_minimo: onlyLow && !onlyNegative,
            solo_negativos: onlyNegative,
            limite: PAGE_SIZE,
            desplazamiento: stocksOffset,
            signal,
          });
          if (signal?.aborted) return;
          setStocks(res.data.items);
          setStocksTotal(res.data.total);
        } else if (tab === 'kardex' && canAdjust) {
          const whId = kardexWarehouseId ? Number(kardexWarehouseId) : undefined;
          const res = await inventoryApi.listKardex({
            producto_id: kardexProductId ?? undefined,
            almacen_id: whId,
            tipo_movimiento: kardexType || undefined,
            desde: kardexFrom || undefined,
            hasta: kardexTo || undefined,
            limite: PAGE_SIZE,
            desplazamiento: kardexOffset,
            signal,
          });
          if (signal?.aborted) return;
          setKardex(res.data.items);
          setKardexTotal(res.data.total);
        } else if (tab === 'almacenes') {
          await loadWarehouses(signal);
        }
      } catch (err) {
        if (signal?.aborted) return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'No fue posible consultar el inventario.',
        );
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [
      tab,
      warehousesLoaded,
      stockWarehouseId,
      debouncedSearch,
      onlyLow,
      onlyNegative,
      stocksOffset,
      canAdjust,
      kardexWarehouseId,
      kardexProductId,
      kardexType,
      kardexFrom,
      kardexTo,
      kardexOffset,
      loadWarehouses,
    ],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadTabData(controller.signal);
    return () => controller.abort();
  }, [loadTabData]);

  // Movimiento manual / ajuste
  const openMovementModal = (item: StockLevelItem) => {
    setMovProduct(item);
    setMovType('entrada_compra');
    setMovQty('');
    setMovCost(item.costo_usd ?? '');
    setMovAlert(item.alerta_inventario_minimo);
    setMovNote('');
    setMovError(null);
    setMovFieldErrors({});
    setMovOpen(true);
  };

  const liveMovementPreview = useMemo(() => {
    if (!movProduct) return null;
    const qtyCheck = validateStrictQty(movQty, movProduct.permite_cantidad_decimal, {
      allowZero: movType === 'ajuste',
      allowNegative: false,
    });
    if (!qtyCheck.ok) return null;

    let delta = '0.000';
    let after = movProduct.cantidad;
    if (movType === 'ajuste') {
      after = qtyCheck.value;
      delta = decSub(qtyCheck.value, movProduct.cantidad, 3);
    } else if (movType === 'salida_manual') {
      delta = decSub('0.000', qtyCheck.value, 3);
      after = decSub(movProduct.cantidad, qtyCheck.value, 3);
    } else {
      delta = qtyCheck.value;
      after = decAdd(movProduct.cantidad, qtyCheck.value, 3);
    }
    return {
      before: movProduct.cantidad,
      delta,
      after,
      exceedsStock: movType === 'salida_manual' && decIsNegative(after, 3),
    };
  }, [movProduct, movQty, movType]);

  const handleSaveMovement = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!movProduct || inFlightRef.current) return;

    const qtyCheck = validateStrictQty(movQty, movProduct.permite_cantidad_decimal, {
      allowZero: movType === 'ajuste',
      allowNegative: false,
    });
    const fieldErrs: Record<string, string> = {};
    if (!qtyCheck.ok) {
      fieldErrs.cantidad = qtyCheck.error;
    } else if (
      movType === 'salida_manual' &&
      decCompare(qtyCheck.value, movProduct.cantidad, 3) > 0
    ) {
      fieldErrs.cantidad = `Stock insuficiente (disponible: ${formatQty(movProduct.cantidad, movProduct.permite_cantidad_decimal)} ${movProduct.unidad_medida}).`;
    }

    const alertTrim = movAlert.trim();
    if (alertTrim !== '') {
      const alertCheck = validateStrictQty(alertTrim, movProduct.permite_cantidad_decimal, {
        allowZero: true,
        allowNegative: false,
      });
      if (!alertCheck.ok) fieldErrs.alerta_inventario_minimo = alertCheck.error;
    }

    const sendCost =
      isAdmin &&
      movType === 'entrada_compra' &&
      movCost.trim() !== '' &&
      movCost.trim() !== (movProduct.costo_usd ?? '');
    let costValue: string | undefined;
    if (sendCost) {
      const costCheck = validateStrictCost(movCost);
      if (!costCheck.ok) fieldErrs.costo_unitario_usd = costCheck.error;
      else costValue = costCheck.value;
    }

    if (movNote.trim().length > 255) {
      fieldErrs.nota = 'Máximo 255 caracteres.';
    }

    if (Object.keys(fieldErrs).length > 0 || !qtyCheck.ok) {
      setMovFieldErrors(fieldErrs);
      setMovError('Revisa los datos del movimiento.');
      return;
    }

    inFlightRef.current = true;
    setMovSaving(true);
    setMovError(null);
    setMovFieldErrors({});
    try {
      const result = await inventoryApi.registerMovement({
        producto_id: movProduct.producto_id,
        almacen_id: movProduct.almacen_id,
        tipo_movimiento: movType,
        ...(movType === 'ajuste'
          ? { cantidad_contada: qtyCheck.value }
          : { cantidad: qtyCheck.value }),
        costo_unitario_usd: costValue,
        alerta_inventario_minimo: alertTrim !== '' ? alertTrim : undefined,
        nota: movNote.trim() || undefined,
      });
      setMovOpen(false);
      showToast(
        `Movimiento registrado. Nuevo saldo: ${formatQty(result.data.saldo_posterior, movProduct.permite_cantidad_decimal)} ${movProduct.unidad_medida}`,
        'success',
      );
      await loadTabData();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setMovFieldErrors(extractFieldErrors(err.details));
        setMovError(err.message);
      } else {
        setMovError('No se pudo registrar el movimiento.');
      }
    } finally {
      inFlightRef.current = false;
      setMovSaving(false);
    }
  };

  // Traspaso
  const openTransferModal = (item: StockLevelItem) => {
    const others = activeWarehouses.filter((w) => w.id !== item.almacen_id);
    setTrfProduct(item);
    setTrfDestId(others[0] ? String(others[0].id) : '');
    setTrfQty('');
    setTrfNote('');
    setTrfError(null);
    setTrfFieldErrors({});
    setTrfOpen(true);
  };

  const handleSaveTransfer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!trfProduct || inFlightRef.current) return;

    const fieldErrs: Record<string, string> = {};
    if (!trfDestId) fieldErrs.almacen_destino_id = 'Selecciona un almacén destino.';

    const qtyCheck = validateStrictQty(trfQty, trfProduct.permite_cantidad_decimal, {
      allowZero: false,
      allowNegative: false,
    });
    if (!qtyCheck.ok) {
      fieldErrs.cantidad = qtyCheck.error;
    } else if (decCompare(qtyCheck.value, trfProduct.cantidad, 3) > 0) {
      fieldErrs.cantidad = `Stock insuficiente en ${trfProduct.almacen_codigo} (disponible: ${formatQty(trfProduct.cantidad, trfProduct.permite_cantidad_decimal)} ${trfProduct.unidad_medida}).`;
    }

    if (trfNote.trim().length > 255) {
      fieldErrs.nota = 'Máximo 255 caracteres.';
    }

    if (Object.keys(fieldErrs).length > 0 || !qtyCheck.ok) {
      setTrfFieldErrors(fieldErrs);
      setTrfError('Revisa los datos del traspaso.');
      return;
    }

    inFlightRef.current = true;
    setTrfSaving(true);
    setTrfError(null);
    setTrfFieldErrors({});
    try {
      await inventoryApi.transferStock({
        producto_id: trfProduct.producto_id,
        almacen_origen_id: trfProduct.almacen_id,
        almacen_destino_id: Number(trfDestId),
        cantidad: qtyCheck.value,
        nota: trfNote.trim() || undefined,
      });
      setTrfOpen(false);
      showToast('Traspaso ejecutado', 'success');
      await loadTabData();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setTrfFieldErrors(extractFieldErrors(err.details));
        setTrfError(err.message);
      } else {
        setTrfError('No se pudo ejecutar el traspaso.');
      }
    } finally {
      inFlightRef.current = false;
      setTrfSaving(false);
    }
  };

  // Almacenes (crear / editar)
  const openCreateWarehouse = () => {
    setEditingWarehouse(null);
    setWhCode('');
    setWhName('');
    setWhDefault(false);
    setWhActive(true);
    setWhError(null);
    setWhFieldErrors({});
    setWhOpen(true);
  };

  const openEditWarehouse = (wh: WarehouseItem) => {
    setEditingWarehouse(wh);
    setWhCode(wh.codigo);
    setWhName(wh.nombre);
    setWhDefault(wh.por_defecto);
    setWhActive(wh.activo);
    setWhError(null);
    setWhFieldErrors({});
    setWhOpen(true);
  };

  const validateWarehouseClient = () => {
    const errs: Record<string, string> = {};
    const code = whCode.trim().toUpperCase();
    const name = whName.trim();
    if (!/^[A-Z0-9_-]{2,30}$/.test(code)) {
      errs.codigo = 'Usa 2 a 30 caracteres (letras, números, guion o guion bajo).';
    }
    if (!name || name.length > 100) {
      errs.nombre = 'Obligatorio (máximo 100 caracteres).';
    }
    if (whDefault && !whActive) {
      errs.activo = 'El almacén principal debe permanecer activo.';
    }
    if (Object.keys(errs).length > 0) {
      setWhFieldErrors(errs);
      setWhError('Revisa los datos del almacén.');
      return null;
    }
    return { codigo: code, nombre: name, por_defecto: whDefault, activo: whActive };
  };

  const executeSaveWarehouse = async () => {
    if (inFlightRef.current) return;
    const payload = validateWarehouseClient();
    if (!payload) return;

    inFlightRef.current = true;
    setWhSaving(true);
    setWhError(null);
    setWhFieldErrors({});
    try {
      if (editingWarehouse) {
        await inventoryApi.updateWarehouse(editingWarehouse.id, payload);
        showToast('Almacén actualizado', 'success');
      } else {
        await inventoryApi.createWarehouse(payload);
        showToast('Almacén creado', 'success');
      }
      setConfirmDeactivateWh(false);
      setWhOpen(false);
      await loadWarehouses();
    } catch (err) {
      setConfirmDeactivateWh(false);
      if (err instanceof ApiClientError) {
        setWhFieldErrors(extractFieldErrors(err.details));
        setWhError(err.message);
      } else {
        setWhError('No se pudo guardar el almacén.');
      }
    } finally {
      inFlightRef.current = false;
      setWhSaving(false);
    }
  };

  const handleWarehouseFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const payload = validateWarehouseClient();
    if (!payload) return;

    if (editingWarehouse && editingWarehouse.activo && !whActive) {
      setConfirmDeactivateWh(true);
      return;
    }
    void executeSaveWarehouse();
  };

  const openKardexForProduct = (item: StockLevelItem) => {
    setKardexProductId(item.producto_id);
    setKardexProductLabel(`${item.nombre} (${item.sku})`);
    setKardexWarehouseId(String(item.almacen_id));
    setKardexOffset(0);
    setTab('kardex');
  };

  const subTabs = useMemo(
    () => [
      { id: 'existencias', label: 'Existencias' },
      ...(canAdjust ? [{ id: 'kardex', label: 'Kardex inmutable' }] : []),
      { id: 'almacenes', label: 'Almacenes' },
    ],
    [canAdjust],
  );

  const stocksStart = stocksTotal === 0 ? 0 : stocksOffset + 1;
  const stocksEnd = Math.min(stocksOffset + stocks.length, stocksTotal);
  const kardexStart = kardexTotal === 0 ? 0 : kardexOffset + 1;
  const kardexEnd = Math.min(kardexOffset + kardex.length, kardexTotal);

  return (
    <div className="flex flex-col gap-5">
      <div data-tour="inventory-header">
        <ScreenHeader
          title="Inventario y Kardex"
          subtitle="Control de existencias por almacén, ajustes, traspasos y trazabilidad de movimientos."
        subTabs={subTabs}
        activeSubTab={tab}
        onSelectSubTab={(id) => setTab(id as InventoryTab)}
        action={
          tab === 'almacenes' && canManageWarehouses ? (
            <Button
              variant="primary"
              size="md"
              className="min-h-[44px]"
              leftIcon={<PlusIcon size={16} />}
              onClick={openCreateWarehouse}
            >
              Nuevo almacén
            </Button>
          ) : undefined
        }
      />
      </div>

      {warehousesError && tab !== 'almacenes' && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-status-danger-border bg-status-danger-bg px-4 py-2.5 text-[13px] text-status-danger"
        >
          <span>{warehousesError}</span>
          <Button
            variant="secondary"
            size="sm"
            className="min-h-[40px]"
            onClick={() => void loadWarehouses()}
          >
            Reintentar
          </Button>
        </div>
      )}

      {tab === 'existencias' && (
        <section className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
          <h2 id="inv-stocks-heading" className="sr-only">
            Existencias por almacén
          </h2>

          <SearchFilterBar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Buscar producto por nombre, SKU o código..."
            filters={
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Almacén"
                  value={stockWarehouseId}
                  onChange={(e) => {
                    setStockWarehouseId(e.target.value);
                    setStocksOffset(0);
                  }}
                  className="min-h-[44px] rounded-md border border-line-strong bg-surface px-3 text-[13px] font-medium text-ink-primary focus:border-line-focus"
                >
                  {activeWarehouses.map((w) => (
                    <option key={w.id} value={String(w.id)}>
                      {w.nombre} ({w.codigo})
                    </option>
                  ))}
                </select>

                <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border border-line-subtle bg-subtle px-3 text-[12px] font-semibold text-ink-primary">
                  <input
                    type="checkbox"
                    checked={onlyLow}
                    onChange={(e) => {
                      setOnlyLow(e.target.checked);
                      if (e.target.checked) setOnlyNegative(false);
                      setStocksOffset(0);
                    }}
                    className="h-4 w-4 accent-brand-primary"
                  />
                  <span>Bajo mínimo</span>
                </label>

                <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border border-status-danger-border bg-status-danger-bg px-3 text-[12px] font-semibold text-status-danger">
                  <input
                    type="checkbox"
                    checked={onlyNegative}
                    onChange={(e) => {
                      setOnlyNegative(e.target.checked);
                      if (e.target.checked) setOnlyLow(false);
                      setStocksOffset(0);
                    }}
                    className="h-4 w-4 accent-status-danger"
                  />
                  <span>Sin stock / reponer</span>
                </label>
              </div>
            }
          />

          {loading ? (
            <div className="p-6">
              <StateView
                kind="loading"
                title="Cargando existencias"
                description="Consultando saldos disponibles del almacén."
              />
            </div>
          ) : error ? (
            <div className="p-6">
              <StateView
                kind="error"
                title="Error al cargar inventario"
                description={error}
                actionLabel="Reintentar"
                onAction={() => void loadTabData()}
              />
            </div>
          ) : stocks.length === 0 ? (
            <div className="p-6">
              <StateView
                kind="empty"
                title="Sin existencias para mostrar"
                description="No hay productos que coincidan con los filtros actuales."
              />
            </div>
          ) : (
            <>
              {!isSmUp ? (
                <div className="grid grid-cols-1 gap-3 p-3">
                  {stocks.map((item) => (
                    <DataCard
                      key={`${item.producto_id}-${item.almacen_id}`}
                      title={item.nombre}
                      subtitle={item.sku}
                      badge={
                        item.negativo ? (
                          <StatusBadge variant="danger">Reponer</StatusBadge>
                        ) : item.bajo_minimo ? (
                          <StatusBadge variant="warning">Bajo mínimo</StatusBadge>
                        ) : (
                          <StatusBadge variant="success">Normal</StatusBadge>
                        )
                      }
                      fields={[
                        {
                          label: 'Existencia',
                          value: `${formatQty(item.cantidad, item.permite_cantidad_decimal)} ${item.unidad_medida}`,
                        },
                        {
                          label: 'Mínimo',
                          value: `${formatQty(item.alerta_inventario_minimo, item.permite_cantidad_decimal)} ${item.unidad_medida}`,
                          alignRight: true,
                        },
                      ]}
                      actions={
                        canAdjust ? (
                          <>
                            <Button
                              variant="secondary"
                              size="sm"
                              className="min-h-[44px]"
                              aria-label={`Ajustar ${item.nombre}`}
                              onClick={() => openMovementModal(item)}
                            >
                              Ajustar
                            </Button>
                            {activeWarehouses.length > 1 && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="min-h-[44px]"
                                aria-label={`Traspasar ${item.nombre}`}
                                leftIcon={<TransferIcon size={16} />}
                                onClick={() => openTransferModal(item)}
                              >
                                Traspasar
                              </Button>
                            )}
                          </>
                        ) : undefined
                      }
                    />
                  ))}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table
                    aria-labelledby="inv-stocks-heading"
                    className="w-full border-collapse text-left text-[13px]"
                  >
                    <thead>
                      <tr className="border-b border-line-subtle bg-subtle text-[12px] font-semibold text-ink-secondary">
                        <th scope="col" className="px-3 py-3">Producto</th>
                        <th scope="col" className="px-3 py-3 text-right">Existencia</th>
                        <th scope="col" className="hidden px-3 py-3 text-right lg:table-cell">Mínimo</th>
                        {isAdmin && (
                          <th scope="col" className="hidden px-3 py-3 text-right xl:table-cell">
                            Costo unit.
                          </th>
                        )}
                        {isAdmin && (
                          <th scope="col" className="hidden px-3 py-3 text-right xl:table-cell">
                            Valor USD
                          </th>
                        )}
                        <th scope="col" className="px-3 py-3">Estado</th>
                        {canAdjust && (
                          <th scope="col" className="px-3 py-3 text-right">Acciones</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-subtle tabular-nums">
                      {stocks.map((item) => (
                        <tr key={`${item.producto_id}-${item.almacen_id}`} className="hover:bg-subtle/50">
                          <td className="max-w-[240px] px-3 py-2.5">
                            <p className="truncate font-semibold text-ink-primary" title={item.nombre}>
                              {item.nombre}
                            </p>
                            <p className="truncate font-mono text-[11px] text-ink-secondary">
                              {item.sku} - {item.categoria_nombre || 'Sin categoría'}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold text-ink-primary">
                            {formatQty(item.cantidad, item.permite_cantidad_decimal)}{' '}
                            <span className="text-[11px] font-normal text-ink-secondary">
                              {item.unidad_medida}
                            </span>
                          </td>
                          <td className="hidden px-3 py-2.5 text-right text-ink-secondary lg:table-cell">
                            {formatQty(item.alerta_inventario_minimo, item.permite_cantidad_decimal)}
                          </td>
                          {isAdmin && (
                            <td className="hidden px-3 py-2.5 text-right text-ink-secondary xl:table-cell">
                              {formatUnitCostUSD(item.costo_usd ?? '0.0000')}
                            </td>
                          )}
                          {isAdmin && (
                            <td className="hidden px-3 py-2.5 text-right font-semibold text-ink-primary xl:table-cell">
                              {formatUSD(item.valor_inventario_usd ?? '0.00')}
                            </td>
                          )}
                          <td className="px-3 py-2.5">
                            {item.negativo ? (
                              <StatusBadge variant="danger">Reponer</StatusBadge>
                            ) : item.bajo_minimo ? (
                              <StatusBadge variant="warning">Bajo mínimo</StatusBadge>
                            ) : (
                              <StatusBadge variant="success">Normal</StatusBadge>
                            )}
                          </td>
                          {canAdjust && (
                            <td className="px-3 py-2.5 text-right">
                              <div className="inline-flex flex-wrap justify-end gap-1">
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  className="min-h-[40px]"
                                  aria-label={`Ajustar ${item.nombre}`}
                                  onClick={() => openMovementModal(item)}
                                >
                                  Ajustar
                                </Button>
                                {activeWarehouses.length > 1 && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="min-h-[40px]"
                                    aria-label={`Traspasar ${item.nombre}`}
                                    leftIcon={<TransferIcon size={16} />}
                                    onClick={() => openTransferModal(item)}
                                  >
                                    Traspasar
                                  </Button>
                                )}
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="min-h-[40px]"
                                  aria-label={`Ver Kardex de ${item.nombre}`}
                                  onClick={() => openKardexForProduct(item)}
                                >
                                  Kardex
                                </Button>
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-subtle bg-canvas px-4 py-2.5 text-[12px] text-ink-secondary tabular-nums">
                <span>
                  Mostrando {stocksStart}–{stocksEnd} de {stocksTotal} productos
                </span>
                {(stocksOffset > 0 || stocksOffset + PAGE_SIZE < stocksTotal) && (
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      className="min-h-[44px]"
                      disabled={stocksOffset <= 0}
                      onClick={() => setStocksOffset((p) => Math.max(0, p - PAGE_SIZE))}
                    >
                      Anterior
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="min-h-[44px]"
                      disabled={stocksOffset + PAGE_SIZE >= stocksTotal}
                      onClick={() => setStocksOffset((p) => p + PAGE_SIZE)}
                    >
                      Siguiente
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      )}

      {tab === 'kardex' && canAdjust && (
        <section className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
          <h2 id="inv-kardex-heading" className="sr-only">
            Movimientos de Kardex
          </h2>

          <div className="flex flex-wrap items-center gap-2 border-b border-line-subtle p-3">
            <select
              aria-label="Filtrar Kardex por almacén"
              value={kardexWarehouseId}
              onChange={(e) => {
                setKardexWarehouseId(e.target.value);
                setKardexOffset(0);
              }}
              className="min-h-[44px] rounded-md border border-line-strong bg-surface px-3 text-[13px] font-medium text-ink-primary focus:border-line-focus"
            >
              <option value="">Todos los almacenes</option>
              {warehouses.map((w) => (
                <option key={w.id} value={String(w.id)}>
                  {w.nombre} ({w.codigo}){!w.activo ? ' - inactivo' : ''}
                </option>
              ))}
            </select>

            <select
              aria-label="Tipo de movimiento"
              value={kardexType}
              onChange={(e) => {
                setKardexType(e.target.value);
                setKardexOffset(0);
              }}
              className="min-h-[44px] rounded-md border border-line-strong bg-surface px-3 text-[13px] font-medium text-ink-primary focus:border-line-focus"
            >
              <option value="">Todos los tipos</option>
              {Object.entries(KARDEX_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>

            <input
              type="date"
              aria-label="Desde fecha"
              value={kardexFrom}
              onChange={(e) => {
                setKardexFrom(e.target.value);
                setKardexOffset(0);
              }}
              className="min-h-[44px] rounded-md border border-line-strong bg-surface px-3 text-[13px] text-ink-primary tabular-nums focus:border-line-focus"
            />

            <input
              type="date"
              aria-label="Hasta fecha"
              value={kardexTo}
              onChange={(e) => {
                setKardexTo(e.target.value);
                setKardexOffset(0);
              }}
              className="min-h-[44px] rounded-md border border-line-strong bg-surface px-3 text-[13px] text-ink-primary tabular-nums focus:border-line-focus"
            />

            {kardexProductLabel && (
              <Button
                variant="ghost"
                size="sm"
                className="min-h-[44px]"
                onClick={() => {
                  setKardexProductId(null);
                  setKardexProductLabel(null);
                  setKardexOffset(0);
                }}
              >
                Quitar filtro: {kardexProductLabel}
              </Button>
            )}
          </div>

          {loading ? (
            <div className="p-6">
              <StateView
                kind="loading"
                title="Cargando Kardex"
                description="Consultando movimientos registrados."
              />
            </div>
          ) : error ? (
            <div className="p-6">
              <StateView
                kind="error"
                title="Error al cargar Kardex"
                description={error}
                actionLabel="Reintentar"
                onAction={() => void loadTabData()}
              />
            </div>
          ) : kardex.length === 0 ? (
            <div className="p-6">
              <StateView
                kind="empty"
                title="Sin movimientos"
                description="Las ventas, anulaciones y ajustes aparecerán aquí de forma inmutable."
              />
            </div>
          ) : (
            <>
              {!isSmUp ? (
                <div className="grid grid-cols-1 gap-3 p-3">
                  {kardex.map((k) => {
                    const isNeg = decIsNegative(k.variacion_cantidad, 3);
                    return (
                      <DataCard
                        key={k.id}
                        title={k.producto_nombre}
                        subtitle={`${k.almacen_codigo} - ${k.creado_en} (${k.usuario_nombre})`}
                        badge={
                          <StatusBadge variant={getKardexBadgeVariant(k.tipo_movimiento)}>
                            {KARDEX_LABELS[k.tipo_movimiento] ?? k.tipo_movimiento}
                          </StatusBadge>
                        }
                        fields={[
                          {
                            label: 'Variación',
                            value: (
                              <span className={isNeg ? 'text-status-danger' : 'text-status-success'}>
                                {formatVariation(k.variacion_cantidad)} {k.unidad_medida}
                              </span>
                            ),
                          },
                          {
                            label: 'Saldo posterior',
                            value: `${k.saldo_posterior} ${k.unidad_medida}`,
                            alignRight: true,
                          },
                        ]}
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table
                    aria-labelledby="inv-kardex-heading"
                    className="w-full border-collapse text-left text-[13px]"
                  >
                    <thead>
                      <tr className="border-b border-line-subtle bg-subtle text-[12px] font-semibold text-ink-secondary">
                        <th scope="col" className="px-3 py-3">Fecha</th>
                        <th scope="col" className="px-3 py-3">Producto</th>
                        <th scope="col" className="hidden px-3 py-3 lg:table-cell">Almacén</th>
                        <th scope="col" className="px-3 py-3">Tipo</th>
                        <th scope="col" className="px-3 py-3 text-right">Variación</th>
                        <th scope="col" className="px-3 py-3 text-right">Saldo</th>
                        {isAdmin && (
                          <th scope="col" className="hidden px-3 py-3 text-right xl:table-cell">
                            Costo unit.
                          </th>
                        )}
                        <th scope="col" className="px-3 py-3">Nota / usuario</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-subtle tabular-nums">
                      {kardex.map((k) => {
                        const isNeg = decIsNegative(k.variacion_cantidad, 3);
                        return (
                          <tr key={k.id} className="hover:bg-subtle/50">
                            <td className="whitespace-nowrap px-3 py-2.5 text-[12px] text-ink-secondary">
                              {k.creado_en}
                            </td>
                            <td className="max-w-[200px] px-3 py-2.5">
                              <p className="truncate font-semibold text-ink-primary" title={k.producto_nombre}>
                                {k.producto_nombre}
                              </p>
                              <p className="font-mono text-[11px] text-ink-secondary">
                                {k.sku}
                              </p>
                            </td>
                            <td className="hidden px-3 py-2.5 text-[12px] text-ink-secondary lg:table-cell">
                              {k.almacen_codigo}
                            </td>
                            <td className="px-3 py-2.5">
                              <StatusBadge variant={getKardexBadgeVariant(k.tipo_movimiento)}>
                                {KARDEX_LABELS[k.tipo_movimiento] ?? k.tipo_movimiento}
                              </StatusBadge>
                            </td>
                            <td
                              className={`whitespace-nowrap px-3 py-2.5 text-right font-bold ${
                                isNeg ? 'text-status-danger' : 'text-status-success'
                              }`}
                            >
                              {formatVariation(k.variacion_cantidad)}{' '}
                              <span className="text-[11px] font-normal text-ink-secondary">
                                {k.unidad_medida}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold text-ink-primary">
                              {k.saldo_posterior}
                            </td>
                            {isAdmin && (
                              <td className="hidden whitespace-nowrap px-3 py-2.5 text-right text-ink-secondary xl:table-cell">
                                {formatUnitCostUSD(k.costo_unitario_usd ?? '0.0000')}
                              </td>
                            )}
                            <td className="max-w-[200px] px-3 py-2.5 text-[12px] text-ink-secondary">
                              <p className="truncate" title={k.nota ?? undefined}>
                                {k.nota || 'Sin nota'}
                              </p>
                              <p className="truncate text-[11px] text-ink-secondary">
                                {k.usuario_nombre}
                              </p>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-subtle bg-canvas px-4 py-2.5 text-[12px] text-ink-secondary tabular-nums">
                <span>
                  Mostrando {kardexStart}–{kardexEnd} de {kardexTotal} movimientos
                </span>
                {(kardexOffset > 0 || kardexOffset + PAGE_SIZE < kardexTotal) && (
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      className="min-h-[44px]"
                      disabled={kardexOffset <= 0}
                      onClick={() => setKardexOffset((p) => Math.max(0, p - PAGE_SIZE))}
                    >
                      Anterior
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="min-h-[44px]"
                      disabled={kardexOffset + PAGE_SIZE >= kardexTotal}
                      onClick={() => setKardexOffset((p) => p + PAGE_SIZE)}
                    >
                      Siguiente
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      )}

      {tab === 'almacenes' && (
        <section className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
          <h2 id="inv-warehouses-heading" className="sr-only">
            Almacenes registrados
          </h2>

          {loading ? (
            <div className="p-6">
              <StateView
                kind="loading"
                title="Cargando almacenes"
                description="Consultando depósitos configurados."
                skeletonLines={2}
              />
            </div>
          ) : warehousesError || error ? (
            <div className="p-6">
              <StateView
                kind="error"
                title="Error al cargar almacenes"
                description={warehousesError ?? error ?? 'Error desconocido'}
                actionLabel="Reintentar"
                onAction={() => void loadWarehouses()}
              />
            </div>
          ) : warehouses.length === 0 ? (
            <div className="p-6">
              <StateView
                kind="empty"
                title="Sin almacenes registrados"
                description="Crea el almacén principal para empezar a gestionar existencias."
                actionLabel={canManageWarehouses ? 'Nuevo almacén' : undefined}
                onAction={canManageWarehouses ? openCreateWarehouse : undefined}
              />
            </div>
          ) : !isSmUp ? (
            <div className="grid grid-cols-1 gap-3 p-3">
              {warehouses.map((w) => (
                <DataCard
                  key={w.id}
                  title={w.nombre}
                  subtitle={w.codigo}
                  badge={
                    <StatusBadge variant={w.activo ? 'success' : 'neutral'}>
                      {w.activo ? 'Activo' : 'Inactivo'}
                    </StatusBadge>
                  }
                  fields={[
                    { label: 'Rol', value: w.por_defecto ? 'Principal' : 'Secundario' },
                  ]}
                  actions={
                    canManageWarehouses ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="min-h-[44px]"
                        aria-label={`Editar almacén ${w.nombre}`}
                        leftIcon={<EditIcon size={16} />}
                        onClick={() => openEditWarehouse(w)}
                      >
                        Editar
                      </Button>
                    ) : undefined
                  }
                />
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table
                aria-labelledby="inv-warehouses-heading"
                className="w-full border-collapse text-left text-[13px]"
              >
                <thead>
                  <tr className="border-b border-line-subtle bg-subtle text-[12px] font-semibold text-ink-secondary">
                    <th scope="col" className="px-4 py-3">Código</th>
                    <th scope="col" className="px-4 py-3">Nombre</th>
                    <th scope="col" className="px-4 py-3">Rol</th>
                    <th scope="col" className="px-4 py-3">Estado</th>
                    {canManageWarehouses && (
                      <th scope="col" className="px-4 py-3 text-right">Acciones</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {warehouses.map((w) => (
                    <tr key={w.id} className="hover:bg-subtle/50">
                      <td className="px-4 py-3 font-mono font-semibold text-ink-primary">
                        {w.codigo}
                      </td>
                      <td className="px-4 py-3 font-medium text-ink-primary">{w.nombre}</td>
                      <td className="px-4 py-3">
                        {w.por_defecto ? (
                          <StatusBadge variant="info">Principal</StatusBadge>
                        ) : (
                          <span className="text-ink-secondary">Secundario</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge variant={w.activo ? 'success' : 'neutral'}>
                          {w.activo ? 'Activo' : 'Inactivo'}
                        </StatusBadge>
                      </td>
                      {canManageWarehouses && (
                        <td className="px-4 py-3 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="min-h-[40px]"
                            aria-label={`Editar almacén ${w.nombre}`}
                            leftIcon={<EditIcon size={16} />}
                            onClick={() => openEditWarehouse(w)}
                          >
                            Editar
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Modal Movimiento / Ajuste */}
      <FormModal
        isOpen={movOpen}
        title={`Mover inventario: ${movProduct?.nombre ?? ''}`}
        subtitle={`Existencia actual en ${movProduct?.almacen_codigo ?? ''}: ${
          movProduct
            ? `${formatQty(movProduct.cantidad, movProduct.permite_cantidad_decimal)} ${movProduct.unidad_medida}`
            : '0'
        }`}
        onClose={() => setMovOpen(false)}
        onSubmit={handleSaveMovement}
        submitLabel="Registrar en Kardex"
        isSubmitting={movSaving}
        errorMessage={movError}
      >
        <SelectField
          label="Tipo de movimiento"
          value={movType}
          onChange={(e) => {
            setMovType(
              e.target.value as 'entrada_compra' | 'entrada_manual' | 'salida_manual' | 'ajuste',
            );
            setMovFieldErrors((prev) => ({ ...prev, cantidad: '' }));
          }}
          error={movFieldErrors.tipo_movimiento || null}
          options={[
            { value: 'entrada_compra', label: 'Entrada por compra (suma)' },
            { value: 'entrada_manual', label: 'Entrada manual (suma)' },
            { value: 'salida_manual', label: 'Salida manual o merma (resta)' },
            { value: 'ajuste', label: 'Ajuste a conteo físico exacto' },
          ]}
        />

        <InputField
          label={movType === 'ajuste' ? 'Cantidad física contada' : 'Cantidad'}
          hint={
            movProduct?.permite_cantidad_decimal
              ? `Unidad: ${movProduct.unidad_medida}. Máximo 3 decimales.`
              : `Unidad: ${movProduct?.unidad_medida ?? 'UND'}. Solo números enteros.`
          }
          inputMode="decimal"
          tabular
          value={movQty}
          onChange={(e) => {
            setMovQty(e.target.value);
            setMovFieldErrors((prev) => ({ ...prev, cantidad: '', cantidad_contada: '' }));
          }}
          error={movFieldErrors.cantidad || movFieldErrors.cantidad_contada || null}
          placeholder="0"
          required
        />

        {liveMovementPreview && movProduct && (
          <div
            role="status"
            className={`grid grid-cols-3 gap-2 rounded-lg border p-3 text-center text-[12px] tabular-nums ${
              liveMovementPreview.exceedsStock
                ? 'border-status-danger-border bg-status-danger-bg text-status-danger'
                : 'border-line-subtle bg-canvas text-ink-primary'
            }`}
          >
            <div>
              <p className="text-[11px] font-medium text-ink-secondary">Actual</p>
              <p className="font-bold">
                {formatQty(liveMovementPreview.before, movProduct.permite_cantidad_decimal)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-ink-secondary">Variación</p>
              <p className="font-bold">{formatVariation(liveMovementPreview.delta)}</p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-ink-secondary">Saldo nuevo</p>
              <p className="font-bold">
                {formatQty(liveMovementPreview.after, movProduct.permite_cantidad_decimal)}
              </p>
            </div>
          </div>
        )}

        {isAdmin && movType === 'entrada_compra' && (
          <InputField
            label="Costo unitario USD de compra (opcional)"
            hint="Si es mayor al costo actual, reemplazará el costo maestro del producto"
            inputMode="decimal"
            tabular
            value={movCost}
            onChange={(e) => {
              setMovCost(e.target.value);
              setMovFieldErrors((prev) => ({ ...prev, costo_unitario_usd: '' }));
            }}
            error={movFieldErrors.costo_unitario_usd || null}
            placeholder="0.0000"
          />
        )}

        <InputField
          label="Alerta de inventario mínimo"
          inputMode="decimal"
          tabular
          value={movAlert}
          onChange={(e) => {
            setMovAlert(e.target.value);
            setMovFieldErrors((prev) => ({ ...prev, alerta_inventario_minimo: '' }));
          }}
          error={movFieldErrors.alerta_inventario_minimo || null}
        />

        <InputField
          label="Nota o motivo"
          maxLength={255}
          value={movNote}
          onChange={(e) => {
            setMovNote(e.target.value);
            setMovFieldErrors((prev) => ({ ...prev, nota: '' }));
          }}
          error={movFieldErrors.nota || null}
          placeholder="Ej. factura proveedor #1042"
        />
      </FormModal>

      {/* Modal Traspaso */}
      <FormModal
        isOpen={trfOpen}
        title={`Traspasar: ${trfProduct?.nombre ?? ''}`}
        subtitle={`Origen: ${trfProduct?.almacen_nombre ?? ''} (disp. ${
          trfProduct
            ? `${formatQty(trfProduct.cantidad, trfProduct.permite_cantidad_decimal)} ${trfProduct.unidad_medida}`
            : '0'
        })`}
        onClose={() => setTrfOpen(false)}
        onSubmit={handleSaveTransfer}
        submitLabel="Ejecutar traspaso"
        isSubmitting={trfSaving}
        errorMessage={trfError}
      >
        <SelectField
          label="Almacén destino"
          value={trfDestId}
          onChange={(e) => {
            setTrfDestId(e.target.value);
            setTrfFieldErrors((prev) => ({ ...prev, almacen_destino_id: '' }));
          }}
          error={trfFieldErrors.almacen_destino_id || null}
          options={activeWarehouses
            .filter((w) => w.id !== trfProduct?.almacen_id)
            .map((w) => ({ value: String(w.id), label: `${w.nombre} (${w.codigo})` }))}
          required
        />
        <InputField
          label="Cantidad a traspasar"
          hint={
            trfProduct?.permite_cantidad_decimal
              ? `Máximo 3 decimales (${trfProduct.unidad_medida})`
              : `Solo números enteros (${trfProduct?.unidad_medida ?? 'UND'})`
          }
          inputMode="decimal"
          tabular
          value={trfQty}
          onChange={(e) => {
            setTrfQty(e.target.value);
            setTrfFieldErrors((prev) => ({ ...prev, cantidad: '' }));
          }}
          error={trfFieldErrors.cantidad || null}
          required
        />
        <InputField
          label="Nota (opcional)"
          maxLength={255}
          value={trfNote}
          onChange={(e) => {
            setTrfNote(e.target.value);
            setTrfFieldErrors((prev) => ({ ...prev, nota: '' }));
          }}
          error={trfFieldErrors.nota || null}
          placeholder="Motivo del traspaso"
        />
      </FormModal>

      {/* Modal Almacén (crear / editar) */}
      <FormModal
        isOpen={whOpen}
        title={editingWarehouse ? 'Editar almacén' : 'Nuevo almacén'}
        subtitle="Define un depósito para controlar existencias y traspasos."
        onClose={() => setWhOpen(false)}
        onSubmit={handleWarehouseFormSubmit}
        submitLabel={editingWarehouse ? 'Guardar cambios' : 'Guardar almacén'}
        isSubmitting={whSaving}
        errorMessage={whError}
      >
        <InputField
          label="Código"
          hint="2 a 30 caracteres: mayúsculas, números, guion o guion bajo"
          maxLength={30}
          value={whCode}
          onChange={(e) => {
            setWhCode(e.target.value.toUpperCase());
            setWhFieldErrors((prev) => ({ ...prev, codigo: '' }));
          }}
          error={whFieldErrors.codigo || null}
          placeholder="DEPOSITO-01"
          required
        />
        <InputField
          label="Nombre"
          maxLength={100}
          value={whName}
          onChange={(e) => {
            setWhName(e.target.value);
            setWhFieldErrors((prev) => ({ ...prev, nombre: '' }));
          }}
          error={whFieldErrors.nombre || null}
          placeholder="Depósito Central"
          required
        />
        <fieldset className="space-y-1">
          <legend className="sr-only">Configuración del almacén</legend>
          <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[14px] text-ink-primary">
            <input
              type="checkbox"
              checked={whDefault}
              onChange={(e) => {
                setWhDefault(e.target.checked);
                setWhFieldErrors((prev) => ({ ...prev, por_defecto: '' }));
              }}
              className="h-4 w-4 accent-brand-primary"
            />
            <span>Establecer como almacén principal</span>
          </label>
          {whFieldErrors.por_defecto && (
            <p role="alert" className="text-[12px] font-medium text-status-danger">
              {whFieldErrors.por_defecto}
            </p>
          )}

          {editingWarehouse && (
            <>
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[14px] text-ink-primary">
                <input
                  type="checkbox"
                  checked={whActive}
                  onChange={(e) => {
                    setWhActive(e.target.checked);
                    setWhFieldErrors((prev) => ({ ...prev, activo: '' }));
                  }}
                  className="h-4 w-4 accent-brand-primary"
                />
                <span>Almacén activo</span>
              </label>
              {whFieldErrors.activo && (
                <p role="alert" className="text-[12px] font-medium text-status-danger">
                  {whFieldErrors.activo}
                </p>
              )}
            </>
          )}
        </fieldset>
      </FormModal>

      <ConfirmDialog
        isOpen={confirmDeactivateWh}
        title="Desactivar almacén"
        description={`"${editingWarehouse?.nombre ?? ''}" dejará de estar disponible para nuevas ventas y traspasos.`}
        confirmLabel="Desactivar y guardar"
        isConfirming={whSaving}
        onCancel={() => setConfirmDeactivateWh(false)}
        onConfirm={() => void executeSaveWarehouse()}
      />
    </div>
  );
}
