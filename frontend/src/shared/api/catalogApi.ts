import { apiClient } from './client';

export interface CategoryItem {
  id: number;
  categoria_padre_id: number | null;
  nombre: string;
  orden: number;
  ruta_imagen_miniatura: string | null;
  activo: boolean;
  total_productos: number;
  creado_en: string;
  actualizado_en: string;
}

export interface ProductItem {
  id: number;
  categoria_id: number | null;
  categoria_nombre: string | null;
  impuesto_id: number;
  impuesto_codigo: string;
  impuesto_nombre: string;
  impuesto_tasa: string;
  sku: string;
  codigo_barras: string | null;
  nombre: string;
  unidad_medida: string;
  permite_cantidad_decimal: boolean;
  /** Presentes únicamente para rol admin (strip en backend para otros roles) */
  costo_usd?: string;
  margen_detal_porcentaje?: string | null;
  recargo_detal_porcentaje?: string | null;
  margen_venta_detal_porcentaje?: string | null;
  precio_detal_usd: string;
  precio_detal_ves: string | null;
  precio_mayor_usd: string | null;
  precio_mayor_ves: string | null;
  cantidad_minima_mayor: string | null;
  es_precio_fijo_ves: boolean;
  precio_fijo_ves: string | null;
  ruta_imagen_miniatura: string | null;
  ruta_imagen_grande: string | null;
  controla_inventario: boolean;
  stock_actual: string;
  alerta_inventario_minimo: string;
  activo: boolean;
  creado_en: string;
  actualizado_en: string;
}

export interface ProductListResponse {
  items: ProductItem[];
  total: number;
  tasa_bcv_vigente: string | null;
  limite: number;
  desplazamiento: number;
}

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
  listCategories: (includeInactive = false, signal?: AbortSignal) =>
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

  listProducts: (params: ProductQueryParams = {}) => {
    const query = new URLSearchParams();
    if (params.q?.trim()) query.set('q', params.q.trim());
    if (params.categoria_id) query.set('categoria_id', params.categoria_id);
    if (params.activo) query.set('activo', params.activo);
    if (params.limite) query.set('limite', String(params.limite));
    if (params.desplazamiento) query.set('desplazamiento', String(params.desplazamiento));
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
