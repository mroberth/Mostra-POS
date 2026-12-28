import { apiClient } from './client';

export type DocumentType = 'V' | 'E' | 'J' | 'G' | 'P';

export interface CustomerItem {
  id: number;
  legacy_id: string | null;
  tipo_documento: DocumentType;
  numero_documento: string;
  documento_completo: string;
  nombre: string;
  telefono: string | null;
  correo: string | null;
  direccion: string | null;
  limite_credito_usd?: string;
  dias_credito?: number;
  activo: boolean;
  creado_en: string;
  actualizado_en: string;
}

export interface CustomerListResponse {
  items: CustomerItem[];
  total: number;
  limite: number;
  desplazamiento: number;
}

export interface CustomerWritePayload {
  tipo_documento: DocumentType;
  numero_documento: string;
  nombre: string;
  telefono: string | null;
  correo: string | null;
  direccion: string | null;
  limite_credito_usd?: string;
  dias_credito?: number;
  activo?: boolean;
}

export const customersApi = {
  list: (params: { q?: string; activo?: string; limite?: number; signal?: AbortSignal } = {}) => {
    const query = new URLSearchParams();
    if (params.q?.trim()) query.set('q', params.q.trim());
    if (params.activo) query.set('activo', params.activo);
    if (params.limite) query.set('limite', String(params.limite));
    const qs = query.toString();
    return apiClient.get<CustomerListResponse>(`/api/clientes${qs ? `?${qs}` : ''}`, {
      signal: params.signal,
    });
  },

  findByDocument: (
    tipo_documento: DocumentType,
    numero_documento: string,
    options?: { signal?: AbortSignal; silentErrorReport?: boolean },
  ) => {
    const query = new URLSearchParams({ tipo_documento, numero_documento });
    return apiClient.get<CustomerItem>(`/api/clientes/buscar-documento?${query.toString()}`, {
      signal: options?.signal,
      silentErrorReport: options?.silentErrorReport,
    });
  },

  create: (payload: CustomerWritePayload) =>
    apiClient.post<CustomerItem>('/api/clientes', payload),

  update: (id: number, payload: CustomerWritePayload) =>
    apiClient.put<CustomerItem>(`/api/clientes/${id}`, payload),
};
