import { apiClient } from '../../shared/api/client';
import type { PaymentMethod } from '../pos/types';

export interface AvailableReturnLine {
  detalle_venta_id: number;
  producto_id: number;
  sku: string;
  nombre: string;
  cantidad_vendida: string;
  cantidad_devuelta: string;
  cantidad_disponible: string;
  precio_unitario_usd: string;
  tasa_impuesto: string;
}

export interface CreditNoteRecord {
  id: number;
  numero_nota: string;
  tasa_bcv: string;
  total_usd: string;
  total_ves: string;
  metodo_reembolso: PaymentMethod;
  moneda_reembolso: 'VES' | 'USD';
  monto_reembolso: string;
  motivo: string;
  referencia_reembolso: string | null;
  usuario_nombre: string;
  creado_en: string;
}

export interface DebitNoteRecord {
  id: number;
  numero_nota: string;
  tasa_bcv: string;
  total_usd: string;
  total_ves: string;
  motivo: string;
  usuario_nombre: string;
  creado_en: string;
}

export interface SaleAdjustmentsResponse {
  venta_id: number;
  numero_venta: string;
  estado: 'completada' | 'anulada' | 'reembolsada';
  tasa_bcv: string;
  lineas_disponibles: AvailableReturnLine[];
  notas_credito: CreditNoteRecord[];
  notas_debito: DebitNoteRecord[];
}

export const creditNotesApi = {
  getSaleAdjustments: (saleId: number) =>
    apiClient.get<SaleAdjustmentsResponse>(`/api/ventas/${saleId}/notas`),

  createCreditNote: (
    saleId: number,
    payload: {
      terminal_codigo: string;
      motivo: string;
      metodo_reembolso: PaymentMethod;
      referencia_reembolso?: string | null;
      items: Array<{ detalle_venta_id: number; cantidad: string }>;
    },
  ) => apiClient.post<SaleAdjustmentsResponse>(`/api/ventas/${saleId}/notas-credito`, payload),

  createDebitNote: (
    saleId: number,
    payload: {
      motivo: string;
      items: Array<{
        concepto: string;
        cantidad: string;
        monto_unitario_usd: string;
        tasa_impuesto: string;
      }>;
    },
  ) => apiClient.post<SaleAdjustmentsResponse>(`/api/ventas/${saleId}/notas-debito`, payload),
};
