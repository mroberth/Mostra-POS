import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  CheckIcon,
  FileTextIcon,
  PrinterIcon,
  ReceiptIcon,
  StatusBadge,
} from '../../design-system';
import type { CashSessionFlow, CurrencyCashTotals } from '../../shared/api/cashApi';
import { PAYMENT_METHODS_META } from '../../shared/api/salesApi';
import {
  defaultPrintAdapter,
  type PrintShiftReportPayload,
} from '../../shared/printing/printAdapter';
import {
  decCompare,
  decIsZero,
  decSub,
} from '../../shared/utils/decimal';
import { formatDateTimeVE } from '../../shared/utils/localeVe';
import { formatRateBCV, formatUSD, formatVES } from '../../shared/utils/money';

export interface ShiftReportMerchantInfo {
  nombre: string;
  rif: string;
  direccion?: string | null;
  telefono?: string | null;
  pie_ticket?: string | null;
}

export interface ShiftReportModalData {
  kind: 'corte_parcial' | 'cierre_caja';
  flow: CashSessionFlow;
  generatedAt: string;
  notesOverride?: string | null;
}

export interface ShiftReportModalProps {
  report: ShiftReportModalData | null;
  merchant: ShiftReportMerchantInfo;
  columns?: number;
  activeRateBcv?: string | null;
  onClose: () => void;
}

function padDocNumber(id: number): string {
  return String(id).padStart(4, '0');
}

function formatMoney(currency: 'VES' | 'USD', amount: string | null | undefined): string {
  if (amount === null || amount === undefined) {
    return 'Oculto';
  }
  return currency === 'USD' ? formatUSD(amount) : formatVES(amount);
}

function formatSignedDiff(currency: 'VES' | 'USD', amount: string | null | undefined): string {
  if (amount === null || amount === undefined) {
    return 'Oculto';
  }
  if (decIsZero(amount, 2)) {
    return formatMoney(currency, '0.00');
  }
  const formatted = formatMoney(currency, amount);
  return decCompare(amount, '0', 2) > 0 ? `+${formatted}` : formatted;
}

function resolveDiff(
  explicit: string | null | undefined,
  counted: string | null | undefined,
  expected: string | null | undefined,
): string | null {
  if (explicit !== null && explicit !== undefined) {
    return explicit;
  }
  if (counted !== null && counted !== undefined && expected !== null && expected !== undefined) {
    return decSub(counted, expected, 2);
  }
  return null;
}

function hasNonZeroAmount(value: string | null | undefined): boolean {
  if (value === null || value === undefined) return false;
  return !decIsZero(value, 2);
}

