import { API_BASE_URL, apiClient, getAuthToken } from './client';

export interface SalesBookResponse {
  periodo: { desde: string; hasta: string };
  filas: Array<{
    fecha: string;
    tipo_documento: string;
    numero_documento: string;
    numero_control: string;
    cliente_documento: string;
    cliente_nombre: string;
    estado: string;
    tasa_bcv: string;
    total_ves: string;
    total_usd_ref?: string;
  }>;
  totales: Record<string, string>;
}

export interface PurchasesBookResponse {
  periodo: { desde: string; hasta: string };
  filas: Array<{
    fecha_factura: string;
    numero_compra: string;
    numero_factura_proveedor: string;
    proveedor_documento: string;
    proveedor_nombre: string;
    estado: string;
    tasa_bcv: string;
    total_ves: string;
    total_usd_ref?: string;
  }>;
  totales: Record<string, string>;
}

export const fiscalApi = {
  getSalesBook: (desde: string, hasta: string, incluirRefUsd = true) =>
    apiClient.get<SalesBookResponse>(
      `/api/fiscal/libros/ventas?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}&incluir_ref_usd=${incluirRefUsd ? '1' : '0'}`,
    ),

  getPurchasesBook: (desde: string, hasta: string, incluirRefUsd = true) =>
    apiClient.get<PurchasesBookResponse>(
      `/api/fiscal/libros/compras?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}&incluir_ref_usd=${incluirRefUsd ? '1' : '0'}`,
    ),

  downloadBookExport: async (
    kind: 'ventas' | 'compras',
    formato: 'csv' | 'txt',
    desde: string,
    hasta: string,
    incluirRefUsd = true,
  ): Promise<void> => {
    const token = getAuthToken() || '';
    const url = `${API_BASE_URL}/api/fiscal/libros/${kind}/exportar?formato=${formato}&desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}&incluir_ref_usd=${incluirRefUsd ? '1' : '0'}`;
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
};
