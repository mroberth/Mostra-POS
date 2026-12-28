import {
  API_BASE_URL,
  ApiClientError,
  apiClient,
  getAuthToken,
} from './client';

export interface DetailedFlowRow {
  id: number;
  numero_venta: string;
  creado_en: string;
  estado: 'completada' | 'anulada' | 'reembolsada';
  modo_tarifa: string;
  terminal_codigo: string;
  cajero_nombre: string;
  cliente_documento: string | null;
  cliente_nombre: string;
  tasa_bcv: string;
  total_usd: string;
  total_ves: string;
  costo_total_usd: string;
  utilidad_bruta_usd: string;
  pago_efectivo_usd: string;
  pago_zelle_usd: string;
  pago_efectivo_ves: string;
  pago_pago_movil_ves: string;
  pago_debito_ves: string;
  pago_credito_ves: string;
  pago_biopago_ves: string;
  vuelto_usd: string;
  vuelto_ves: string;
}

export interface DetailedFlowReport {
  periodo: { desde: string; hasta: string };
  resumen: {
    ventas_completadas: number;
    ventas_anuladas: number;
    totales_usd: {
      total_usd: string;
      costo_total_usd: string;
      utilidad_bruta_usd: string;
      efectivo_usd_neto: string;
      zelle_usd: string;
      impuesto_iva_usd: string;
      igtf_usd: string;
    };
    totales_ves: {
      total_ves: string;
      efectivo_ves_neto: string;
      pago_movil_ves: string;
      debito_ves: string;
      credito_ves: string;
      biopago_ves: string;
      impuesto_iva_ves: string;
      igtf_ves: string;
    };
  };
  items: DetailedFlowRow[];
}

export interface ProfitReportRow {
  producto_id: number;
  sku: string;
  nombre: string;
  unidades_vendidas: string;
  ingreso_neto_usd: string;
  iva_usd: string;
  total_facturado_usd: string;
  costo_total_usd: string;
  utilidad_bruta_usd: string;
  margen_porcentaje: string;
}

export interface ProfitReport {
  periodo: { desde: string; hasta: string };
  resumen: {
    ingreso_neto_usd: string;
    iva_usd: string;
    costo_total_usd: string;
    utilidad_bruta_usd: string;
    margen_porcentaje: string;
  };
  items: ProfitReportRow[];
}

async function downloadCsv(path: string, fallbackName: string): Promise<void> {
  const token = getAuthToken();
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    throw new ApiClientError('No fue posible exportar el archivo CSV.', response.status);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fallbackName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const reportsApi = {
  getDetailedFlow: (
    params: { desde: string; hasta: string; estado?: string },
    signal?: AbortSignal,
  ) => {
    const query = new URLSearchParams({ desde: params.desde, hasta: params.hasta });
    if (params.estado) query.set('estado', params.estado);
    return apiClient.get<DetailedFlowReport>(`/api/reportes/flujo-detallado?${query.toString()}`, {
      signal,
    });
  },

  exportDetailedFlowCsv: (params: { desde: string; hasta: string; estado?: string }) => {
    const query = new URLSearchParams({ desde: params.desde, hasta: params.hasta });
    if (params.estado) query.set('estado', params.estado);
    return downloadCsv(
      `/api/reportes/flujo-detallado/exportar-csv?${query.toString()}`,
      `flujo_detallado_${params.desde}_${params.hasta}.csv`,
    );
  },

  getProfitReport: (params: { desde: string; hasta: string }, signal?: AbortSignal) => {
    const query = new URLSearchParams({ desde: params.desde, hasta: params.hasta });
    return apiClient.get<ProfitReport>(`/api/reportes/ganancias?${query.toString()}`, { signal });
  },

  exportProfitCsv: (params: { desde: string; hasta: string }) => {
    const query = new URLSearchParams({ desde: params.desde, hasta: params.hasta });
    return downloadCsv(
      `/api/reportes/ganancias/exportar-csv?${query.toString()}`,
      `ganancias_${params.desde}_${params.hasta}.csv`,
    );
  },
};
