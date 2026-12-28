import { apiClient } from './client';

export interface WarehouseItem {
  id: number;
  legacy_id: string | null;
  codigo: string;
  nombre: string;
  por_defecto: boolean;
  activo: boolean;
}

export type InventoryMovementType =
  | 'venta'
  | 'anulacion_venta'
  | 'entrada_compra'
  | 'entrada_manual'
  | 'salida_manual'
  | 'entrada_traspaso'
  | 'salida_traspaso'
  | 'ajuste'
  | 'devolucion_cliente';

export interface InventoryMovementItem {
  id: number;
  producto_id: number;
  sku: string;
  producto_nombre: string;
  unidad_medida: string;
  almacen_id: number;
  almacen_codigo: string;
  almacen_nombre: string;
  tipo_movimiento: InventoryMovementType;
  variacion_cantidad: string;
  saldo_posterior: string;
  tipo_referencia: string | null;
  referencia_id: number | null;
  nota: string | null;
  usuario_nombre: string;
  creado_en: string;
  costo_unitario_usd?: string;
}

export interface PagedResponse<T> {
  items: T[];
  total: number;
  limite: number;
  desplazamiento: number;
}

export const inventoryApi = {
  listWarehouses: (includeInactive = false, signal?: AbortSignal) =>
    apiClient.get<WarehouseItem[]>(
      `/api/inventario/almacenes${includeInactive ? '?incluir_inactivos=1' : ''}`,
      { signal },
    ),

  listMovements: (params: {
    producto_id?: number;
    almacen_id?: number;
    tipo_movimiento?: string;
    desde?: string;
    hasta?: string;
    limite?: number;
    desplazamiento?: number;
    signal?: AbortSignal;
  }) => {
    const query = new URLSearchParams();
    if (params.producto_id) query.set('producto_id', String(params.producto_id));
    if (params.almacen_id) query.set('almacen_id', String(params.almacen_id));
    if (params.tipo_movimiento) query.set('tipo_movimiento', params.tipo_movimiento);
    if (params.desde) query.set('desde', params.desde);
    if (params.hasta) query.set('hasta', params.hasta);
    if (params.limite) query.set('limite', String(params.limite));
    if (params.desplazamiento) query.set('desplazamiento', String(params.desplazamiento));
    const qs = query.toString();
    // El backend conserva la ruta tecnica /api/inventario/kardex
    return apiClient.get<PagedResponse<InventoryMovementItem>>(
      `/api/inventario/kardex${qs ? `?${qs}` : ''}`,
      { signal: params.signal },
    );
  },

  registerMovement: (payload: {
    producto_id: number;
    almacen_id: number;
    tipo_movimiento: 'entrada_compra' | 'entrada_manual' | 'salida_manual' | 'ajuste';
    cantidad?: string;
    cantidad_contada?: string;
    costo_unitario_usd?: string;
    alerta_inventario_minimo?: string;
    nota?: string;
  }) => apiClient.post('/api/inventario/movimientos', payload),

  transferStock: (payload: {
    producto_id: number;
    almacen_origen_id: number;
    almacen_destino_id: number;
    cantidad: string;
    nota?: string;
  }) => apiClient.post('/api/inventario/traspasos', payload),
};
