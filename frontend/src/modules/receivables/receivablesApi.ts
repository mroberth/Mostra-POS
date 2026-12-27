import { apiClient } from '../../shared/api/client';

export interface ReceivableItem {
  id: number;
  numero_cuenta: string;
  cliente_id: number;
  cliente_nombre: string;
  cliente_documento: string;
  venta_id: number | null;
  tasa_bcv_origen: string;
  monto_usd: string;
  saldo_pendiente_usd: string;
  fecha_emision: string;
  fecha_vencimiento: string;
  estado: 'pendiente' | 'parcial' | 'pagada' | 'anulada';
  concepto: string | null;
  usuario_nombre: string;
}

export interface ReceivablePaymentReceipt {
  id: number;
  numero_recibo: string;
  numero_cuenta: string;
  cliente_nombre: string;
  cliente_documento: string;
  metodo_pago: string;
  moneda: 'USD' | 'VES';
  monto: string;
  tasa_bcv: string;
  monto_equivalente_usd: string;
  monto_equivalente_ves: string;
  saldo_anterior_usd: string;
  saldo_restante_usd: string;
}

export interface RetentionItem {
  id: number;
  numero_comprobante: string;
  tipo: 'iva' | 'islr';
  porcentaje: string;
  cliente_id: number;
  cliente_nombre: string;
  cliente_tipo_documento: string;
  cliente_numero_documento: string;
  tasa_bcv: string;
  base_imponible_usd: string;
  monto_retenido_usd: string;
  monto_retenido_ves: string;
  fecha_comprobante: string;
  numero_factura_afectada: string | null;
  notas: string | null;
}

export interface CustomerStatement {
  cliente: {
    id: number;
    nombre: string;
    tipo_documento: string;
    numero_documento: string;
    limite_credito_usd: string;
    dias_credito: number;
  };
  tasa_bcv_vigente: string | null;
  saldo_pendiente_usd: string;
  saldo_pendiente_ves: string | null;
  cuentas: ReceivableItem[];
  abonos: Array<{
    id: number;
    numero_recibo: string;
    numero_cuenta: string;
    metodo_pago: string;
    moneda: 'USD' | 'VES';
    monto: string;
    tasa_bcv: string;
    monto_equivalente_usd: string;
    creado_en: string;
  }>;
}

export const receivablesApi = {
  list: (params: { cliente_id?: number; estado?: string } = {}) => {
    const q = new URLSearchParams();
    if (params.cliente_id) q.set('cliente_id', String(params.cliente_id));
    if (params.estado) q.set('estado', params.estado);
    const qs = q.toString();
    return apiClient.get<ReceivableItem[]>(`/api/cuentas-por-cobrar${qs ? `?${qs}` : ''}`);
  },

  create: (payload: {
    cliente_id: number;
    monto_usd: string;
    fecha_vencimiento?: string;
    concepto?: string | null;
  }) => apiClient.post<ReceivableItem>('/api/cuentas-por-cobrar', payload),

  registerPayment: (
    receivableId: number,
    payload: {
      metodo_pago: string;
      moneda: 'USD' | 'VES';
      monto: string;
      referencia?: string | null;
      banco_codigo?: string | null;
      notas?: string | null;
    },
  ) =>
    apiClient.post<{ recibo: ReceivablePaymentReceipt; cuenta: ReceivableItem }>(
      `/api/cuentas-por-cobrar/${receivableId}/abonos`,
      payload,
    ),

  getStatement: (clienteId: number) =>
    apiClient.get<CustomerStatement>(`/api/cuentas-por-cobrar/cliente/${clienteId}/estado-cuenta`),

  listRetentions: (tipo?: 'iva' | 'islr') =>
    apiClient.get<RetentionItem[]>(`/api/retenciones${tipo ? `?tipo=${tipo}` : ''}`),

  createRetention: (payload: {
    numero_comprobante: string;
    tipo: 'iva' | 'islr';
    porcentaje: string;
    cliente_id: number;
    base_imponible_usd: string;
    fecha_comprobante: string;
    numero_factura_afectada?: string | null;
    notas?: string | null;
  }) => apiClient.post<RetentionItem>('/api/retenciones', payload),
};
