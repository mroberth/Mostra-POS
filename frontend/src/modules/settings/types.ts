export interface SettingMetaRow {
  clave: string;
  valor: string | null;
  tipo_valor: 'texto' | 'numero' | 'booleano' | 'json';
  grupo: string;
  descripcion: string | null;
  actualizado_en: string;
}

export interface TaxItem {
  id: number;
  codigo: string;
  nombre: string;
  tasa: string;
  codigo_fiscal: string | null;
  por_defecto: boolean;
  activo: boolean;
}

export interface TerminalItem {
  id: number;
  codigo: string;
  nombre: string;
  almacen_por_defecto_id: number | null;
  modo_impresora: 'ninguno' | 'agente_escpos' | 'agente_fiscal';
  url_agente_impresora: string | null;
  activo: boolean;
}

export interface WarehouseItem {
  id: number;
  codigo: string;
  nombre: string;
  por_defecto: boolean;
  activo: boolean;
}

export interface SettingsResponse {
  valores: Record<string, string | boolean | null>;
  items: SettingMetaRow[];
  impuestos: TaxItem[];
  terminales: TerminalItem[];
  almacenes: WarehouseItem[];
}

export interface ExchangeRateItem {
  id: number;
  codigo_moneda: string;
  tasa_ves: string;
  origen: 'bcv_auto' | 'manual';
  fecha_vigencia: string;
  activo: boolean;
  programada?: boolean;
  creado_por: number | null;
  creado_por_nombre: string | null;
  creado_en: string;
}

export interface ExchangeRatePagedResponse {
  items: ExchangeRateItem[];
  total: number;
  limite: number;
  desplazamiento: number;
}
