import { getStationTerminalCode } from '../config/stationConfig';
import { apiClient } from './client';

export interface SettingMetaRow {
  clave: string;
  valor: string | null;
  tipo_valor: 'texto' | 'numero' | 'booleano' | 'json';
  grupo: string;
  descripcion: string | null;
  actualizado_en: string;
}

export interface TaxItem {
  id: number;
  codigo: string;
  nombre: string;
  tasa: string;
  codigo_fiscal: string | null;
  por_defecto: boolean;
  activo: boolean;
}

export interface TerminalItem {
  id: number;
  codigo: string;
  nombre: string;
  almacen_por_defecto_id: number | null;
  modo_impresora: 'ninguno' | 'agente_escpos' | 'agente_fiscal';
  url_agente_impresora: string | null;
  activo: boolean;
}

export interface WarehouseItem {
  id: number;
  codigo: string;
  nombre: string;
  por_defecto: boolean;
  activo: boolean;
}

export interface SettingsResponse {
  valores: Record<string, unknown>;
  items: SettingMetaRow[];
  impuestos: TaxItem[];
  terminales: TerminalItem[];
  almacenes: WarehouseItem[];
}

export interface UserTerminalPreferences {
  usuario_id: number;
  terminal_id: number;
  productos_favoritos: number[];
  mostrar_fotos: boolean;
  densidad_catalogo: 'tactil' | 'compacta';
  orden_metodos_pago: string[];
  moneda_protagonista: 'USD' | 'VES';
  actualizado_en: string | null;
}

export type SupportedCurrencyCode = 'USD' | 'EUR';

export interface ExchangeRateItem {
  id: number;
  codigo_moneda: string;
  tasa_ves: string;
  origen: 'bcv_auto' | 'manual';
  fuente_api?: 'dolarapi' | 'bcv_directo';
  sin_cambios?: boolean;
  fecha_vigencia: string;
  activo: boolean;
  programada?: boolean;
  horas_sin_actualizar?: number;
  umbral_alerta_horas?: number;
  esta_vencida?: boolean;
  creado_por: number | null;
  creado_por_nombre: string | null;
  creado_en: string;
}

export interface ExchangeRatePagedResponse {
  items: ExchangeRateItem[];
  total: number;
  limite: number;
  desplazamiento: number;
}

export interface BackupStatus {
  estado: 'al_dia' | 'pendiente' | 'sin_respaldo';
  ultimo_exitoso_en: string | null;
  horas_desde_ultimo: number | null;
  tamano_bytes: number | null;
  bd_incluida: boolean;
  archivos_uploads: number;
  copia_secundaria_ok: boolean;
  copia_secundaria_detalle: string | null;
}

export const settingsApi = {
  getAll: (signal?: AbortSignal) =>
    apiClient.get<SettingsResponse>('/api/configuraciones', { signal }),

  updateValues: (valores: Record<string, unknown>) =>
    apiClient.put<SettingsResponse>('/api/configuraciones', { valores }),

  uploadLogo: (formData: FormData) =>
    apiClient.upload<{ ruta_logo: string }>('/api/configuraciones/logo', formData),

  getUserPreferences: (terminalCodigo = getStationTerminalCode(), signal?: AbortSignal) =>
    apiClient.get<UserTerminalPreferences>(
      `/api/preferencias?terminal_codigo=${encodeURIComponent(terminalCodigo)}`,
      { signal, silentErrorReport: true },
    ),

  updateUserPreferences: (payload: {
    terminal_codigo?: string;
    productos_favoritos?: number[];
    mostrar_fotos?: boolean;
    densidad_catalogo?: 'tactil' | 'compacta';
    orden_metodos_pago?: string[];
    moneda_protagonista?: 'USD' | 'VES';
  }) => apiClient.put<UserTerminalPreferences>('/api/preferencias', payload),

  listTaxes: (onlyActive = false, signal?: AbortSignal) =>
    apiClient.get<TaxItem[]>(`/api/impuestos${onlyActive ? '?solo_activos=1' : ''}`, { signal }),

  updateTax: (
    id: number,
    payload: {
      nombre: string;
      tasa: string;
      codigo_fiscal: string | null;
      por_defecto: boolean;
      activo: boolean;
    },
  ) => apiClient.put<TaxItem>(`/api/impuestos/${id}`, payload),

  getActiveRate: (signal?: AbortSignal, moneda: SupportedCurrencyCode = 'USD') =>
    apiClient.get<ExchangeRateItem | null>(
      `/api/tasas-cambio/vigente?moneda=${encodeURIComponent(moneda)}`,
      { signal },
    ),

  listRatesHistoryPaged: (
    limit = 20,
    offset = 0,
    signal?: AbortSignal,
    moneda: SupportedCurrencyCode = 'USD',
  ) =>
    apiClient.get<ExchangeRatePagedResponse>(
      `/api/tasas-cambio?paginado=1&moneda=${encodeURIComponent(moneda)}&limite=${limit}&desplazamiento=${offset}`,
      { signal },
    ),

  registerManualRate: (
    tasa_ves: string,
    fecha_vigencia: string,
    codigo_moneda: SupportedCurrencyCode = 'USD',
  ) =>
    apiClient.post<ExchangeRateItem>('/api/tasas-cambio', {
      codigo_moneda,
      tasa_ves,
      fecha_vigencia,
    }),

  syncFromBcv: (codigo_moneda: SupportedCurrencyCode = 'USD') =>
    apiClient.post<ExchangeRateItem>('/api/tasas-cambio/sincronizar-bcv', { codigo_moneda }),

  getBackupStatus: (signal?: AbortSignal) =>
    apiClient.get<BackupStatus>('/api/configuraciones/respaldos/estado', { signal }),

  runBackupNow: () =>
    apiClient.post<BackupStatus>('/api/configuraciones/respaldos/ejecutar'),

  listTerminals: (onlyActive = false, signal?: AbortSignal) =>
    apiClient.get<TerminalItem[]>(`/api/terminales${onlyActive ? '?solo_activas=1' : ''}`, {
      signal,
    }),

  createTerminal: (payload: {
    codigo: string;
    nombre: string;
    almacen_por_defecto_id: number | null;
    modo_impresora: TerminalItem['modo_impresora'];
    url_agente_impresora: string | null;
    activo: boolean;
  }) => apiClient.post<TerminalItem>('/api/terminales', payload),

  updateTerminal: (
    id: number,
    payload: {
      nombre: string;
      almacen_por_defecto_id: number | null;
      modo_impresora: TerminalItem['modo_impresora'];
      url_agente_impresora: string | null;
      activo: boolean;
    },
  ) => apiClient.put<TerminalItem>(`/api/terminales/${id}`, payload),
};
