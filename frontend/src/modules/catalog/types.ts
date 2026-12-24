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
  /** Recargo sobre costo (markup) mantenido por compatibilidad */
  margen_detal_porcentaje?: string | null;
  recargo_detal_porcentaje?: string | null;
  /** Margen bruto sobre venta: (venta - costo) / venta * 100 */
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
