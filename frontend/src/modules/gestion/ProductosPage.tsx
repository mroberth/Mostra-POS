import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ActivityIcon,
  Button,
  DataCard,
  DataTable,
  EditIcon,
  EyeIcon,
  InputField,
  Modal,
  PlusIcon,
  ProductThumb,
  SearchIcon,
  SelectField,
  StatusBadge,
  UploadIcon,
  useToast,
  type DataTableColumn,
} from '../../design-system';
import {
  catalogApi,
  type CategoryItem,
  type ProductItem,
} from '../../shared/api/catalogApi';
import { ApiClientError, resolveMediaUrl } from '../../shared/api/client';
import { settingsApi, type TaxItem } from '../../shared/api/settingsApi';
import { Link } from '../../shared/router/Router';
import { decCompare, decIsPositive, decToVes } from '../../shared/utils/decimal';
import { prepareSingleWebpFormData, validateImageFile } from '../../shared/utils/imageWebp';
import { formatQtyDisplay, parseFlexibleDecimalInput } from '../../shared/utils/localeVe';
import { formatUnitCostUSD, formatUSD, formatVES } from '../../shared/utils/money';
import { useAuth } from '../auth/AuthContext';
import { GestionLayout } from './GestionLayout';
import { ProductDetailModal } from './ProductDetailModal';

interface ProductFormState {
  id: number | null;
  nombre: string;
  sku: string;
  codigo_barras: string;
  categoria_id: string;
  impuesto_id: string;
  unidad_medida: string;
  permite_cantidad_decimal: boolean;
  costo_usd: string;
  precio_detal_usd: string;
  precio_mayor_usd: string;
  cantidad_minima_mayor: string;
  alerta_inventario_minimo: string;
  controla_inventario: boolean;
  activo: boolean;
}

const EMPTY_FORM: ProductFormState = {
  id: null,
  nombre: '',
  sku: '',
  codigo_barras: '',
  categoria_id: '',
  impuesto_id: '',
  unidad_medida: 'UND',
  permite_cantidad_decimal: false,
  costo_usd: '0.0000',
  precio_detal_usd: '',
  precio_mayor_usd: '',
  cantidad_minima_mayor: '',
  alerta_inventario_minimo: '5',
  controla_inventario: true,
  activo: true,
};

function getStockBadge(p: ProductItem): {
  label: string;
  variant: 'success' | 'warning' | 'danger' | 'neutral';
} {
  if (!p.controla_inventario) return { label: 'Sin límite', variant: 'neutral' };
  const qty = p.stock_actual || '0';
  const alert = p.alerta_inventario_minimo || '0';
  if (decCompare(qty, '0', 3) <= 0) {
    return { label: `${formatQtyDisplay(qty)} · Sin existencia`, variant: 'danger' };
  }
  if (decIsPositive(alert, 3) && decCompare(qty, alert, 3) <= 0) {
    return { label: `${formatQtyDisplay(qty)} · Por agotarse`, variant: 'warning' };
  }
  return { label: formatQtyDisplay(qty), variant: 'success' };
}

const PAGE_SIZE = 20;

/**
 * Productos e inventario (09-gestion-productos.png).
 * Miniaturas 36×36 object-contain, Costo USD solo para Admin, Detal USD/Bs., Mayor USD,
 * alertas Por agotarse / Sin existencia y modal crear/editar con foto WebP.
 */
