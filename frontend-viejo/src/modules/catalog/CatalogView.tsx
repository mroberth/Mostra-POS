import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { ApiClientError, resolveMediaUrl } from '../../shared/api/client';
import {
  Button,
  ConfirmDialog,
  DataCard,
  FormModal,
  InputField,
  PackageIcon,
  PlusIcon,
  ScreenHeader,
  SearchFilterBar,
  SelectField,
  StateView,
  StatusBadge,
  UploadIcon,
  XIcon,
  EditIcon,
  useToast,
} from '../../shared/components';
import {
  useBarcodeScanner,
  type ScannerConnectionState,
} from '../../shared/scanning/useBarcodeScanner';
import { useDebouncedCheck } from '../../shared/hooks';
import {
  decCompare,
  decDiv,
  decIsNegative,
  decIsPositive,
  decMul,
  decRound,
  decSub,
  decToVes,
} from '../../shared/utils/decimal';
import { prepareProductWebpFormData, validateImageFile } from '../../shared/utils/imageWebp';
import { formatUSD, formatVES } from '../../shared/utils/money';
import { settingsApi } from '../settings/settingsApi';
import type { TaxItem } from '../settings/types';
import { catalogApi, type ProductWritePayload } from './catalogApi';
import type { CategoryItem, ProductItem } from './types';

export interface CatalogViewProps {
  isAdmin: boolean;
  canManageCatalog: boolean;
  onScannerStatusChange?: (status: ScannerConnectionState) => void;
}

interface ProductFormState {
  sku: string;
  codigo_barras: string;
  nombre: string;
  categoria_id: string;
  impuesto_id: string;
  unidad_medida: string;
  costo_usd: string;
  precio_detal_usd: string;
  precio_mayor_usd: string;
  cantidad_minima_mayor: string;
  permite_cantidad_decimal: boolean;
  controla_inventario: boolean;
  activo: boolean;
  alerta_inventario_minimo: string;
}

const EMPTY_PRODUCT_FORM: ProductFormState = {
  sku: '',
  codigo_barras: '',
  nombre: '',
  categoria_id: '',
  impuesto_id: '',
  unidad_medida: 'UND',
  costo_usd: '0.0000',
  precio_detal_usd: '',
  precio_mayor_usd: '',
  cantidad_minima_mayor: '',
  permite_cantidad_decimal: false,
  controla_inventario: true,
  activo: true,
  alerta_inventario_minimo: '0.000',
};

const PAGE_SIZE = 50;
const MAX_DECIMAL_14_4 = '9999999999.9999';
const MAX_DECIMAL_12_3 = '999999999.999';
const COMMON_UNITS = ['UND', 'KG', 'GR', 'LT', 'ML', 'PAQ', 'CAJ', 'BOT'];

function useIsDesktopSm(): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 640px)').matches
      : true,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(min-width: 640px)');
    const onChange = (e: MediaQueryListEvent) => setMatches(e.matches);
    setMatches(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return matches;
}

function validateStrictDecimal(
  raw: string,
  scale: number,
  maxValue: string,
  options?: { allowBlank?: boolean; mustBePositive?: boolean },
): { ok: true; value: string; blank: boolean } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed === '') {
    if (options?.allowBlank) {
      return { ok: true, value: decRound('0', scale), blank: true };
    }
    return { ok: false, error: 'Este campo es obligatorio.' };
  }

  if (
    (trimmed.includes('.') && trimmed.includes(',')) ||
    (trimmed.match(/\./g)?.length ?? 0) > 1 ||
    (trimmed.match(/,/g)?.length ?? 0) > 1
  ) {
    return {
      ok: false,
      error: 'Usa un solo punto o coma decimal, sin separador de miles.',
    };
  }

  const normalized = trimmed.replace(',', '.');
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) {
    return { ok: false, error: 'Ingresa solo números válidos (ej. 1.5000).' };
  }

  if (normalized.startsWith('-')) {
    return { ok: false, error: 'El valor no puede ser negativo.' };
  }

  const dotIdx = normalized.indexOf('.');
  if (dotIdx !== -1 && normalized.length - dotIdx - 1 > scale) {
    return { ok: false, error: `Ingresa máximo ${scale} decimales.` };
  }

  const rounded = decRound(normalized, scale);
  if (options?.mustBePositive && !decIsPositive(rounded, scale)) {
    return { ok: false, error: 'El valor debe ser mayor a cero.' };
  }

  if (decCompare(rounded, maxValue, scale) > 0) {
    return { ok: false, error: 'El valor supera el límite máximo permitido.' };
  }

  return { ok: true, value: rounded, blank: false };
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

function formatPercent(val: string): string {
  if (decIsNegative(val, 2)) return `${val}%`;
  if (decIsPositive(val, 2)) return `+${val}%`;
  return '0.00%';
}

function formatStockQty(stock: string, allowDecimal: boolean): string {
  return allowDecimal ? stock : decRound(stock, 0);
}

