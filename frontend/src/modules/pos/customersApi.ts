import { apiClient } from '../../shared/api/client';
import type {
  CustomerItem,
  CustomerListResponse,
  CustomerWritePayload,
  DocumentType,
} from './customerTypes';

export const customersApi = {
  list: (params: { q?: string; activo?: string; limite?: number } = {}) => {
    const query = new URLSearchParams();
    if (params.q?.trim()) query.set('q', params.q.trim());
    if (params.activo) query.set('activo', params.activo);
    if (params.limite) query.set('limite', String(params.limite));
    const qs = query.toString();
    return apiClient.get<CustomerListResponse>(`/api/clientes${qs ? `?${qs}` : ''}`);
  },

  findByDocument: (tipo_documento: DocumentType, numero_documento: string) => {
    const query = new URLSearchParams({ tipo_documento, numero_documento });
    return apiClient.get<CustomerItem>(`/api/clientes/buscar-documento?${query.toString()}`);
  },

  create: (payload: CustomerWritePayload) =>
    apiClient.post<CustomerItem>('/api/clientes', payload),

  update: (id: number, payload: CustomerWritePayload) =>
    apiClient.put<CustomerItem>(`/api/clientes/${id}`, payload),
};
