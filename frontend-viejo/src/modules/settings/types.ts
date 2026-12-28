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
  valores: Record<string, unknown>;
  items: SettingMetaRow[];
  impuestos: TaxItem[];
  terminales: TerminalItem[];
  almacenes: WarehouseItem[];
}

export interface BusinessProfilePreset {
  codigo: string;
  nombre: string;
  descripcion: string;
  configuraciones: Record<string, unknown>;
}

export interface ReceiptBlockConfig {
  id:
    | 'logo'
    | 'datos_comercio'
    | 'aviso_fiscal'
    | 'vendedor'
    | 'cliente'
    | 'items'
    | 'ahorro_mayor'
    | 'totales'
    | 'pagos'
    | 'garantias_categoria'
    | 'qr'
    | 'pie_ticket';
  activo: boolean;
}

export interface UserTerminalPreferences {
  usuario_id: number;
  terminal_id: number;
  productos_favoritos: number[];
  mostrar_fotos: boolean;
  densidad_catalogo: 'tactil' | 'compacta';
  orden_metodos_pago: string[];
  moneda_protagonista: 'USD' | 'VES';
  actualizado_en: string | null;
}

export type SupportedCurrencyCode = 'USD' | 'EUR';

export interface ExchangeRateItem {
  id: number;
  codigo_moneda: string;
  tasa_ves: string;
  origen: 'bcv_auto' | 'manual';
  fuente_api?: 'dolarapi' | 'bcv_directo';
  sin_cambios?: boolean;
  fecha_vigencia: string;
  activo: boolean;
  programada?: boolean;
  horas_sin_actualizar?: number;
  umbral_alerta_horas?: number;
  esta_vencida?: boolean;
  creado_por: number | null;
  creado_por_nombre: string | null;
  creado_en: string;
}

export interface BackupStatus {
  estado: 'al_dia' | 'pendiente' | 'sin_respaldo';
  ultimo_exitoso_en: string | null;
  horas_desde_ultimo: number | null;
  tamano_bytes: number | null;
  bd_incluida: boolean;
  archivos_uploads: number;
  copia_secundaria_ok: boolean;
  copia_secundaria_detalle: string | null;
}

export interface ExchangeRatePagedResponse {
  items: ExchangeRateItem[];
  total: number;
  limite: number;
  desplazamiento: number;
}
