import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { ApiClientError, resolveMediaUrl, setAuthToken } from '../../shared/api/client';
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  BrandAttribution,
  Button,
  HelpCircleIcon,
  InputField,
  MonitorIcon,
  RefreshIcon,
  StatusBadge,
  type LanConnectionStatus,
} from '../../shared/components';
import { authApi } from './authApi';
import type { AuthUser, PublicBranding } from './types';

export interface LoginScreenProps {
  branding: PublicBranding | null;
  connectionStatus: LanConnectionStatus;
  latencyMs: number | null;
  statusDetail: string;
  sessionNotice?: string | null;
  onDismissSessionNotice?: () => void;
  onRefreshHealth: () => void;
  onOpenHelp?: () => void;
  onAuthenticated: (user: AuthUser) => void;
}

function formatTerminalClock(date: Date): { time: string; day: string } {
  const time = date.toLocaleTimeString('es-VE', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  const day = date.toLocaleDateString('es-VE', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  return { time, day };
}

const STATUS_BADGE_MAP: Record<
  LanConnectionStatus,
  { label: string; variant: 'success' | 'warning' | 'danger' | 'info'; pulse?: boolean }
> = {
  checking: { label: 'Verificando', variant: 'info', pulse: true },
  online: { label: 'En línea', variant: 'success' },
  degraded: { label: 'Servicio no disponible', variant: 'warning' },
  offline: { label: 'Sin conexión', variant: 'danger' },
};

export function LoginScreen({
  branding,
  connectionStatus,
  latencyMs,
  statusDetail,
  sessionNotice = null,
  onDismissSessionNotice,
  onRefreshHealth,
  onOpenHelp,
  onAuthenticated,
}: LoginScreenProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const [now, setNow] = useState<Date>(() => new Date());

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ nombre_usuario?: string; clave?: string }>({});

  const submitLockRef = useRef(false);
  const usernameInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  const logoUrl = resolveMediaUrl(branding?.ruta_logo);
  const merchantName = branding?.nombre?.trim() || 'Mostra';
  const badge = STATUS_BADGE_MAP[connectionStatus];
  const clock = formatTerminalClock(now);
  const serverDown = connectionStatus === 'offline' || connectionStatus === 'degraded';

  useEffect(() => {
    setLogoFailed(false);
  }, [logoUrl]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches) {
      usernameInputRef.current?.focus();
    }
  }, []);

  const handlePasswordKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (typeof event.getModifierState === 'function') {
      setCapsLockOn(event.getModifierState('CapsLock'));
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitLockRef.current) return;

    setErrorMessage(null);
    onDismissSessionNotice?.();

    const trimmedUser = username.trim().toLowerCase();
    const nextFieldErrors: { nombre_usuario?: string; clave?: string } = {};

    if (!trimmedUser) {
      nextFieldErrors.nombre_usuario = 'Ingresa tu usuario.';
    }
    if (!password) {
      nextFieldErrors.clave = 'Ingresa tu contraseña.';
    }

    setFieldErrors(nextFieldErrors);
    if (nextFieldErrors.nombre_usuario) {
      usernameInputRef.current?.focus();
      return;
    }
    if (nextFieldErrors.clave) {
      passwordInputRef.current?.focus();
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    try {
      const response = await authApi.login(trimmedUser, password);
      setAuthToken(response.data.token);
      onAuthenticated(response.data.usuario);
    } catch (error) {
      if (error instanceof ApiClientError) {
        const mapped: { nombre_usuario?: string; clave?: string } = {};
        if (typeof error.details?.nombre_usuario === 'string') {
          mapped.nombre_usuario = error.details.nombre_usuario;
        }
        if (typeof error.details?.clave === 'string') {
          mapped.clave = error.details.clave;
        }
        if (mapped.nombre_usuario || mapped.clave) {
          setFieldErrors(mapped);
        }
        setErrorMessage(error.message);
        if (error.status === 401) {
          setPassword('');
          window.setTimeout(() => passwordInputRef.current?.focus(), 0);
        }
      } else {
        setErrorMessage(
          'No hay conexión con el servidor del negocio. Avise al encargado.',
        );
      }
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-ink-primary">
      {/* Franja compacta de terminal (estado y reloj local, sin jerga técnica) */}
      <header className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-line-subtle bg-surface px-4 py-2 sm:px-6">
        <div data-tour="login-status" className="flex min-w-0 items-center gap-2.5">
          <StatusBadge
            variant={badge.variant}
            showDot
            pulseDot={badge.pulse}
            title={statusDetail}
          >
            {badge.label}
          </StatusBadge>
          {latencyMs !== null && connectionStatus === 'online' && (
            <span className="hidden text-[12px] font-medium text-ink-secondary tabular-nums sm:inline">
              {latencyMs} ms
            </span>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onRefreshHealth}
            isLoading={connectionStatus === 'checking'}
            aria-label="Comprobar conexión con el servidor"
            className="min-h-[44px] min-w-[44px] px-2.5"
            leftIcon={
              <RefreshIcon
                size={16}
                className={connectionStatus === 'checking' ? 'animate-spin' : ''}
              />
            }
          >
            <span className="hidden sm:inline">Comprobar</span>
          </Button>
        </div>

        <div className="flex items-center gap-3">
          {onOpenHelp && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onOpenHelp}
              aria-label="Abrir ayuda (F1)"
              title="Ayuda y recorrido guiado (F1)"
              className="min-h-[44px] min-w-[44px] px-2.5"
              leftIcon={<HelpCircleIcon size={16} />}
            >
              <span className="hidden sm:inline">Ayuda</span>
            </Button>
          )}
          <div className="text-right leading-tight tabular-nums">
            <p className="text-[14px] font-bold text-ink-primary">{clock.time}</p>
            <p className="text-[11px] font-medium text-ink-secondary capitalize">{clock.day}</p>
          </div>
        </div>
      </header>

      {/* Estación de acceso compacta estilo terminal POS */}
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-6 sm:py-10">
        <section
          aria-labelledby="pos-login-heading"
          className="overflow-hidden rounded-xl border border-line-subtle bg-surface"
        >
          {/* Cabecera compacta con identidad del comercio */}
          <div className="flex items-center gap-3.5 border-b border-line-subtle bg-hero-bg px-6 py-5 text-brand-primary-fg">
            {logoUrl && !logoFailed ? (
              <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-surface p-1.5">
                <img
                  src={logoUrl}
                  alt={`Logotipo de ${merchantName}`}
                  onError={() => setLogoFailed(true)}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
            ) : (
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-brand-accent text-brand-accent-fg">
                <MonitorIcon size={24} />
              </div>
            )}

            <div className="min-w-0 flex-1">
              <h1
                id="pos-login-heading"
                className="break-words text-[20px] leading-[1.2] font-bold tracking-tight text-brand-primary-fg"
              >
                {merchantName}
              </h1>
              {branding?.rif && (
                <p className="mt-1 inline-block rounded-sm bg-overlay-light px-2 py-0.5 font-mono text-[11px] font-semibold text-brand-primary-fg tabular-nums">
                  RIF {branding.rif}
                </p>
              )}
            </div>
          </div>

          {/* Formulario táctil de inicio de turno */}
          <div data-tour="login-form" className="px-6 py-6">
            <div className="mb-5">
              <h2 className="text-[18px] leading-[1.3] font-bold text-ink-primary">
                Iniciar turno
              </h2>
              <p className="mt-0.5 text-[13px] text-ink-secondary">
                Ingresa tu usuario y contraseña para entrar a la terminal.
              </p>
            </div>

            {serverDown && (
              <div
                role="status"
                className="mb-4 flex items-start gap-2.5 rounded-md border border-status-warning-border bg-status-warning-bg px-3.5 py-2.5 text-[13px] font-medium text-status-warning"
              >
                <AlertTriangleIcon size={16} className="mt-0.5 shrink-0" />
                <span>
                  Sin conexión con el servidor del negocio. Avise al encargado antes de iniciar turno.
                </span>
              </div>
            )}

            {sessionNotice && !errorMessage && (
              <div
                role="status"
                className="mb-4 rounded-md border border-line-subtle bg-status-info-bg px-3.5 py-2.5 text-[13px] font-medium text-status-info"
              >
                {sessionNotice}
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2.5 rounded-md border border-status-danger-border bg-status-danger-bg px-3.5 py-2.5 text-[13px] font-medium text-status-danger"
              >
                <AlertCircleIcon size={16} className="mt-0.5 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
              <InputField
                ref={usernameInputRef}
                label="Usuario"
                name="nombre_usuario"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={60}
                value={username}
                onChange={(event) => {
                  setUsername(event.target.value);
                  if (fieldErrors.nombre_usuario) {
                    setFieldErrors((prev) => ({ ...prev, nombre_usuario: undefined }));
                  }
                  if (errorMessage) setErrorMessage(null);
                }}
                error={fieldErrors.nombre_usuario ?? null}
                placeholder="Ingresa tu usuario"
                className="min-h-[48px] text-[15px]"
                disabled={submitting}
              />

              <div className="space-y-1.5">
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <InputField
                      ref={passwordInputRef}
                      label="Contraseña"
                      type={showPassword ? 'text' : 'password'}
                      name="clave"
                      autoComplete="current-password"
                      maxLength={128}
                      value={password}
                      onKeyDown={handlePasswordKey}
                      onKeyUp={handlePasswordKey}
                      onChange={(event) => {
                        setPassword(event.target.value);
                        if (fieldErrors.clave) {
                          setFieldErrors((prev) => ({ ...prev, clave: undefined }));
                        }
                        if (errorMessage) setErrorMessage(null);
                      }}
                      error={fieldErrors.clave ?? null}
                      placeholder="Ingresa tu contraseña"
                      className="min-h-[48px] text-[15px]"
                      disabled={submitting}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    aria-pressed={showPassword}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="min-h-[48px] shrink-0 px-3"
                    disabled={submitting}
                  >
                    {showPassword ? 'Ocultar' : 'Mostrar'}
                  </Button>
                </div>

                {capsLockOn && (
                  <p className="text-[12px] font-medium text-status-warning" role="status">
                    Bloq Mayús está activado.
                  </p>
                )}
              </div>

              <div className="pt-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  isLoading={submitting}
                  className="min-h-[48px] w-full text-[15px]"
                >
                  Entrar a caja
                </Button>
              </div>
            </form>
          </div>
        </section>
      </main>

      <BrandAttribution />
    </div>
  );
}
