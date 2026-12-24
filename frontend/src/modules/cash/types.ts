export interface CashSession {
  id: number;
  terminal_id: number;
  terminal_codigo: string;
  terminal_nombre: string;
  almacen_por_defecto_id: number | null;
  abierto_por: number;
  abierto_por_nombre: string;
  cerrado_por: number | null;
  cerrado_por_nombre: string | null;
  estado: 'abierta' | 'cerrada';
  efectivo_inicial_ves: string;
  efectivo_inicial_usd: string;
  tasa_bcv_cierre: string | null;
  efectivo_esperado_ves: string | null;
  efectivo_contado_ves: string | null;
  efectivo_esperado_usd: string | null;
  efectivo_contado_usd: string | null;
  notas_cierre: string | null;
  abierto_en: string;
  cerrado_en: string | null;
}

export interface CashMethodFlowRow {
  moneda: 'VES' | 'USD';
  metodo_pago:
    | 'efectivo_ves'
    | 'efectivo_usd'
    | 'debito'
    | 'credito'
    | 'pago_movil'
    | 'biopago'
    | 'zelle';
  total_entradas: string;
  total_salidas: string;
  monto_neto: string;
}

export interface CashMovementItem {
  id: number;
  sesion_caja_id: number;
  tipo_movimiento: 'ingreso_efectivo' | 'egreso_efectivo';
  moneda: 'VES' | 'USD';
  monto: string;
  motivo: string;
  usuario_id: number;
  usuario_nombre: string;
  creado_en: string;
}

export interface CurrencyCashTotals {
  efectivo_inicial: string;
  ventas_efectivo_entradas: string;
  ventas_efectivo_salidas: string;
  ventas_efectivo_neto: string;
  ingresos_manuales: string;
  egresos_manuales: string;
  otros_metodos_neto: string;
  total_neto_moneda: string;
  efectivo_esperado: string;
}

export interface CashSalesSummary {
  ventas_completadas: number;
  ventas_anuladas: number;
  total_facturado_usd: string;
  total_facturado_ves: string;
  total_iva_usd: string;
  total_iva_ves: string;
  total_igtf_usd: string;
  total_igtf_ves: string;
}

export interface CashSessionFlow {
  sesion: CashSession;
  resumen_ventas: CashSalesSummary;
  flujo_por_metodo: CashMethodFlowRow[];
  movimientos_efectivo: CashMovementItem[];
  totales_ves: CurrencyCashTotals;
  totales_usd: CurrencyCashTotals;
  diferencia_ves?: string;
  diferencia_usd?: string;
}
