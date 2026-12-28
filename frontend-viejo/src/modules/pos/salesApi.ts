import { apiClient } from '../../shared/api/client';
import type {
  HeldTicketItem,
  PaymentMethod,
  PriceMode,
  SaleDetail,
  SaleSummaryItem,
} from './types';

export interface CreateSalePayload {
  terminal_codigo: string;
  cliente_id: number | null;
  modo_tarifa: PriceMode;
  expected_exchange_rate: string;
  ticket_en_espera_id?: number | null;
  presupuesto_id?: number | null;
  items: Array<{
    producto_id: number;
    cantidad: string;
    tarifa_forzada: PriceMode;
    descuento_usd: string;
  }>;
  pagos: Array<{
    metodo_pago: PaymentMethod;
    moneda: 'VES' | 'USD';
    monto: string;
    referencia?: string | null;
    banco_codigo?: string | null;
    dato_pagador?: string | null;
  }>;
  vueltos: Array<{
    metodo_pago: PaymentMethod;
    moneda: 'VES' | 'USD';
    monto: string;
    referencia?: string | null;
    banco_codigo?: string | null;
    dato_pagador?: string | null;
  }>;
}

export const salesApi = {
  createSale: (payload: CreateSalePayload) =>
    apiClient.post<SaleDetail>('/api/ventas', payload),

  listSales: (params: { sesion_caja_id?: number; estado?: string; limite?: number } = {}) => {
    const query = new URLSearchParams();
    if (params.sesion_caja_id) query.set('sesion_caja_id', String(params.sesion_caja_id));
    if (params.estado) query.set('estado', params.estado);
    if (params.limite) query.set('limite', String(params.limite));
    const qs = query.toString();
    return apiClient.get<SaleSummaryItem[]>(`/api/ventas${qs ? `?${qs}` : ''}`);
  },

  getSale: (id: number) => apiClient.get<SaleDetail>(`/api/ventas/${id}`),

  voidSale: (id: number, motivo_anulacion: string) =>
    apiClient.post<SaleDetail>(`/api/ventas/${id}/anular`, { motivo_anulacion }),

  listHeldTickets: (terminalCode = 'CAJA-01') =>
    apiClient.get<HeldTicketItem[]>(
      `/api/tickets-en-espera?terminal_codigo=${encodeURIComponent(terminalCode)}`,
    ),

  createHeldTicket: (payload: {
    terminal_codigo: string;
    etiqueta: string | null;
    datos_carrito: unknown;
  }) => apiClient.post<HeldTicketItem>('/api/tickets-en-espera', payload),

  deleteHeldTicket: (id: number) =>
    apiClient.delete<{ deleted: boolean; id: number }>(`/api/tickets-en-espera/${id}`),

  checkPaymentReference: (
    params: { metodo_pago: PaymentMethod; referencia: string; monto: string },
    signal?: AbortSignal,
  ) => {
    const query = new URLSearchParams({
      metodo_pago: params.metodo_pago,
      referencia: params.referencia.trim(),
      monto: params.monto.trim(),
    });
    return apiClient.get<{ duplicada: boolean }>(
      `/api/ventas/verificar-referencia?${query.toString()}`,
      { signal, silentErrorReport: true },
    );
  },
};
