import { useEffect, useState } from 'react';
import {
  Button,
  PackageIcon,
  PlusIcon,
  StarIcon,
  StatusBadge,
  XIcon,
} from '../../design-system';
import type { ProductItem } from '../../shared/api/catalogApi';
import { resolveMediaUrl } from '../../shared/api/client';
import { decCompare, decIsPositive, decToVes } from '../../shared/utils/decimal';
import { formatQtyDisplay } from '../../shared/utils/localeVe';
import { formatUSD, formatVES } from '../../shared/utils/money';

export interface ProductPhotoModalProps {
  product: ProductItem | null;
  bcvRate: string | null;
  isFavorite: boolean;
  onToggleFavorite: (productId: number) => void;
  onAddToCart: (product: ProductItem) => void;
  onClose: () => void;
}

function getStockBadge(product: ProductItem): {
  label: string;
  variant: 'success' | 'warning' | 'danger' | 'neutral';
} {
  if (!product.controla_inventario) {
    return { label: 'Sin límite', variant: 'neutral' };
  }
  const stock = product.stock_actual || '0.000';
  const alertMin = product.alerta_inventario_minimo || '0.000';
  if (decCompare(stock, '0.000', 3) <= 0) {
    return { label: 'Sin existencia', variant: 'danger' };
  }
  if (decIsPositive(alertMin, 3) && decCompare(stock, alertMin, 3) <= 0) {
    return { label: `Por agotarse · ${formatQtyDisplay(stock)}`, variant: 'warning' };
  }
  return { label: `Existencia ${formatQtyDisplay(stock)}`, variant: 'success' };
}

/**
 * Modal de Foto Ampliada del Producto (05-pos-modal-foto-producto.png).
 * Se abre con clic derecho, long-press tactil (450 ms) o icono lupa.
 */
