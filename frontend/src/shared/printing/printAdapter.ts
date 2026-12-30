import {
  getStationPrintAgentUrl,
  getStationPrinterMode,
} from '../config/stationConfig';
import { reportClientError } from '../diagnostics/errorReporter';

export type PrinterMode = 'ninguno' | 'agente_escpos' | 'agente_fiscal';
export type PrinterConnectionState = 'online' | 'offline' | 'disabled';

export interface ReceiptLineItemPayload {
  sku: string;
  nombre: string;
  cantidad: string;
  precio_unitario_ves: string;
  precio_unitario_usd: string;
  total_linea_ves: string;
  total_linea_usd: string;
  exento: boolean;
}

export interface ReceiptPaymentPayload {
  tipo_operacion: 'pago' | 'vuelto' | 'reembolso';
  metodo_pago:
    | 'efectivo_ves'
    | 'efectivo_usd'
    | 'debito'
    | 'credito'
    | 'pago_movil'
    | 'biopago'
    | 'zelle';
  moneda: 'VES' | 'USD';
  monto: string;
  referencia?: string | null;
  banco_codigo?: string | null;
  dato_pagador?: string | null;
}

export interface PrintReceiptPayload {
  numero_venta: string;
  fecha_emision: string;
  columnas: number;
  estado_fiscal?: string;
  numero_factura_fiscal?: string | null;
  vendedor?: string | null;
  bloques_ticket?: Array<{ id: string; activo: boolean }> | null;
  logo_termico_escpos?: boolean;
  ahorro_mayor_usd?: string | null;
  ahorro_mayor_ves?: string | null;
  garantias_categoria?: string[] | null;
  qr?: { url: string; etiqueta?: string } | null;
  comercio: {
    nombre: string;
    rif: string;
    direccion: string;
    telefono?: string | null;
    ruta_logo?: string | null;
    pie_ticket?: string | null;
  };
  cliente?: {
    documento: string;
    nombre: string;
  } | null;
  tasa_bcv: string;
  items: ReceiptLineItemPayload[];
  desglose_iva?: Array<{
    tasa: string;
    base_ves: string;
    impuesto_ves: string;
    exento: boolean;
  }>;
  totales: {
    subtotal_ves: string;
    descuento_ves: string;
    impuesto_iva_ves: string;
    base_igtf_ves?: string;
    tasa_igtf?: string;
    igtf_ves: string;
    total_ves: string;
    total_usd: string;
  };
  pagos: ReceiptPaymentPayload[];
}

export interface ShiftReportCurrencyTotalsPayload {
  efectivo_inicial: string | null;
  ventas_efectivo_entradas: string | null;
  ventas_efectivo_salidas: string | null;
  ventas_efectivo_neto: string | null;
  ingresos_manuales: string | null;
  egresos_manuales: string | null;
  otros_metodos_neto: string | null;
  efectivo_esperado: string | null;
  total_neto_moneda: string | null;
}

export interface ShiftReportPaymentFlowRowPayload {
  moneda: 'VES' | 'USD';
  metodo_pago: string;
  total_entradas?: string;
  total_salidas?: string;
  monto_neto: string;
}

export interface PrintShiftReportPayload {
  tipo: 'corte_parcial' | 'cierre_caja';
  columnas?: number;
  perfil_ancho?: '80mm_42col' | '58mm_32col';
  abrir_cajon?: boolean;
  cortar_papel?: boolean;
  numero_documento: string;
  sesion_caja_id: number;
  terminal_codigo: string;
  cajero_nombre: string;
  fecha_apertura: string;
  fecha_emision?: string;
  fecha_cierre?: string;
  tasa_bcv?: string | null;
  tasa_cierre_bcv?: string | null;
  comercio: {
    nombre: string;
    rif: string;
    direccion?: string | null;
    telefono?: string | null;
    pie_ticket?: string | null;
  };
  resumen_ventas: {
    ventas_completadas: number;
    ventas_anuladas: number;
  };
  totales_ves: ShiftReportCurrencyTotalsPayload;
  totales_usd: ShiftReportCurrencyTotalsPayload;
  efectivo_contado_ves?: string | null;
  efectivo_contado_usd?: string | null;
  diferencia_ves?: string | null;
  diferencia_usd?: string | null;
  flujo_por_metodo: ShiftReportPaymentFlowRowPayload[];
  notas_cierre?: string | null;
}

