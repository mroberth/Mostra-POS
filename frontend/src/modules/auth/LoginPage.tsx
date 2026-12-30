import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import {
  ActivityIcon,
  AlertCircleIcon,
  AlertTriangleIcon,
  ArrowRightIcon,
  Button,
  CreditCardIcon,
  DmrAttribution,
  DollarCircleIcon,
  EyeIcon,
  EyeOffIcon,
  InputField,
  KeyRoundIcon,
  Modal,
  MostraSoftwareBadge,
  StoreMark,
} from "../../design-system";
import { ApiClientError, resolveMediaUrl } from "../../shared/api/client";
import { useLiveSync } from "../../shared/hooks/useLiveSync";
import { Link, useRouter } from "../../shared/router/Router";
import { formatRateBCVCompact } from "../../shared/utils/money";
import { useAuth } from "./AuthContext";

interface QuickCashierEntry {
  nombre_usuario: string;
  etiqueta: string;
  rol_codigo: string;
}

const QUICK_CASHIERS_KEY = "mostra_v2_quick_cashiers";

function loadQuickCashiers(): QuickCashierEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(QUICK_CASHIERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is QuickCashierEntry =>
          Boolean(item) &&
          typeof item.nombre_usuario === "string" &&
          typeof item.etiqueta === "string",
      )
      .slice(0, 4);
  } catch {
    return [];
  }
}

function saveQuickCashier(entry: QuickCashierEntry): QuickCashierEntry[] {
  const existing = loadQuickCashiers().filter(
    (item) =>
      item.nombre_usuario.toLowerCase() !== entry.nombre_usuario.toLowerCase(),
  );
  const next = [entry, ...existing].slice(0, 4);
  try {
    window.localStorage.setItem(QUICK_CASHIERS_KEY, JSON.stringify(next));
  } catch {
    // Ignorar error de almacenamiento
  }
  return next;
}

function buildShortCashierLabel(fullName: string, roleCode: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  const shortName =
    parts.length >= 2
      ? `${parts[0]} ${parts[1][0]}.`
      : fullName.trim() || "Cajero";
  const tag = roleCode === "cajero" ? "Cajero" : "Caja 01";
  return `${shortName} (${tag})`;
}