export function ProductPhotoModal({
  product,
  bcvRate,
  isFavorite,
  onToggleFavorite,
  onAddToCart,
  onClose,
}: ProductPhotoModalProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [product?.id]);

  useEffect(() => {
    if (!product) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [product, onClose]);

  if (!product) {
    return null;
  }

  const imageUrl = resolveMediaUrl(product.ruta_imagen_grande ?? product.ruta_imagen_miniatura);
  const stockBadge = getStockBadge(product);
  const hasRate = Boolean(bcvRate && decIsPositive(bcvRate, 4));
  const detalVes =
    product.es_precio_fijo_ves && product.precio_fijo_ves
      ? product.precio_fijo_ves
      : hasRate && bcvRate
        ? decToVes(product.precio_detal_usd, bcvRate, 2)
        : product.precio_detal_ves;
  const hasWholesale = Boolean(product.precio_mayor_usd && decIsPositive(product.precio_mayor_usd, 4));
  const mayorVes =
    hasWholesale && product.precio_mayor_usd
      ? hasRate && bcvRate
        ? decToVes(product.precio_mayor_usd, bcvRate, 2)
        : product.precio_mayor_ves
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--overlay)' }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Detalle de ${product.nombre}`}
        className="w-full max-w-[700px] rounded-[var(--radius-xl)] border border-border-subtle bg-elevated shadow-[var(--shadow-modal)] overflow-hidden"
      >
        <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-[260px_1fr] gap-5 sm:gap-6 items-stretch">
          {/* Foto ampliada con object-contain */}
          <div className="relative h-[240px] sm:h-[260px] rounded-[var(--radius-lg)] border border-border-subtle bg-subtle flex items-center justify-center overflow-hidden p-4">
            {imageUrl && !imgFailed ? (
              <img
                src={imageUrl}
                alt={product.nombre}
                className="h-full w-full object-contain"
                onError={() => setImgFailed(true)}
              />
            ) : (
              <div className="flex flex-col items-center gap-2 text-ink-muted">
                <PackageIcon size={24} />
                <span className="text-[12px]">Sin imagen</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => onToggleFavorite(product.id)}
              aria-label={isFavorite ? 'Quitar de favoritos' : 'Guardar en favoritos'}
              title={isFavorite ? 'Quitar de favoritos' : 'Guardar en favoritos'}
              className={[
                'absolute top-2.5 right-2.5 h-9 w-9 rounded-full border flex items-center justify-center transition-colors cursor-pointer',
                isFavorite
                  ? 'border-brand-interactive bg-brand-accent-soft text-brand-interactive'
                  : 'border-border-subtle bg-surface text-ink-muted hover:text-ink-primary',
              ].join(' ')}
            >
              <StarIcon size={16} fill={isFavorite ? 'currentColor' : 'none'} />
            </button>
          </div>

          {/* Ficha tecnica y precios */}
          <div className="flex flex-col justify-between gap-4 min-w-0">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {product.categoria_nombre && (
                    <StatusBadge variant="neutral">{product.categoria_nombre}</StatusBadge>
                  )}
                  <StatusBadge variant={stockBadge.variant}>{stockBadge.label}</StatusBadge>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Cerrar detalle"
                  className="h-8 w-8 rounded-[var(--radius-sm)] inline-flex items-center justify-center text-ink-muted hover:bg-subtle hover:text-ink-primary cursor-pointer shrink-0 sm:hidden"
                >
                  <XIcon size={18} />
                </button>
              </div>

              <div>
                <h2 className="text-[22px] font-bold text-ink-primary leading-tight">
                  {product.nombre}
                </h2>
                <p className="mt-1 text-[12px] font-mono text-ink-muted tabular-nums">
                  Código {product.sku}
                  {product.codigo_barras && product.codigo_barras !== product.sku
                    ? ` · ${product.codigo_barras}`
                    : ''}
                </p>
              </div>

              {/* Bloque Detal / Mayor */}
              <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-canvas divide-y divide-border-subtle">
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-[13px] font-medium text-ink-secondary">
                    Detal{product.es_precio_fijo_ves ? ' (fijo Bs.)' : ''}
                  </span>
                  <div className="flex items-baseline gap-2.5 font-mono tabular-nums">
                    <span className="text-[20px] font-bold text-ink-primary">
                      {formatUSD(product.precio_detal_usd)}
                    </span>
                    {detalVes && (
                      <span className="text-[12px] text-ink-muted">{formatVES(detalVes)}</span>
                    )}
                  </div>
                </div>

                {hasWholesale && product.precio_mayor_usd ? (
                  <div className="px-4 py-3 flex items-center justify-between gap-3">
                    <span className="text-[13px] font-medium text-ink-secondary">
                      Mayor
                      {product.cantidad_minima_mayor &&
                      decIsPositive(product.cantidad_minima_mayor, 3)
                        ? ` (desde ${formatQtyDisplay(product.cantidad_minima_mayor)} uds)`
                        : ''}
                    </span>
                    <div className="flex items-baseline gap-2.5 font-mono tabular-nums">
                      <span className="text-[18px] font-bold text-brand-interactive">
                        {formatUSD(product.precio_mayor_usd)}
                      </span>
                      {mayorVes && (
                        <span className="text-[12px] text-ink-muted">{formatVES(mayorVes)}</span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="px-4 py-2.5 text-[12px] text-ink-muted">
                    Este producto se vende únicamente a precio Detal.
                  </div>
                )}
              </div>

              <p className="text-[12px] text-ink-muted">Clic fuera o Esc para cerrar</p>
            </div>

            {/* Acciones */}
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <Button variant="secondary" size="md" onClick={onClose}>
                Cerrar · Esc
              </Button>
              <Button
                variant="primary"
                size="md"
                leftIcon={<PlusIcon size={16} />}
                onClick={() => {
                  onAddToCart(product);
                  onClose();
                }}
              >
                Agregar al ticket
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
