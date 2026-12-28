import { reportClientError } from '../diagnostics/errorReporter';

/**
 * Adaptador desacoplado de impresion para Mostra (Adapter Pattern).
 * Ningun componente visual debe invocar hardware directamente.
 *
 * - v1: Agente local ESC/POS (POS-80C, 80mm, 42 columnas) + fallback a vista previa HTML.
 * - v2: Agente local Windows C# (.NET) para impresoras fiscales SENIAT (TFHKA).
 */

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
}

export interface PrintReceiptPayload {
  numero_venta: string;
  fecha_emision: string;
  columnas: number; // Por defecto 42 para POS-80C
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
  totales: {
    subtotal_ves: string;
    descuento_ves: string;
    impuesto_iva_ves: string;
    igtf_ves: string;
    total_ves: string;
    total_usd: string;
  };
  pagos: ReceiptPaymentPayload[];
}

export interface PrinterStatusResult {
  state: PrinterConnectionState;
  mode: PrinterMode;
  agentUrl: string;
  message: string;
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

export interface PrintAdapter {
  checkStatus(): Promise<PrinterStatusResult>;
  printReceipt(payload: PrintReceiptPayload): Promise<PrintExecutionResult>;
  openCashDrawer(): Promise<boolean>;
}

const DEFAULT_AGENT_URL =
  import.meta.env.VITE_PRINT_AGENT_URL?.trim() || 'http://127.0.0.1:9100';

export class LocalAgentPrintAdapter implements PrintAdapter {
  private readonly agentUrl: string;
  private readonly mode: PrinterMode;

  constructor(mode: PrinterMode = 'agente_escpos', agentUrl: string = DEFAULT_AGENT_URL) {
    this.mode = mode;
    this.agentUrl = agentUrl.replace(/\/+$/, '');
  }

  public async checkStatus(): Promise<PrinterStatusResult> {
    if (this.mode === 'ninguno') {
      return {
        state: 'disabled',
        mode: this.mode,
        agentUrl: this.agentUrl,
        message: 'Impresion fisica deshabilitada (solo vista previa HTML).',
      };
    }

    try {
      const response = await fetch(`${this.agentUrl}/health`, {
        method: 'GET',
        signal: AbortSignal.timeout(2500),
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
          state: 'offline',
          mode: this.mode,
          agentUrl: this.agentUrl,
          message: `Agente local respondio HTTP ${response.status}.`,
        };
      }

      return {
        state: 'online',
        mode: this.mode,
        agentUrl: this.agentUrl,
        message: 'Impresora lista.',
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
        state: 'offline',
        mode: this.mode,
        agentUrl: this.agentUrl,
        message: 'Agente local de impresion no detectado.',
      };
    }
  }

  public async printReceipt(payload: PrintReceiptPayload): Promise<PrintExecutionResult> {
    if (this.mode === 'ninguno') {
      return {
        printed: false,
        recoverable: true,
        fallbackHtmlPreviewAvailable: true,
        errorCode: 'PRINTER_DISABLED',
        errorMessage: 'Terminal configurada sin impresora fisica. Use vista previa HTML.',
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
          errorMessage: `Error del agente de impresion (HTTP ${response.status}). Puede reintentar o abrir vista previa HTML.`,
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
          'No se pudo contactar al agente de impresion local. La venta permanece segura; reintente o use vista previa HTML.',
      };
    }
  }

  public async openCashDrawer(): Promise<boolean> {
    if (this.mode === 'ninguno') {
      return false;
    }

    try {
      const response = await fetch(`${this.agentUrl}/drawer/open`, {
        method: 'POST',
        signal: AbortSignal.timeout(3000),
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}

export const defaultPrintAdapter: PrintAdapter = new LocalAgentPrintAdapter();
