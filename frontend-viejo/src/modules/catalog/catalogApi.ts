import { apiClient } from '../../shared/api/client';
import type { CategoryItem, ProductItem, ProductListResponse } from './types';

export interface ProductQueryParams {
  q?: string;
  categoria_id?: string;
  activo?: string;
  limite?: number;
  desplazamiento?: number;
  signal?: AbortSignal;
}

export interface ProductWritePayload {
  categoria_id: number | null;
  impuesto_id: number;
  sku: string;
  codigo_barras: string | null;
  nombre: string;
  unidad_medida: string;
  permite_cantidad_decimal: boolean;
  costo_usd?: string;
  precio_detal_usd: string;
  precio_mayor_usd: string | null;
  cantidad_minima_mayor: string | null;
  controla_inventario: boolean;
  activo: boolean;
  alerta_inventario_minimo?: string;
}

export const catalogApi = {
  listCategories: (includeInactive = true, signal?: AbortSignal) =>
    apiClient.get<CategoryItem[]>(
      `/api/categorias${includeInactive ? '?incluir_inactivas=1' : ''}`,
      { signal },
    ),

  createCategory: (payload: {
    nombre: string;
    categoria_padre_id: number | null;
    orden: number;
    activo: boolean;
  }) => apiClient.post<CategoryItem>('/api/categorias', payload),

  updateCategory: (
    id: number,
    payload: {
      nombre: string;
      categoria_padre_id: number | null;
      orden: number;
      activo: boolean;
    },
  ) => apiClient.put<CategoryItem>(`/api/categorias/${id}`, payload),

  listProducts: (params: ProductQueryParams = {}) => {
    const query = new URLSearchParams();
    if (params.q?.trim()) {
      query.set('q', params.q.trim());
    }
    if (params.categoria_id) {
      query.set('categoria_id', params.categoria_id);
    }
    if (params.activo) {
      query.set('activo', params.activo);
    }
    if (params.limite) {
      query.set('limite', String(params.limite));
    }
    if (params.desplazamiento) {
      query.set('desplazamiento', String(params.desplazamiento));
    }
    const qs = query.toString();
    return apiClient.get<ProductListResponse>(`/api/productos${qs ? `?${qs}` : ''}`, {
      signal: params.signal,
    });
  },

  findByCode: (
    code: string,
    options?: { signal?: AbortSignal; silentErrorReport?: boolean },
  ) =>
    apiClient.get<ProductItem>(
      `/api/productos/buscar-codigo/${encodeURIComponent(code.trim())}`,
      {
        signal: options?.signal,
        silentErrorReport: options?.silentErrorReport,
      },
    ),

  createProduct: (payload: ProductWritePayload) =>
    apiClient.post<ProductItem>('/api/productos', payload),

  updateProduct: (id: number, payload: ProductWritePayload) =>
    apiClient.put<ProductItem>(`/api/productos/${id}`, payload),

  uploadProductImage: (id: number, formData: FormData) =>
    apiClient.upload<ProductItem>(`/api/productos/${id}/imagen`, formData),
};
