import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  Button,
  InputField,
  ProductThumb,
  SearchIcon,
  StateView,
  StatusBadge,
  XIcon,
} from '../../design-system';
import {
  catalogApi,
  type CategoryItem,
  type ProductItem,
} from '../../shared/api/catalogApi';
import { resolveMediaUrl } from '../../shared/api/client';
import { decCompare, decIsPositive } from '../../shared/utils/decimal';
import { formatQtyDisplay } from '../../shared/utils/localeVe';

function getStockStatus(p: ProductItem): {
  label: string;
  variant: 'success' | 'warning' | 'danger' | 'neutral';
} {
  if (!p.controla_inventario) {
    return { label: 'Sin límite', variant: 'neutral' };
  }
  const qty = p.stock_actual || '0';
  const alert = p.alerta_inventario_minimo || '0';
  if (decCompare(qty, '0', 3) <= 0) {
    return { label: `${formatQtyDisplay(qty)} · Sin existencia`, variant: 'danger' };
  }
  if (decIsPositive(alert, 3) && decCompare(qty, alert, 3) <= 0) {
    return { label: `${formatQtyDisplay(qty)} · Por agotarse`, variant: 'warning' };
  }
  return { label: `${formatQtyDisplay(qty)} ${p.unidad_medida || 'UND'}`, variant: 'success' };
}

export interface ProductSearchPickerProps {
  selectedProduct: ProductItem | null;
  onSelect: (product: ProductItem | null) => void;
  categories?: CategoryItem[];
  label?: string;
  required?: boolean;
  /** Si true, enfoca automáticamente el buscador al montar o limpiar selección */
  autoFocus?: boolean;
}

/**
 * Selector visual de producto reutilizable para Gestión (Movimientos, Compras, etc.).
 * - Búsqueda en vivo contra la API (nombre, código o código de barras).
 * - Escaneo directo con lector USB / QR (Enter busca coincidencia exacta por código).
 * - Filtro por categoría, miniaturas `object-contain` y existencia actual en tiempo real.
 */
