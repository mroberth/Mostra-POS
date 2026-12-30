import { getStationTerminalCode } from '../config/stationConfig';
import { apiClient } from './client';
import type { PaymentMethod } from './salesApi';

export interface CashSession {
  id: number;
  terminal_id: number;
  terminal_codigo: string;
  terminal_nombre: string;
  almacen_por_defecto_id: number | null;
  abierto_por: number;
  abierto_por_nombre: string;
  cerrado_por: number | null;
  cerrado_por_nombre: string | null;
  estado: 'abierta' | 'cerrada';
  efectivo_inicial_ves: string;
  efectivo_inicial_usd: string;
  tasa_bcv_cierre: string | null;
  efectivo_esperado_ves: string | null;
  efectivo_contado_ves: string | null;
  efectivo_esperado_usd: string | null;
  efectivo_contado_usd: string | null;
  notas_cierre: string | null;
  abierto_en: string;
  cerrado_en: string | null;
}

export interface CashMethodFlowRow {
  moneda: 'VES' | 'USD';
  metodo_pago: PaymentMethod;
  total_entradas: string;
  total_salidas: string;
  monto_neto: string;
}

export interface CashMovementItem {
  id: number;
  sesion_caja_id: number;
  tipo_movimiento: 'ingreso_efectivo' | 'egreso_efectivo';
  moneda: 'VES' | 'USD';
  monto: string;
  motivo: string;
  usuario_id: number;
  usuario_nombre: string;
  creado_en: string;
}

export interface CurrencyCashTotals {
  efectivo_inicial: string;
  ventas_efectivo_entradas: string | null;
  ventas_efectivo_salidas: string | null;
  ventas_efectivo_neto: string | null;
  ingresos_manuales: string;
  egresos_manuales: string;
  otros_metodos_neto: string | null;
  total_neto_moneda: string | null;
  efectivo_esperado: string | null;
}

export interface CashSalesSummary {
  ventas_completadas: number;
  ventas_anuladas: number;
  total_facturado_usd: string | null;
  total_facturado_ves: string | null;
  total_iva_usd: string | null;
  total_iva_ves: string | null;
  total_igtf_usd: string | null;
  total_igtf_ves: string | null;
}

export interface CashSessionFlow {
  sesion: CashSession;
  resumen_ventas: CashSalesSummary;
  flujo_por_metodo: CashMethodFlowRow[];
  movimientos_efectivo: CashMovementItem[];
  totales_ves: CurrencyCashTotals;
  totales_usd: CurrencyCashTotals;
  cierre_ciego_activo?: boolean;
  diferencia_ves?: string | null;
  diferencia_usd?: string | null;
}

export const cashApi = {
  getActiveSession: (terminalCode = getStationTerminalCode()) =>
    apiClient.get<CashSession | null>(
      `/api/caja/sesiones/activa?terminal_codigo=${encodeURIComponent(terminalCode)}`,
    ),

  listSessions: (limite = 20, terminalCode?: string) => {
    const params = new URLSearchParams({ limite: String(limite) });
    if (terminalCode && terminalCode.trim() !== '') {
      params.set('terminal_codigo', terminalCode.trim());
    }
    return apiClient.get<CashSession[]>(`/api/caja/sesiones?${params.toString()}`);
  },

  openSession: (payload: {
    terminal_codigo: string;
    efectivo_inicial_ves: string;
    efectivo_inicial_usd: string;
  }) => apiClient.post<CashSession>('/api/caja/sesiones/abrir', payload),

  getSessionFlow: (sessionId: number) =>
    apiClient.get<CashSessionFlow>(`/api/caja/sesiones/${sessionId}/flujo`, {
      silentErrorReport: true,
    }),

  createMovement: (
    sessionId: number,
    payload: {
      tipo_movimiento: 'ingreso_efectivo' | 'egreso_efectivo';
      moneda: 'VES' | 'USD';
      monto: string;
      motivo: string;
    },
  ) => apiClient.post<CashSessionFlow>(`/api/caja/sesiones/${sessionId}/movimientos`, payload),

  closeSession: (
    sessionId: number,
    payload: {
      efectivo_contado_ves: string;
      efectivo_contado_usd: string;
      notas_cierre?: string;
    },
  ) => apiClient.post<CashSessionFlow>(`/api/caja/sesiones/${sessionId}/cerrar`, payload),
};
