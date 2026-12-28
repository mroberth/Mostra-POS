import type { PrintReceiptPayload } from '../../shared/printing/printAdapter';
import type { ProductItem } from '../catalog/types';
import type { CustomerItem } from './customerTypes';

export type PaymentMethod =
  | 'efectivo_ves'
  | 'efectivo_usd'
  | 'debito'
  | 'credito'
  | 'pago_movil'
  | 'biopago'
  | 'zelle';

export type PriceMode = 'auto' | 'detal' | 'mayor';

export interface CartLine {
  product: ProductItem;
  cantidad: string;
  tarifa_forzada: PriceMode;
  descuento_usd: string;
}

export interface PaymentEntry {
  id: string;
  metodo_pago: PaymentMethod;
  moneda: 'VES' | 'USD';
  monto: string;
  referencia: string;
  banco_codigo?: string;
  dato_pagador?: string;
}

export interface SaleSummaryItem {
  id: number;
  numero_venta: string;
  sesion_caja_id: number;
  terminal_codigo: string;
  tasa_bcv: string;
  modo_tarifa: 'detal' | 'mayor' | 'mixto';
  subtotal_usd: string;
  descuento_usd: string;
  impuesto_iva_usd: string;
  base_igtf_usd: string;
  igtf_usd: string;
  total_usd: string;
  subtotal_ves: string;
  descuento_ves: string;
  impuesto_iva_ves: string;
  igtf_ves: string;
  total_ves: string;
  estado: 'completada' | 'anulada' | 'reembolsada';
  motivo_anulacion: string | null;
  anulado_en: string | null;
  creado_en: string;
  cajero_nombre: string;
  cliente_nombre: string | null;
  cliente_documento: string | null;
}

export interface SaleDetailLine {
  id: number;
  producto_id: number;
  sku_producto_historico: string;
  nombre_producto_historico: string;
  cantidad: string;
  tarifa_precio: 'detal' | 'mayor';
  costo_usd_historico?: string;
  precio_unitario_usd: string;
  precio_unitario_ves: string;
  descuento_usd: string;
  descuento_ves: string;
  tasa_impuesto_historico: string;
  impuesto_iva_usd: string;
  impuesto_iva_ves: string;
  total_linea_usd: string;
  total_linea_ves: string;
  vendido_con_inventario_negativo: boolean;
}

export interface SaleDetailPayment {
  id: number;
  tipo_operacion: 'pago' | 'vuelto' | 'reembolso';
  metodo_pago: PaymentMethod;
  moneda: 'VES' | 'USD';
  monto: string;
  tasa_bcv: string;
  monto_equivalente_ves: string;
  aplica_igtf: boolean;
  referencia: string | null;
  banco_codigo?: string | null;
  dato_pagador?: string | null;
  creado_en: string;
}

export interface SaleDetail {
  id: number;
  numero_venta: string;
  sesion_caja_id: number;
  almacen_id: number;
  terminal_id: number;
  terminal_codigo: string;
  cajero_nombre: string;
  cliente: {
    id: number;
    documento: string;
    nombre: string;
    telefono: string | null;
    direccion: string | null;
  } | null;
  tasa_bcv: string;
  modo_tarifa: 'detal' | 'mayor' | 'mixto';
  subtotal_usd: string;
  descuento_usd: string;
  impuesto_iva_usd: string;
  base_igtf_usd: string;
  igtf_usd: string;
  total_usd: string;
  subtotal_ves: string;
  descuento_ves: string;
  impuesto_iva_ves: string;
  igtf_ves: string;
  total_ves: string;
  estado: 'completada' | 'anulada' | 'reembolsada';
  motivo_anulacion: string | null;
  anulado_por_nombre: string | null;
  anulado_en: string | null;
  estado_fiscal: string;
  creado_en: string;
  detalle: SaleDetailLine[];
  pagos: SaleDetailPayment[];
  comprobante: PrintReceiptPayload;
}

export interface HeldTicketItem {
  id: number;
  terminal_id: number;
  usuario_id: number;
  usuario_nombre: string;
  etiqueta: string | null;
  datos_carrito: {
    items: CartLine[];
    modo_tarifa?: PriceMode;
    cliente?: CustomerItem | null;
  };
  creado_en: string;
}

export const PAYMENT_METHODS_META: Record<
  PaymentMethod,
  { label: string; currency: 'VES' | 'USD'; requiresRef: boolean; canBeChange: boolean }
> = {
  efectivo_usd: { label: 'Efectivo USD', currency: 'USD', requiresRef: false, canBeChange: true },
  efectivo_ves: { label: 'Efectivo Bs', currency: 'VES', requiresRef: false, canBeChange: true },
  pago_movil: { label: 'Pago Móvil', currency: 'VES', requiresRef: true, canBeChange: true },
  debito: { label: 'Débito', currency: 'VES', requiresRef: true, canBeChange: false },
  credito: { label: 'Crédito', currency: 'VES', requiresRef: true, canBeChange: false },
  biopago: { label: 'Biopago', currency: 'VES', requiresRef: false, canBeChange: false },
  zelle: { label: 'Zelle', currency: 'USD', requiresRef: true, canBeChange: true },
};
