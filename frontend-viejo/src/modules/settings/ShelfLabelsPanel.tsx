import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  PrinterIcon,
  SearchIcon,
  SelectField,
  StateView,
  StatusBadge,
} from '../../shared/components';
import { encodeCode128B } from '../../shared/utils/barcodeSvg';
import { formatRateBCV, formatUSD, formatVES } from '../../shared/utils/money';
import { catalogApi } from '../catalog/catalogApi';
import type { ProductItem } from '../catalog/types';
import { settingsApi } from './settingsApi';

export interface ShelfLabelsPanelProps {
  merchantName?: string;
  defaultCurrency?: 'USD' | 'VES';
}

export function ShelfLabelsPanel({
  merchantName = '',
  defaultCurrency = 'USD',
}: ShelfLabelsPanelProps) {
  const [query, setQuery] = useState('');
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeRate, setActiveRate] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [currencyMode, setCurrencyMode] = useState<'USD' | 'VES'>(defaultCurrency);
  const [showWholesale, setShowWholesale] = useState(true);
  const [density, setDensity] = useState<'estandar' | 'compacta'>('estandar');

  const loadData = useCallback(async (searchText: string, signal?: AbortSignal) => {
    setLoading(true);
    try {
      const [prodRes, rateRes] = await Promise.all([
        catalogApi.listProducts({ q: searchText, limite: 40, activo: '1', signal }),
        settingsApi.getActiveRate(signal),
      ]);
      setProducts(prodRes.data.items);
      setActiveRate(rateRes.data?.tasa_ves ?? null);
    } catch {
      // Mantiene estado sin bloquear
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void loadData(query, controller.signal), 220);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, loadData]);

  const toggleProduct = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectedProducts = useMemo(() => {
    const set = new Set(selectedIds);
    return products.filter((p) => set.has(p.id));
  }, [products, selectedIds]);

  const handlePrintLabels = () => {
    document.documentElement.setAttribute('data-print-mode', 'labels');
    const cleanup = () => {
      document.documentElement.removeAttribute('data-print-mode');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
  };

  return (
    <section className="rounded-lg border border-line-subtle bg-surface p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-line-subtle pb-3 print:hidden">
        <div>
          <h2 className="text-[16px] font-bold text-ink-primary">
            Habladores y etiquetas de anaquel
          </h2>
          <p className="text-[13px] text-ink-secondary">
            Imprime etiquetas con código de barras Code 128 y precios USD / Bs actualizados a la tasa BCV vigente.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {activeRate && (
            <StatusBadge variant="brand">BCV {formatRateBCV(activeRate)}</StatusBadge>
          )}
          <Button
            type="button"
            variant="primary"
            size="md"
            className="min-h-[44px]"
            leftIcon={<PrinterIcon size={16} />}
            disabled={selectedProducts.length === 0}
            onClick={handlePrintLabels}
          >
            Imprimir habladores ({selectedProducts.length})
          </Button>
        </div>
      </div>

      {/* Controles y selección */}
      <div className="mb-5 grid grid-cols-1 gap-3 md:grid-cols-4 print:hidden">
        <div className="relative md:col-span-2">
          <SearchIcon
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar producto por nombre, SKU o código…"
            className="min-h-[44px] w-full rounded-md border border-line-strong bg-surface pl-9 pr-3 text-[14px] text-ink-primary placeholder:text-ink-muted focus:border-line-focus"
          />
        </div>
        <SelectField
          label=""
          aria-label="Moneda protagonista en hablador"
          value={currencyMode}
          onChange={(e) => setCurrencyMode(e.target.value === 'VES' ? 'VES' : 'USD')}
          options={[
            { value: 'USD', label: 'Destacar USD' },
            { value: 'VES', label: 'Destacar Bolívares' },
          ]}
        />
        <SelectField
          label=""
          aria-label="Tamaño de etiqueta"
          value={density}
          onChange={(e) => setDensity(e.target.value === 'compacta' ? 'compacta' : 'estandar')}
          options={[
            { value: 'estandar', label: 'Tamaño estándar' },
            { value: 'compacta', label: 'Tamaño compacto' },
          ]}
        />
      </div>

      <label className="mb-4 inline-flex min-h-[36px] cursor-pointer items-center gap-2 text-[13px] text-ink-secondary print:hidden">
        <input
          type="checkbox"
          checked={showWholesale}
          onChange={(e) => setShowWholesale(e.target.checked)}
          className="h-4 w-4 rounded-xs border border-line-strong"
        />
        <span>Mostrar precio al Mayor cuando aplique</span>
      </label>

      {/* Selector rápido */}
      <div className="mb-6 print:hidden">
        {loading ? (
          <StateView kind="loading" title="Cargando productos" skeletonLines={2} />
        ) : products.length === 0 ? (
          <StateView
            kind="empty"
            title="Sin resultados"
            description="Prueba con otro término para seleccionar habladores."
          />
        ) : (
          <div className="flex max-h-56 flex-wrap gap-2 overflow-y-auto rounded-lg border border-line-subtle bg-canvas p-3">
            {products.map((product) => {
              const checked = selectedIds.includes(product.id);
              return (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => toggleProduct(product.id)}
                  className={`min-h-[38px] cursor-pointer rounded-md border px-3 text-[12px] font-semibold transition-colors ${
                    checked
                      ? 'border-line-focus bg-brand-primary text-brand-primary-fg'
                      : 'border-line-subtle bg-surface text-ink-primary hover:bg-subtle'
                  }`}
                >
                  {checked ? '✓ ' : ''}
                  {product.nombre}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Área imprimible de habladores */}
      <div
        data-print-labels
        className={
          selectedProducts.length === 0
            ? 'print:hidden'
            : `grid gap-3 ${
                density === 'compacta'
                  ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'
                  : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
              }`
        }
      >
        {selectedProducts.length === 0 ? (
          <p className="text-[13px] text-ink-secondary">
            Selecciona uno o más productos arriba para previsualizar e imprimir sus habladores.
          </p>
        ) : (
          selectedProducts.map((product) => {
            const barcodeValue = (product.codigo_barras || product.sku || '').trim();
            const encoded = encodeCode128B(barcodeValue);
            const mainUsd = formatUSD(product.precio_detal_usd);
            const mainVes = product.precio_detal_ves ? formatVES(product.precio_detal_ves) : null;
            const hasWholesale =
              showWholesale &&
              Boolean(product.precio_mayor_usd) &&
              Boolean(product.cantidad_minima_mayor);

            return (
              <article
                key={product.id}
                className={`flex flex-col justify-between gap-2 rounded-lg border-2 border-ink-primary bg-surface ${
                  density === 'compacta' ? 'p-2.5' : 'p-4'
                }`}
              >
                <div className="space-y-0.5">
                  {merchantName && (
                    <p className="text-[11px] font-semibold text-ink-secondary">{merchantName}</p>
                  )}
                  <h3
                    className={`font-bold leading-tight text-ink-primary ${
                      density === 'compacta' ? 'line-clamp-2 text-[12px]' : 'line-clamp-2 text-[14px]'
                    }`}
                  >
                    {product.nombre}
                  </h3>
                </div>

                <div className="tabular-nums">
                  {currencyMode === 'USD' ? (
                    <>
                      <p
                        className={`font-bold leading-none text-ink-primary ${
                          density === 'compacta' ? 'text-[22px]' : 'text-[30px]'
                        }`}
                      >
                        {mainUsd}
                      </p>
                      {mainVes && (
                        <p className="mt-1 text-[13px] font-semibold text-ink-secondary">
                          {mainVes}
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <p
                        className={`font-bold leading-none text-ink-primary ${
                          density === 'compacta' ? 'text-[20px]' : 'text-[26px]'
                        }`}
                      >
                        {mainVes ?? mainUsd}
                      </p>
                      <p className="mt-1 text-[13px] font-semibold text-ink-secondary">
                        Ref. {mainUsd}
                      </p>
                    </>
                  )}
                  {hasWholesale && (
                    <p className="mt-1 rounded-sm bg-subtle px-1.5 py-0.5 text-[11px] font-semibold text-ink-primary">
                      Mayor desde {product.cantidad_minima_mayor}: {formatUSD(product.precio_mayor_usd!)}
                    </p>
                  )}
                </div>

                {encoded.bars.length > 0 && (
                  <div className="border-t border-line-subtle pt-1.5 text-center">
                    <svg
                      viewBox={`0 0 ${encoded.totalWidth} 36`}
                      className="mx-auto h-9 w-full max-w-[200px]"
                      preserveAspectRatio="none"
                      role="img"
                      aria-label={`Código de barras ${encoded.text}`}
                    >
                      {encoded.bars.map((bar, i) => (
                        <rect
                          key={i}
                          x={bar.x}
                          y={0}
                          width={bar.width}
                          height={36}
                          fill="currentColor"
                        />
                      ))}
                    </svg>
                    <p className="font-mono text-[10px] font-semibold text-ink-secondary">
                      {encoded.text}
                    </p>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