export function LoginPage() {
  const { branding, sessionNotice, clearSessionNotice, login } = useAuth();
  const { navigate } = useRouter();
  const liveSync = useLiveSync({ mode: "public" });

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    usuario?: string;
    clave?: string;
  }>({});

  const [quickCashiers, setQuickCashiers] = useState<QuickCashierEntry[]>(() =>
    loadQuickCashiers(),
  );
  const [pinModalCashier, setPinModalCashier] =
    useState<QuickCashierEntry | null>(null);
  const [pinValue, setPinValue] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinSubmitting, setPinSubmitting] = useState(false);

  const usernameRef = useRef<HTMLInputElement | null>(null);
  const pinInputRef = useRef<HTMLInputElement | null>(null);

  const logoUrl = resolveMediaUrl(branding.ruta_logo);
  const storeName = branding.nombre?.trim() || "Mi Comercio C.A.";
  const storeMeta = [
    branding.rif ? `RIF ${branding.rif}` : null,
    branding.direccion || null,
  ]
    .filter(Boolean)
    .join(" · ");

  const serverOnline = liveSync.status === "live";
  const serverChecking = liveSync.status === "connecting";
  const bcvLabel = liveSync.pulse?.tasa_bcv
    ? `BCV ${formatRateBCVCompact(liveSync.pulse.tasa_bcv.tasa_ves)} / USD`
    : "BCV —";

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(pointer: fine)").matches
    ) {
      usernameRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (pinModalCashier) {
      setPinValue("");
      setPinError(null);
      window.setTimeout(() => pinInputRef.current?.focus(), 60);
    }
  }, [pinModalCashier]);

  const handlePasswordKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (typeof event.getModifierState === "function") {
      setCapsLockOn(event.getModifierState("CapsLock"));
    }
  };

  const redirectAfterLogin = (roleCode: string) => {
    if (roleCode === "admin") {
      navigate("/elegir-modo", { replace: true });
      return;
    }
    if (roleCode === "cajero") {
      navigate("/caja", { replace: true });
      return;
    }
    if (roleCode === "soporte") {
      navigate("/diagnostico", { replace: true });
      return;
    }
    navigate("/caja", { replace: true });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    setErrorMessage(null);
    clearSessionNotice();

    const cleanUser = username.trim();
    const nextErrors: { usuario?: string; clave?: string } = {};
    if (!cleanUser) {
      nextErrors.usuario = "Ingresa tu usuario.";
    }
    if (!password) {
      nextErrors.clave = "Ingresa tu contraseña.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);

    try {
      const authenticatedUser = await login(cleanUser, password);
      if (authenticatedUser.rol_codigo === "cajero") {
        setQuickCashiers(
          saveQuickCashier({
            nombre_usuario: authenticatedUser.nombre_usuario,
            etiqueta: buildShortCashierLabel(
              authenticatedUser.nombre_completo,
              authenticatedUser.rol_codigo,
            ),
            rol_codigo: authenticatedUser.rol_codigo,
          }),
        );
      }
      redirectAfterLogin(authenticatedUser.rol_codigo);
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.status === 422 && error.details) {
          setFieldErrors({
            usuario:
              typeof error.details.nombre_usuario === "string"
                ? error.details.nombre_usuario
                : undefined,
            clave:
              typeof error.details.clave === "string"
                ? error.details.clave
                : undefined,
          });
        }
        setErrorMessage(error.message);
      } else {
        setErrorMessage(
          "No se pudo conectar con el servidor local. Verifica la red LAN.",
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handlePinSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!pinModalCashier || pinSubmitting) return;

    if (!pinValue.trim()) {
      setPinError("Ingresa tu clave o PIN para cambiar de turno.");
      return;
    }

    setPinError(null);
    setPinSubmitting(true);

    try {
      const authenticatedUser = await login(
        pinModalCashier.nombre_usuario,
        pinValue,
      );
      setPinModalCashier(null);
      redirectAfterLogin(authenticatedUser.rol_codigo);
    } catch (error) {
      setPinError(
        error instanceof ApiClientError
          ? error.message
          : "Clave o PIN incorrecto. Intenta nuevamente.",
      );
    } finally {
      setPinSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-[46%_54%] bg-canvas">
      {/* Panel izquierdo Navy (#0A1136) — Identidad real del comercio */}
      <aside className="relative bg-hero-bg text-brand-primary-fg flex flex-col justify-between gap-3 lg:gap-0 px-5 py-4 sm:px-8 sm:py-5 lg:px-11 lg:py-10">
        {/* Franja superior acento mint (#26D3B4) */}
        <div className="absolute top-0 inset-x-0 h-1 bg-brand-accent" />

        {/* Logo o monograma automatico + Nombre y RIF del comercio */}
        <div className="flex items-center gap-3.5">
          <StoreMark name={storeName} logoUrl={logoUrl} size="lg" tone="mint" />
          <div className="min-w-0">
            <p className="text-[16px] font-bold tracking-tight text-brand-primary-fg truncate">
              {storeName}
            </p>
            <p className="text-[12px] font-mono text-[var(--hero-muted)] truncate">
              {storeMeta || "Punto de venta en red local"}
            </p>
          </div>
        </div>

        {/* Propuesta de valor (oculta en móvil para mantener el login sobre el pliegue) */}
        <div className="hidden lg:block max-w-md">
          <div className="h-[3px] w-9 rounded-full bg-brand-accent mb-6" />
          <h1 className="text-[34px] font-bold leading-[1.15] tracking-tight text-brand-primary-fg">
            Control total de tu caja y negocio en un solo lugar.
          </h1>

          <ul className="mt-8 space-y-4">
            <li className="flex items-center gap-3.5 text-[14px] text-[var(--hero-subtext)]">
              <span className="h-9 w-9 rounded-[var(--radius-md)] bg-[var(--hero-surface-soft)] border border-[var(--hero-border-soft)] text-brand-accent flex items-center justify-center shrink-0">
                <DollarCircleIcon size={18} />
              </span>
              <span>Ventas rápidas en $ y Bs. con tasa BCV al día</span>
            </li>
            <li className="flex items-center gap-3.5 text-[14px] text-[var(--hero-subtext)]">
              <span className="h-9 w-9 rounded-[var(--radius-md)] bg-[var(--hero-surface-soft)] border border-[var(--hero-border-soft)] text-brand-accent flex items-center justify-center shrink-0">
                <CreditCardIcon size={18} />
              </span>
              <span>Funciona en red local, incluso si cae internet</span>
            </li>
            <li className="flex items-center gap-3.5 text-[14px] text-[var(--hero-subtext)]">
              <span className="h-9 w-9 rounded-[var(--radius-md)] bg-[var(--hero-surface-soft)] border border-[var(--hero-border-soft)] text-brand-accent flex items-center justify-center shrink-0">
                <ActivityIcon size={18} />
              </span>
              <span>Cuadre de caja exacto y movimientos en tiempo real</span>
            </li>
          </ul>
        </div>

        {/* Pie de telemetria LAN + Tasa BCV vigente */}
        <div className="pt-3 lg:pt-5 border-t border-[var(--hero-border-soft)] flex flex-wrap items-center justify-between gap-2 lg:gap-3 text-[11px] sm:text-[12px] font-mono tabular-nums">
          <div className="flex items-center gap-2 text-[var(--hero-subtext)]">
            <span
              className={[
                "h-2 w-2 rounded-full shrink-0",
                serverOnline
                  ? "bg-brand-accent"
                  : serverChecking
                    ? "bg-brand-interactive animate-pulse"
                    : "bg-status-danger",
              ].join(" ")}
            />
            <span>
              {serverOnline
                ? "Servidor local en línea"
                : serverChecking
                  ? "Verificando servidor local…"
                  : "Sin conexión con servidor local"}
            </span>
          </div>
          <span className="text-brand-accent font-semibold">{bcvLabel}</span>
        </div>
      </aside>

      {/* Panel derecho — Lienzo neutro claro (#F8F9FA) + Tarjeta Login */}
      <main className="flex flex-col justify-start lg:justify-between gap-4 lg:gap-0 px-4 py-4 sm:px-10 sm:py-8">
        {/* Badge discreto del software arriba a la derecha */}
        <div className="flex items-center justify-end">
          <MostraSoftwareBadge />
        </div>

        {/* Tarjeta centrada de autenticacion */}
        <div className="my-0 lg:my-8 flex items-center justify-center">
          <section className="w-full max-w-[420px] rounded-[var(--radius-xl)] border border-border-subtle bg-surface p-5 sm:p-8">
            <div className="mb-6">
              <h2 className="text-[24px] font-bold tracking-tight text-ink-primary leading-tight">
                Iniciar sesión
              </h2>
              <p className="mt-1.5 text-[13px] text-ink-secondary">
                Ingresa con tu usuario o selecciona un acceso rápido.
              </p>
            </div>

            {sessionNotice && (
              <div
                role="status"
                className="mb-4 flex items-start gap-2.5 rounded-[var(--radius-md)] border border-status-info-border bg-status-info-bg px-3.5 py-2.5 text-[13px] text-status-info"
              >
                <AlertCircleIcon size={16} className="shrink-0 mt-0.5" />
                <span>{sessionNotice}</span>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2.5 rounded-[var(--radius-md)] border border-status-danger-border bg-status-danger-bg px-3.5 py-2.5 text-[13px] text-status-danger"
              >
                <AlertCircleIcon size={16} className="shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <form
              onSubmit={(e) => void handleSubmit(e)}
              noValidate
              className="space-y-4"
            >
              <InputField
                ref={usernameRef}
                label="Usuario"
                name="username"
                autoComplete="username"
                placeholder="Nombre de usuario"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (fieldErrors.usuario) {
                    setFieldErrors((prev) => ({ ...prev, usuario: undefined }));
                  }
                }}
                error={fieldErrors.usuario}
                controlSize="pos"
              />

              <InputField
                label="Contraseña"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onKeyUp={handlePasswordKey}
                onKeyDown={handlePasswordKey}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (fieldErrors.clave) {
                    setFieldErrors((prev) => ({ ...prev, clave: undefined }));
                  }
                }}
                error={fieldErrors.clave}
                controlSize="pos"
                rightAdornment={
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={
                      showPassword ? "Ocultar contraseña" : "Mostrar contraseña"
                    }
                    className="h-8 w-8 rounded-[var(--radius-xs)] inline-flex items-center justify-center text-ink-muted hover:text-ink-primary hover:bg-subtle transition-colors cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOffIcon size={18} />
                    ) : (
                      <EyeIcon size={18} />
                    )}
                  </button>
                }
              />

              {capsLockOn && (
                <p className="flex items-center gap-1.5 text-[12px] font-medium text-status-warning">
                  <AlertTriangleIcon size={14} />
                  <span>Tienes Bloq Mayús activado.</span>
                </p>
              )}

              <Button
                type="submit"
                variant="primary"
                size="pos"
                fullWidth
                loading={submitting}
                rightIcon={<ArrowRightIcon size={16} />}
                className="mt-2"
              >
                {submitting ? "Ingresando…" : "Entrar al sistema"}
              </Button>
            </form>

            {/* Cambio rapido de turno en caja (PIN) */}
            <div className="mt-6 pt-5 border-t border-border-subtle">
              <p className="text-[12px] font-medium text-ink-secondary mb-3">
                Cambio rápido de turno en caja (PIN)
              </p>

              {quickCashiers.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {quickCashiers.map((cashier) => (
                    <button
                      key={cashier.nombre_usuario}
                      type="button"
                      onClick={() => setPinModalCashier(cashier)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-subtle px-3 py-1.5 text-[12px] font-medium text-ink-primary hover:border-brand-interactive hover:bg-selected transition-colors cursor-pointer"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-brand-interactive shrink-0" />
                      <span>{cashier.etiqueta}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-border-subtle bg-canvas px-3 py-2 text-[12px] text-ink-muted">
                  <span className="flex items-center gap-2">
                    <KeyRoundIcon
                      size={14}
                      className="text-brand-interactive shrink-0"
                    />
                    <span>
                      Los cajeros recientes aparecerán aquí para cambio rápido.
                    </span>
                  </span>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Firma discreta DMR Stack + enlace discreto a configuracion inicial */}
        <footer className="flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-3 text-center">
          <DmrAttribution suffix="Mostra v2.0" />
          <span className="hidden sm:inline text-ink-disabled">·</span>
          <Link
            to="/configurar"
            className="text-[12px] font-medium text-brand-interactive hover:text-brand-interactive-hover transition-colors"
          >
            Asistente inicial
          </Link>
        </footer>
      </main>

      {/* Modal de cambio rapido por PIN/clave */}
      <Modal
        open={Boolean(pinModalCashier)}
        onClose={() => setPinModalCashier(null)}
        title="Cambio rápido de turno"
        description={
          pinModalCashier
            ? `Ingresa la clave de acceso para ${pinModalCashier.etiqueta}.`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPinModalCashier(null)}>
              Cancelar
            </Button>
            <Button
              type="submit"
              form="quick-pin-form"
              variant="primary"
              loading={pinSubmitting}
            >
              Cambiar turno
            </Button>
          </>
        }
      >
        <form
          id="quick-pin-form"
          onSubmit={(e) => void handlePinSubmit(e)}
          className="space-y-3"
        >
          <InputField
            ref={pinInputRef}
            label="Clave o PIN de caja"
            type="password"
            inputMode="numeric"
            placeholder="Ingresa tu clave o PIN"
            value={pinValue}
            onChange={(e) => {
              setPinValue(e.target.value);
              if (pinError) setPinError(null);
            }}
            error={pinError}
            controlSize="pos"
          />
        </form>
      </Modal>
    </div>
  );
}
