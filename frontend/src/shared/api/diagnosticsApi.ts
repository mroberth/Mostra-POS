import { apiClient } from './client';

export type DiagnosticErrorStatus = 'abierto' | 'resuelto' | 'ignorado';

export interface DiagnosticErrorSummary {
  id: number;
  origen: string;
  severidad: string;
  modulo: string;
  codigo_error: string | null;
  mensaje: string;
  metodo_http: string | null;
  ruta: string | null;
  estado_http: number | null;
  ocurrencias: number;
  ultima_vez: string;
  estado: DiagnosticErrorStatus;
}

export interface DiagnosticsOverview {
  generado_en: string;
  base_datos: {
    conectada: boolean;
    latencia_ms: number | null;
  };
  metricas: {
    abiertos: number;
    resueltos: number;
    total_ocurrencias: number;
    porcentaje_5xx: number;
  };
  migraciones: {
    pendientes_total: number;
  };
  respaldo: {
    estado: string;
    ultimo_exitoso_en: string | null;
  };
}

export interface DiagnosticSelfTestResult {
  estado_global: 'ok' | 'advertencia' | 'fallo';
  checks: Array<{
    codigo: string;
    nombre: string;
    estado: 'ok' | 'advertencia' | 'fallo';
    detalle: string;
  }>;
}

export const diagnosticsApi = {
  getOverview: (days = 7) =>
    apiClient.get<DiagnosticsOverview>(`/api/sistema/diagnostico/resumen?dias=${days}`),

  listErrors: (estado?: string) =>
    apiClient.get<{ items: DiagnosticErrorSummary[]; total: number }>(
      `/api/sistema/diagnostico/errores${estado ? `?estado=${encodeURIComponent(estado)}` : ''}`,
    ),

  updateErrorStatus: (id: number, estado: DiagnosticErrorStatus, nota_resolucion?: string) =>
    apiClient.patch(`/api/sistema/diagnostico/errores/${id}/estado`, {
      estado,
      nota_resolucion,
    }),

  runSelfTest: () =>
    apiClient.post<DiagnosticSelfTestResult>('/api/sistema/diagnostico/self-test', {}),

  buildAiReport: (errorId?: number) =>
    apiClient.post<{ markdown: string }>('/api/sistema/diagnostico/reporte-ia', errorId ? { error_id: errorId } : {}),
};
