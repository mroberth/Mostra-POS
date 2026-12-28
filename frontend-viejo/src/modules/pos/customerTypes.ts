export type DocumentType = 'V' | 'E' | 'J' | 'G' | 'P';

export interface CustomerItem {
  id: number;
  legacy_id: string | null;
  tipo_documento: DocumentType;
  numero_documento: string;
  documento_completo: string;
  nombre: string;
  telefono: string | null;
  correo: string | null;
  direccion: string | null;
  limite_credito_usd?: string;
  dias_credito?: number;
  activo: boolean;
  creado_en: string;
  actualizado_en: string;
}

export interface CustomerListResponse {
  items: CustomerItem[];
  total: number;
  limite: number;
  desplazamiento: number;
}

export interface CustomerWritePayload {
  tipo_documento: DocumentType;
  numero_documento: string;
  nombre: string;
  telefono: string | null;
  correo: string | null;
  direccion: string | null;
  limite_credito_usd?: string;
  dias_credito?: number;
  activo?: boolean;
}
