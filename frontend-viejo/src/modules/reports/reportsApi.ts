import {
  API_BASE_URL,
  ApiClientError,
  apiClient,
  getAuthToken,
} from '../../shared/api/client';

export interface DetailedFlowRow {
  id: number;
  numero_venta: string;
  creado_en: string;
  estado: 'completada' | 'anulada' | 'reembolsada';
  sesion_estado?: string | null;
  modo_tarifa: string;
  terminal_codigo: string;
  cajero_nombre: string;
  cliente_documento: string | null;
  cliente_nombre: string;
  tasa_bcv: string;
  subtotal_usd: string;
  descuento_usd: string;
  impuesto_iva_usd: string;
  igtf_usd: string;
  total_usd: string;
  subtotal_ves: string;
  descuento_ves: string;
  impuesto_iva_ves: string;
  igtf_ves: string;
  total_ves: string;
  costo_total_usd: string;
  utilidad_bruta_usd: string;
  tiene_sin_stock?: boolean;
  pago_efectivo_usd: string;
  pago_zelle_usd: string;
  pago_efectivo_ves: string;
  pago_pago_movil_ves: string;
  pago_debito_ves: string;
  pago_credito_ves: string;
  pago_biopago_ves: string;
  vuelto_efectivo_usd?: string;
  vuelto_zelle_usd?: string;
  vuelto_efectivo_ves?: string;
  vuelto_pago_movil_ves?: string;
  vuelto_usd: string;
  vuelto_ves: string;
}

export interface DetailedFlowReport {
  periodo: { desde: string; hasta: string };
  resumen: {
    ventas_completadas: number;
    ventas_reembolsadas?: number;
    ventas_anuladas: number;
    incluye_sesion_abierta?: boolean;
    ventas_sin_stock?: number;
    tasa_bcv_actual?: string | null;
    tasa_bcv_actual_fecha?: string | null;
    total_ves_a_tasa_actual?: string | null;
    totales_usd: {
      subtotal_usd?: string;
      descuento_usd?: string;
      total_usd: string;
      costo_total_usd: string;
      utilidad_bruta_usd: string;
      efectivo_usd_neto: string;
      zelle_usd: string;
      impuesto_iva_usd: string;
      igtf_usd: string;
    };
    totales_ves: {
      subtotal_ves?: string;
      descuento_ves?: string;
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
  sin_costo?: boolean;
  tiene_sin_stock?: boolean;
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
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: controller.signal,
    });

    if (!response.ok) {
      let message = 'No fue posible exportar el archivo CSV.';
      try {
        const errJson = (await response.json()) as {
          error?: { message?: string };
          message?: string;
        };
        if (errJson?.error?.message) {
          message = errJson.error.message;
        } else if (errJson?.message) {
          message = errJson.message;
        }
      } catch {
        // La respuesta no es JSON; usar mensaje por defecto
      }

      if (response.status === 401) {
        throw new ApiClientError('Tu sesión expiró. Inicia sesión nuevamente.', 401, 'UNAUTHORIZED');
      }
      throw new ApiClientError(message, response.status);
    }

    const disposition = response.headers.get('Content-Disposition');
    const filenameMatch = disposition?.match(/filename="?([^";]+)"?/i);
    const downloadName = filenameMatch?.[1] ?? fallbackName;

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = downloadName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiClientError(
        'La exportación tardó demasiado. Reduce el rango de fechas e intenta de nuevo.',
        408,
        'NETWORK_TIMEOUT',
      );
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
  }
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
    return apiClient.get<ProfitReport>(`/api/reportes/ganancias?${query.toString()}`, {
      signal,
    });
  },

  exportProfitCsv: (params: { desde: string; hasta: string }) => {
    const query = new URLSearchParams({ desde: params.desde, hasta: params.hasta });
    return downloadCsv(
      `/api/reportes/ganancias/exportar-csv?${query.toString()}`,
      `ganancias_${params.desde}_${params.hasta}.csv`,
    );
  },

  getPos80cPreview: (saleId: number) =>
    apiClient.get<{
      numero_venta: string;
      columnas: number;
      texto_42_cols: string;
      escpos_base64: string;
    }>(`/api/ventas/${saleId}/ticket-pos80c`),
};
