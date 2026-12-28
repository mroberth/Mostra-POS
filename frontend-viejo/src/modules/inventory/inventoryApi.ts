import { apiClient } from '../../shared/api/client';

export interface WarehouseItem {
  id: number;
  legacy_id: string | null;
  codigo: string;
  nombre: string;
  por_defecto: boolean;
  activo: boolean;
}

export interface StockLevelItem {
  producto_id: number;
  sku: string;
  codigo_barras: string | null;
  nombre: string;
  unidad_medida: string;
  permite_cantidad_decimal: boolean;
  categoria_nombre: string | null;
  almacen_id: number;
  almacen_codigo: string;
  almacen_nombre: string;
  cantidad: string;
  alerta_inventario_minimo: string;
  bajo_minimo: boolean;
  negativo: boolean;
  actualizado_en: string | null;
  /** Solo presente para rol admin */
  costo_usd?: string;
  valor_inventario_usd?: string;
}

export type KardexMovementType =
  | 'venta'
  | 'anulacion_venta'
  | 'entrada_compra'
  | 'entrada_manual'
  | 'salida_manual'
  | 'entrada_traspaso'
  | 'salida_traspaso'
  | 'ajuste';

export interface KardexItem {
  id: number;
  producto_id: number;
  sku: string;
  producto_nombre: string;
  unidad_medida: string;
  almacen_id: number;
  almacen_codigo: string;
  almacen_nombre: string;
  tipo_movimiento: KardexMovementType;
  variacion_cantidad: string;
  saldo_posterior: string;
  tipo_referencia: string | null;
  referencia_id: number | null;
  nota: string | null;
  usuario_nombre: string;
  creado_en: string;
  /** Solo presente para rol admin */
  costo_unitario_usd?: string;
}

export interface PagedResponse<T> {
  items: T[];
  total: number;
  limite: number;
  desplazamiento: number;
}

export interface MovementResult {
  movimiento_id: number;
  producto_id: number;
  almacen_id: number;
  tipo_movimiento: string;
  saldo_anterior: string;
  variacion_cantidad: string;
  saldo_posterior: string;
}

export interface TransferResult {
  producto_id: number;
  cantidad: string;
  almacen_origen_id: number;
  saldo_origen_posterior: string;
  almacen_destino_id: number;
  saldo_destino_posterior: string;
  movimiento_salida_id: number;
  movimiento_entrada_id: number;
}

export const inventoryApi = {
  listWarehouses: (includeInactive = false, signal?: AbortSignal) =>
    apiClient.get<WarehouseItem[]>(
      `/api/inventario/almacenes${includeInactive ? '?incluir_inactivos=1' : ''}`,
      { signal },
    ),

  createWarehouse: (payload: {
    codigo: string;
    nombre: string;
    por_defecto: boolean;
    activo: boolean;
  }) => apiClient.post<WarehouseItem>('/api/inventario/almacenes', payload),

  updateWarehouse: (
    id: number,
    payload: {
      codigo: string;
      nombre: string;
      por_defecto: boolean;
      activo: boolean;
    },
  ) => apiClient.put<WarehouseItem>(`/api/inventario/almacenes/${id}`, payload),

  listStockLevels: (params: {
    q?: string;
    almacen_id?: number;
    solo_bajo_minimo?: boolean;
    solo_negativos?: boolean;
    limite?: number;
    desplazamiento?: number;
    signal?: AbortSignal;
  }) => {
    const query = new URLSearchParams();
    if (params.q?.trim()) query.set('q', params.q.trim());
    if (params.almacen_id) query.set('almacen_id', String(params.almacen_id));
    if (params.solo_bajo_minimo) query.set('solo_bajo_minimo', '1');
    if (params.solo_negativos) query.set('solo_negativos', '1');
    if (params.limite) query.set('limite', String(params.limite));
    if (params.desplazamiento) query.set('desplazamiento', String(params.desplazamiento));
    const qs = query.toString();
    return apiClient.get<PagedResponse<StockLevelItem>>(
      `/api/inventario/existencias${qs ? `?${qs}` : ''}`,
      { signal: params.signal },
    );
  },

  listKardex: (params: {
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
    return apiClient.get<PagedResponse<KardexItem>>(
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
  }) => apiClient.post<MovementResult>('/api/inventario/movimientos', payload),

  transferStock: (payload: {
    producto_id: number;
    almacen_origen_id: number;
    almacen_destino_id: number;
    cantidad: string;
    nota?: string;
  }) => apiClient.post<TransferResult>('/api/inventario/traspasos', payload),
};
