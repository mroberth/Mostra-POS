import { apiClient } from './client';

export interface SystemPulseRate {
  id: number;
  codigo_moneda: string;
  tasa_ves: string;
  origen: 'bcv_auto' | 'manual' | string;
  fecha_vigencia: string;
  horas_sin_actualizar: number;
  esta_vencida: boolean;
}

export interface SystemPulseVersions {
  tasa_bcv_id: number | null;
  tasa_bcv_ves: string | null;
  tasa_bcv_fecha: string | null;
  tasa_bcv_vencida: boolean;
  configuracion_actualizada_en: string | null;
  impuestos_hash: string;
  ultima_venta_id: number;
  ultimo_movimiento_inventario_id: number;
  ultima_sesion_caja_id: number;
  sesiones_abiertas: number;
}

export interface OpenCashSessionPulse {
  sesion_id: number;
  terminal_id: number;
  terminal_codigo: string;
  terminal_nombre: string;
  cajero_nombre: string;
  abierto_en: string;
  ventas_turno: number;
}

export interface AdminTodayPulseSummary {
  ventas_cantidad: number;
  ventas_total_usd: string;
  ventas_total_ves: string;
  productos_por_agotarse: number;
  productos_sin_existencia: number;
  creditos_pendientes_cantidad: number;
}

export interface SystemPulseData {
  servidor_en_linea: boolean;
  autenticado: boolean;
  servidor_hora: string;
  tasa_bcv: SystemPulseRate | null;
  hash_pulso: string;
  versiones: SystemPulseVersions | null;
  cajas_abiertas: OpenCashSessionPulse[];
  resumen_hoy: AdminTodayPulseSummary | null;
}

export interface HealthCheckData {
  status: 'online';
  service: string;
  php_version: string;
  timezone: string;
  database: {
    connected: boolean;
    engine: string;
  };
  timestamp: string;
}

export const systemApi = {
  getPulse: (options?: { signal?: AbortSignal; skipAuth?: boolean }) =>
    apiClient.get<SystemPulseData>('/api/sistema/pulso', {
      signal: options?.signal,
      skipAuth: options?.skipAuth ?? false,
      silentErrorReport: true,
      timeoutMs: 4500,
    }),

  getHealth: (signal?: AbortSignal) =>
    apiClient.get<HealthCheckData>('/api/health', {
      signal,
      skipAuth: true,
      silentErrorReport: true,
      timeoutMs: 4500,
    }),
};