export interface PrintExecutionResult {
  printed: boolean;
  recoverable: boolean;
  fallbackHtmlPreviewAvailable: boolean;
  fiscalInvoiceNumber?: string;
  fiscalPrinterSerial?: string;
  errorCode?: string;
  errorMessage?: string;
}

export class LocalAgentPrintAdapter {
  private readonly fixedAgentUrl?: string;
  private readonly fixedMode?: PrinterMode;

  constructor(mode?: PrinterMode, agentUrl?: string) {
    this.fixedMode = mode;
    this.fixedAgentUrl = agentUrl ? agentUrl.replace(/\/+$/, '') : undefined;
  }

  private get mode(): PrinterMode {
    return this.fixedMode ?? getStationPrinterMode();
  }

  private get agentUrl(): string {
    return (this.fixedAgentUrl ?? getStationPrintAgentUrl()).replace(/\/+$/, '');
  }

  public async printReceipt(payload: PrintReceiptPayload): Promise<PrintExecutionResult> {
    return this.sendDocument(payload, 'Ver PDF');
  }

  public async printShiftReport(payload: PrintShiftReportPayload): Promise<PrintExecutionResult> {
    return this.sendDocument(payload, 'Descargar PDF');
  }

  private async sendDocument(
    payload: PrintReceiptPayload | PrintShiftReportPayload,
    pdfFallbackLabel: string,
  ): Promise<PrintExecutionResult> {
    if (this.mode === 'ninguno') {
      return {
        printed: false,
        recoverable: true,
        fallbackHtmlPreviewAvailable: true,
        errorCode: 'PRINTER_DISABLED',
        errorMessage: `Terminal configurada sin impresora física. Usa ${pdfFallbackLabel} para imprimir.`,
      };
    }

    try {
      const response = await fetch(`${this.agentUrl}/print`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: this.mode, document: payload }),
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) {
        reportClientError({
          origen: 'periferico',
          severidad: 'error',
          modulo: 'print_agent',
          codigo_error: 'PRINT_AGENT_HTTP_ERROR',
          mensaje: `Agente de impresión devolvió HTTP ${response.status}.`,
          metodo_http: 'POST',
          ruta: '/print',
          estado_http: response.status,
        });
        return {
          printed: false,
          recoverable: true,
          fallbackHtmlPreviewAvailable: true,
          errorCode: 'PRINT_AGENT_HTTP_ERROR',
          errorMessage: `Error del agente de impresión (HTTP ${response.status}). Puedes reintentar o usar ${pdfFallbackLabel}.`,
        };
      }

      const data = (await response.json().catch(() => ({}))) as {
        fiscal_invoice_number?: string;
        fiscal_printer_serial?: string;
      };

      return {
        printed: true,
        recoverable: false,
        fallbackHtmlPreviewAvailable: true,
        fiscalInvoiceNumber: data.fiscal_invoice_number,
        fiscalPrinterSerial: data.fiscal_printer_serial,
      };
    } catch {
      reportClientError({
        origen: 'periferico',
        severidad: 'advertencia',
        modulo: 'print_agent',
        codigo_error: 'PRINT_AGENT_UNREACHABLE',
        mensaje: 'No se pudo contactar al agente de impresión local.',
        metodo_http: 'POST',
        ruta: '/print',
      });
      return {
        printed: false,
        recoverable: true,
        fallbackHtmlPreviewAvailable: true,
        errorCode: 'PRINT_AGENT_UNREACHABLE',
        errorMessage:
          `No se detectó el agente de impresión local. Puedes reintentar o usar ${pdfFallbackLabel}.`,
      };
    }
  }
}

export const defaultPrintAdapter = new LocalAgentPrintAdapter();
