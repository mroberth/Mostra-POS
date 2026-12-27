export type RoleCode = 'admin' | 'supervisor' | 'cajero' | string;

export interface AuthUser {
  id: number;
  nombre_usuario: string;
  nombre_completo: string;
  rol_id: number;
  rol_codigo: RoleCode;
  rol_nombre: string;
  permisos: string[];
}

export interface LoginResponse {
  token: string;
  expires_in: number;
  usuario: AuthUser;
}

export interface PublicBranding {
  nombre: string;
  rif: string;
  ruta_logo: string | null;
  perfil_rubro?: string;
  moneda_protagonista?: 'USD' | 'VES';
  marca?: {
    usar_paleta_personalizada: boolean;
    color_primario: string;
    color_acento: string;
    color_interactivo: string;
    fg_primario: string;
    fg_acento: string;
  };
}

export interface RoleItem {
  id: number;
  codigo: string;
  nombre: string;
  descripcion: string | null;
}

export interface UserRecord {
  id: number;
  rol_id: number;
  rol_codigo: string;
  rol_nombre: string;
  nombre_usuario: string;
  nombre_completo: string;
  activo: boolean;
  ultimo_acceso_en: string | null;
  creado_en: string;
}
