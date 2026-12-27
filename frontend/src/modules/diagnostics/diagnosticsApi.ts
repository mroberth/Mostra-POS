import { apiClient } from '../../shared/api/client';

export type DiagnosticErrorOrigin = 'backend' | 'frontend' | 'periferico' | 'fiscal' | 'sistema';
export type DiagnosticErrorSeverity = 'info' | 'advertencia' | 'error' | 'critico';
export type DiagnosticErrorStatus = 'abierto' | 'resuelto' | 'ignorado';

export interface DiagnosticErrorSummary {
  id: number;
  huella_hash: string;
  origen: DiagnosticErrorOrigin;
  severidad: DiagnosticErrorSeverity;
  modulo: string;
  codigo_error: string | null;
  mensaje: string;
  metodo_http: string | null;
  ruta: string | null;
  estado_http: number | null;
  archivo: string | null;
  linea: number | null;
  ocurrencias: number;
  primera_vez: string;
  ultima_vez: string;
  estado: DiagnosticErrorStatus;
  nota_resolucion: string | null;
  resuelto_en: string | null;
  rol_codigo: string | null;
  terminal_codigo: string | null;
}

export interface DiagnosticErrorDetail extends DiagnosticErrorSummary {
  traza_sanitizada: string | null;
  contexto: Record<string, unknown> | null;
  usuario_id: number | null;
  resuelto_por: number | null;
}

export interface DiagnosticsOverview {
  generado_en: string;
  entorno: {
    app_env: string;
    app_debug: boolean;
    php_version: string;
    sapi: string;
    zona_horaria: string;
    memoria_limite: string;
    memoria_uso_mb: number;
    extensiones: {
      requeridas: Record<string, boolean>;
      opcionales: Record<string, boolean>;
    };
    disco: {
      libre_gb: number | null;
      total_gb: number | null;
      uso_porcentaje: number | null;
    };
  };
  base_datos: {
    conectada: boolean;
    latencia_ms: number | null;
    error: string | null;
  };
  metricas: {
    total_grupos: number;
    total_ocurrencias: number;
    abiertos: number;
    resueltos: number;
    ignorados: number;
    total_5xx: number;
    total_4xx: number;
    porcentaje_5xx: number;
    errores_por_hora: Array<{ etiqueta: string; cantidad: number }>;
    errores_por_dia: Array<{ etiqueta: string; cantidad: number }>;
    top_modulos: Array<{ modulo: string; ocurrencias: number; grupos: number }>;
    top_rutas: Array<{ ruta: string; ocurrencias: number; ultimo_estado_http: number | null }>;
    por_origen: Array<{ origen: string; grupos: number; ocurrencias: number }>;
    fuente_respaldo_jsonl?: boolean;
  };
  migraciones: {
    total_archivos: number;
    aplicadas_total: number;
    pendientes_total: number;
    pendientes: string[];
  };
  respaldo: {
    estado: 'al_dia' | 'pendiente' | 'sin_respaldo';
    ultimo_exitoso_en: string | null;
    bd_incluida: boolean;
    tamano_bytes: number;
  };
  cola_fiscal: {
    disponible: boolean;
    con_error: number;
    contingencia_pendiente: number;
    pendientes: number;
    fallos_recientes: Array<{
      id: number;
      documento_fiscal_id: number;
      intento_numero: number;
      proveedor: string;
      estado: string;
      codigo_http: number | null;
      mensaje_error: string | null;
      creado_en: string;
    }>;
  };
  print_agent: Array<{
    url: string;
    en_linea: boolean;
    latencia_ms: number | null;
    detalle: string;
  }>;
  logs_jsonl: {
    fechas_disponibles: string[];
    directorio_escribible: boolean;
  };
  php_error_log: {
    disponible: boolean;
    origen: string | null;
    lineas: string[];
  };
}

export interface DiagnosticSelfTestResult {
  ejecutado_en: string;
  estado_global: 'ok' | 'advertencia' | 'fallo';
  resumen: {
    ok: number;
    advertencias: number;
    fallos: number;
    total: number;
  };
  checks: Array<{
    codigo: string;
    nombre: string;
    estado: 'ok' | 'advertencia' | 'fallo';
    detalle: string;
    latencia_ms?: number | null;
  }>;
}

export interface DiagnosticJsonlResponse {
  fechas_disponibles: string[];
  fecha_activa: string | null;
  entradas: Array<Record<string, unknown>>;
}

export interface DiagnosticErrorListResponse {
  items: DiagnosticErrorSummary[];
  total: number;
  limite: number;
  desplazamiento: number;
}

function toQueryString(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && String(v).trim() !== '') {
      sp.set(k, String(v));
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export const diagnosticsApi = {
  getOverview: (days = 7) =>
    apiClient.get<DiagnosticsOverview>(`/api/sistema/diagnostico/resumen?dias=${days}`),

  listErrors: (filters: {
    estado?: string;
    origen?: string;
    severidad?: string;
    q?: string;
    limite?: number;
    desplazamiento?: number;
  }) =>
    apiClient.get<DiagnosticErrorListResponse>(
      `/api/sistema/diagnostico/errores${toQueryString(filters)}`,
    ),

  getErrorDetail: (id: number) =>
    apiClient.get<DiagnosticErrorDetail>(`/api/sistema/diagnostico/errores/${id}`),

  updateErrorStatus: (id: number, estado: DiagnosticErrorStatus, nota_resolucion?: string) =>
    apiClient.patch<DiagnosticErrorDetail>(`/api/sistema/diagnostico/errores/${id}/estado`, {
      estado,
      nota_resolucion,
    }),

  listJsonlLogs: (fecha?: string, limite = 100) =>
    apiClient.get<DiagnosticJsonlResponse>(
      `/api/sistema/diagnostico/logs-jsonl${toQueryString({ fecha, limite })}`,
    ),

  runSelfTest: () =>
    apiClient.post<DiagnosticSelfTestResult>('/api/sistema/diagnostico/self-test', {}),

  buildAiReport: (errorId?: number) =>
    apiClient.post<{ markdown: string; generado_en: string }>(
      '/api/sistema/diagnostico/reporte-ia',
      errorId ? { error_id: errorId } : {},
    ),
};
