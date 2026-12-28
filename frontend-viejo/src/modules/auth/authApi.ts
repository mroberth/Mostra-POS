import { apiClient } from '../../shared/api/client';
import type {
  AuthUser,
  LoginResponse,
  PublicBranding,
  RoleItem,
  UserRecord,
} from './types';

export const authApi = {
  fetchPublicBranding: (signal?: AbortSignal) =>
    apiClient.get<PublicBranding>('/api/configuraciones/publica', { skipAuth: true, signal }),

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
