import { useEffect, useState } from 'react';
import { resolveMediaUrl } from '../../shared/api/client';
import {
  Button,
  DialogShell,
  PrinterIcon,
  StatusBadge,
} from '../../shared/components';
import {
  defaultPrintAdapter,
  type PrintReceiptPayload,
} from '../../shared/printing/printAdapter';
import {
  buildWhatsAppShareUrl,
  renderReceiptPngBlob,
} from '../../shared/printing/ticketImage';
import { decIsPositive } from '../../shared/utils/decimal';
import { formatRateBCV, formatUSD, formatVES } from '../../shared/utils/money';
import { generateQrMatrix } from '../../shared/utils/qrSvg';
import { reportsApi } from '../reports/reportsApi';
import { PAYMENT_METHODS_META, type SaleDetail } from './types';

export interface ReceiptPreviewModalProps {
  sale: SaleDetail | null;
  onClose: () => void;
}

export function ReceiptPreviewModal({ sale, onClose }: ReceiptPreviewModalProps) {
  const [printing, setPrinting] = useState(false);
  const [rawPos80c, setRawPos80c] = useState<string | null>(null);
  const [showRaw42Cols, setShowRaw42Cols] = useState(false);
  const [printStatus, setPrintStatus] = useState<{
    kind: 'success' | 'warning';
    message: string;
  } | null>(null);

  useEffect(() => {
    setRawPos80c(null);
    setShowRaw42Cols(false);
    setPrintStatus(null);
  }, [sale?.id]);

  if (!sale) {
    return null;
  }

  const receipt: PrintReceiptPayload = sale.comprobante;
  const logoUrl = resolveMediaUrl(receipt.comercio.ruta_logo ?? null);
  const qrMatrix = receipt.qr?.url ? generateQrMatrix(receipt.qr.url) : null;
  const isBlockActive = (id: string, fallback = true): boolean => {
    const blocks = receipt.bloques_ticket;
    if (!blocks || blocks.length === 0) return fallback;
    const found = blocks.find((b) => b.id === id);
    return found ? Boolean(found.activo) : fallback;
  };

  const handleToggleRaw42 = async () => {
    if (showRaw42Cols) {
      setShowRaw42Cols(false);
      return;
    }
    setShowRaw42Cols(true);
    if (!rawPos80c) {
      try {
        const res = await reportsApi.getPos80cPreview(sale.id);
        setRawPos80c(res.data.texto_42_cols);
      } catch {
        setPrintStatus({
          kind: 'warning',
          message: 'No se pudo generar la vista de texto a 42 columnas desde el servidor.',
        });
      }
    }
  };

  const handleSendToAgent = async () => {
    setPrinting(true);
    setPrintStatus(null);
    const result = await defaultPrintAdapter.printReceipt(receipt);
    setPrinting(false);

    if (result.printed) {
      setPrintStatus({
        kind: 'success',
        message: 'Ticket enviado correctamente a la impresora térmica.',
      });
    } else {
      setPrintStatus({
        kind: 'warning',
        message:
          result.errorMessage ||
          'No se detectó el agente de impresión. Usa Vista navegador para imprimir.',
      });
    }
  };

  return (
    <DialogShell
      isOpen={Boolean(sale)}
      title={`Comprobante ${sale.numero_venta}`}
      subtitle={`Vista previa térmica (${receipt.columnas} columnas)`}
      headerBadge={
        <StatusBadge variant={sale.estado === 'completada' ? 'success' : 'danger'}>
          {sale.estado === 'completada' ? 'Completada' : 'Anulada'}
        </StatusBadge>
      }
      onClose={onClose}
      closeLabel="Cerrar comprobante"
      maxWidthClass="max-w-[480px]"
    >
      <div className="flex-1 space-y-3 overflow-y-auto bg-canvas p-4">
        {printStatus && (
          <div
            role={printStatus.kind === 'warning' ? 'alert' : 'status'}
            className={`rounded-md border px-3 py-2 text-[12px] font-medium ${
              printStatus.kind === 'success'
                ? 'border-status-success-border bg-status-success-bg text-status-success'
                : 'border-status-warning-border bg-status-warning-bg text-status-warning'
            }`}
          >
            {printStatus.message}
          </div>
        )}

        {sale.estado === 'anulada' && (
          <div
            role="alert"
            className="rounded-md border border-status-danger-border bg-status-danger-bg px-3 py-2 text-[12px] font-semibold text-status-danger"
          >
            Venta anulada: {sale.motivo_anulacion || 'Sin motivo'}
          </div>
        )}

        {showRaw42Cols ? (
          <pre
            data-print-area
            className="overflow-x-auto rounded-md border border-line-subtle bg-surface p-3 font-mono text-[11px] leading-snug text-ink-primary whitespace-pre"
          >
            {rawPos80c ?? 'Generando vista de texto a 42 columnas...'}
          </pre>
        ) : (
          <div
            data-print-area
            className="rounded-md border border-line-subtle bg-surface p-4 font-mono text-[12px] leading-relaxed text-ink-primary"
          >
            <div className="text-center">
              {isBlockActive('logo', false) && logoUrl && (
                <img
                  src={logoUrl}
                  alt={receipt.comercio.nombre}
                  className="mx-auto mb-2 max-h-12 max-w-32 object-contain grayscale contrast-200"
                />
              )}
              <p className="text-[13px] font-bold">{receipt.comercio.nombre}</p>
              {receipt.comercio.rif && <p>RIF: {receipt.comercio.rif}</p>}
              {receipt.comercio.direccion && <p>{receipt.comercio.direccion}</p>}
              {receipt.comercio.telefono && <p>Tel: {receipt.comercio.telefono}</p>}
              {isBlockActive('aviso_fiscal', true) && receipt.estado_fiscal !== 'impresa' && (
                <p className="mt-1 font-bold">DOCUMENTO NO FISCAL</p>
              )}
            </div>

            <div className="my-2 border-t border-dashed border-line-strong" />

            <div className="space-y-0.5 tabular-nums">
              <p>Ticket: {receipt.numero_venta}</p>
              <p>Fecha: {receipt.fecha_emision}</p>
              {isBlockActive('vendedor', true) && (
                <p>Vendedor: {receipt.vendedor || sale.cajero_nombre}</p>
              )}
              <p>Tasa BCV: {formatRateBCV(receipt.tasa_bcv)}</p>
              {receipt.cliente && (
                <p>
                  Cliente: {receipt.cliente.nombre} ({receipt.cliente.documento})
                </p>
              )}
            </div>

            <div className="my-2 border-t border-dashed border-line-strong" />

            <div className="space-y-1.5">
              {receipt.items.map((item, idx) => (
                <div key={`${item.sku}-${idx}`}>
                  <p className="font-semibold break-words">
                    {item.nombre} {item.exento ? '(E)' : ''}
                  </p>
                  <div className="flex flex-wrap justify-between gap-2 text-ink-secondary tabular-nums">
                    <span>
                      {item.cantidad} x {formatVES(item.precio_unitario_ves)}
                    </span>
                    <span className="font-semibold text-ink-primary">
                      {formatVES(item.total_linea_ves)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="my-2 border-t border-dashed border-line-strong" />

            <div className="space-y-0.5 tabular-nums">
              <div className="flex justify-between gap-2">
                <span>Subtotal</span>
                <span>{formatVES(receipt.totales.subtotal_ves)}</span>
              </div>
              {decIsPositive(receipt.totales.descuento_ves, 2) && (
                <div className="flex justify-between gap-2">
                  <span>Descuento</span>
                  <span>-{formatVES(receipt.totales.descuento_ves)}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span>IVA</span>
                <span>{formatVES(receipt.totales.impuesto_iva_ves)}</span>
              </div>
              {decIsPositive(receipt.totales.igtf_ves, 2) && (
                <div className="flex justify-between gap-2">
                  <span>IGTF</span>
                  <span>{formatVES(receipt.totales.igtf_ves)}</span>
                </div>
              )}
              <div className="mt-1 flex justify-between gap-2 border-t border-dashed border-line-strong pt-1 text-[13px] font-bold">
                <span>TOTAL Bs.</span>
                <span>{formatVES(receipt.totales.total_ves)}</span>
              </div>
              <div className="flex justify-between gap-2 text-ink-secondary">
                <span>Ref. USD</span>
                <span>{formatUSD(receipt.totales.total_usd)}</span>
              </div>
            </div>

            <div className="my-2 border-t border-dashed border-line-strong" />

            <div className="space-y-0.5 tabular-nums">
              <p className="font-semibold">Pagos y vueltos</p>
              {receipt.pagos.map((p, idx) => {
                const label = PAYMENT_METHODS_META[p.metodo_pago]?.label ?? p.metodo_pago;
                const amount = p.moneda === 'USD' ? formatUSD(p.monto) : formatVES(p.monto);
                return (
                  <div key={`${p.metodo_pago}-${idx}`} className="flex justify-between gap-2">
                    <span>
                      {p.tipo_operacion === 'vuelto' ? 'Vuelto - ' : ''}
                      {label}
                      {p.referencia ? ` (#${p.referencia})` : ''}
                    </span>
                    <span className="shrink-0">
                      {p.tipo_operacion === 'vuelto' ? '-' : ''}
                      {amount}
                    </span>
                  </div>
                );
              })}
            </div>

            {isBlockActive('ahorro_mayor', true) &&
              receipt.ahorro_mayor_ves &&
              decIsPositive(receipt.ahorro_mayor_ves, 2) && (
                <div className="my-2 flex justify-between gap-2 border-t border-dashed border-line-strong pt-2 font-semibold text-status-success tabular-nums">
                  <span>Ahorro Mayor (ref.)</span>
                  <span>{formatVES(receipt.ahorro_mayor_ves)}</span>
                </div>
              )}

            {isBlockActive('garantias_categoria', true) &&
              receipt.garantias_categoria &&
              receipt.garantias_categoria.length > 0 && (
                <>
                  <div className="my-2 border-t border-dashed border-line-strong" />
                  <div className="space-y-1 text-[11px] text-ink-secondary">
                    <p className="font-bold text-ink-primary">GARANTIA</p>
                    {receipt.garantias_categoria.map((txt, idx) => (
                      <p key={idx}>{txt}</p>
                    ))}
                  </div>
                </>
              )}

            {isBlockActive('qr', false) && receipt.qr?.url && (
              <>
                <div className="my-2 border-t border-dashed border-line-strong" />
                <div className="flex flex-col items-center gap-1 py-1">
                  {receipt.qr.etiqueta && (
                    <p className="text-center text-[11px] font-semibold">{receipt.qr.etiqueta}</p>
                  )}
                  {qrMatrix && (
                    <svg
                      viewBox={`0 0 ${qrMatrix.size + 4} ${qrMatrix.size + 4}`}
                      className="h-24 w-24 bg-surface"
                      role="img"
                      aria-label={`Código QR de ${receipt.qr.url}`}
                    >
                      {qrMatrix.modules.map((row, r) =>
                        row.map((dark, c) =>
                          dark ? (
                            <rect
                              key={`${r}-${c}`}
                              x={c + 2}
                              y={r + 2}
                              width="1"
                              height="1"
                              fill="currentColor"
                            />
                          ) : null,
                        ),
                      )}
                    </svg>
                  )}
                </div>
              </>
            )}

            {isBlockActive('pie_ticket', true) && receipt.comercio.pie_ticket && (
              <>
                <div className="my-2 border-t border-dashed border-line-strong" />
                <p className="text-center text-ink-secondary">{receipt.comercio.pie_ticket}</p>
              </>
            )}
          </div>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line-subtle bg-surface px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="min-h-[44px]"
            onClick={() => void handleToggleRaw42()}
          >
            {showRaw42Cols ? 'Vista diseño' : 'Texto 42 cols'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="min-h-[44px]"
            onClick={() => {
              const url = buildWhatsAppShareUrl(receipt, sale.cliente?.telefono ?? null);
              window.open(url, '_blank', 'noopener,noreferrer');
            }}
          >
            WhatsApp
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="min-h-[44px]"
            onClick={() => {
              void renderReceiptPngBlob(receipt)
                .then((blob) => {
                  const link = document.createElement('a');
                  link.href = URL.createObjectURL(blob);
                  link.download = `ticket-${receipt.numero_venta}.png`;
                  link.click();
                  window.setTimeout(() => URL.revokeObjectURL(link.href), 1500);
                })
                .catch(() => {
                  setPrintStatus({
                    kind: 'warning',
                    message: 'No se pudo exportar la imagen PNG del comprobante.',
                  });
                });
            }}
          >
            PNG
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="md"
            className="min-h-[44px]"
            onClick={() => window.print()}
          >
            Vista navegador
          </Button>
          <Button
            variant="primary"
            size="md"
            className="min-h-[44px]"
            isLoading={printing}
            leftIcon={<PrinterIcon size={16} />}
            onClick={() => void handleSendToAgent()}
          >
            Imprimir ticket
          </Button>
        </div>
      </div>
    </DialogShell>
  );
}
