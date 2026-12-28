import { apiClient } from '../../shared/api/client';
import type {
  BackupStatus,
  BusinessProfilePreset,
  ExchangeRateItem,
  ExchangeRatePagedResponse,
  SettingsResponse,
  SupportedCurrencyCode,
  TaxItem,
  UserTerminalPreferences,
} from './types';

export const settingsApi = {
  getAll: (signal?: AbortSignal) =>
    apiClient.get<SettingsResponse>('/api/configuraciones', { signal }),

  updateValues: (valores: Record<string, unknown>) =>
    apiClient.put<SettingsResponse>('/api/configuraciones', { valores }),

  listBusinessProfiles: (signal?: AbortSignal) =>
    apiClient.get<BusinessProfilePreset[]>('/api/configuraciones/perfiles-rubro', { signal }),

  applyBusinessProfile: (codigo: string) =>
    apiClient.post<{ perfil_aplicado: string; configuracion: SettingsResponse }>(
      '/api/configuraciones/aplicar-perfil',
      { codigo },
    ),

  getUserPreferences: (terminalCodigo = 'CAJA-01', signal?: AbortSignal) =>
    apiClient.get<UserTerminalPreferences>(
      `/api/preferencias?terminal_codigo=${encodeURIComponent(terminalCodigo)}`,
      { signal },
    ),

  updateUserPreferences: (payload: {
    terminal_codigo?: string;
    productos_favoritos?: number[];
    mostrar_fotos?: boolean;
    densidad_catalogo?: 'tactil' | 'compacta';
    orden_metodos_pago?: string[];
    moneda_protagonista?: 'USD' | 'VES';
  }) => apiClient.put<UserTerminalPreferences>('/api/preferencias', payload),

  uploadLogo: (formData: FormData) =>
    apiClient.upload<{ ruta_logo: string }>('/api/configuraciones/logo', formData),

  listTaxes: (onlyActive = false, signal?: AbortSignal) =>
    apiClient.get<TaxItem[]>(`/api/impuestos${onlyActive ? '?solo_activos=1' : ''}`, { signal }),

  createTax: (payload: {
    codigo: string;
    nombre: string;
    tasa: string;
    codigo_fiscal: string | null;
    por_defecto: boolean;
    activo: boolean;
  }) => apiClient.post<TaxItem>('/api/impuestos', payload),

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

  listRatesHistory: (
    limit = 30,
    offset = 0,
    signal?: AbortSignal,
    moneda: SupportedCurrencyCode = 'USD',
  ) =>
    apiClient.get<ExchangeRateItem[]>(
      `/api/tasas-cambio?moneda=${encodeURIComponent(moneda)}&limite=${limit}&desplazamiento=${offset}`,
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
};
