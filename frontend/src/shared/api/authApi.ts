import { apiClient } from './client';

export type ActiveRoleCode = 'admin' | 'cajero' | 'soporte';
export type RoleCode = ActiveRoleCode | string;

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

export const authApi = {
  fetchPublicBranding: (signal?: AbortSignal) =>
    apiClient.get<PublicBranding>('/api/configuraciones/publica', {
      skipAuth: true,
      silentErrorReport: true,
      signal,
    }),

  login: (nombre_usuario: string, clave: string, signal?: AbortSignal) =>
    apiClient.post<LoginResponse>(
      '/api/auth/login',
      { nombre_usuario, clave },
      { skipAuth: true, signal },
    ),

  fetchMe: (signal?: AbortSignal) => apiClient.get<AuthUser>('/api/auth/me', { signal }),

  listUsers: (signal?: AbortSignal) => apiClient.get<UserRecord[]>('/api/usuarios', { signal }),

  listRoles: (signal?: AbortSignal) => apiClient.get<RoleItem[]>('/api/roles', { signal }),

  createUser: (payload: {
    nombre_usuario: string;
    nombre_completo: string;
    clave: string;
    rol_id: number;
    activo: boolean;
  }) => apiClient.post<UserRecord>('/api/usuarios', payload),

  updateUser: (
    id: number,
    payload: {
      nombre_completo: string;
      rol_id: number;
      activo: boolean;
      clave?: string;
    },
  ) => apiClient.put<UserRecord>(`/api/usuarios/${id}`, payload),
};
