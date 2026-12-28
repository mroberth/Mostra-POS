import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { authApi, type AuthUser, type PublicBranding } from '../../shared/api/authApi';
import {
  AUTH_TOKEN_STORAGE_KEY,
  getAuthToken,
  setAuthToken,
  setOnUnauthorized,
} from '../../shared/api/client';

export interface StoreBrandingState {
  nombre: string;
  rif: string;
  razon_social: string;
  telefono: string;
  direccion: string;
  pie_ticket: string;
  ruta_logo: string | null;
}

const DEFAULT_BRANDING: StoreBrandingState = {
  nombre: 'Mi Comercio C.A.',
  rif: '',
  razon_social: '',
  telefono: '',
  direccion: '',
  pie_ticket: 'Gracias por su compra · Vuelva pronto',
  ruta_logo: null,
};

const LOCAL_BRANDING_CACHE_KEY = 'mostra_v2_branding_cache';

function readCachedBranding(): StoreBrandingState {
  if (typeof window === 'undefined') {
    return DEFAULT_BRANDING;
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_BRANDING_CACHE_KEY);
    if (!raw) return DEFAULT_BRANDING;
    const parsed = JSON.parse(raw) as Partial<StoreBrandingState>;
    return { ...DEFAULT_BRANDING, ...parsed };
  } catch {
    return DEFAULT_BRANDING;
  }
}

function writeCachedBranding(branding: StoreBrandingState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_BRANDING_CACHE_KEY, JSON.stringify(branding));
  } catch {
    // Ignorar limite de almacenamiento en modo privado
  }
}

interface AuthContextValue {
  user: AuthUser | null;
  branding: StoreBrandingState;
  initializing: boolean;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  login: (username: string, password: string) => Promise<AuthUser>;
  logout: (notice?: string) => void;
  refreshBranding: () => Promise<void>;
  updateBrandingPreview: (patch: Partial<StoreBrandingState>) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [branding, setBranding] = useState<StoreBrandingState>(() => readCachedBranding());
  const [initializing, setInitializing] = useState(true);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const applyPublicBranding = useCallback((remote: PublicBranding) => {
    setBranding((prev) => {
      const next: StoreBrandingState = {
        ...prev,
        nombre: remote.nombre?.trim() || prev.nombre || DEFAULT_BRANDING.nombre,
        rif: remote.rif ?? prev.rif,
        ruta_logo: remote.ruta_logo ?? null,
      };
      writeCachedBranding(next);
      return next;
    });
  }, []);

  const refreshBranding = useCallback(async () => {
    try {
      const res = await authApi.fetchPublicBranding();
      applyPublicBranding(res.data);
    } catch {
      // Mantener cache local si el servidor LAN esta temporalmente offline
    }
  }, [applyPublicBranding]);

  const updateBrandingPreview = useCallback((patch: Partial<StoreBrandingState>) => {
    setBranding((prev) => {
      const next = { ...prev, ...patch };
      writeCachedBranding(next);
      return next;
    });
  }, []);

  const logout = useCallback((notice?: string) => {
    setAuthToken(null);
    setUser(null);
    if (notice) {
      setSessionNotice(notice);
    }
  }, []);

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
  }, []);

  const login = useCallback(async (username: string, password: string): Promise<AuthUser> => {
    const res = await authApi.login(username, password);
    setAuthToken(res.data.token);
    setUser(res.data.usuario);
    setSessionNotice(null);
    return res.data.usuario;
  }, []);

  // Bootstrap inicial: branding publico + validar sesion existente si hay token
  useEffect(() => {
    const controller = new AbortController();
    let mounted = true;

    async function bootstrap() {
      const brandingPromise = authApi
        .fetchPublicBranding(controller.signal)
        .then((res) => {
          if (mounted) applyPublicBranding(res.data);
        })
        .catch(() => {});

      const token = getAuthToken();
      if (token) {
        try {
          const meRes = await authApi.fetchMe(controller.signal);
          if (mounted) {
            setUser(meRes.data);
          }
        } catch {
          if (mounted && !controller.signal.aborted) {
            setAuthToken(null);
            setUser(null);
          }
        }
      }

      await brandingPromise;
      if (mounted) {
        setInitializing(false);
      }
    }

    void bootstrap();

    return () => {
      mounted = false;
      controller.abort();
    };
  }, [applyPublicBranding]);

  // Manejar 401 global y sincronizar cierre/inicio de sesion entre pestanas
  useEffect(() => {
    setOnUnauthorized(() => {
      setAuthToken(null);
      setUser(null);
      setSessionNotice('Tu sesión venció. Ingresa nuevamente para continuar.');
    });

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== AUTH_TOKEN_STORAGE_KEY) return;
      if (!event.newValue) {
        setUser(null);
      } else {
        void authApi
          .fetchMe()
          .then((res) => setUser(res.data))
          .catch(() => {
            setAuthToken(null);
            setUser(null);
          });
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => {
      setOnUnauthorized(null);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      branding,
      initializing,
      sessionNotice,
      clearSessionNotice,
      login,
      logout,
      refreshBranding,
      updateBrandingPreview,
    }),
    [
      user,
      branding,
      initializing,
      sessionNotice,
      clearSessionNotice,
      login,
      logout,
      refreshBranding,
      updateBrandingPreview,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe usarse dentro de AuthProvider.');
  }
  return ctx;
}
