import { apiClient } from '../../shared/api/client';
import type { CashSession, CashSessionFlow } from './types';

export const cashApi = {
  getActiveSession: (terminalCode = 'CAJA-01') =>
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
    apiClient.get<CashSessionFlow>(`/api/caja/sesiones/${sessionId}/flujo`),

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
