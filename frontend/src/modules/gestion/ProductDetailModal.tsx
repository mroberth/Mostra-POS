import {
  ActivityIcon,
  Button,
  EditIcon,
  Modal,
  PackageIcon,
  StatusBadge,
} from '../../design-system';
import type { ProductItem } from '../../shared/api/catalogApi';
import { resolveMediaUrl } from '../../shared/api/client';
import { Link } from '../../shared/router/Router';
import { decCompare, decIsPositive, decToVes } from '../../shared/utils/decimal';
import { formatPercentVE, formatQtyDisplay } from '../../shared/utils/localeVe';
import { formatUnitCostUSD, formatUSD, formatVES } from '../../shared/utils/money';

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
  return { label: `${formatQtyDisplay(qty)} ${p.unidad_medida || 'UND'}`, variant: 'success' };
}

export interface ProductDetailModalProps {
  product: ProductItem | null;
  bcvRate: string | null;
  isAdmin: boolean;
  onClose: () => void;
  onEdit: (product: ProductItem) => void;
}

/**
 * Modal de consulta rápida (solo lectura) con imagen ampliada, códigos, existencia,
 * precios USD/Bs., costo/margen (solo Admin) y accesos directos a Editar y Movimientos.
 */
export function ProductDetailModal({
  product,
  bcvRate,
  isAdmin,
  onClose,
  onEdit,
}: ProductDetailModalProps) {
  if (!product) {
    return null;
  }

  const imageUrl = resolveMediaUrl(product.ruta_imagen_grande ?? product.ruta_imagen_miniatura);
  const stockBadge = getStockBadge(product);
  const detalVes =
    product.precio_detal_ves ??
    (bcvRate && decIsPositive(bcvRate, 4) ? decToVes(product.precio_detal_usd, bcvRate, 2) : null);
  const mayorVes =
    product.precio_mayor_usd && decIsPositive(product.precio_mayor_usd, 4)
      ? (product.precio_mayor_ves ??
          (bcvRate && decIsPositive(bcvRate, 4)
            ? decToVes(product.precio_mayor_usd, bcvRate, 2)
            : null))
      : null;

  return (
    <Modal
      open={Boolean(product)}
      onClose={onClose}
      title={product.nombre}
      description={`Código ${product.sku}${product.categoria_nombre ? ` · ${product.categoria_nombre}` : ''}`}
      size="lg"
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2.5">
          <Link to="/gestion/movimientos" onClick={onClose}>
            <Button variant="secondary" size="md" leftIcon={<ActivityIcon size={16} />}>
              Movimientos
            </Button>
          </Link>

          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cerrar
            </Button>
            <Button
              variant="primary"
              leftIcon={<EditIcon size={16} />}
              onClick={() => {
                onClose();
                onEdit(product);
              }}
            >
              Editar producto
            </Button>
          </div>
        </div>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-[220px_minmax(0,1fr)] gap-5 items-start">
        {/* Foto ampliada sobre fondo neutro #F1F5F9 */}
        <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-subtle aspect-square flex items-center justify-center overflow-hidden p-3">
          {imageUrl ? (
            <img
              src={imageUrl}
              alt={product.nombre}
              className="h-full w-full object-contain"
            />
          ) : (
            <div className="flex flex-col items-center gap-2 text-ink-muted">
              <PackageIcon size={24} />
              <span className="text-[12px]">Sin foto</span>
            </div>
          )}
        </div>

        {/* Ficha detallada */}
        <div className="space-y-4 min-w-0">
          {/* Badges de estado */}
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge variant={product.activo ? 'success' : 'neutral'} dot>
              {product.activo ? 'Activo' : 'Inactivo'}
            </StatusBadge>
            <StatusBadge variant={stockBadge.variant} mono>
              Existencia: {stockBadge.label}
            </StatusBadge>
            {product.categoria_nombre && (
              <StatusBadge variant="neutral">{product.categoria_nombre}</StatusBadge>
            )}
          </div>

          {/* Precios Detal / Mayor */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-canvas p-3.5">
              <p className="text-[12px] font-medium text-ink-muted">Precio Detal</p>
              <p className="mt-1 text-[22px] font-bold font-mono text-ink-primary tabular-nums leading-tight">
                {formatUSD(product.precio_detal_usd)}
              </p>
              <p className="text-[12px] font-mono text-ink-secondary tabular-nums mt-0.5">
                {detalVes ? formatVES(detalVes) : 'Sin tasa BCV'}
              </p>
            </div>

            <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-canvas p-3.5">
              <p className="text-[12px] font-medium text-ink-muted">
                Precio Mayor
                {product.cantidad_minima_mayor && decIsPositive(product.cantidad_minima_mayor, 3)
                  ? ` (desde ${formatQtyDisplay(product.cantidad_minima_mayor)})`
                  : ''}
              </p>
              <p className="mt-1 text-[22px] font-bold font-mono text-brand-interactive tabular-nums leading-tight">
                {product.precio_mayor_usd && decIsPositive(product.precio_mayor_usd, 4)
                  ? formatUSD(product.precio_mayor_usd)
                  : '—'}
              </p>
              <p className="text-[12px] font-mono text-ink-secondary tabular-nums mt-0.5">
                {mayorVes ? formatVES(mayorVes) : 'No configurado'}
              </p>
            </div>
          </div>

          {/* Costo unitario y margen — exclusivo Admin */}
          {isAdmin && product.costo_usd !== undefined && (
            <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[12px] font-medium text-ink-muted">Costo unitario USD (Admin)</p>
                <p className="text-[16px] font-bold font-mono text-ink-primary tabular-nums">
                  {formatUnitCostUSD(product.costo_usd)}
                </p>
              </div>
              {product.margen_detal_porcentaje != null && (
                <div className="text-right">
                  <p className="text-[12px] font-medium text-ink-muted">Margen Detal</p>
                  <p className="text-[15px] font-bold font-mono text-status-success tabular-nums">
                    {formatPercentVE(product.margen_detal_porcentaje)}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Metadatos técnicos en español claro */}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-[13px] pt-1 border-t border-border-subtle">
            <div>
              <dt className="text-[11px] font-semibold text-ink-muted">Código</dt>
              <dd className="font-mono text-ink-primary tabular-nums">{product.sku}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold text-ink-muted">Código de barras</dt>
              <dd className="font-mono text-ink-primary tabular-nums">
                {product.codigo_barras || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold text-ink-muted">Impuesto (IVA)</dt>
              <dd className="text-ink-primary">
                {product.impuesto_nombre} ({formatPercentVE(product.impuesto_tasa, 0)})
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold text-ink-muted">Unidad de medida</dt>
              <dd className="font-mono text-ink-primary">{product.unidad_medida || 'UND'}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold text-ink-muted">Alerta por agotarse</dt>
              <dd className="font-mono text-ink-primary tabular-nums">
                {product.controla_inventario
                  ? formatQtyDisplay(product.alerta_inventario_minimo || '0')
                  : 'No aplica'}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold text-ink-muted">Venta fraccionada</dt>
              <dd className="text-ink-primary">
                {product.permite_cantidad_decimal ? 'Sí (permite decimales)' : 'No (unidades enteras)'}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </Modal>
  );
}