export function CatalogView({
  isAdmin,
  canManageCatalog,
  onScannerStatusChange,
}: CatalogViewProps) {
  const { showToast } = useToast();
  const isSmUp = useIsDesktopSm();
  const [activeTab, setActiveTab] = useState<'productos' | 'categorias'>('productos');

  // Datos maestros y tasa BCV
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [taxes, setTaxes] = useState<TaxItem[]>([]);
  const [activeBcvRate, setActiveBcvRate] = useState<string | null>(null);

  // Lista, filtros y paginación de productos
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('1');
  const [offset, setOffset] = useState(0);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [totalProducts, setTotalProducts] = useState(0);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [productsError, setProductsError] = useState<string | null>(null);

  // Lista de categorías
  const [loadingCategories, setLoadingCategories] = useState(true);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);

  // Modal Producto
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductItem | null>(null);
  const [productForm, setProductForm] = useState<ProductFormState>(EMPTY_PRODUCT_FORM);
  const [productFieldErrors, setProductFieldErrors] = useState<Record<string, string>>({});
  const [pendingImageFile, setPendingImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [productModalError, setProductModalError] = useState<string | null>(null);
  const [confirmDeactivateProduct, setConfirmDeactivateProduct] = useState(false);

  // Modal Categoría
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CategoryItem | null>(null);
  const [categoryName, setCategoryName] = useState('');
  const [categoryParentId, setCategoryParentId] = useState('');
  const [categoryOrder, setCategoryOrder] = useState('0');
  const [categoryActive, setCategoryActive] = useState(true);
  const [categoryFieldErrors, setCategoryFieldErrors] = useState<Record<string, string>>({});
  const [savingCategory, setSavingCategory] = useState(false);
  const [categoryModalError, setCategoryModalError] = useState<string | null>(null);
  const [confirmDeactivateCategory, setConfirmDeactivateCategory] = useState(false);

  const inFlightRef = useRef(false);
  const categoryNameMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const c of categories) {
      map.set(c.id, c.nombre);
    }
    return map;
  }, [categories]);

  const handleCatalogScan = useCallback(
    async (codigo: string) => {
      const clean = codigo.trim();
      if (!clean) return;

      if (productModalOpen) {
        setProductForm((prev) => ({ ...prev, codigo_barras: clean }));
        setProductFieldErrors((prev) => ({ ...prev, codigo_barras: '' }));
        try {
          const res = await catalogApi.findByCode(clean, { silentErrorReport: true });
          if (res.data.id !== editingProduct?.id) {
            showToast(
              `Advertencia: este código ya pertenece a "${res.data.nombre}".`,
              'warning',
            );
            return;
          }
        } catch {
          // 404 significa código disponible
        }
        showToast(`Código asignado: ${clean}`, 'success');
        return;
      }

      if (activeTab !== 'productos') {
        setActiveTab('productos');
      }
      setSearchInput(clean);
      setDebouncedSearch(clean);
      setOffset(0);
      showToast(`Buscando código: ${clean}`, 'info');
    },
    [productModalOpen, editingProduct, activeTab, showToast],
  );

  useBarcodeScanner({
    enabled: !categoryModalOpen && !confirmDeactivateProduct && !confirmDeactivateCategory,
    onScan: (codigo) => {
      void handleCatalogScan(codigo);
    },
    onStatusChange: onScannerStatusChange,
  });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
      setOffset(0);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadCategoriesAndTaxes = useCallback(async (signal?: AbortSignal) => {
    setLoadingCategories(true);
    setCategoriesError(null);
    try {
      const [catRes, taxRes] = await Promise.all([
        catalogApi.listCategories(true, signal),
        settingsApi.listTaxes(false),
      ]);
      if (signal?.aborted) return;
      setCategories(catRes.data);
      setTaxes(taxRes.data);
    } catch (err) {
      if (signal?.aborted || (err instanceof ApiClientError && err.code === 'NETWORK_TIMEOUT')) {
        if (signal?.aborted) return;
      }
      setCategoriesError(
        err instanceof ApiClientError
          ? err.message
          : 'No fue posible cargar categorías e impuestos.',
      );
    } finally {
      if (!signal?.aborted) {
        setLoadingCategories(false);
      }
    }
  }, []);

  const loadProducts = useCallback(
    async (signal?: AbortSignal) => {
      setLoadingProducts(true);
      setProductsError(null);
      try {
        const res = await catalogApi.listProducts({
          q: debouncedSearch,
          categoria_id: categoryFilter || undefined,
          activo: statusFilter || undefined,
          limite: PAGE_SIZE,
          desplazamiento: offset,
          signal,
        });
        if (signal?.aborted) return;
        setProducts(res.data.items);
        setTotalProducts(res.data.total);
        if (res.data.tasa_bcv_vigente) {
          setActiveBcvRate(res.data.tasa_bcv_vigente);
        }
      } catch (err) {
        if (signal?.aborted) return;
        setProductsError(
          err instanceof ApiClientError
            ? err.message
            : 'No fue posible consultar el catálogo de productos.',
        );
      } finally {
        if (!signal?.aborted) {
          setLoadingProducts(false);
        }
      }
    },
    [debouncedSearch, categoryFilter, statusFilter, offset],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadCategoriesAndTaxes(controller.signal);
    return () => controller.abort();
  }, [loadCategoriesAndTaxes]);

  useEffect(() => {
    const controller = new AbortController();
    void loadProducts(controller.signal);
    return () => controller.abort();
  }, [loadProducts]);

  useEffect(() => {
    return () => {
      if (imagePreviewUrl && imagePreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(imagePreviewUrl);
      }
    };
  }, [imagePreviewUrl]);

  const clearPendingImage = () => {
    if (imagePreviewUrl && imagePreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(imagePreviewUrl);
    }
    setPendingImageFile(null);
    setImageError(null);
    setImagePreviewUrl(
      editingProduct ? resolveMediaUrl(editingProduct.ruta_imagen_miniatura) : null,
    );
  };

  const openCreateProduct = () => {
    const activeTaxes = taxes.filter((t) => t.activo);
    const defaultTax = activeTaxes.find((t) => t.por_defecto) ?? activeTaxes[0];
    setEditingProduct(null);
    setProductForm({
      ...EMPTY_PRODUCT_FORM,
      impuesto_id: defaultTax ? String(defaultTax.id) : '',
    });
    setProductFieldErrors({});
    setPendingImageFile(null);
    setImagePreviewUrl(null);
    setImageError(null);
    setProductModalError(null);
    setProductModalOpen(true);
  };

  const openEditProduct = (item: ProductItem) => {
    setEditingProduct(item);
    setProductForm({
      sku: item.sku,
      codigo_barras: item.codigo_barras ?? '',
      nombre: item.nombre,
      categoria_id: item.categoria_id ? String(item.categoria_id) : '',
      impuesto_id: String(item.impuesto_id),
      unidad_medida: item.unidad_medida,
      costo_usd: item.costo_usd ?? '0.0000',
      precio_detal_usd: item.precio_detal_usd,
      precio_mayor_usd: item.precio_mayor_usd ?? '',
      cantidad_minima_mayor: item.cantidad_minima_mayor ?? '',
      permite_cantidad_decimal: item.permite_cantidad_decimal,
      controla_inventario: item.controla_inventario,
      activo: item.activo,
      alerta_inventario_minimo: item.alerta_inventario_minimo ?? '0.000',
    });
    setProductFieldErrors({});
    setPendingImageFile(null);
    setImagePreviewUrl(resolveMediaUrl(item.ruta_imagen_miniatura));
    setImageError(null);
    setProductModalError(null);
    setProductModalOpen(true);
  };

  const handleImageFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const validationErr = validateImageFile(file);
    if (validationErr) {
      setImageError(validationErr);
      return;
    }

    if (imagePreviewUrl && imagePreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(imagePreviewUrl);
    }
    setImageError(null);
    setPendingImageFile(file);
    setImagePreviewUrl(URL.createObjectURL(file));
  };

  // Vista previa en vivo: equivalente Bs y recargo / margen (admin)
  const livePricingPreview = useMemo(() => {
    const retailCheck = validateStrictDecimal(productForm.precio_detal_usd, 4, MAX_DECIMAL_14_4, {
      allowBlank: true,
    });
    const retailVes =
      retailCheck.ok && decIsPositive(retailCheck.value, 4) && activeBcvRate && decIsPositive(activeBcvRate, 4)
        ? decToVes(retailCheck.value, activeBcvRate, 2)
        : null;

    if (!isAdmin) {
      return { retailVes, markupPct: null as string | null, grossMarginPct: null as string | null };
    }

    const costCheck = validateStrictDecimal(productForm.costo_usd, 4, MAX_DECIMAL_14_4, {
      allowBlank: true,
    });
    if (
      retailCheck.ok &&
      costCheck.ok &&
      decIsPositive(retailCheck.value, 4) &&
      decIsPositive(costCheck.value, 4)
    ) {
      const profit = decSub(retailCheck.value, costCheck.value, 4);
      const markupPct = decMul(decDiv(profit, costCheck.value, 6), '100', 2);
      const grossMarginPct = decMul(decDiv(profit, retailCheck.value, 6), '100', 2);
      return { retailVes, markupPct, grossMarginPct };
    }

    return { retailVes, markupPct: null, grossMarginPct: null };
  }, [productForm.precio_detal_usd, productForm.costo_usd, activeBcvRate, isAdmin]);

  // Validacion remota en tiempo real (debounce + AbortController) para SKU y codigo de barras
  const skuAvailability = useDebouncedCheck({
    value: productForm.sku.trim().toUpperCase(),
    enabled:
      productModalOpen &&
      productForm.sku.trim().length >= 2 &&
      !/[\s/?#%]/.test(productForm.sku.trim()),
    minLength: 2,
    delayMs: 380,
    ignoreValue: editingProduct?.sku ?? null,
    check: async (skuVal, signal) => {
      try {
        const res = await catalogApi.findByCode(skuVal, { signal, silentErrorReport: true });
        if (editingProduct && res.data.id === editingProduct.id) return null;
        return `El SKU ya está usado por "${res.data.nombre}".`;
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 404) {
          return null;
        }
        throw err;
      }
    },
  });

  const barcodeAvailability = useDebouncedCheck({
    value: productForm.codigo_barras.trim(),
    enabled: productModalOpen && productForm.codigo_barras.trim().length >= 4,
    minLength: 4,
    delayMs: 380,
    ignoreValue: editingProduct?.codigo_barras ?? null,
    check: async (barcodeVal, signal) => {
      try {
        const res = await catalogApi.findByCode(barcodeVal, { signal, silentErrorReport: true });
        if (editingProduct && res.data.id === editingProduct.id) return null;
        return `Código de barras ya asignado a "${res.data.nombre}".`;
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 404) {
          return null;
        }
        throw err;
      }
    },
  });

  // Validacion local inmediata al escribir (errores de formato y rango)
  const liveProductFieldErrors = useMemo(() => {
    const errs: Record<string, string> = {};
    const sku = productForm.sku.trim().toUpperCase();
    if (sku && /[\s/?#%]/.test(sku)) {
      errs.sku = 'Sin espacios ni símbolos / ? # %.';
    }

    if (isAdmin && productForm.costo_usd.trim() !== '') {
      const c = validateStrictDecimal(productForm.costo_usd, 4, MAX_DECIMAL_14_4, { allowBlank: true });
      if (!c.ok) errs.costo_usd = c.error;
    }

    const retailCheck = validateStrictDecimal(productForm.precio_detal_usd, 4, MAX_DECIMAL_14_4, {
      allowBlank: true,
    });
    if (productForm.precio_detal_usd.trim() !== '' && !retailCheck.ok) {
      errs.precio_detal_usd = retailCheck.error;
    }

    if (productForm.precio_mayor_usd.trim() !== '') {
      const w = validateStrictDecimal(productForm.precio_mayor_usd, 4, MAX_DECIMAL_14_4, {
        mustBePositive: true,
      });
      if (!w.ok) {
        errs.precio_mayor_usd = w.error;
      } else if (retailCheck.ok && decIsPositive(retailCheck.value, 4) && decCompare(w.value, retailCheck.value, 4) >= 0) {
        errs.precio_mayor_usd = 'El precio al mayor debe ser menor al precio detal.';
      }
    }

    if (productForm.cantidad_minima_mayor.trim() !== '') {
      const q = validateStrictDecimal(productForm.cantidad_minima_mayor, 3, MAX_DECIMAL_12_3, {
        mustBePositive: true,
      });
      if (!q.ok) errs.cantidad_minima_mayor = q.error;
    }

    if (productForm.controla_inventario && productForm.alerta_inventario_minimo.trim() !== '') {
      const a = validateStrictDecimal(productForm.alerta_inventario_minimo, 3, MAX_DECIMAL_12_3, {
        allowBlank: true,
      });
      if (!a.ok) errs.alerta_inventario_minimo = a.error;
    }

    return errs;
  }, [
    isAdmin,
    productForm.sku,
    productForm.costo_usd,
    productForm.precio_detal_usd,
    productForm.precio_mayor_usd,
    productForm.cantidad_minima_mayor,
    productForm.controla_inventario,
    productForm.alerta_inventario_minimo,
  ]);

  const validateProductClient = (): { ok: true; payload: ProductWritePayload } | { ok: false } => {
    const errs: Record<string, string> = {};
    const sku = productForm.sku.trim().toUpperCase();
    const barcode = productForm.codigo_barras.trim();
    const name = productForm.nombre.trim();
    const unit = productForm.unidad_medida.trim().toUpperCase() || 'UND';

    if (!sku) {
      errs.sku = 'El SKU es obligatorio.';
    } else if (sku.length > 64) {
      errs.sku = 'Máximo 64 caracteres.';
    } else if (/[\s/?#%]/.test(sku)) {
      errs.sku = 'Sin espacios ni símbolos / ? # %.';
    }

    if (barcode.length > 64) {
      errs.codigo_barras = 'Máximo 64 caracteres.';
    }

    if (!name) {
      errs.nombre = 'El nombre del producto es obligatorio.';
    } else if (name.length > 180) {
      errs.nombre = 'Máximo 180 caracteres.';
    }

    if (unit.length > 16) {
      errs.unidad_medida = 'Máximo 16 caracteres.';
    }

    const taxId = Number(productForm.impuesto_id);
    if (!productForm.impuesto_id || !Number.isInteger(taxId) || taxId <= 0) {
      errs.impuesto_id = 'Selecciona un impuesto válido.';
    }

    const costCheck = isAdmin
      ? validateStrictDecimal(productForm.costo_usd, 4, MAX_DECIMAL_14_4, { allowBlank: true })
      : { ok: true as const, value: '0.0000', blank: false };
    if (!costCheck.ok) errs.costo_usd = costCheck.error;

    const retailCheck = validateStrictDecimal(productForm.precio_detal_usd, 4, MAX_DECIMAL_14_4, {
      allowBlank: true,
    });
    if (!retailCheck.ok) errs.precio_detal_usd = retailCheck.error;

    const wholesaleHasValue = productForm.precio_mayor_usd.trim() !== '';
    const wholesaleCheck = wholesaleHasValue
      ? validateStrictDecimal(productForm.precio_mayor_usd, 4, MAX_DECIMAL_14_4, {
          mustBePositive: true,
        })
      : null;
    if (wholesaleCheck && !wholesaleCheck.ok) {
      errs.precio_mayor_usd = wholesaleCheck.error;
    }

    const minQtyHasValue = productForm.cantidad_minima_mayor.trim() !== '';
    const minQtyCheck = minQtyHasValue
      ? validateStrictDecimal(productForm.cantidad_minima_mayor, 3, MAX_DECIMAL_12_3, {
          mustBePositive: true,
        })
      : null;
    if (minQtyCheck && !minQtyCheck.ok) {
      errs.cantidad_minima_mayor = minQtyCheck.error;
    }

    if (minQtyHasValue && !wholesaleHasValue && !errs.precio_mayor_usd) {
      errs.precio_mayor_usd = 'Indica el precio al mayor o borra la cantidad mínima.';
    }
    if (wholesaleHasValue && !minQtyHasValue && !errs.cantidad_minima_mayor) {
      errs.cantidad_minima_mayor = 'Indica la cantidad mínima para activar Mayor.';
    }

    if (wholesaleCheck?.ok && retailCheck.ok) {
      if (!decIsPositive(retailCheck.value, 4)) {
        errs.precio_mayor_usd = 'Asigna primero un precio detal mayor a $0.00.';
      } else if (decCompare(wholesaleCheck.value, retailCheck.value, 4) >= 0) {
        errs.precio_mayor_usd = 'El precio al mayor debe ser menor que el precio detal.';
      }
    }

    if (isAdmin && costCheck.ok && decIsPositive(costCheck.value, 4)) {
      if (
        retailCheck.ok &&
        decIsPositive(retailCheck.value, 4) &&
        decCompare(retailCheck.value, costCheck.value, 4) < 0
      ) {
        errs.precio_detal_usd = `No puede ser menor al costo (${formatUSD(costCheck.value)}).`;
      }
      if (wholesaleCheck?.ok && decCompare(wholesaleCheck.value, costCheck.value, 4) < 0) {
        errs.precio_mayor_usd = `No puede ser menor al costo (${formatUSD(costCheck.value)}).`;
      }
    }

    const alertCheck = validateStrictDecimal(
      productForm.alerta_inventario_minimo,
      3,
      MAX_DECIMAL_12_3,
      { allowBlank: true },
    );
    if (!alertCheck.ok) errs.alerta_inventario_minimo = alertCheck.error;

    if (Object.keys(errs).length > 0 || !costCheck.ok || !retailCheck.ok || !alertCheck.ok) {
      setProductFieldErrors(errs);
      setProductModalError('Revisa los campos marcados antes de guardar.');
      return { ok: false };
    }

    return {
      ok: true,
      payload: {
        categoria_id: productForm.categoria_id ? Number(productForm.categoria_id) : null,
        impuesto_id: taxId,
        sku,
        codigo_barras: barcode || null,
        nombre: name,
        unidad_medida: unit,
        permite_cantidad_decimal: productForm.permite_cantidad_decimal,
        ...(isAdmin ? { costo_usd: costCheck.value } : {}),
        precio_detal_usd: retailCheck.value,
        precio_mayor_usd: wholesaleCheck?.ok ? wholesaleCheck.value : null,
        cantidad_minima_mayor: minQtyCheck?.ok ? minQtyCheck.value : null,
        controla_inventario: productForm.controla_inventario,
        activo: productForm.activo,
        alerta_inventario_minimo: alertCheck.value,
      },
    };
  };

  const executeSaveProduct = async () => {
    if (inFlightRef.current) return;
    const validation = validateProductClient();
    if (!validation.ok) return;

    inFlightRef.current = true;
    setSavingProduct(true);
    setProductModalError(null);
    setProductFieldErrors({});

    try {
      // Convertir imagen ANTES de crear/actualizar para no dejar producto a medias por error de archivo
      let webpFormData: FormData | null = null;
      if (pendingImageFile) {
        webpFormData = await prepareProductWebpFormData(pendingImageFile);
      }

      let savedProduct: ProductItem;
      if (editingProduct) {
        const res = await catalogApi.updateProduct(editingProduct.id, validation.payload);
        savedProduct = res.data;
      } else {
        const res = await catalogApi.createProduct(validation.payload);
        savedProduct = res.data;
        // Evita error 409 DUPLICATE_SKU si falla la subida de imagen y el usuario reintenta
        setEditingProduct(savedProduct);
      }

      if (webpFormData) {
        try {
          await catalogApi.uploadProductImage(savedProduct.id, webpFormData);
        } catch (imgErr) {
          await Promise.all([loadProducts(), loadCategoriesAndTaxes()]);
          setProductModalError(
            `El producto se guardó correctamente, pero falló la subida de la imagen: ${
              imgErr instanceof Error ? imgErr.message : 'intenta de nuevo.'
            }`,
          );
          return;
        }
      }

      showToast(editingProduct ? 'Producto actualizado' : 'Producto creado', 'success');
      setConfirmDeactivateProduct(false);
      setProductModalOpen(false);
      await Promise.all([loadProducts(), loadCategoriesAndTaxes()]);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setProductFieldErrors(extractFieldErrors(err.details));
        setProductModalError(err.message);
      } else {
        setProductModalError(
          err instanceof Error ? err.message : 'No fue posible guardar el producto.',
        );
      }
    } finally {
      inFlightRef.current = false;
      setSavingProduct(false);
    }
  };

  const handleProductFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validation = validateProductClient();
    if (!validation.ok) return;

    if (editingProduct && editingProduct.activo && !productForm.activo) {
      setConfirmDeactivateProduct(true);
      return;
    }

    void executeSaveProduct();
  };

  const openCreateCategory = () => {
    setEditingCategory(null);
    setCategoryName('');
    setCategoryParentId('');
    setCategoryOrder('0');
    setCategoryActive(true);
    setCategoryFieldErrors({});
    setCategoryModalError(null);
    setCategoryModalOpen(true);
  };

  const openEditCategory = (cat: CategoryItem) => {
    setEditingCategory(cat);
    setCategoryName(cat.nombre);
    setCategoryParentId(cat.categoria_padre_id ? String(cat.categoria_padre_id) : '');
    setCategoryOrder(String(cat.orden));
    setCategoryActive(cat.activo);
    setCategoryFieldErrors({});
    setCategoryModalError(null);
    setCategoryModalOpen(true);
  };

  const validateCategoryClient = ():
    | { ok: true; payload: { nombre: string; categoria_padre_id: number | null; orden: number; activo: boolean } }
    | { ok: false } => {
    const errs: Record<string, string> = {};
    const name = categoryName.trim();
    if (!name) {
      errs.nombre = 'El nombre de la categoría es obligatorio.';
    } else if (name.length > 120) {
      errs.nombre = 'Máximo 120 caracteres.';
    }

    const orderTrim = categoryOrder.trim();
    const orderNum = orderTrim === '' ? 0 : Number(orderTrim);
    if (!Number.isInteger(orderNum) || orderNum < 0) {
      errs.orden = 'Ingresa un número entero mayor o igual a 0.';
    }

    if (Object.keys(errs).length > 0) {
      setCategoryFieldErrors(errs);
      setCategoryModalError('Revisa los datos de la categoría.');
      return { ok: false };
    }

    return {
      ok: true,
      payload: {
        nombre: name,
        categoria_padre_id: categoryParentId ? Number(categoryParentId) : null,
        orden: orderNum,
        activo: categoryActive,
      },
    };
  };

  const executeSaveCategory = async () => {
    if (inFlightRef.current) return;
    const validation = validateCategoryClient();
    if (!validation.ok) return;

    inFlightRef.current = true;
    setSavingCategory(true);
    setCategoryModalError(null);
    setCategoryFieldErrors({});
    try {
      if (editingCategory) {
        await catalogApi.updateCategory(editingCategory.id, validation.payload);
        showToast('Categoría actualizada', 'success');
      } else {
        await catalogApi.createCategory(validation.payload);
        showToast('Categoría creada', 'success');
      }

      setConfirmDeactivateCategory(false);
      setCategoryModalOpen(false);
      await loadCategoriesAndTaxes();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setCategoryFieldErrors(extractFieldErrors(err.details));
        setCategoryModalError(err.message);
      } else {
        setCategoryModalError('No fue posible guardar la categoría.');
      }
    } finally {
      inFlightRef.current = false;
      setSavingCategory(false);
    }
  };

  const handleCategoryFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validation = validateCategoryClient();
    if (!validation.ok) return;

    if (
      editingCategory &&
      editingCategory.activo &&
      !categoryActive &&
      editingCategory.total_productos > 0
    ) {
      setConfirmDeactivateCategory(true);
      return;
    }

    void executeSaveCategory();
  };

  const hasActiveFilters = Boolean(debouncedSearch || categoryFilter || statusFilter !== '1');
  const clearFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setCategoryFilter('');
    setStatusFilter('1');
    setOffset(0);
  };

  // Opciones de impuesto: activos para nuevos productos, y preserva el inactivo actual si se edita
  const availableTaxesForForm = useMemo(() => {
    const activeOnes = taxes.filter((t) => t.activo);
    if (editingProduct) {
      const current = taxes.find((t) => t.id === editingProduct.impuesto_id);
      if (current && !current.activo) {
        return [...activeOnes, current];
      }
    }
    return activeOnes;
  }, [taxes, editingProduct]);

  const pageStart = totalProducts === 0 ? 0 : offset + 1;
  const pageEnd = Math.min(offset + products.length, totalProducts);
  const canPrevPage = offset > 0;
  const canNextPage = offset + PAGE_SIZE < totalProducts;

  return (
    <div className="flex flex-col gap-5">
      <div data-tour="catalog-header">
        <ScreenHeader
          title="Catálogo"
          subtitle="Gestiona productos, tarifas detal y mayor, categorías e imágenes del comercio."
        subTabs={[
          { id: 'productos', label: `Productos (${totalProducts})` },
          { id: 'categorias', label: `Categorías (${categories.length})` },
        ]}
        activeSubTab={activeTab}
        onSelectSubTab={(id) => setActiveTab(id as 'productos' | 'categorias')}
      />
      </div>

      {activeTab === 'productos' && (
        <section className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
          <h2 id="catalog-products-heading" className="sr-only">
            Listado de productos
          </h2>

          <SearchFilterBar
            searchValue={searchInput}
            onSearchChange={setSearchInput}
            searchPlaceholder="Buscar por nombre, SKU o código de barras..."
            filters={
              <>
                <select
                  aria-label="Filtrar por categoría"
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setOffset(0);
                  }}
                  className="min-h-[44px] rounded-md border border-line-strong bg-surface px-3 py-2 text-[13px] text-ink-primary focus:border-line-focus"
                >
                  <option value="">Todas las categorías</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={String(cat.id)}>
                      {cat.nombre}
                      {!cat.activo ? ' (inactiva)' : ''}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filtrar por estado"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setOffset(0);
                  }}
                  className="min-h-[44px] rounded-md border border-line-strong bg-surface px-3 py-2 text-[13px] text-ink-primary focus:border-line-focus"
                >
                  <option value="1">Solo activos</option>
                  <option value="">Todos los estados</option>
                  <option value="0">Solo inactivos</option>
                </select>

                {hasActiveFilters && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="min-h-[44px]"
                    onClick={clearFilters}
                  >
                    Limpiar filtros
                  </Button>
                )}
              </>
            }
            action={
              canManageCatalog ? (
                <Button
                  variant="primary"
                  size="md"
                  className="min-h-[44px]"
                  leftIcon={<PlusIcon size={16} />}
                  onClick={openCreateProduct}
                >
                  Nuevo producto
                </Button>
              ) : undefined
            }
          />

          <p role="status" aria-live="polite" className="sr-only">
            {loadingProducts ? 'Cargando productos' : `${totalProducts} productos encontrados`}
          </p>

          {loadingProducts && (
            <div className="p-5">
              <StateView kind="loading" title="Cargando productos" skeletonLines={3} />
            </div>
          )}

          {!loadingProducts && productsError && (
            <div className="p-5">
              <StateView
                kind="error"
                title="No se pudo cargar el catálogo"
                description={productsError}
                actionLabel="Reintentar"
                onAction={() => void loadProducts()}
              />
            </div>
          )}

          {!loadingProducts && !productsError && products.length === 0 && (
            <div className="p-5">
              <StateView
                kind="empty"
                title={
                  hasActiveFilters
                    ? 'No hay productos que coincidan con el filtro'
                    : 'Todavía no hay productos registrados'
                }
                description={
                  hasActiveFilters
                    ? 'Limpia los filtros o busca con otro nombre, SKU o código de barras.'
                    : 'Crea el primer producto del comercio con su precio en USD y categoría.'
                }
                actionLabel={
                  hasActiveFilters
                    ? 'Limpiar filtros'
                    : canManageCatalog
                      ? 'Crear primer producto'
                      : undefined
                }
                onAction={
                  hasActiveFilters
                    ? clearFilters
                    : canManageCatalog
                      ? openCreateProduct
                      : undefined
                }
              />
            </div>
          )}

          {!loadingProducts && !productsError && products.length > 0 && (
            <>
              {!isSmUp ? (
                <div className="grid grid-cols-1 gap-3 p-3">
                  {products.map((item) => {
                    const thumbUrl = resolveMediaUrl(item.ruta_imagen_miniatura);
                    const isZeroPrice = !decIsPositive(item.precio_detal_usd, 4);
                    const alertQty = item.alerta_inventario_minimo ?? '0.000';
                    const isLowStock =
                      item.controla_inventario &&
                      decIsPositive(alertQty, 3) &&
                      decCompare(item.stock_actual, alertQty, 3) <= 0;

                    return (
                      <DataCard
                        key={item.id}
                        media={
                          thumbUrl ? (
                            <img
                              src={thumbUrl}
                              alt=""
                              width={40}
                              height={40}
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <PackageIcon size={16} className="text-ink-muted" />
                          )
                        }
                        title={item.nombre}
                        subtitle={`${item.sku}${item.categoria_nombre ? ` (${item.categoria_nombre})` : ''}`}
                        badge={
                          isZeroPrice ? (
                            <StatusBadge variant="warning">Sin precio</StatusBadge>
                          ) : (
                            <StatusBadge variant={item.activo ? 'success' : 'neutral'}>
                              {item.activo ? 'Activo' : 'Inactivo'}
                            </StatusBadge>
                          )
                        }
                        fields={[
                          {
                            label: 'Precio detal',
                            value: (
                              <span className="flex flex-col">
                                <span>{formatUSD(item.precio_detal_usd)}</span>
                                <span className="text-[11px] font-medium text-ink-secondary">
                                  {item.precio_detal_ves
                                    ? formatVES(item.precio_detal_ves)
                                    : 'Sin tasa BCV'}
                                </span>
                              </span>
                            ),
                          },
                          {
                            label: 'Existencia',
                            value: item.controla_inventario ? (
                              <span className={isLowStock ? 'text-status-warning' : ''}>
                                {formatStockQty(item.stock_actual, item.permite_cantidad_decimal)}{' '}
                                {item.unidad_medida}
                              </span>
                            ) : (
                              'Sin control'
                            ),
                            alignRight: true,
                          },
                        ]}
                        actions={
                          canManageCatalog ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              className="min-h-[44px]"
                              aria-label={`Editar ${item.nombre}`}
                              leftIcon={<EditIcon size={16} />}
                              onClick={() => openEditProduct(item)}
                            >
                              Editar
                            </Button>
                          ) : undefined
                        }
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table
                    aria-labelledby="catalog-products-heading"
                    className="w-full border-collapse text-left text-[13px]"
                  >
                    <thead>
                      <tr className="border-b border-line-subtle bg-subtle text-[12px] font-semibold text-ink-secondary">
                        <th scope="col" className="px-3 py-3">Producto</th>
                        <th scope="col" className="hidden px-3 py-3 lg:table-cell">Categoría</th>
                        <th scope="col" className="px-3 py-3 text-right">Detal (USD / Bs)</th>
                        <th scope="col" className="hidden px-3 py-3 text-right xl:table-cell">
                          Mayor (USD)
                        </th>
                        {isAdmin && (
                          <th scope="col" className="hidden px-3 py-3 text-right xl:table-cell">
                            Costo / ganancia
                          </th>
                        )}
                        <th scope="col" className="px-3 py-3 text-right">Existencia</th>
                        <th scope="col" className="px-3 py-3">Estado</th>
                        {canManageCatalog && (
                          <th scope="col" className="px-3 py-3 text-right">Acciones</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-subtle">
                      {products.map((item) => {
                        const thumbUrl = resolveMediaUrl(item.ruta_imagen_miniatura);
                        const isZeroPrice = !decIsPositive(item.precio_detal_usd, 4);
                        const markup =
                          item.recargo_detal_porcentaje ?? item.margen_detal_porcentaje ?? null;
                        const grossMargin = item.margen_venta_detal_porcentaje ?? null;
                        const alertQty = item.alerta_inventario_minimo ?? '0.000';
                        const isLowStock =
                          item.controla_inventario &&
                          decIsPositive(alertQty, 3) &&
                          decCompare(item.stock_actual, alertQty, 3) <= 0;

                        return (
                          <tr key={item.id} className="hover:bg-canvas">
                            <td className="max-w-[260px] px-3 py-2.5">
                              <div className="flex items-center gap-2.5">
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-line-subtle bg-canvas">
                                  {thumbUrl ? (
                                    <img
                                      src={thumbUrl}
                                      alt=""
                                      width={40}
                                      height={40}
                                      loading="lazy"
                                      className="h-full w-full object-cover"
                                    />
                                  ) : (
                                    <PackageIcon size={16} className="text-ink-muted" />
                                  )}
                                </div>

                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-ink-primary" title={item.nombre}>
                                    {item.nombre}
                                  </p>
                                  <p className="truncate font-mono text-[11px] text-ink-secondary">
                                    {item.sku}
                                    {item.codigo_barras ? ` / ${item.codigo_barras}` : ''}
                                  </p>
                                  <p className="text-[11px] text-ink-secondary lg:hidden">
                                    {item.categoria_nombre ?? 'Sin categoría'} - {item.impuesto_codigo}
                                  </p>
                                </div>
                              </div>
                            </td>

                            <td className="hidden px-3 py-2.5 lg:table-cell">
                              <p className="font-medium text-ink-primary">
                                {item.categoria_nombre ?? 'Sin categoría'}
                              </p>
                              <p className="text-[11px] font-medium text-ink-secondary">
                                {item.impuesto_codigo}
                              </p>
                            </td>

                            <td className="px-3 py-2.5 text-right tabular-nums">
                              {isZeroPrice ? (
                                <StatusBadge variant="warning">Sin precio</StatusBadge>
                              ) : (
                                <>
                                  <p className="font-semibold text-ink-primary">
                                    {formatUSD(item.precio_detal_usd)}
                                  </p>
                                  <p className="text-[12px] font-medium text-ink-secondary">
                                    {item.precio_detal_ves
                                      ? formatVES(item.precio_detal_ves)
                                      : 'Sin tasa BCV'}
                                  </p>
                                </>
                              )}
                              {item.precio_mayor_usd && (
                                <p className="text-[11px] text-ink-secondary xl:hidden">
                                  Mayor {formatUSD(item.precio_mayor_usd)}
                                </p>
                              )}
                            </td>

                            <td className="hidden px-3 py-2.5 text-right tabular-nums xl:table-cell">
                              {item.precio_mayor_usd ? (
                                <>
                                  <p className="font-semibold text-ink-primary">
                                    {formatUSD(item.precio_mayor_usd)}
                                  </p>
                                  <p className="text-[11px] text-ink-secondary">
                                    Desde {item.cantidad_minima_mayor} {item.unidad_medida}
                                  </p>
                                </>
                              ) : (
                                <span className="text-[12px] text-ink-secondary">—</span>
                              )}
                            </td>

                            {isAdmin && (
                              <td className="hidden px-3 py-2.5 text-right tabular-nums xl:table-cell">
                                <p className="font-medium text-ink-primary">
                                  {item.costo_usd !== undefined ? formatUSD(item.costo_usd) : '—'}
                                </p>
                                {markup !== null && (
                                  <p
                                    className={`text-[11px] font-semibold ${
                                      decIsNegative(markup, 2)
                                        ? 'text-status-danger'
                                        : 'text-ink-secondary'
                                    }`}
                                  >
                                    Rec. {formatPercent(markup)}
                                    {grossMargin !== null ? ` / Mgn. ${grossMargin}%` : ''}
                                  </p>
                                )}
                              </td>
                            )}

                            <td className="px-3 py-2.5 text-right tabular-nums">
                              {item.controla_inventario ? (
                                <span
                                  className={`font-medium ${
                                    isLowStock ? 'text-status-warning' : 'text-ink-primary'
                                  }`}
                                >
                                  {formatStockQty(item.stock_actual, item.permite_cantidad_decimal)}{' '}
                                  <span className="text-[11px] text-ink-secondary">
                                    {item.unidad_medida}
                                  </span>
                                </span>
                              ) : (
                                <span className="text-[12px] text-ink-secondary">Sin control</span>
                              )}
                            </td>

                            <td className="px-3 py-2.5">
                              <StatusBadge variant={item.activo ? 'success' : 'neutral'}>
                                {item.activo ? 'Activo' : 'Inactivo'}
                              </StatusBadge>
                            </td>

                            {canManageCatalog && (
                              <td className="px-3 py-2.5 text-right">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="min-h-[40px]"
                                  aria-label={`Editar ${item.nombre}`}
                                  leftIcon={<EditIcon size={16} />}
                                  onClick={() => openEditProduct(item)}
                                >
                                  Editar
                                </Button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Paginación */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-subtle bg-canvas px-4 py-2.5 text-[12px] text-ink-secondary tabular-nums">
                <span>
                  Mostrando {pageStart}–{pageEnd} de {totalProducts} productos
                </span>
                {(canPrevPage || canNextPage) && (
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      className="min-h-[44px]"
                      disabled={!canPrevPage}
                      onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
                    >
                      Anterior
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="min-h-[44px]"
                      disabled={!canNextPage}
                      onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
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

      {activeTab === 'categorias' && (
        <section className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-subtle px-5 py-3.5">
            <div>
              <h2 id="catalog-categories-heading" className="text-[16px] font-bold text-ink-primary">
                Categorías del catálogo
              </h2>
              <p className="text-[13px] text-ink-secondary">
                Organiza los productos por departamento para agilizar búsquedas en caja.
              </p>
            </div>

            {canManageCatalog && (
              <Button
                variant="primary"
                size="md"
                className="min-h-[44px]"
                leftIcon={<PlusIcon size={16} />}
                onClick={openCreateCategory}
              >
                Nueva categoría
              </Button>
            )}
          </div>

          {loadingCategories && (
            <div className="p-5">
              <StateView kind="loading" skeletonLines={2} />
            </div>
          )}

          {!loadingCategories && categoriesError && (
            <div className="p-5">
              <StateView
                kind="error"
                title="No se pudieron cargar las categorías"
                description={categoriesError}
                actionLabel="Reintentar"
                onAction={() => void loadCategoriesAndTaxes()}
              />
            </div>
          )}

          {!loadingCategories && !categoriesError && categories.length === 0 && (
            <div className="p-5">
              <StateView
                kind="empty"
                title="Sin categorías creadas"
                description="Crea categorías como Víveres, Bebidas o Charcutería para clasificar tus productos."
                actionLabel={canManageCatalog ? 'Crear primera categoría' : undefined}
                onAction={canManageCatalog ? openCreateCategory : undefined}
              />
            </div>
          )}

          {!loadingCategories && !categoriesError && categories.length > 0 && (
            <>
              {!isSmUp ? (
                <div className="grid grid-cols-1 gap-3 p-3">
                  {categories.map((cat) => {
                    const parentName = cat.categoria_padre_id
                      ? categoryNameMap.get(cat.categoria_padre_id) ?? null
                      : null;
                    return (
                      <DataCard
                        key={cat.id}
                        title={cat.nombre}
                        subtitle={parentName ? `Subcategoría de ${parentName}` : 'Categoría principal'}
                        badge={
                          <StatusBadge variant={cat.activo ? 'success' : 'neutral'}>
                            {cat.activo ? 'Activa' : 'Inactiva'}
                          </StatusBadge>
                        }
                        fields={[
                          { label: 'Productos activos', value: String(cat.total_productos) },
                          { label: 'Orden', value: String(cat.orden), alignRight: true },
                        ]}
                        actions={
                          canManageCatalog ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              className="min-h-[44px]"
                              aria-label={`Editar categoría ${cat.nombre}`}
                              leftIcon={<EditIcon size={16} />}
                              onClick={() => openEditCategory(cat)}
                            >
                              Editar
                            </Button>
                          ) : undefined
                        }
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table
                    aria-labelledby="catalog-categories-heading"
                    className="w-full border-collapse text-left text-[14px]"
                  >
                    <thead>
                      <tr className="border-b border-line-subtle bg-subtle text-[12px] font-semibold text-ink-secondary">
                        <th scope="col" className="px-4 py-3">Nombre</th>
                        <th scope="col" className="px-4 py-3">Categoría padre</th>
                        <th scope="col" className="px-4 py-3 text-right">Orden</th>
                        <th scope="col" className="px-4 py-3 text-right">Productos activos</th>
                        <th scope="col" className="px-4 py-3">Estado</th>
                        {canManageCatalog && (
                          <th scope="col" className="px-4 py-3 text-right">Acciones</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-subtle">
                      {categories.map((cat) => {
                        const parentName = cat.categoria_padre_id
                          ? categoryNameMap.get(cat.categoria_padre_id) ?? '—'
                          : 'Raíz';
                        return (
                          <tr key={cat.id} className="h-12 hover:bg-canvas">
                            <td className="px-4 py-2.5 font-semibold text-ink-primary">
                              {cat.nombre}
                            </td>
                            <td className="px-4 py-2.5 text-[13px] text-ink-secondary">
                              {parentName}
                            </td>
                            <td className="px-4 py-2.5 text-right text-ink-secondary tabular-nums">
                              {cat.orden}
                            </td>
                            <td className="px-4 py-2.5 text-right font-medium text-ink-primary tabular-nums">
                              {cat.total_productos}
                            </td>
                            <td className="px-4 py-2.5">
                              <StatusBadge variant={cat.activo ? 'success' : 'neutral'}>
                                {cat.activo ? 'Activa' : 'Inactiva'}
                              </StatusBadge>
                            </td>
                            {canManageCatalog && (
                              <td className="px-4 py-2.5 text-right">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="min-h-[40px]"
                                  aria-label={`Editar categoría ${cat.nombre}`}
                                  leftIcon={<EditIcon size={16} />}
                                  onClick={() => openEditCategory(cat)}
                                >
                                  Editar
                                </Button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Modal Producto */}
      <FormModal
        isOpen={productModalOpen}
        title={editingProduct ? 'Editar producto' : 'Nuevo producto'}
        subtitle="Precios en dólares con conversión automática a bolívares según la tasa BCV vigente."
        onClose={() => setProductModalOpen(false)}
        onSubmit={handleProductFormSubmit}
        submitLabel={editingProduct ? 'Guardar cambios' : 'Crear producto'}
        isSubmitting={savingProduct}
        submitDisabled={Boolean(
          skuAvailability.error ||
            barcodeAvailability.error ||
            Object.keys(liveProductFieldErrors).length > 0,
        )}
        errorMessage={productModalError}
        maxWidthClass="max-w-[680px]"
      >
        {/* Imagen del producto */}
        <div className="flex flex-wrap items-center gap-4 border-b border-line-subtle pb-4">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line-subtle bg-canvas">
            {imagePreviewUrl ? (
              <img
                src={imagePreviewUrl}
                alt="Vista previa del producto"
                width={64}
                height={64}
                className="h-full w-full object-cover"
              />
            ) : (
              <PackageIcon size={20} className="text-ink-muted" />
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex min-h-[44px] max-w-full cursor-pointer items-center gap-2 rounded-md border border-line-strong bg-surface px-3 text-[13px] font-semibold text-ink-primary transition-colors hover:bg-subtle focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-line-focus">
                <UploadIcon size={16} className="shrink-0" />
                <span className="max-w-[240px] truncate">
                  {pendingImageFile ? pendingImageFile.name : 'Seleccionar imagen'}
                </span>
                <input
                  type="file"
                  accept="image/webp,image/png,image/jpeg"
                  onChange={handleImageFileChange}
                  className="sr-only"
                />
              </label>

              {pendingImageFile && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-h-[44px]"
                  leftIcon={<XIcon size={16} />}
                  onClick={clearPendingImage}
                >
                  Quitar
                </Button>
              )}
            </div>

            {imageError ? (
              <p role="alert" className="text-[12px] font-medium text-status-danger">
                {imageError}
              </p>
            ) : (
              <p className="text-[12px] text-ink-secondary">
                JPG, PNG o WebP (máximo 5 MB). Se optimiza automáticamente antes de subir.
              </p>
            )}
          </div>
        </div>

        {/* Identificación */}
        <div className="space-y-3">
          <h3 className="text-[13px] font-bold text-ink-primary">Identificación</h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <InputField
              label="SKU (referencia interna) *"
              maxLength={64}
              value={productForm.sku}
              onChange={(e) => {
                setProductForm((prev) => ({ ...prev, sku: e.target.value.toUpperCase() }));
                setProductFieldErrors((prev) => ({ ...prev, sku: '' }));
              }}
              error={productFieldErrors.sku || liveProductFieldErrors.sku || skuAvailability.error || null}
              hint={
                skuAvailability.isChecking
                  ? 'Verificando SKU...'
                  : skuAvailability.status === 'valid'
                    ? 'SKU disponible'
                    : undefined
              }
              placeholder="Ej. HAR-001"
              required
            />
            <InputField
              label="Código de barras (EAN/UPC)"
              maxLength={64}
              value={productForm.codigo_barras}
              onChange={(e) => {
                setProductForm((prev) => ({ ...prev, codigo_barras: e.target.value }));
                setProductFieldErrors((prev) => ({ ...prev, codigo_barras: '' }));
              }}
              error={
                productFieldErrors.codigo_barras ||
                barcodeAvailability.error ||
                null
              }
              placeholder="Opcional"
              hint={
                barcodeAvailability.isChecking
                  ? 'Verificando código...'
                  : barcodeAvailability.status === 'valid'
                    ? 'Código disponible'
                    : 'Puedes escanearlo desde el lector USB o el escáner móvil local'
              }
            />
          </div>

          <InputField
            label="Nombre del producto *"
            maxLength={180}
            value={productForm.nombre}
            onChange={(e) => {
              setProductForm((prev) => ({ ...prev, nombre: e.target.value }));
              setProductFieldErrors((prev) => ({ ...prev, nombre: '' }));
            }}
            error={productFieldErrors.nombre || null}
            placeholder="Ej. Harina de Maíz P.A.N. 1 kg"
            required
          />
        </div>

        {/* Clasificación */}
        <div className="space-y-3 border-t border-line-subtle pt-4">
          <h3 className="text-[13px] font-bold text-ink-primary">Clasificación</h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <SelectField
              label="Categoría"
              value={productForm.categoria_id}
              onChange={(e) => {
                setProductForm((prev) => ({ ...prev, categoria_id: e.target.value }));
                setProductFieldErrors((prev) => ({ ...prev, categoria_id: '' }));
              }}
              error={productFieldErrors.categoria_id || null}
              options={[
                { value: '', label: 'Sin categoría' },
                ...categories.map((c) => ({
                  value: String(c.id),
                  label: `${c.nombre}${!c.activo ? ' (inactiva)' : ''}`,
                })),
              ]}
            />

            <SelectField
              label="Impuesto (IVA) *"
              value={productForm.impuesto_id}
              onChange={(e) => {
                setProductForm((prev) => ({ ...prev, impuesto_id: e.target.value }));
                setProductFieldErrors((prev) => ({ ...prev, impuesto_id: '' }));
              }}
              error={productFieldErrors.impuesto_id || null}
              options={availableTaxesForForm.map((t) => ({
                value: String(t.id),
                label: `${t.nombre}${!t.activo ? ' (inactivo)' : ''}`,
              }))}
              required
            />

            <div>
              <InputField
                label="Unidad de medida *"
                maxLength={16}
                list="catalog-unit-options"
                value={productForm.unidad_medida}
                onChange={(e) => {
                  setProductForm((prev) => ({
                    ...prev,
                    unidad_medida: e.target.value.toUpperCase(),
                  }));
                  setProductFieldErrors((prev) => ({ ...prev, unidad_medida: '' }));
                }}
                error={productFieldErrors.unidad_medida || null}
                placeholder="UND, KG, LT"
                required
              />
              <datalist id="catalog-unit-options">
                {COMMON_UNITS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </div>
          </div>
        </div>

        {/* Precios y tarifas */}
        <div className="space-y-3 border-t border-line-subtle pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[13px] font-bold text-ink-primary">Precios y tarifas (USD)</h3>
            {livePricingPreview.retailVes && (
              <span className="text-[12px] font-semibold text-ink-secondary tabular-nums">
                Equivalente detal: {formatVES(livePricingPreview.retailVes)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {isAdmin && (
              <InputField
                label="Costo unitario (USD)"
                inputMode="decimal"
                tabular
                value={productForm.costo_usd}
                onChange={(e) => {
                  setProductForm((prev) => ({ ...prev, costo_usd: e.target.value }));
                  setProductFieldErrors((prev) => ({ ...prev, costo_usd: '' }));
                }}
                error={productFieldErrors.costo_usd || liveProductFieldErrors.costo_usd || null}
                hint="Visible solo para administradores"
              />
            )}

            <div className={!isAdmin ? 'sm:col-span-2' : ''}>
              <InputField
                label="Precio detal (USD)"
                inputMode="decimal"
                tabular
                value={productForm.precio_detal_usd}
                onChange={(e) => {
                  setProductForm((prev) => ({ ...prev, precio_detal_usd: e.target.value }));
                  setProductFieldErrors((prev) => ({ ...prev, precio_detal_usd: '' }));
                }}
                error={productFieldErrors.precio_detal_usd || liveProductFieldErrors.precio_detal_usd || null}
                hint="Puede guardarse en 0.00 como borrador; no se podrá facturar hasta asignar precio"
                placeholder="Ej. 1.6500"
              />
            </div>

            <InputField
              label="Precio mayor (USD, opcional)"
              inputMode="decimal"
              tabular
              value={productForm.precio_mayor_usd}
              onChange={(e) => {
                setProductForm((prev) => ({ ...prev, precio_mayor_usd: e.target.value }));
                setProductFieldErrors((prev) => ({ ...prev, precio_mayor_usd: '' }));
              }}
              error={productFieldErrors.precio_mayor_usd || liveProductFieldErrors.precio_mayor_usd || null}
              hint="Debe ser menor al detal y no inferior al costo"
              placeholder="Ej. 1.4500"
            />

            <InputField
              label="Cantidad mínima mayor"
              inputMode="decimal"
              tabular
              value={productForm.cantidad_minima_mayor}
              onChange={(e) => {
                setProductForm((prev) => ({
                  ...prev,
                  cantidad_minima_mayor: e.target.value,
                }));
                setProductFieldErrors((prev) => ({ ...prev, cantidad_minima_mayor: '' }));
              }}
              error={productFieldErrors.cantidad_minima_mayor || liveProductFieldErrors.cantidad_minima_mayor || null}
              placeholder="Ej. 6.000"
            />
          </div>

          {isAdmin && livePricingPreview.markupPct !== null && livePricingPreview.grossMarginPct !== null && (
            <div className="grid grid-cols-2 gap-3 rounded-md border border-line-subtle bg-canvas px-3.5 py-2.5 text-[12px] tabular-nums">
              <div>
                <p className="font-medium text-ink-secondary">Recargo sobre costo</p>
                <p
                  className={`text-[14px] font-bold ${
                    decIsNegative(livePricingPreview.markupPct, 2)
                      ? 'text-status-danger'
                      : 'text-ink-primary'
                  }`}
                >
                  {formatPercent(livePricingPreview.markupPct)}
                </p>
              </div>
              <div>
                <p className="font-medium text-ink-secondary">Margen sobre venta</p>
                <p
                  className={`text-[14px] font-bold ${
                    decIsNegative(livePricingPreview.grossMarginPct, 2)
                      ? 'text-status-danger'
                      : 'text-ink-primary'
                  }`}
                >
                  {formatPercent(livePricingPreview.grossMarginPct)}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Control e inventario */}
        <div className="space-y-3 border-t border-line-subtle pt-4">
          <h3 className="text-[13px] font-bold text-ink-primary">Control e inventario</h3>

          <div className="max-w-[260px]">
            <InputField
              label="Alerta de inventario mínimo"
              inputMode="decimal"
              tabular
              value={productForm.alerta_inventario_minimo}
              onChange={(e) => {
                setProductForm((prev) => ({
                  ...prev,
                  alerta_inventario_minimo: e.target.value,
                }));
                setProductFieldErrors((prev) => ({ ...prev, alerta_inventario_minimo: '' }));
              }}
              error={productFieldErrors.alerta_inventario_minimo || liveProductFieldErrors.alerta_inventario_minimo || null}
              hint="0 desactiva la alerta en el almacén principal"
              disabled={!productForm.controla_inventario}
            />
          </div>

          <fieldset className="flex flex-wrap gap-x-6 gap-y-1">
            <legend className="sr-only">Opciones del producto</legend>
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[14px] text-ink-primary">
              <input
                type="checkbox"
                checked={productForm.permite_cantidad_decimal}
                onChange={(e) =>
                  setProductForm((prev) => ({
                    ...prev,
                    permite_cantidad_decimal: e.target.checked,
                  }))
                }
                className="h-4 w-4 rounded-xs accent-brand-primary"
              />
              <span>Permite cantidad decimal (kg/litros)</span>
            </label>

            <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[14px] text-ink-primary">
              <input
                type="checkbox"
                checked={productForm.controla_inventario}
                onChange={(e) =>
                  setProductForm((prev) => ({
                    ...prev,
                    controla_inventario: e.target.checked,
                  }))
                }
                className="h-4 w-4 rounded-xs accent-brand-primary"
              />
              <span>Controla inventario</span>
            </label>

            <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[14px] text-ink-primary">
              <input
                type="checkbox"
                checked={productForm.activo}
                onChange={(e) =>
                  setProductForm((prev) => ({ ...prev, activo: e.target.checked }))
                }
                className="h-4 w-4 rounded-xs accent-brand-primary"
              />
              <span>Producto activo</span>
            </label>
          </fieldset>
        </div>
      </FormModal>

      {/* Modal Categoría */}
      <FormModal
        isOpen={categoryModalOpen}
        title={editingCategory ? 'Editar categoría' : 'Nueva categoría'}
        onClose={() => setCategoryModalOpen(false)}
        onSubmit={handleCategoryFormSubmit}
        submitLabel={editingCategory ? 'Guardar cambios' : 'Crear categoría'}
        isSubmitting={savingCategory}
        errorMessage={categoryModalError}
      >
        <InputField
          label="Nombre de la categoría *"
          maxLength={120}
          value={categoryName}
          onChange={(e) => {
            setCategoryName(e.target.value);
            setCategoryFieldErrors((prev) => ({ ...prev, nombre: '' }));
          }}
          error={categoryFieldErrors.nombre || null}
          placeholder="Ej. Víveres"
          required
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SelectField
            label="Categoría padre (opcional)"
            value={categoryParentId}
            onChange={(e) => {
              setCategoryParentId(e.target.value);
              setCategoryFieldErrors((prev) => ({ ...prev, categoria_padre_id: '' }));
            }}
            error={categoryFieldErrors.categoria_padre_id || null}
            options={[
              { value: '', label: 'Ninguna (raíz)' },
              ...categories
                .filter((c) => c.id !== editingCategory?.id)
                .map((c) => ({
                  value: String(c.id),
                  label: `${c.nombre}${!c.activo ? ' (inactiva)' : ''}`,
                })),
            ]}
          />

          <InputField
            label="Orden de visualización"
            type="number"
            min={0}
            step={1}
            tabular
            value={categoryOrder}
            onChange={(e) => {
              setCategoryOrder(e.target.value);
              setCategoryFieldErrors((prev) => ({ ...prev, orden: '' }));
            }}
            error={categoryFieldErrors.orden || null}
            hint="Menor número aparece primero en el listado"
          />
        </div>

        <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[14px] text-ink-primary">
          <input
            type="checkbox"
            checked={categoryActive}
            onChange={(e) => setCategoryActive(e.target.checked)}
            className="h-4 w-4 rounded-xs accent-brand-primary"
          />
          <span>Categoría activa</span>
        </label>
      </FormModal>

      <ConfirmDialog
        isOpen={confirmDeactivateProduct}
        title="Desactivar producto"
        description={`"${editingProduct?.nombre ?? ''}" dejará de aparecer en caja hasta que lo reactives.`}
        confirmLabel="Desactivar y guardar"
        isConfirming={savingProduct}
        onCancel={() => setConfirmDeactivateProduct(false)}
        onConfirm={() => void executeSaveProduct()}
      />

      <ConfirmDialog
        isOpen={confirmDeactivateCategory}
        title="Desactivar categoría"
        description={`"${editingCategory?.nombre ?? ''}" tiene ${editingCategory?.total_productos ?? 0} productos activos asociados. ¿Deseas desactivarla?`}
        confirmLabel="Desactivar y guardar"
        isConfirming={savingCategory}
        onCancel={() => setConfirmDeactivateCategory(false)}
        onConfirm={() => void executeSaveCategory()}
      />
    </div>
  );
}
