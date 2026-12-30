import { useEffect, useState } from 'react';
import {
  Button,
  CheckIcon,
  FileTextIcon,
  PlusIcon,
  PrinterIcon,
  XIcon,
} from '../../design-system';
import { PAYMENT_METHODS_META, type SaleDetail } from '../../shared/api/salesApi';
import { defaultPrintAdapter } from '../../shared/printing/printAdapter';
import { decAdd, decIsPositive, decToUsd } from '../../shared/utils/decimal';
import { formatQtyDisplay } from '../../shared/utils/localeVe';
import { formatRateBCVCompact, formatUSD, formatVES } from '../../shared/utils/money';

export interface SaleSuccessModalProps {
  sale: SaleDetail | null;
  onNewSale: () => void;
  /** 'sale' (POS post-cobro) o 'preview' (consulta histórica en Ventas) */
  mode?: 'sale' | 'preview';
}

/**
 * Confirmación Pico-Final Venta Emitida (07-pos-venta-emitida.png).
 * Muestra vuelto destacado en 2 monedas, vista previa térmica POS-80C (80 mm),
 * envío a print-agent, Ver PDF (window.print) y + Nueva venta · F2 (o Cerrar en modo preview).
 */
export function SaleSuccessModal({
  sale,
  onNewSale,
  mode = 'sale',
}: SaleSuccessModalProps) {
  const isPreview = mode === 'preview';
  const [printing, setPrinting] = useState(false);
  const [printNotice, setPrintNotice] = useState<{
    kind: 'success' | 'warning';
    message: string;
  } | null>(null);

  useEffect(() => {
    setPrintNotice(null);
  }, [sale?.id]);

  // Atajos Esc -> Cerrar; F2 -> Nueva venta (solo en POS)
  useEffect(() => {
    if (!sale) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || (!isPreview && event.key === 'F2')) {
        event.preventDefault();
        event.stopPropagation();
        onNewSale();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [sale, onNewSale, isPreview]);

  if (!sale) {
    return null;
  }

  const paidRows = sale.pagos.filter((p) => p.tipo_operacion === 'pago');
  const changeRows = sale.pagos.filter((p) => p.tipo_operacion === 'vuelto');

  let changeTotalEqVes = '0.00';
  let changeTotalUsd = '0.00';
  for (const row of changeRows) {
    changeTotalEqVes = decAdd(changeTotalEqVes, row.monto_equivalente_ves, 2);
  }
  if (changeRows.length === 1 && changeRows[0].moneda === 'USD') {
    changeTotalUsd = changeRows[0].monto;
  } else if (decIsPositive(changeTotalEqVes, 2) && decIsPositive(sale.tasa_bcv, 4)) {
    changeTotalUsd = decToUsd(changeTotalEqVes, sale.tasa_bcv, 2);
  }

  const hasChange = decIsPositive(changeTotalEqVes, 2);
  const changeSummaryText = changeRows
    .map((r) => {
      const label = PAYMENT_METHODS_META[r.metodo_pago]?.shortLabel ?? r.metodo_pago;
      const amt = r.moneda === 'USD' ? formatUSD(r.monto) : formatVES(r.monto);
      return `${amt} en ${label}`;
    })
    .join(' + ');

  const paymentsSummaryText = paidRows
    .map((p) => {
      const label = PAYMENT_METHODS_META[p.metodo_pago]?.shortLabel ?? p.metodo_pago;
      const amt = p.moneda === 'USD' ? formatUSD(p.monto) : formatVES(p.monto);
      return `${label} ${amt}`;
    })
    .join(' + ');

  const handlePrint = async () => {
    setPrinting(true);
    setPrintNotice(null);
    const result = await defaultPrintAdapter.printReceipt(sale.comprobante);
    setPrinting(false);

    if (result.printed) {
      setPrintNotice({
        kind: 'success',
        message: 'Ticket enviado correctamente a la impresora térmica POS-80C.',
      });
    } else {
      setPrintNotice({
        kind: 'warning',
        message:
          result.errorMessage ||
          'No se detectó el agente de impresión local. Usa Ver PDF para imprimir.',
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--overlay)' }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onNewSale();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Venta ${sale.numero_venta} emitida`}
        className="relative w-full max-w-[820px] max-h-[94vh] flex flex-col rounded-[var(--radius-xl)] border border-border-subtle bg-elevated shadow-[var(--shadow-modal)] overflow-hidden"
      >
        <button
          type="button"
          onClick={onNewSale}
          aria-label="Cerrar ventana"
          className="absolute top-3.5 right-3.5 z-10 h-9 w-9 rounded-[var(--radius-sm)] inline-flex items-center justify-center text-ink-muted hover:bg-subtle hover:text-ink-primary transition-colors cursor-pointer"
        >
          <XIcon size={18} />
        </button>

        {/* Contenido 2 columnas */}
        <div className="flex-1 overflow-y-auto p-6 sm:p-7 pr-12 sm:pr-14 grid grid-cols-1 md:grid-cols-[1fr_320px] gap-6 items-start">
          {/* Columna izquierda: Confirmación + Vuelto destacado */}
          <div className="space-y-5">
            <div className="h-12 w-12 rounded-full bg-status-success-bg border border-status-success-border text-status-success flex items-center justify-center">
              <CheckIcon size={24} />
            </div>

            <div>
              <h2 className="text-[26px] font-bold tracking-tight text-ink-primary leading-tight">
                Venta #{sale.numero_venta} emitida
              </h2>
              <p className="mt-1 text-[13px] font-mono text-ink-muted tabular-nums">
                {sale.terminal_codigo} · Tasa BCV {formatRateBCVCompact(sale.tasa_bcv)} · Hace un
                instante
              </p>
            </div>

            {hasChange && (
              <div className="rounded-[var(--radius-lg)] border border-status-success-border bg-status-success-bg/75 p-4 space-y-1.5">
                <p className="text-[12px] font-bold text-status-success">Vuelto a entregar</p>
                <div className="flex flex-wrap items-baseline gap-2.5 font-mono tabular-nums">
                  <span className="text-[32px] font-bold text-status-success leading-none">
                    {formatUSD(changeTotalUsd)}
                  </span>
                  <span className="text-[15px] font-semibold text-status-success">
                    ({formatVES(changeTotalEqVes)})
                  </span>
                </div>
                <p className="text-[13px] font-medium text-status-success leading-snug pt-0.5">
                  Entregar {changeSummaryText}
                </p>
              </div>
            )}

            <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-canvas p-4 space-y-1 text-[13px]">
              <p className="font-mono font-bold text-ink-primary tabular-nums">
                Total cobrado: {formatUSD(sale.total_usd)}
                {decIsPositive(sale.igtf_usd, 2)
                  ? ` (incl. IGTF ${formatUSD(sale.igtf_usd)})`
                  : ''}
              </p>
              <p className="text-ink-secondary tabular-nums">Pagos: {paymentsSummaryText}</p>
            </div>

            {printNotice && (
              <div
                role={printNotice.kind === 'warning' ? 'alert' : 'status'}
                className={[
                  'rounded-[var(--radius-md)] border px-3.5 py-2.5 text-[12px] font-medium',
                  printNotice.kind === 'success'
                    ? 'border-status-success-border bg-status-success-bg text-status-success'
                    : 'border-status-warning-border bg-status-warning-bg text-status-warning',
                ].join(' ')}
              >
                {printNotice.message}
              </div>
            )}
          </div>

          {/* Columna derecha: Vista previa térmica POS-80C (80 mm) */}
          <div
            data-print-area
            className="rounded-[var(--radius-lg)] border border-border-subtle bg-canvas p-4 font-mono text-[11px] text-ink-primary space-y-3"
          >
            <div className="flex items-center justify-between text-[10px] text-ink-muted">
              <span>POS-80C · 80 mm</span>
              <span>Copia cliente</span>
            </div>

            <div className="text-center space-y-0.5 pt-1">
              <p className="text-[13px] font-bold">{sale.comprobante.comercio.nombre}</p>
              {sale.comprobante.comercio.rif && <p>RIF {sale.comprobante.comercio.rif}</p>}
              <p className="font-bold">Venta #{sale.numero_venta}</p>
              {sale.comprobante.estado_fiscal !== 'impresa' && (
                <p className="text-[10px] text-ink-secondary font-semibold">
                  DOCUMENTO NO FISCAL
                </p>
              )}
            </div>

            <div className="border-t border-dashed border-border-strong pt-2.5 space-y-1.5 tabular-nums">
              {sale.detalle.map((line) => (
                <div key={line.id} className="flex items-start justify-between gap-2">
                  <span className="min-w-0 break-words">
                    {line.nombre_producto_historico} x{formatQtyDisplay(line.cantidad)}
                  </span>
                  <span className="font-semibold shrink-0">{formatUSD(line.total_linea_usd)}</span>
                </div>
              ))}
            </div>

            <div className="border-t border-dashed border-border-strong pt-2.5 space-y-1 tabular-nums">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatUSD(sale.subtotal_usd)}</span>
              </div>
              {decIsPositive(sale.descuento_usd, 2) && (
                <div className="flex justify-between">
                  <span>Descuento</span>
                  <span>-{formatUSD(sale.descuento_usd)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>IVA</span>
                <span>{formatUSD(sale.impuesto_iva_usd)}</span>
              </div>
              {decIsPositive(sale.igtf_usd, 2) && (
                <div className="flex justify-between">
                  <span>IGTF (3%)</span>
                  <span>{formatUSD(sale.igtf_usd)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-[12px] pt-1 border-t border-dashed border-border-strong">
                <span>TOTAL</span>
                <span>
                  {formatUSD(sale.total_usd)} / {formatVES(sale.total_ves)}
                </span>
              </div>
            </div>

            {changeRows.length > 0 && (
              <div className="border-t border-dashed border-border-strong pt-2 space-y-0.5 text-[10px] text-ink-secondary tabular-nums">
                {changeRows.map((r) => (
                  <div key={r.id} className="flex justify-between">
                    <span>Vuelto ({PAYMENT_METHODS_META[r.metodo_pago]?.shortLabel})</span>
                    <span>
                      {r.moneda === 'USD' ? formatUSD(r.monto) : formatVES(r.monto)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <p className="border-t border-dashed border-border-strong pt-2.5 text-center text-[11px] text-ink-muted">
              {sale.comprobante.comercio.pie_ticket || 'Gracias por su compra'}
            </p>
          </div>
        </div>

        {/* Pie fijo */}
        <footer className="px-6 py-4 border-t border-border-subtle bg-surface flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant={isPreview ? 'primary' : 'secondary'}
              size="pos"
              loading={printing}
              leftIcon={<PrinterIcon size={16} />}
              onClick={() => void handlePrint()}
            >
              Imprimir ticket
            </Button>
            <Button
              variant="secondary"
              size="pos"
              leftIcon={<FileTextIcon size={16} />}
              onClick={() => window.print()}
            >
              Ver PDF
            </Button>
          </div>

          {isPreview ? (
            <Button variant="ghost" size="pos" onClick={onNewSale}>
              Cerrar
            </Button>
          ) : (
            <Button
              variant="primary"
              size="pos"
              leftIcon={<PlusIcon size={16} />}
              onClick={onNewSale}
              className="min-w-[200px]"
            >
              Nueva venta · F2
            </Button>
          )}
        </footer>
      </div>
    </div>
  );
}