export function ProductosPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const isAdmin = user?.rol_codigo === 'admin';

  const [products, setProducts] = useState<ProductItem[]>([]);
  const [total, setTotal] = useState(0);
  const [bcvRate, setBcvRate] = useState<string | null>(null);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [taxes, setTaxes] = useState<TaxItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'alerta' | 'sin_existencia'>('todos');
  const [page, setPage] = useState(0);

  // Modal ver detalle
  const [viewingProduct, setViewingProduct] = useState<ProductItem | null>(null);

  // Modal crear/editar
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void catalogApi
      .listCategories(true, controller.signal)
      .then((res) => setCategories(res.data))
      .catch(() => {});
    void settingsApi
      .listTaxes(true, controller.signal)
      .then((res) => setTaxes(res.data))
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const loadProducts = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await catalogApi.listProducts({
          q: search,
          categoria_id: categoryFilter || undefined,
          limite: PAGE_SIZE,
          desplazamiento: page * PAGE_SIZE,
          signal,
        });
        if (!signal?.aborted) {
          setProducts(res.data.items);
          setTotal(res.data.total);
          setBcvRate(res.data.tasa_bcv_vigente);
        }
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : 'No se pudieron cargar los productos.');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [search, categoryFilter, page],
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void loadProducts(controller.signal);
    }, 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [loadProducts]);

  const filteredProducts = useMemo(() => {
    if (statusFilter === 'todos') return products;
    return products.filter((p) => {
      if (!p.controla_inventario) return false;
      const qty = p.stock_actual || '0';
      const alert = p.alerta_inventario_minimo || '0';
      if (statusFilter === 'sin_existencia') {
        return decCompare(qty, '0', 3) <= 0;
      }
      return decCompare(qty, '0', 3) > 0 && decIsPositive(alert, 3) && decCompare(qty, alert, 3) <= 0;
    });
  }, [products, statusFilter]);

  const openCreate = () => {
    const defaultTax = taxes.find((t) => t.por_defecto) ?? taxes[0];
    setForm({
      ...EMPTY_FORM,
      impuesto_id: defaultTax ? String(defaultTax.id) : '',
    });
    setFormError(null);
    setImageFile(null);
    setImagePreview(null);
    setModalOpen(true);
  };

  const openEdit = (p: ProductItem) => {
    setForm({
      id: p.id,
      nombre: p.nombre,
      sku: p.sku,
      codigo_barras: p.codigo_barras ?? '',
      categoria_id: p.categoria_id ? String(p.categoria_id) : '',
      impuesto_id: String(p.impuesto_id),
      unidad_medida: p.unidad_medida || 'UND',
      permite_cantidad_decimal: p.permite_cantidad_decimal,
      costo_usd: p.costo_usd ?? '0.0000',
      precio_detal_usd: p.precio_detal_usd,
      precio_mayor_usd: p.precio_mayor_usd ?? '',
      cantidad_minima_mayor: p.cantidad_minima_mayor ?? '',
      alerta_inventario_minimo: p.alerta_inventario_minimo ?? '0',
      controla_inventario: p.controla_inventario,
      activo: p.activo,
    });
    setFormError(null);
    setImageFile(null);
    setImagePreview(resolveMediaUrl(p.ruta_imagen_grande ?? p.ruta_imagen_miniatura));
    setModalOpen(true);
  };

  const handleImagePick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;
    const err = validateImageFile(file);
    if (err) {
      setFormError(err);
      return;
    }
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
    event.target.value = '';
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;

    const cleanName = form.nombre.trim();
    const cleanSku = form.sku.trim();
    const detal = parseFlexibleDecimalInput(form.precio_detal_usd, 4);
    const costo = parseFlexibleDecimalInput(form.costo_usd || '0', 4);
    const mayor = form.precio_mayor_usd.trim()
      ? parseFlexibleDecimalInput(form.precio_mayor_usd, 4)
      : null;
    const minMayor = form.cantidad_minima_mayor.trim()
      ? parseFlexibleDecimalInput(form.cantidad_minima_mayor, 3)
      : null;
    const alerta = parseFlexibleDecimalInput(form.alerta_inventario_minimo || '0', 3);

    if (!cleanName || !cleanSku) {
      setFormError('El nombre y el código del producto son obligatorios.');
      return;
    }
    if (!form.impuesto_id) {
      setFormError('Selecciona un tipo de IVA.');
      return;
    }
    if (detal === null || costo === null || alerta === null) {
      setFormError('Verifica los valores numéricos de precio, costo y alerta mínima.');
      return;
    }
    if (form.precio_mayor_usd.trim() && mayor === null) {
      setFormError('El precio Mayor no es válido.');
      return;
    }

    setFormError(null);
    setSaving(true);

    try {
      const payload = {
        categoria_id: form.categoria_id ? Number(form.categoria_id) : null,
        impuesto_id: Number(form.impuesto_id),
        sku: cleanSku,
        codigo_barras: form.codigo_barras.trim() || null,
        nombre: cleanName,
        unidad_medida: form.unidad_medida.trim() || 'UND',
        permite_cantidad_decimal: form.permite_cantidad_decimal,
        ...(isAdmin ? { costo_usd: costo } : {}),
        precio_detal_usd: detal,
        precio_mayor_usd: mayor,
        cantidad_minima_mayor: minMayor,
        controla_inventario: form.controla_inventario,
        activo: form.activo,
        alerta_inventario_minimo: alerta,
      };

      const saved = form.id
        ? await catalogApi.updateProduct(form.id, payload)
        : await catalogApi.createProduct(payload);

      if (imageFile) {
        const fd = await prepareSingleWebpFormData(imageFile, 'large', 600);
        const thumbFd = await prepareSingleWebpFormData(imageFile, 'thumb', 160);
        const combined = new FormData();
        const thumbBlob = thumbFd.get('thumb');
        const largeBlob = fd.get('large');
        if (thumbBlob instanceof Blob) combined.append('thumb', thumbBlob, 'thumb.webp');
        if (largeBlob instanceof Blob) combined.append('large', largeBlob, 'large.webp');
        await catalogApi.uploadProductImage(saved.data.id, combined);
      }

      setModalOpen(false);
      notify({
        variant: 'success',
        title: form.id ? 'Producto actualizado' : 'Producto creado',
        description: cleanName,
      });
      void loadProducts();
    } catch (err) {
      setFormError(
        err instanceof ApiClientError ? err.message : 'No se pudo guardar el producto.',
      );
    } finally {
      setSaving(false);
    }
  };

  const columns: DataTableColumn<ProductItem>[] = [
    {
      key: 'producto',
      header: 'Producto',
      render: (row) => (
        <div className="flex items-center gap-3 min-w-0">
          <ProductThumb
            src={resolveMediaUrl(row.ruta_imagen_miniatura ?? row.ruta_imagen_grande)}
            alt={row.nombre}
            size="sm"
          />
          <span className="font-semibold text-ink-primary truncate max-w-[260px]">
            {row.nombre}
          </span>
        </div>
      ),
    },
    {
      key: 'sku',
      header: 'Código',
      render: (row) => (
        <span className="font-mono text-[12px] text-ink-secondary tabular-nums">{row.sku}</span>
      ),
    },
    {
      key: 'categoria',
      header: 'Categoría',
      render: (row) => (
        <span className="text-[13px] text-ink-secondary">{row.categoria_nombre || '—'}</span>
      ),
    },
    ...(isAdmin
      ? [
          {
            key: 'costo',
            header: 'Costo USD (Admin)',
            align: 'right' as const,
            render: (row: ProductItem) => (
              <span className="font-mono text-[13px] text-ink-secondary tabular-nums">
                {row.costo_usd ? formatUnitCostUSD(row.costo_usd) : '—'}
              </span>
            ),
          },
        ]
      : []),
    {
      key: 'detal',
      header: 'Detal USD / Bs.',
      align: 'right',
      render: (row) => {
        const ves =
          row.precio_detal_ves ??
          (bcvRate && decIsPositive(bcvRate, 4) ? decToVes(row.precio_detal_usd, bcvRate, 2) : null);
        return (
          <span className="font-mono tabular-nums whitespace-nowrap">
            <strong className="text-ink-primary">{formatUSD(row.precio_detal_usd)}</strong>
            {ves && <span className="text-[12px] text-ink-muted"> / {formatVES(ves)}</span>}
          </span>
        );
      },
    },
    {
      key: 'mayor',
      header: 'Mayor USD',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-[13px] font-semibold text-brand-interactive tabular-nums">
          {row.precio_mayor_usd && decIsPositive(row.precio_mayor_usd, 4)
            ? formatUSD(row.precio_mayor_usd)
            : '—'}
        </span>
      ),
    },
    {
      key: 'existencia',
      header: 'Existencia',
      align: 'center',
      render: (row) => {
        const badge = getStockBadge(row);
        return <StatusBadge variant={badge.variant}>{badge.label}</StatusBadge>;
      },
    },
    {
      key: 'acciones',
      header: 'Acciones',
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            title="Ver detalles"
            aria-label={`Ver detalles de ${row.nombre}`}
            onClick={() => setViewingProduct(row)}
            className="h-8 w-8 rounded-[var(--radius-sm)] inline-flex items-center justify-center text-ink-secondary hover:bg-subtle hover:text-brand-interactive transition-colors cursor-pointer"
          >
            <EyeIcon size={16} />
          </button>
          <Link
            to="/gestion/movimientos"
            title="Movimientos de inventario"
            aria-label={`Movimientos de ${row.nombre}`}
            className="h-8 w-8 rounded-[var(--radius-sm)] inline-flex items-center justify-center text-ink-secondary hover:bg-subtle hover:text-brand-interactive transition-colors"
          >
            <ActivityIcon size={16} />
          </Link>
          <button
            type="button"
            title="Editar producto"
            aria-label={`Editar ${row.nombre}`}
            onClick={() => openEdit(row)}
            className="h-8 w-8 rounded-[var(--radius-sm)] inline-flex items-center justify-center text-ink-primary hover:bg-subtle hover:text-brand-interactive transition-colors cursor-pointer"
          >
            <EditIcon size={16} />
          </button>
        </div>
      ),
    },
  ];

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <GestionLayout
      title="Productos e inventario"
      subtitle="Catálogo maestro · Precios en USD con conversión BCV"
    >
      <div className="space-y-4">
        {/* Barra de búsqueda, filtros y acción única primaria */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="w-full sm:w-[270px]">
              <InputField
                placeholder="Buscar por nombre o código…"
                leftAdornment={<SearchIcon size={16} />}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
              />
            </div>

            <div className="w-[170px]">
              <SelectField
                aria-label="Filtrar por categoría"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(0);
                }}
              >
                <option value="">Categoría: Todas</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={String(cat.id)}>
                    {cat.nombre}
                  </option>
                ))}
              </SelectField>
            </div>

            <div className="w-[180px]">
              <SelectField
                aria-label="Filtrar por existencia"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'todos' | 'alerta' | 'sin_existencia')
                }
              >
                <option value="todos">Estado: Todos</option>
                <option value="alerta">Por agotarse</option>
                <option value="sin_existencia">Sin existencia</option>
              </SelectField>
            </div>

            <span className="text-[12px] text-ink-muted tabular-nums">
              {total} productos
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <Link to="/gestion/movimientos">
              <Button variant="secondary" size="md">
                Ajuste / Movimientos
              </Button>
            </Link>
            <Button
              variant="primary"
              size="md"
              leftIcon={<PlusIcon size={16} />}
              onClick={openCreate}
            >
              Nuevo producto
            </Button>
          </div>
        </div>

        {/* Tabla (escritorio) / DataCard (móvil < 640px) */}
        <DataTable
          columns={columns}
          rows={filteredProducts}
          rowKey={(r) => r.id}
          loading={loading}
          error={error}
          onRetry={() => void loadProducts()}
          emptyTitle="No se encontraron productos"
          emptyDescription="Cambia el filtro de búsqueda o crea tu primer producto."
          renderMobileCard={(row) => {
            const badge = getStockBadge(row);
            return (
              <DataCard
                title={row.nombre}
                subtitle={`Código ${row.sku}${row.categoria_nombre ? ` · ${row.categoria_nombre}` : ''}`}
                leading={
                  <ProductThumb
                    src={resolveMediaUrl(row.ruta_imagen_miniatura ?? row.ruta_imagen_grande)}
                    alt={row.nombre}
                    size="sm"
                  />
                }
                badge={{ label: badge.label, variant: badge.variant }}
                facts={[
                  { label: 'Detal', value: formatUSD(row.precio_detal_usd), mono: true },
                  {
                    label: isAdmin ? 'Costo USD' : 'Mayor',
                    value: isAdmin
                      ? formatUnitCostUSD(row.costo_usd ?? '0')
                      : row.precio_mayor_usd
                        ? formatUSD(row.precio_mayor_usd)
                        : '—',
                    mono: true,
                  },
                ]}
                actions={
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={<EyeIcon size={14} />}
                      onClick={() => setViewingProduct(row)}
                    >
                      Ver
                    </Button>
                    <Link to="/gestion/movimientos">
                      <Button variant="ghost" size="sm" leftIcon={<ActivityIcon size={14} />}>
                        Movimientos
                      </Button>
                    </Link>
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<EditIcon size={14} />}
                      onClick={() => openEdit(row)}
                    >
                      Editar
                    </Button>
                  </>
                }
              />
            );
          }}
        />

        {/* Paginación */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-[12px] text-ink-muted tabular-nums">
          <span>
            Mostrando {filteredProducts.length} de {total} productos
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              disabled={page <= 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              Anterior
            </Button>
            <span className="px-2 font-mono font-semibold text-ink-primary">
              {page + 1} / {totalPages}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={page + 1 >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            >
              Siguiente
            </Button>
          </div>
        </div>
      </div>

      {/* Modal ver detalle de producto */}
      <ProductDetailModal
        product={viewingProduct}
        bcvRate={bcvRate}
        isAdmin={isAdmin}
        onClose={() => setViewingProduct(null)}
        onEdit={(prod) => openEdit(prod)}
      />

      {/* Modal crear / editar producto */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={form.id ? 'Editar producto' : 'Nuevo producto'}
        description="Los precios comerciales se guardan en USD y se convierten automáticamente a Bs. con la tasa BCV."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" form="gestion-product-form" variant="primary" loading={saving}>
              Guardar producto
            </Button>
          </>
        }
      >
        <form
          id="gestion-product-form"
          onSubmit={(e) => void handleSave(e)}
          className="space-y-4"
        >
          {formError && (
            <p
              role="alert"
              className="rounded-[var(--radius-md)] border border-status-danger-border bg-status-danger-bg px-3.5 py-2.5 text-[13px] font-medium text-status-danger"
            >
              {formError}
            </p>
          )}

          {/* Foto WebP */}
          <div className="flex items-center gap-4 rounded-[var(--radius-lg)] border border-border-subtle bg-canvas p-3.5">
            <ProductThumb src={imagePreview} alt="Vista previa" size="lg" />
            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-semibold text-ink-primary">Foto del producto</p>
              <p className="text-[12px] text-ink-muted">
                PNG, JPG o WebP · Se optimiza en tu navegador antes de enviarse.
              </p>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleImagePick}
              className="hidden"
            />
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<UploadIcon size={14} />}
              onClick={() => fileRef.current?.click()}
            >
              Subir foto
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <InputField
              label="Nombre"
              required
              value={form.nombre}
              onChange={(e) => setForm((p) => ({ ...p, nombre: e.target.value }))}
              containerClassName="sm:col-span-2"
            />
            <InputField
              label="Código"
              required
              mono
              value={form.sku}
              onChange={(e) => setForm((p) => ({ ...p, sku: e.target.value }))}
            />
            <InputField
              label="Código de barras"
              mono
              value={form.codigo_barras}
              onChange={(e) => setForm((p) => ({ ...p, codigo_barras: e.target.value }))}
            />
            <SelectField
              label="Categoría"
              value={form.categoria_id}
              onChange={(e) => setForm((p) => ({ ...p, categoria_id: e.target.value }))}
            >
              <option value="">Sin categoría</option>
              {categories.map((cat) => (
                <option key={cat.id} value={String(cat.id)}>
                  {cat.nombre}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Impuesto (IVA)"
              required
              value={form.impuesto_id}
              onChange={(e) => setForm((p) => ({ ...p, impuesto_id: e.target.value }))}
            >
              {taxes.map((tax) => (
                <option key={tax.id} value={String(tax.id)}>
                  {tax.nombre} ({tax.tasa}%)
                </option>
              ))}
            </SelectField>

            {isAdmin && (
              <InputField
                label="Costo unitario USD (Admin)"
                mono
                inputMode="decimal"
                value={form.costo_usd}
                onChange={(e) => setForm((p) => ({ ...p, costo_usd: e.target.value }))}
              />
            )}
            <InputField
              label="Precio Detal USD"
              required
              mono
              inputMode="decimal"
              value={form.precio_detal_usd}
              onChange={(e) => setForm((p) => ({ ...p, precio_detal_usd: e.target.value }))}
            />
            <InputField
              label="Precio Mayor USD (opcional)"
              mono
              inputMode="decimal"
              value={form.precio_mayor_usd}
              onChange={(e) => setForm((p) => ({ ...p, precio_mayor_usd: e.target.value }))}
            />
            <InputField
              label="Cantidad mínima Mayor"
              mono
              inputMode="decimal"
              value={form.cantidad_minima_mayor}
              onChange={(e) => setForm((p) => ({ ...p, cantidad_minima_mayor: e.target.value }))}
            />
            <InputField
              label="Alerta por agotarse"
              mono
              inputMode="decimal"
              value={form.alerta_inventario_minimo}
              onChange={(e) => setForm((p) => ({ ...p, alerta_inventario_minimo: e.target.value }))}
            />
            <SelectField
              label="Unidad de medida"
              value={form.unidad_medida}
              onChange={(e) => setForm((p) => ({ ...p, unidad_medida: e.target.value }))}
            >
              <option value="UND">Unidad (UND)</option>
              <option value="KG">Kilogramo (KG)</option>
              <option value="LT">Litro (LT)</option>
              <option value="CAJA">Caja</option>
            </SelectField>
          </div>

          <div className="flex flex-wrap gap-5 pt-1 text-[13px]">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.controla_inventario}
                onChange={(e) =>
                  setForm((p) => ({ ...p, controla_inventario: e.target.checked }))
                }
              />
              <span>Controla existencia</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.permite_cantidad_decimal}
                onChange={(e) =>
                  setForm((p) => ({ ...p, permite_cantidad_decimal: e.target.checked }))
                }
              />
              <span>Permite decimales (peso/litro)</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.activo}
                onChange={(e) => setForm((p) => ({ ...p, activo: e.target.checked }))}
              />
              <span>Producto activo</span>
            </label>
          </div>
        </form>
      </Modal>
    </GestionLayout>
  );
}