export function ProductSearchPicker({
  selectedProduct,
  onSelect,
  categories = [],
  label = 'Producto',
  required = false,
  autoFocus = true,
}: ProductSearchPickerProps) {
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [items, setItems] = useState<ProductItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanFeedback, setScanFeedback] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [scanningExact, setScanningExact] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!selectedProduct && autoFocus) {
      window.setTimeout(() => searchInputRef.current?.focus(), 40);
    }
  }, [selectedProduct, autoFocus]);

  useEffect(() => {
    if (selectedProduct) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      setScanFeedback(null);
      void catalogApi
        .listProducts({
          q: query,
          categoria_id: categoryId || undefined,
          activo: '1',
          limite: 18,
          signal: controller.signal,
        })
        .then((res) => {
          if (!controller.signal.aborted) {
            setItems(res.data.items);
            setActiveIndex(0);
          }
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          setError(err instanceof Error ? err.message : 'No se pudieron buscar productos.');
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, categoryId, selectedProduct]);

  const handleChoose = (product: ProductItem) => {
    setScanFeedback(null);
    setQuery('');
    onSelect(product);
  };

  const handleSearchKeyDown = async (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (items.length > 0) {
        setActiveIndex((prev) => Math.min(items.length - 1, prev + 1));
      }
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (items.length > 0) {
        setActiveIndex((prev) => Math.max(0, prev - 1));
      }
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      const trimmed = query.trim();
      if (!trimmed) return;

      // 1) Intentar coincidencia exacta (código de barras / SKU / QR)
      setScanningExact(true);
      setScanFeedback(null);
      try {
        const res = await catalogApi.findByCode(trimmed, { silentErrorReport: true });
        handleChoose(res.data);
        return;
      } catch {
        // 2) Si no hay coincidencia exacta, seleccionar el resultado resaltado si existe
        const picked = items[activeIndex];
        if (picked) {
          handleChoose(picked);
          return;
        }
        setScanFeedback(`No encontramos ningún producto con el código "${trimmed}".`);
      } finally {
        setScanningExact(false);
      }
    }
  };

  if (selectedProduct) {
    const badge = getStockStatus(selectedProduct);
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-semibold text-ink-primary">
            {label}
            {required && <span className="text-status-danger ml-0.5">*</span>}
          </span>
        </div>

        <div className="rounded-[var(--radius-lg)] border border-brand-interactive bg-selected/50 p-3 flex items-center gap-3.5">
          <ProductThumb
            src={resolveMediaUrl(
              selectedProduct.ruta_imagen_miniatura ?? selectedProduct.ruta_imagen_grande,
            )}
            alt={selectedProduct.nombre}
            size="md"
          />

          <div className="flex-1 min-w-0">
            <p className="text-[14px] font-bold text-ink-primary truncate">
              {selectedProduct.nombre}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-ink-secondary">
              <span className="font-mono tabular-nums">Código: {selectedProduct.sku}</span>
              {selectedProduct.codigo_barras &&
                selectedProduct.codigo_barras !== selectedProduct.sku && (
                  <span className="font-mono tabular-nums text-ink-muted">
                    Barras: {selectedProduct.codigo_barras}
                  </span>
                )}
              {selectedProduct.categoria_nombre && (
                <span className="text-ink-muted">· {selectedProduct.categoria_nombre}</span>
              )}
            </div>
            <div className="mt-1.5">
              <StatusBadge variant={badge.variant} mono>
                Existencia: {badge.label}
              </StatusBadge>
            </div>
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => onSelect(null)}
            className="shrink-0"
          >
            Cambiar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <InputField
        ref={searchInputRef}
        label={label}
        required={required}
        placeholder="Buscar por nombre, código o escanea barras / QR…"
        leftAdornment={<SearchIcon size={16} />}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => void handleSearchKeyDown(e)}
        controlSize="pos"
        hint="Presiona Enter tras escanear un código o usa las flechas para elegir."
        rightAdornment={
          query ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setScanFeedback(null);
                searchInputRef.current?.focus();
              }}
              aria-label="Limpiar búsqueda"
              className="h-7 w-7 rounded-[var(--radius-xs)] inline-flex items-center justify-center text-ink-muted hover:bg-subtle hover:text-ink-primary cursor-pointer"
            >
              <XIcon size={14} />
            </button>
          ) : undefined
        }
      />

      {scanFeedback && (
        <p
          role="alert"
          className="rounded-[var(--radius-sm)] border border-status-warning-border bg-status-warning-bg px-3 py-2 text-[12px] font-medium text-status-warning"
        >
          {scanFeedback}
        </p>
      )}

      {categories.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setCategoryId('')}
            className={[
              'rounded-full border px-3 py-1 text-[12px] font-semibold whitespace-nowrap transition-colors cursor-pointer',
              categoryId === ''
                ? 'border-brand-primary bg-brand-primary text-brand-primary-fg'
                : 'border-border-subtle bg-surface text-ink-secondary hover:border-border-strong hover:text-ink-primary',
            ].join(' ')}
          >
            Todas
          </button>
          {categories.map((cat) => {
            const active = categoryId === String(cat.id);
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryId(active ? '' : String(cat.id))}
                className={[
                  'rounded-full border px-3 py-1 text-[12px] font-semibold whitespace-nowrap transition-colors cursor-pointer',
                  active
                    ? 'border-brand-primary bg-brand-primary text-brand-primary-fg'
                    : 'border-border-subtle bg-surface text-ink-secondary hover:border-border-strong hover:text-ink-primary',
                ].join(' ')}
              >
                {cat.nombre}
              </button>
            );
          })}
        </div>
      )}

      <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface overflow-hidden max-h-[260px] overflow-y-auto">
        {loading || scanningExact ? (
          <div className="p-3">
            <StateView status="loading" rows={3} />
          </div>
        ) : error ? (
          <div className="p-3">
            <StateView status="error" description={error} />
          </div>
        ) : items.length === 0 ? (
          <div className="p-4 text-center text-[13px] text-ink-muted">
            No encontramos productos coincidentes. Prueba con otro nombre, código o categoría.
          </div>
        ) : (
          <ul role="listbox" aria-label="Resultados de productos" className="divide-y divide-border-subtle">
            {items.map((product, index) => {
              const badge = getStockStatus(product);
              const isHighlighted = index === activeIndex;
              return (
                <li key={product.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={isHighlighted}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => handleChoose(product)}
                    className={[
                      'w-full px-3 py-2.5 flex items-center gap-3 text-left transition-colors cursor-pointer',
                      isHighlighted ? 'bg-selected' : 'bg-surface hover:bg-canvas',
                    ].join(' ')}
                  >
                    <ProductThumb
                      src={resolveMediaUrl(
                        product.ruta_imagen_miniatura ?? product.ruta_imagen_grande,
                      )}
                      alt={product.nombre}
                      size="sm"
                    />

                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-semibold text-ink-primary truncate">
                        {product.nombre}
                      </p>
                      <p className="text-[11px] font-mono text-ink-muted truncate tabular-nums">
                        {product.sku}
                        {product.codigo_barras && product.codigo_barras !== product.sku
                          ? ` · ${product.codigo_barras}`
                          : ''}
                        {product.categoria_nombre ? ` · ${product.categoria_nombre}` : ''}
                      </p>
                    </div>

                    <StatusBadge variant={badge.variant} mono className="shrink-0">
                      {badge.label}
                    </StatusBadge>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
