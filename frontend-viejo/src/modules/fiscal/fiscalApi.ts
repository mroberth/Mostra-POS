import { API_BASE_URL, apiClient, getAuthToken } from '../../shared/api/client';

export type FiscalDocType = 'factura' | 'nota_credito' | 'nota_debito' | 'guia_despacho';

export type FiscalTransmissionStatus =
  | 'pendiente'
  | 'emitido'
  | 'error'
  | 'contingencia_pendiente'
  | 'contingencia_transmitida';

export interface FiscalSeriesItem {
  id: number;
  tipo_documento: FiscalDocType;
  codigo_serie: string;
  prefijo: string;
  ultimo_correlativo: number;
  longitud_relleno: number;
  es_contingencia: boolean;
  rango_control_desde: string | null;
  rango_control_hasta: string | null;
  activo: boolean;
}

export interface FiscalTransmissionLog {
  id: number;
  proveedor: string;
  intento_numero: number;
  estado: 'exitoso' | 'fallido';
  codigo_http: number | null;
  mensaje_error: string | null;
  creado_en: string;
}

export interface FiscalDocumentItem {
  id: number;
  serie_fiscal_id: number;
  codigo_serie?: string;
  tipo_documento: FiscalDocType;
  numero_documento: string;
  numero_control: string | null;
  modalidad: 'imprenta_digital' | 'maquina_fiscal' | 'contingencia_manual';
  estado_transmision: FiscalTransmissionStatus;
  venta_id: number | null;
  numero_venta?: string | null;
  documento_origen_id: number | null;
  numero_documento_origen: string | null;
  numero_control_origen: string | null;
  cliente_documento: string | null;
  cliente_nombre: string | null;
  tasa_bcv: string;
  exento_ves: string;
  base_imponible_general_ves: string;
  iva_general_ves: string;
  base_imponible_reducida_ves: string;
  iva_reducido_ves: string;
  base_igtf_ves: string;
  igtf_ves: string;
  total_ves: string;
  total_usd: string;
  motivo_emision: string | null;
  codigo_validacion: string | null;
  url_qr_validacion: string | null;
  proveedor_imprenta: string | null;
  hash_sha256: string;
  intentos_transmision: number;
  ultimo_error: string | null;
  fecha_emision: string;
  transmitido_en: string | null;
  transmisiones?: FiscalTransmissionLog[];
}

export interface SalesBookResponse {
  periodo: { desde: string; hasta: string };
  moneda_oficial: 'VES';
  incluye_ref_usd: boolean;
  filas: Array<{
    fecha: string;
    tipo_documento: string;
    numero_documento: string;
    numero_control: string;
    documento_afectado: string;
    cliente_documento: string;
    cliente_nombre: string;
    estado: string;
    tasa_bcv: string;
    exento_ves: string;
    base_general_ves: string;
    iva_general_ves: string;
    base_reducida_ves: string;
    iva_reducido_ves: string;
    base_igtf_ves: string;
    igtf_ves: string;
    total_ves: string;
    total_usd_ref?: string;
  }>;
  retenciones: Array<{
    fecha: string;
    tipo: string;
    numero_comprobante: string;
    porcentaje: string;
    cliente_nombre: string;
    monto_retenido_ves: string;
  }>;
  totales: Record<string, string>;
}

export interface PurchasesBookResponse {
  periodo: { desde: string; hasta: string };
  moneda_oficial: 'VES';
  incluye_ref_usd: boolean;
  filas: Array<{
    fecha_factura: string;
    numero_compra: string;
    numero_factura_proveedor: string;
    numero_control_proveedor: string;
    proveedor_documento: string;
    proveedor_nombre: string;
    estado: string;
    tasa_bcv: string;
    subtotal_ves: string;
    impuesto_iva_ves: string;
    total_ves: string;
    total_usd_ref?: string;
  }>;
  totales: Record<string, string>;
}

export interface HistoricalArchiveItem {
  id: number;
  codigo_archivo: string;
  periodo_desde: string;
  periodo_hasta: string;
  retener_hasta: string;
  total_documentos: number;
  ruta_relativa: string;
  tamano_bytes: number;
  cifrado_aes_gcm: boolean;
  hash_paquete_sha256: string;
  creado_por_nombre: string;
  creado_en: string;
}

export interface ArchiveVerificationResult {
  id: number;
  codigo_archivo: string;
  integro: boolean;
  archivo_presente: boolean;
  hash_coincide: boolean;
  cifrado_valido: boolean;
  detalle: string;
}

