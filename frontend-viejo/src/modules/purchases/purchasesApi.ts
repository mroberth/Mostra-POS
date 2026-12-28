import { apiClient } from '../../shared/api/client';

export interface SupplierItem {
  id: number;
  tipo_documento: 'J' | 'G' | 'V' | 'E' | 'P';
  numero_documento: string;
  documento_completo: string;
  nombre: string;
  telefono: string | null;
  correo: string | null;
  direccion: string | null;
  notas: string | null;
  activo: boolean;
  creado_en: string;
}

export interface PurchaseSummaryItem {
  id: number;
  numero_compra: string;
  numero_factura_proveedor: string;
  numero_control_proveedor: string | null;
  proveedor_id: number;
  proveedor_nombre: string;
  proveedor_tipo_documento: string;
  proveedor_numero_documento: string;
  almacen_nombre: string;
  usuario_nombre: string;
  tasa_bcv: string;
  fecha_factura: string;
  subtotal_usd: string;
  impuesto_iva_usd: string;
  total_usd: string;
  total_ves: string;
  estado: 'registrada' | 'anulada';
  creado_en: string;
}

export const purchasesApi = {
  listSuppliers: (q = '', soloActivos = false) => {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (soloActivos) params.set('solo_activos', '1');
    const qs = params.toString();
    return apiClient.get<SupplierItem[]>(`/api/proveedores${qs ? `?${qs}` : ''}`);
  },

  createSupplier: (payload: {
    tipo_documento: string;
    numero_documento: string;
    nombre: string;
    telefono?: string | null;
    correo?: string | null;
    direccion?: string | null;
    notas?: string | null;
    activo?: boolean;
  }) => apiClient.post<SupplierItem>('/api/proveedores', payload),

  updateSupplier: (
    id: number,
    payload: {
      tipo_documento: string;
      numero_documento: string;
      nombre: string;
      telefono?: string | null;
      correo?: string | null;
      direccion?: string | null;
      notas?: string | null;
      activo?: boolean;
    },
  ) => apiClient.put<SupplierItem>(`/api/proveedores/${id}`, payload),

  listPurchases: () => apiClient.get<PurchaseSummaryItem[]>('/api/compras'),

  createPurchase: (payload: {
    proveedor_id: number;
    numero_factura_proveedor: string;
    numero_control_proveedor?: string | null;
    fecha_factura: string;
    actualizar_costo: boolean;
    recargo_detal_porcentaje?: string;
    recargo_mayor_porcentaje?: string;
    notas?: string | null;
    items: Array<{
      producto_id: number;
      cantidad: string;
      costo_unitario_usd: string;
    }>;
  }) => apiClient.post<PurchaseSummaryItem>('/api/compras', payload),
};
