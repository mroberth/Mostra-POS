import { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../../shared/api/client';
import {
  BanIcon,
  Button,
  ConfirmDialog,
  DataCard,
  DialogShell,
  PrinterIcon,
  RefreshIcon,
  ScreenHeader,
  SearchFilterBar,
  ShoppingCartIcon,
  StateView,
  StatusBadge,
  type StatusBadgeVariant,
  useToast,
} from '../../shared/components';
import { formatDateTimeVE, formatDateVE } from '../../shared/utils/localeVe';
import { formatRateBCV, formatUSD, formatVES } from '../../shared/utils/money';
import {
  quotesApi,
  type PreparedQuoteCart,
  type QuoteDetail,
  type QuoteStatus,
  type QuoteSummaryItem,
} from './quotesApi';

export interface QuotesViewProps {
  onLoadQuoteInPos: (prepared: PreparedQuoteCart) => void;
  onGoToPos: () => void;
}

const STATUS_META: Record<QuoteStatus, { label: string; variant: StatusBadgeVariant }> = {
  vigente: { label: 'Vigente', variant: 'success' },
  convertido: { label: 'Convertido', variant: 'brand' },
  vencido: { label: 'Vencido', variant: 'warning' },
  anulado: { label: 'Anulado', variant: 'danger' },
};

export function QuotesView({ onLoadQuoteInPos, onGoToPos }: QuotesViewProps) {
  const { showToast } = useToast();

  const [quotes, setQuotes] = useState<QuoteSummaryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [selectedDetail, setSelectedDetail] = useState<QuoteDetail | null>(null);
  const [loadingDetailId, setLoadingDetailId] = useState<number | null>(null);
  const [convertingId, setConvertingId] = useState<number | null>(null);
  const [voidTarget, setVoidTarget] = useState<QuoteDetail | null>(null);
  const [voiding, setVoiding] = useState(false);

  const loadQuotes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await quotesApi.list({
        q: search.trim() || undefined,
        estado: statusFilter || undefined,
        limite: 60,
      });
      setQuotes(res.data);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'No se pudieron cargar los presupuestos.',
      );
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadQuotes();
    }, 150);
    return () => window.clearTimeout(id);
  }, [loadQuotes]);

  const handleOpenDetail = async (quoteId: number) => {
    setLoadingDetailId(quoteId);
    try {
      const res = await quotesApi.getById(quoteId);
      setSelectedDetail(res.data);
    } catch (err) {
      showToast(
        err instanceof ApiClientError ? err.message : 'No se pudo cargar el presupuesto.',
        'error',
      );
    } finally {
      setLoadingDetailId(null);
    }
  };

  const handleConvert = async (quoteId: number) => {
    setConvertingId(quoteId);
    try {
      const res = await quotesApi.prepareForCart(quoteId);
      setSelectedDetail(null);
      if (res.data.productos_omitidos.length > 0) {
        showToast(
          `Se omitieron productos inactivos: ${res.data.productos_omitidos.join(', ')}`,
          'warning',
        );
      }
      onLoadQuoteInPos(res.data);
    } catch (err) {
      showToast(
        err instanceof ApiClientError
          ? err.message
          : 'No se pudo cargar el presupuesto en caja.',
        'error',
      );
    } finally {
      setConvertingId(null);
    }
  };

  const handleConfirmVoid = async () => {
    if (!voidTarget) return;
    setVoiding(true);
    try {
      const res = await quotesApi.voidQuote(voidTarget.id);
      setVoidTarget(null);
      setSelectedDetail(res.data);
      showToast(`Presupuesto ${res.data.numero_presupuesto} anulado`, 'success');
      void loadQuotes();
    } catch (err) {
      showToast(
        err instanceof ApiClientError ? err.message : 'No se pudo anular el presupuesto.',
        'error',
      );
    } finally {
      setVoiding(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="flex flex-col gap-5">
      <div data-tour="quotes-header">
        <ScreenHeader
          title="Presupuestos"
          subtitle="Cotizaciones en USD y bolívares con vigencia y conversión en 1 clic a venta."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="md"
                className="min-h-[44px]"
                leftIcon={<RefreshIcon size={16} />}
                onClick={() => void loadQuotes()}
              >
                Actualizar
              </Button>
              <Button
                variant="primary"
                size="md"
                className="min-h-[44px]"
                leftIcon={<ShoppingCartIcon size={16} />}
                onClick={onGoToPos}
              >
                Nuevo desde caja
              </Button>
            </div>
          }
        />
      </div>

      <div className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
        <SearchFilterBar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Buscar por número, cliente, cédula o RIF..."
          filters={
            <select
              aria-label="Filtrar presupuestos por estado"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="min-h-[44px] rounded-md border border-line-strong bg-surface px-3 py-2 text-[13px] text-ink-primary focus:border-line-focus"
            >
              <option value="">Todos los estados</option>
              <option value="vigente">Vigentes</option>
              <option value="convertido">Convertidos</option>
              <option value="vencido">Vencidos</option>
              <option value="anulado">Anulados</option>
            </select>
          }
        />

        {loading ? (
          <div className="p-6">
            <StateView
              kind="loading"
              title="Cargando presupuestos"
              description="Consultando cotizaciones guardadas."
            />
          </div>
        ) : error ? (
          <div className="p-6">
            <StateView
              kind="error"
              title="No se pudieron cargar los presupuestos"
              description={error}
              actionLabel="Reintentar"
              onAction={() => void loadQuotes()}
            />
          </div>
        ) : quotes.length === 0 ? (
          <div className="p-6">
            <StateView
              kind="empty"
              title="No hay presupuestos registrados"
              description="Arma un carrito en Ventas (POS) y pulsa «Cotizar» para emitir un presupuesto imprimible."
              actionLabel="Ir a Ventas (POS)"
              onAction={onGoToPos}
            />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 p-3 sm:hidden">
              {quotes.map((q) => {
                const badge = STATUS_META[q.estado];
                return (
                  <DataCard
                    key={q.id}
                    title={q.numero_presupuesto}
                    subtitle={`${q.cliente_nombre ?? 'Consumidor final'} · Vence ${formatDateVE(q.valido_hasta)}`}
                    badge={<StatusBadge variant={badge.variant}>{badge.label}</StatusBadge>}
                    fields={[
                      { label: 'Total USD', value: formatUSD(q.total_usd) },
                      { label: 'Total Bs', value: formatVES(q.total_ves) },
                    ]}
                    actions={
                      <>
                        <Button
                          variant="secondary"
                          size="sm"
                          className="min-h-[40px]"
                          isLoading={loadingDetailId === q.id}
                          onClick={() => void handleOpenDetail(q.id)}
                        >
                          Ver
                        </Button>
                        {(q.estado === 'vigente' || q.estado === 'vencido') && (
                          <Button
                            variant="primary"
                            size="sm"
                            className="min-h-[40px]"
                            isLoading={convertingId === q.id}
                            onClick={() => void handleConvert(q.id)}
                          >
                            Cargar en caja
                          </Button>
                        )}
                      </>
                    }
                  />
                );
              })}
            </div>

            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-line-subtle bg-subtle text-[12px] font-semibold text-ink-secondary">
                    <th scope="col" className="px-4 py-3">Número</th>
                    <th scope="col" className="px-4 py-3">Cliente</th>
                    <th scope="col" className="px-4 py-3">Válido hasta</th>
                    <th scope="col" className="px-4 py-3 text-right">Total USD</th>
                    <th scope="col" className="px-4 py-3 text-right">Total Bs (origen)</th>
                    <th scope="col" className="px-4 py-3">Estado</th>
                    <th scope="col" className="px-4 py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle tabular-nums">
                  {quotes.map((q) => {
                    const badge = STATUS_META[q.estado];
                    return (
                      <tr key={q.id} className="h-12 hover:bg-canvas">
                        <td className="px-4 py-2.5 font-mono font-semibold text-ink-primary">
                          {q.numero_presupuesto}
                        </td>
                        <td className="px-4 py-2.5">
                          <p className="font-medium text-ink-primary">
                            {q.cliente_nombre ?? 'Consumidor final'}
                          </p>
                          {q.cliente_documento && (
                            <p className="font-mono text-[11px] text-ink-secondary">
                              {q.cliente_documento}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-ink-secondary">
                          {formatDateVE(q.valido_hasta)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-ink-primary">
                          {formatUSD(q.total_usd)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-ink-secondary">
                          {formatVES(q.total_ves)}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge variant={badge.variant}>{badge.label}</StatusBadge>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex justify-end gap-1.5">
                            <Button
                              variant="secondary"
                              size="sm"
                              className="min-h-[38px]"
                              isLoading={loadingDetailId === q.id}
                              onClick={() => void handleOpenDetail(q.id)}
                            >
                              Ver
                            </Button>
                            {(q.estado === 'vigente' || q.estado === 'vencido') && (
                              <Button
                                variant="primary"
                                size="sm"
                                className="min-h-[38px]"
                                isLoading={convertingId === q.id}
                                onClick={() => void handleConvert(q.id)}
                              >
                                Cargar en caja
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Modal de detalle imprimible */}
      <DialogShell
        isOpen={selectedDetail !== null}
        title={selectedDetail ? `Presupuesto ${selectedDetail.numero_presupuesto}` : 'Presupuesto'}
        subtitle={
          selectedDetail
            ? `Emitido el ${formatDateTimeVE(selectedDetail.creado_en)} · Válido hasta ${formatDateVE(selectedDetail.valido_hasta)}`
            : undefined
        }
        headerBadge={
          selectedDetail ? (
            <StatusBadge variant={STATUS_META[selectedDetail.estado].variant}>
              {STATUS_META[selectedDetail.estado].label}
            </StatusBadge>
          ) : undefined
        }
        onClose={() => setSelectedDetail(null)}
        maxWidthClass="max-w-[640px]"
      >
        {selectedDetail && (
          <div className="flex flex-col">
            <div data-print-area className="space-y-4 p-5 text-[13px] tabular-nums">
              <div className="border-b border-line-subtle pb-3 text-center">
                <p className="text-[15px] font-bold text-ink-primary">
                  {selectedDetail.comercio.nombre}
                </p>
                {selectedDetail.comercio.rif && (
                  <p className="font-mono text-[12px] text-ink-secondary">
                    RIF: {selectedDetail.comercio.rif}
                  </p>
                )}
                <p className="mt-1 text-[12px] font-bold text-ink-primary">
                  PRESUPUESTO · {selectedDetail.numero_presupuesto}
                </p>
                <p className="text-[11px] text-ink-secondary">
                  Documento referencial sin validez fiscal · Válido hasta{' '}
                  {formatDateVE(selectedDetail.valido_hasta)}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <span className="text-ink-secondary">Cliente: </span>
                  <strong className="text-ink-primary">
                    {selectedDetail.cliente?.nombre ?? 'Consumidor final'}
                  </strong>
                  {selectedDetail.cliente?.documento_completo && (
                    <span className="ml-1 font-mono text-[12px] text-ink-secondary">
                      ({selectedDetail.cliente.documento_completo})
                    </span>
                  )}
                </div>
                <div className="sm:text-right">
                  <span className="text-ink-secondary">Tasa BCV origen: </span>
                  <strong className="text-ink-primary">
                    {formatRateBCV(selectedDetail.tasa_bcv)}
                  </strong>
                </div>
              </div>

              {selectedDetail.recalculo_tasa_actual.tasa_cambio &&
                selectedDetail.estado !== 'convertido' &&
                selectedDetail.estado !== 'anulado' && (
                  <div className="rounded-md border border-status-warning-border bg-status-warning-bg px-3 py-2 text-[12px] text-status-warning">
                    La tasa BCV cambió desde la emisión. Hoy (
                    <strong>{formatRateBCV(selectedDetail.recalculo_tasa_actual.tasa_bcv_actual)}</strong>
                    ) el equivalente estimado es{' '}
                    <strong>{formatVES(selectedDetail.recalculo_tasa_actual.total_ves_actual)}</strong>.
                  </div>
                )}

              <div className="overflow-hidden rounded-md border border-line-subtle">
                <table className="w-full border-collapse text-left text-[12px]">
                  <thead className="bg-subtle text-ink-secondary">
                    <tr>
                      <th className="px-3 py-2">Producto</th>
                      <th className="px-3 py-2 text-right">Cant.</th>
                      <th className="px-3 py-2 text-right">Unit. USD</th>
                      <th className="px-3 py-2 text-right">Total USD</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-subtle">
                    {selectedDetail.detalle.map((line) => (
                      <tr key={line.id}>
                        <td className="px-3 py-2 text-ink-primary">
                          {line.nombre_producto_historico}
                        </td>
                        <td className="px-3 py-2 text-right text-ink-secondary">
                          {line.cantidad}
                        </td>
                        <td className="px-3 py-2 text-right text-ink-secondary">
                          {formatUSD(line.precio_unitario_usd)}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-ink-primary">
                          {formatUSD(line.total_linea_usd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-1 rounded-md border border-line-subtle bg-canvas p-3">
                <div className="flex justify-between text-ink-secondary">
                  <span>Subtotal USD</span>
                  <span>{formatUSD(selectedDetail.subtotal_usd)}</span>
                </div>
                <div className="flex justify-between text-ink-secondary">
                  <span>IVA USD</span>
                  <span>{formatUSD(selectedDetail.impuesto_iva_usd)}</span>
                </div>
                <div className="flex justify-between border-t border-line-subtle pt-1.5 text-[15px] font-bold text-ink-primary">
                  <span>Total USD</span>
                  <span>{formatUSD(selectedDetail.total_usd)}</span>
                </div>
                <div className="flex justify-between text-[13px] font-semibold text-brand-interactive">
                  <span>Total Bs (origen)</span>
                  <span>{formatVES(selectedDetail.total_ves)}</span>
                </div>
              </div>

              {selectedDetail.notas && (
                <p className="text-[12px] text-ink-secondary">
                  <strong className="text-ink-primary">Notas: </strong>
                  {selectedDetail.notas}
                </p>
              )}

              {selectedDetail.venta_numero && (
                <p className="text-[12px] font-semibold text-status-success">
                  Convertido en venta {selectedDetail.venta_numero}.
                </p>
              )}
            </div>

            <div
              data-print-hide
              className="flex flex-wrap justify-between gap-2 border-t border-line-subtle bg-canvas px-5 py-3.5 print:hidden"
            >
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="md"
                  className="min-h-[44px]"
                  leftIcon={<PrinterIcon size={16} />}
                  onClick={handlePrint}
                >
                  Imprimir
                </Button>
                {(selectedDetail.estado === 'vigente' || selectedDetail.estado === 'vencido') && (
                  <Button
                    variant="danger"
                    size="md"
                    className="min-h-[44px]"
                    leftIcon={<BanIcon size={16} />}
                    onClick={() => setVoidTarget(selectedDetail)}
                  >
                    Anular
                  </Button>
                )}
              </div>

              {(selectedDetail.estado === 'vigente' || selectedDetail.estado === 'vencido') && (
                <Button
                  variant="primary"
                  size="md"
                  className="min-h-[44px]"
                  isLoading={convertingId === selectedDetail.id}
                  leftIcon={<ShoppingCartIcon size={16} />}
                  onClick={() => void handleConvert(selectedDetail.id)}
                >
                  Cargar en caja (1 clic)
                </Button>
              )}
            </div>
          </div>
        )}
      </DialogShell>

      <ConfirmDialog
        isOpen={voidTarget !== null}
        title="Anular presupuesto"
        description={`Se marcará ${voidTarget?.numero_presupuesto ?? ''} como anulado. No podrás cargarlo a caja después.`}
        confirmLabel="Anular presupuesto"
        variant="danger"
        isConfirming={voiding}
        onCancel={() => setVoidTarget(null)}
        onConfirm={() => void handleConfirmVoid()}
      />
    </div>
  );
}