export const fiscalApi = {
  listSeries: (onlyActive = false) =>
    apiClient.get<FiscalSeriesItem[]>(`/api/fiscal/series${onlyActive ? '?solo_activas=1' : ''}`),

  createSeries: (payload: {
    tipo_documento: FiscalDocType;
    codigo_serie: string;
    prefijo: string;
    longitud_relleno: number;
    es_contingencia: boolean;
    rango_control_desde?: string | null;
    rango_control_hasta?: string | null;
  }) => apiClient.post<FiscalSeriesItem>('/api/fiscal/series', payload),

  listDocuments: (params: { tipo_documento?: string; estado_transmision?: string } = {}) => {
    const q = new URLSearchParams();
    if (params.tipo_documento) q.set('tipo_documento', params.tipo_documento);
    if (params.estado_transmision) q.set('estado_transmision', params.estado_transmision);
    const qs = q.toString();
    return apiClient.get<FiscalDocumentItem[]>(`/api/fiscal/documentos${qs ? `?${qs}` : ''}`);
  },

  getDocumentDetail: (id: number) =>
    apiClient.get<FiscalDocumentItem>(`/api/fiscal/documentos/${id}`),

  emitInvoiceFromSale: (payload: { venta_id: number; simular_fallo_imprenta?: boolean }) =>
    apiClient.post<FiscalDocumentItem>('/api/fiscal/facturas', payload),

  emitCreditNote: (payload: {
    documento_origen_id: number;
    base_imponible_usd: string;
    tasa_iva: string;
    motivo_emision: string;
  }) => apiClient.post<FiscalDocumentItem>('/api/fiscal/notas-credito', payload),

  emitDebitNote: (payload: {
    documento_origen_id: number;
    base_imponible_usd: string;
    tasa_iva: string;
    motivo_emision: string;
  }) => apiClient.post<FiscalDocumentItem>('/api/fiscal/notas-debito', payload),

  emitDispatchGuide: (payload: {
    documento_origen_id?: number | null;
    cliente_documento: string;
    cliente_nombre: string;
    direccion_origen: string;
    direccion_destino: string;
    transportista: string;
    placa_vehiculo: string;
    conductor: string;
    descripcion_carga: string;
  }) => apiClient.post<FiscalDocumentItem>('/api/fiscal/guias-despacho', payload),

  registerContingency: (payload: {
    tipo_documento: FiscalDocType;
    numero_control: string;
    cliente_documento: string;
    cliente_nombre: string;
    total_usd: string;
    tasa_iva: string;
    motivo_contingencia: string;
  }) => apiClient.post<FiscalDocumentItem>('/api/fiscal/contingencia', payload),

  retryTransmission: (id: number) =>
    apiClient.post<FiscalDocumentItem>(`/api/fiscal/documentos/${id}/reintentar`, {}),

  flushContingencyQueue: () =>
    apiClient.post<{ procesados: number; exitosos: number; fallidos: number }>(
      '/api/fiscal/contingencia/transmitir-cola',
      {},
    ),

  getSalesBook: (desde: string, hasta: string, incluirRefUsd: boolean) =>
    apiClient.get<SalesBookResponse>(
      `/api/fiscal/libros/ventas?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}&incluir_ref_usd=${incluirRefUsd ? '1' : '0'}`,
    ),

  getPurchasesBook: (desde: string, hasta: string, incluirRefUsd: boolean) =>
    apiClient.get<PurchasesBookResponse>(
      `/api/fiscal/libros/compras?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}&incluir_ref_usd=${incluirRefUsd ? '1' : '0'}`,
    ),

  downloadBookExport: async (
    kind: 'ventas' | 'compras',
    formato: 'csv' | 'txt',
    desde: string,
    hasta: string,
    incluirRefUsd: boolean,
  ): Promise<void> => {
    const token = getAuthToken() || '';
    const base = API_BASE_URL;
    const url = `${base}/api/fiscal/libros/${kind}/exportar?formato=${formato}&desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}&incluir_ref_usd=${incluirRefUsd ? '1' : '0'}`;
    const res = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new Error('No fue posible exportar el libro fiscal.');
    }
    const blob = await res.blob();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `libro_${kind}_${desde}_${hasta}.${formato}`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1500);
  },

  listArchives: () => apiClient.get<HistoricalArchiveItem[]>('/api/fiscal/archivos-historicos'),

  createArchive: (payload: { desde: string; hasta: string; cifrar: boolean }) =>
    apiClient.post<HistoricalArchiveItem>('/api/fiscal/archivos-historicos', payload),

  verifyArchive: (id: number) =>
    apiClient.post<ArchiveVerificationResult>(`/api/fiscal/archivos-historicos/${id}/verificar`, {}),
};