function CurrencyPreviewSection({
  title,
  currency,
  totals,
  isClosing,
  counted,
  diff,
}: {
  title: string;
  currency: 'VES' | 'USD';
  totals: CurrencyCashTotals;
  isClosing: boolean;
  counted: string | null;
  diff: string | null;
}) {
  const tag = currency === 'USD' ? 'USD' : 'Bs.';
  const hasCashFlows =
    hasNonZeroAmount(totals.ventas_efectivo_entradas) ||
    hasNonZeroAmount(totals.ventas_efectivo_salidas);

  return (
    <div className="border-t border-dashed border-border-strong pt-2.5 space-y-1 tabular-nums">
      <p className="font-bold text-[10px] tracking-wide text-ink-primary">{title}</p>

      <div className="flex justify-between gap-2">
        <span>Efectivo inicial:</span>
        <span>{formatMoney(currency, totals.efectivo_inicial)}</span>
      </div>

      {hasCashFlows && (
        <>
          <div className="flex justify-between gap-2">
            <span>Efec. cobrado:</span>
            <span>{formatMoney(currency, totals.ventas_efectivo_entradas)}</span>
          </div>
          {hasNonZeroAmount(totals.ventas_efectivo_salidas) && (
            <div className="flex justify-between gap-2">
              <span>Vueltos efec.:</span>
              <span>-{formatMoney(currency, totals.ventas_efectivo_salidas)}</span>
            </div>
          )}
        </>
      )}

      <div className="flex justify-between gap-2">
        <span>Ventas efec. neto:</span>
        <span>{formatMoney(currency, totals.ventas_efectivo_neto)}</span>
      </div>

      {hasNonZeroAmount(totals.ingresos_manuales) && (
        <div className="flex justify-between gap-2">
          <span>Ingresos manuales:</span>
          <span>{formatMoney(currency, totals.ingresos_manuales)}</span>
        </div>
      )}

      {hasNonZeroAmount(totals.egresos_manuales) && (
        <div className="flex justify-between gap-2">
          <span>Egresos manuales:</span>
          <span>-{formatMoney(currency, totals.egresos_manuales)}</span>
        </div>
      )}

      {hasNonZeroAmount(totals.otros_metodos_neto) && (
        <div className="flex justify-between gap-2">
          <span>Otros métodos:</span>
          <span>{formatMoney(currency, totals.otros_metodos_neto)}</span>
        </div>
      )}

      <div className="flex justify-between gap-2 font-bold pt-0.5">
        <span>Efec. esperado {tag}:</span>
        <span>{formatMoney(currency, totals.efectivo_esperado)}</span>
      </div>

      {isClosing && (
        <>
          <div className="flex justify-between gap-2 font-bold">
            <span>Efec. contado {tag}:</span>
            <span>{formatMoney(currency, counted)}</span>
          </div>
          <div className="flex justify-between gap-2 font-bold">
            <span>Diferencia {tag}:</span>
            <span>{formatSignedDiff(currency, diff)}</span>
          </div>
        </>
      )}

      {hasNonZeroAmount(totals.total_neto_moneda) && (
        <div className="flex justify-between gap-2 font-bold">
          <span>Total neto {tag}:</span>
          <span>{formatMoney(currency, totals.total_neto_moneda)}</span>
        </div>
      )}
    </div>
  );
}

/**
 * Vista previa térmica POS-80C (80 mm) para Corte parcial (X) y Cierre de caja (Z).
 * Prioridad de acciones:
 *  1) Enviar ticket directo a la impresora local (acción principal).
 *  2) Descargar PDF como respaldo opcional (window.print).
 */
