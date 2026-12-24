import { apiClient } from '../../shared/api/client';
import type {
  ExchangeRateItem,
  ExchangeRatePagedResponse,
  SettingsResponse,
  TaxItem,
} from './types';

export const settingsApi = {
  getAll: (signal?: AbortSignal) =>
    apiClient.get<SettingsResponse>('/api/configuraciones', { signal }),

  updateValues: (valores: Record<string, string | boolean | null>) =>
    apiClient.put<SettingsResponse>('/api/configuraciones', { valores }),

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

  getActiveRate: (signal?: AbortSignal) =>
    apiClient.get<ExchangeRateItem | null>('/api/tasas-cambio/vigente', { signal }),

  listRatesHistory: (limit = 30, offset = 0, signal?: AbortSignal) =>
    apiClient.get<ExchangeRateItem[]>(
      `/api/tasas-cambio?limite=${limit}&desplazamiento=${offset}`,
      { signal },
    ),

  listRatesHistoryPaged: (limit = 20, offset = 0, signal?: AbortSignal) =>
    apiClient.get<ExchangeRatePagedResponse>(
      `/api/tasas-cambio?paginado=1&limite=${limit}&desplazamiento=${offset}`,
      { signal },
    ),

  registerManualRate: (tasa_ves: string, fecha_vigencia: string) =>
    apiClient.post<ExchangeRateItem>('/api/tasas-cambio', { tasa_ves, fecha_vigencia }),

  syncFromBcv: () => apiClient.post<ExchangeRateItem>('/api/tasas-cambio/sincronizar-bcv'),
};
