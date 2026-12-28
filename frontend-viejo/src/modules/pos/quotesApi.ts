import { apiClient } from '../../shared/api/client';
import type { ProductItem } from '../catalog/types';
import type { CustomerItem } from './customerTypes';
import type { PriceMode } from './types';

export type QuoteStatus = 'vigente' | 'convertido' | 'vencido' | 'anulado';

export interface QuoteSummaryItem {
  id: number;
  numero_presupuesto: string;
  usuario_nombre: string;
  cliente_nombre: string | null;
  cliente_documento: string | null;
  tasa_bcv: string;
  modo_tarifa: 'detal' | 'mayor' | 'mixto';
  subtotal_usd: string;
  descuento_usd: string;
  impuesto_iva_usd: string;
  total_usd: string;
  subtotal_ves: string;
  descuento_ves: string;
  impuesto_iva_ves: string;
  total_ves: string;
  valido_hasta: string;
  notas: string | null;
  estado: QuoteStatus;
  venta_id: number | null;
  venta_numero: string | null;
  convertido_en: string | null;
  creado_en: string;
}

export interface QuoteDetailLine {
  id: number;
  producto_id: number;
  sku_producto_historico: string;
  nombre_producto_historico: string;
  cantidad: string;
  tarifa_precio: 'detal' | 'mayor';
  precio_unitario_usd: string;
  precio_unitario_ves: string;
  descuento_usd: string;
  descuento_ves: string;
  tasa_impuesto_historico: string;
  impuesto_iva_usd: string;
  impuesto_iva_ves: string;
  total_linea_usd: string;
  total_linea_ves: string;
}

export interface QuoteDetail extends QuoteSummaryItem {
  comercio: {
    nombre: string;
    rif: string;
    direccion: string;
    telefono: string | null;
  };
  cliente: {
    id: number;
    tipo_documento: string;
    numero_documento: string;
    documento_completo: string;
    nombre: string;
    telefono: string | null;
    direccion: string | null;
  } | null;
  recalculo_tasa_actual: {
    tasa_bcv_actual: string;
    total_ves_actual: string;
    tasa_cambio: boolean;
  };
  detalle: QuoteDetailLine[];
}

export interface PreparedQuoteCart {
  presupuesto_id: number;
  numero_presupuesto: string;
  modo_tarifa: PriceMode;
  cliente: CustomerItem | null;
  tasa_bcv_origen: string;
  tasa_bcv_actual: string | null;
  items: Array<{
    product: ProductItem;
    cantidad: string;
    tarifa_forzada: PriceMode;
    descuento_usd: string;
  }>;
  productos_omitidos: string[];
}

export interface CreateQuotePayload {
  cliente_id: number | null;
  modo_tarifa: PriceMode;
  valido_hasta: string;
  notas: string | null;
  items: Array<{
    producto_id: number;
    cantidad: string;
    tarifa_forzada: PriceMode;
    descuento_usd: string;
  }>;
}

export const quotesApi = {
  list: (params: { q?: string; estado?: string; limite?: number } = {}) => {
    const query = new URLSearchParams();
    if (params.q) query.set('q', params.q);
    if (params.estado) query.set('estado', params.estado);
    if (params.limite) query.set('limite', String(params.limite));
    const qs = query.toString();
    return apiClient.get<QuoteSummaryItem[]>(`/api/presupuestos${qs ? `?${qs}` : ''}`);
  },

  create: (payload: CreateQuotePayload) =>
    apiClient.post<QuoteDetail>('/api/presupuestos', payload),

  getById: (id: number) => apiClient.get<QuoteDetail>(`/api/presupuestos/${id}`),

  voidQuote: (id: number) => apiClient.post<QuoteDetail>(`/api/presupuestos/${id}/anular`),

  prepareForCart: (id: number) =>
    apiClient.post<PreparedQuoteCart>(`/api/presupuestos/${id}/preparar-venta`),
};