export function ShiftReportModal({
  report,
  merchant,
  columns = 42,
  activeRateBcv,
  onClose,
}: ShiftReportModalProps) {
  const [printing, setPrinting] = useState(false);
  const [printNotice, setPrintNotice] = useState<{
    kind: 'success' | 'warning';
    message: string;
  } | null>(null);

  useEffect(() => {
    setPrintNotice(null);
  }, [report?.kind, report?.flow.sesion.id, report?.generatedAt]);

  useEffect(() => {
    if (!report) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [report, onClose]);

  const computed = useMemo(() => {
    if (!report) return null;
    const { kind, flow, generatedAt, notesOverride } = report;
    const isClosing = kind === 'cierre_caja';
    const sesion = flow.sesion;
    const effectiveNotes =
      (notesOverride !== undefined ? notesOverride : sesion.notas_cierre)?.trim() || null;

    const countedVes = sesion.efectivo_contado_ves ?? null;
    const countedUsd = sesion.efectivo_contado_usd ?? null;
    const diffVes = isClosing
      ? resolveDiff(flow.diferencia_ves, countedVes, flow.totales_ves.efectivo_esperado)
      : null;
    const diffUsd = isClosing
      ? resolveDiff(flow.diferencia_usd, countedUsd, flow.totales_usd.efectivo_esperado)
      : null;

    const docNumber = `${isClosing ? 'CIERRE' : 'CORTE'}-${padDocNumber(sesion.id)}`;
    const rate = sesion.tasa_bcv_cierre ?? activeRateBcv ?? null;
    const fechaApertura = formatDateTimeVE(sesion.abierto_en);
    const fechaRefRaw = isClosing ? (sesion.cerrado_en ?? generatedAt) : generatedAt;
    const fechaRef = formatDateTimeVE(fechaRefRaw);
    const cashierName = isClosing
      ? (sesion.cerrado_por_nombre ?? sesion.abierto_por_nombre)
      : sesion.abierto_por_nombre;

    const safeCols = columns === 32 ? 32 : 42;
    const profile: '80mm_42col' | '58mm_32col' = safeCols === 32 ? '58mm_32col' : '80mm_42col';

    const payload: PrintShiftReportPayload = {
      tipo: kind,
      columnas: safeCols,
      perfil_ancho: profile,
      cortar_papel: true,
      abrir_cajon: false,
      numero_documento: docNumber,
      sesion_caja_id: sesion.id,
      terminal_codigo: sesion.terminal_codigo,
      cajero_nombre: cashierName,
      fecha_apertura: fechaApertura,
      ...(isClosing
        ? { fecha_cierre: fechaRef, tasa_cierre_bcv: rate }
        : { fecha_emision: fechaRef, tasa_bcv: rate }),
      comercio: {
        nombre: merchant.nombre,
        rif: merchant.rif,
        direccion: merchant.direccion ?? null,
        telefono: merchant.telefono ?? null,
        pie_ticket: merchant.pie_ticket ?? null,
      },
      resumen_ventas: {
        ventas_completadas: flow.resumen_ventas.ventas_completadas,
        ventas_anuladas: flow.resumen_ventas.ventas_anuladas,
      },
      totales_ves: {
        efectivo_inicial: flow.totales_ves.efectivo_inicial,
        ventas_efectivo_entradas: flow.totales_ves.ventas_efectivo_entradas,
        ventas_efectivo_salidas: flow.totales_ves.ventas_efectivo_salidas,
        ventas_efectivo_neto: flow.totales_ves.ventas_efectivo_neto,
        ingresos_manuales: flow.totales_ves.ingresos_manuales,
        egresos_manuales: flow.totales_ves.egresos_manuales,
        otros_metodos_neto: flow.totales_ves.otros_metodos_neto,
        efectivo_esperado: flow.totales_ves.efectivo_esperado,
        total_neto_moneda: flow.totales_ves.total_neto_moneda,
      },
      totales_usd: {
        efectivo_inicial: flow.totales_usd.efectivo_inicial,
        ventas_efectivo_entradas: flow.totales_usd.ventas_efectivo_entradas,
        ventas_efectivo_salidas: flow.totales_usd.ventas_efectivo_salidas,
        ventas_efectivo_neto: flow.totales_usd.ventas_efectivo_neto,
        ingresos_manuales: flow.totales_usd.ingresos_manuales,
        egresos_manuales: flow.totales_usd.egresos_manuales,
        otros_metodos_neto: flow.totales_usd.otros_metodos_neto,
        efectivo_esperado: flow.totales_usd.efectivo_esperado,
        total_neto_moneda: flow.totales_usd.total_neto_moneda,
      },
      ...(isClosing
        ? {
            efectivo_contado_ves: countedVes,
            efectivo_contado_usd: countedUsd,
            diferencia_ves: diffVes,
            diferencia_usd: diffUsd,
          }
        : {}),
      flujo_por_metodo: flow.flujo_por_metodo.map((row) => ({
        moneda: row.moneda,
        metodo_pago: row.metodo_pago,
        total_entradas: row.total_entradas,
        total_salidas: row.total_salidas,
        monto_neto: row.monto_neto,
      })),
      notas_cierre: effectiveNotes,
    };

    const vesMethods = flow.flujo_por_metodo.filter((r) => r.moneda === 'VES');
    const usdMethods = flow.flujo_por_metodo.filter((r) => r.moneda === 'USD');

    return {
      isClosing,
      docNumber,
      rate,
      fechaApertura,
      fechaRef,
      cashierName,
      safeCols,
      effectiveNotes,
      countedVes,
      countedUsd,
      diffVes,
      diffUsd,
      vesMethods,
      usdMethods,
      payload,
    };
  }, [report, merchant, columns, activeRateBcv]);

  if (!report || !computed) {
    return null;
  }

  const { flow } = report;
  const {
    isClosing,
    docNumber,
    rate,
    fechaApertura,
    fechaRef,
    cashierName,
    safeCols,
    effectiveNotes,
    countedVes,
    countedUsd,
    diffVes,
    diffUsd,
    vesMethods,
    usdMethods,
    payload,
  } = computed;

  const titleLabel = isClosing ? 'Cierre de caja (Z)' : 'Corte parcial (X)';
  const bannerLabel = isClosing ? 'CIERRE DE CAJA (Z)' : 'CORTE PARCIAL (X)';

  const handlePrintTicket = async () => {
    setPrinting(true);
    setPrintNotice(null);
    const result = await defaultPrintAdapter.printShiftReport(payload);
    setPrinting(false);

    if (result.printed) {
      setPrintNotice({
        kind: 'success',
        message: `${titleLabel} enviado correctamente a la impresora térmica.`,
      });
    } else {
      setPrintNotice({
        kind: 'warning',
        message:
          result.errorMessage ||
          'No se detectó el agente de impresión local. Puedes reintentar o usar Descargar PDF.',
      });
    }
  };

  const handleDownloadPdf = () => {
    window.print();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 print:static print:inset-auto print:block print:p-0 print:bg-transparent"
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
        aria-label={`${titleLabel} ${docNumber}`}
        className="w-full max-w-[820px] max-h-[94vh] flex flex-col rounded-[var(--radius-xl)] border border-border-subtle bg-elevated shadow-[var(--shadow-modal)] overflow-hidden print:static print:max-w-none print:max-h-none print:overflow-visible print:border-0 print:shadow-none print:rounded-none print:bg-transparent"
      >
        {/* Contenido 2 columnas */}
        <div className="flex-1 overflow-y-auto p-6 sm:p-7 grid grid-cols-1 md:grid-cols-[1fr_320px] gap-6 items-start print:block print:overflow-visible print:p-0">
          {/* Columna izquierda: Resumen ejecutivo + estado de impresión */}
          <div className="space-y-5 print:hidden">
            <div className="flex items-start justify-between gap-3">
              <div
                className={[
                  'h-12 w-12 rounded-full border flex items-center justify-center shrink-0',
                  isClosing
                    ? 'bg-status-success-bg border-status-success-border text-status-success'
                    : 'bg-brand-accent-soft border-border-subtle text-ink-primary',
                ].join(' ')}
              >
                {isClosing ? <CheckIcon size={24} /> : <ReceiptIcon size={24} />}
              </div>

              <StatusBadge variant={isClosing ? 'success' : 'info'} mono>
                {docNumber}
              </StatusBadge>
            </div>

            <div>
              <h2 className="text-[24px] font-bold tracking-tight text-ink-primary leading-tight">
                {titleLabel}
              </h2>
              <p className="mt-1 text-[13px] font-mono text-ink-muted tabular-nums">
                {flow.sesion.terminal_codigo} · Sesión #{flow.sesion.id} · {cashierName}
              </p>
            </div>

            {/* Resumen separado por moneda */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-canvas p-3.5 space-y-1.5 tabular-nums">
                <p className="text-[12px] font-bold text-ink-secondary">Gaveta USD</p>
                <div className="flex justify-between text-[12px] text-ink-muted">
                  <span>Esperado</span>
                  <span className="font-mono font-semibold text-ink-primary">
                    {formatMoney('USD', flow.totales_usd.efectivo_esperado)}
                  </span>
                </div>
                {isClosing && (
                  <>
                    <div className="flex justify-between text-[12px] text-ink-muted">
                      <span>Contado</span>
                      <span className="font-mono font-semibold text-ink-primary">
                        {formatMoney('USD', countedUsd)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[12px] pt-1 border-t border-border-subtle">
                      <span className="font-semibold text-ink-secondary">Diferencia</span>
                      <span
                        className={[
                          'font-mono font-bold',
                          diffUsd === null
                            ? 'text-ink-muted'
                            : decIsZero(diffUsd, 2)
                              ? 'text-status-success'
                              : decCompare(diffUsd, '0', 2) < 0
                                ? 'text-status-danger'
                                : 'text-status-warning',
                        ].join(' ')}
                      >
                        {formatSignedDiff('USD', diffUsd)}
                      </span>
                    </div>
                  </>
                )}
              </div>

              <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-canvas p-3.5 space-y-1.5 tabular-nums">
                <p className="text-[12px] font-bold text-ink-secondary">Gaveta Bs.</p>
                <div className="flex justify-between text-[12px] text-ink-muted">
                  <span>Esperado</span>
                  <span className="font-mono font-semibold text-ink-primary">
                    {formatMoney('VES', flow.totales_ves.efectivo_esperado)}
                  </span>
                </div>
                {isClosing && (
                  <>
                    <div className="flex justify-between text-[12px] text-ink-muted">
                      <span>Contado</span>
                      <span className="font-mono font-semibold text-ink-primary">
                        {formatMoney('VES', countedVes)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[12px] pt-1 border-t border-border-subtle">
                      <span className="font-semibold text-ink-secondary">Diferencia</span>
                      <span
                        className={[
                          'font-mono font-bold',
                          diffVes === null
                            ? 'text-ink-muted'
                            : decIsZero(diffVes, 2)
                              ? 'text-status-success'
                              : decCompare(diffVes, '0', 2) < 0
                                ? 'text-status-danger'
                                : 'text-status-warning',
                        ].join(' ')}
                      >
                        {formatSignedDiff('VES', diffVes)}
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-surface p-3.5 text-[13px] text-ink-secondary leading-relaxed">
              Envía este reporte directo como ticket térmico a tu impresora. Si lo necesitas como
              archivo, también puedes descargarlo en PDF.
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

          {/* Columna derecha: Vista previa térmica (usada también al descargar PDF) */}
          <div
            data-print-area="flow"
            className="rounded-[var(--radius-lg)] border border-border-subtle bg-canvas p-4 font-mono text-[11px] text-ink-primary space-y-2.5"
          >
            <div className="flex items-center justify-between text-[10px] text-ink-muted print:hidden">
              <span>{safeCols === 32 ? 'POS-58 · 58 mm' : 'POS-80C · 80 mm'}</span>
              <span>{safeCols} cols</span>
            </div>

            <div className="text-center space-y-0.5 pt-1">
              <p className="text-[13px] font-bold">{merchant.nombre}</p>
              {merchant.rif && <p>RIF: {merchant.rif}</p>}
              {merchant.direccion && <p className="text-[10px]">{merchant.direccion}</p>}
              {merchant.telefono && <p className="text-[10px]">Tel: {merchant.telefono}</p>}
            </div>

            <div className="border-y-2 border-double border-ink-primary py-1.5 text-center">
              <p className="text-[13px] font-bold tracking-wide">{bannerLabel}</p>
            </div>

            <div className="space-y-0.5 tabular-nums">
              <div className="flex justify-between gap-2">
                <span>Documento:</span>
                <span className="font-semibold">{docNumber}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Sesión:</span>
                <span>#{flow.sesion.id}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Terminal:</span>
                <span>{flow.sesion.terminal_codigo}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Cajero:</span>
                <span className="text-right break-words">{cashierName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Apertura:</span>
                <span className="text-right">{fechaApertura}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span>{isClosing ? 'Cierre:' : 'Emisión:'}</span>
                <span className="text-right">{fechaRef}</span>
              </div>
              {rate && (
                <div className="flex justify-between gap-2">
                  <span>{isClosing ? 'Tasa cierre:' : 'Tasa BCV:'}</span>
                  <span>{formatRateBCV(rate)}</span>
                </div>
              )}
            </div>

            <div className="border-t border-dashed border-border-strong pt-2 space-y-0.5 tabular-nums">
              <p className="font-bold text-[10px]">RESUMEN DE VENTAS</p>
              <div className="flex justify-between gap-2">
                <span>Completadas:</span>
                <span>{flow.resumen_ventas.ventas_completadas}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Anuladas:</span>
                <span>{flow.resumen_ventas.ventas_anuladas}</span>
              </div>
            </div>

            <CurrencyPreviewSection
              title="TOTALES EN BOLÍVARES (VES)"
              currency="VES"
              totals={flow.totales_ves}
              isClosing={isClosing}
              counted={countedVes}
              diff={diffVes}
            />

            <CurrencyPreviewSection
              title="TOTALES EN DÓLARES (USD)"
              currency="USD"
              totals={flow.totales_usd}
              isClosing={isClosing}
              counted={countedUsd}
              diff={diffUsd}
            />

            {vesMethods.length > 0 && (
              <div className="border-t border-dashed border-border-strong pt-2 space-y-0.5 tabular-nums">
                <p className="font-bold text-[10px]">DETALLE POR MÉTODO (VES)</p>
                {vesMethods.map((row) => (
                  <div key={`VES-${row.metodo_pago}`} className="flex justify-between gap-2">
                    <span>
                      {PAYMENT_METHODS_META[row.metodo_pago]?.shortLabel ?? row.metodo_pago}
                    </span>
                    <span>{formatVES(row.monto_neto)}</span>
                  </div>
                ))}
              </div>
            )}

            {usdMethods.length > 0 && (
              <div className="border-t border-dashed border-border-strong pt-2 space-y-0.5 tabular-nums">
                <p className="font-bold text-[10px]">DETALLE POR MÉTODO (USD)</p>
                {usdMethods.map((row) => (
                  <div key={`USD-${row.metodo_pago}`} className="flex justify-between gap-2">
                    <span>
                      {PAYMENT_METHODS_META[row.metodo_pago]?.shortLabel ?? row.metodo_pago}
                    </span>
                    <span>{formatUSD(row.monto_neto)}</span>
                  </div>
                ))}
              </div>
            )}

            {effectiveNotes && (
              <div className="border-t border-dashed border-border-strong pt-2 space-y-0.5">
                <p className="font-bold text-[10px]">NOTAS:</p>
                <p className="break-words whitespace-pre-wrap">{effectiveNotes}</p>
              </div>
            )}

            <p className="border-t-2 border-double border-ink-primary pt-2 text-center text-[10px] text-ink-muted">
              {isClosing ? 'Fin de cierre Z' : 'Fin de corte parcial X'}
            </p>
          </div>
        </div>

        {/* Pie fijo: Imprimir ticket PRIMERO (principal), Descargar PDF opcional */}
        <footer className="px-6 py-4 border-t border-border-subtle bg-surface flex flex-wrap items-center justify-between gap-3 shrink-0 print:hidden">
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="primary"
              size="pos"
              loading={printing}
              leftIcon={<PrinterIcon size={16} />}
              onClick={() => void handlePrintTicket()}
              className="min-w-[180px]"
            >
              Imprimir ticket
            </Button>
            <Button
              variant="secondary"
              size="pos"
              leftIcon={<FileTextIcon size={16} />}
              onClick={handleDownloadPdf}
            >
              Descargar PDF
            </Button>
          </div>

          <Button variant="ghost" size="pos" onClick={onClose}>
            Cerrar
          </Button>
        </footer>
      </div>
    </div>
  );
}
