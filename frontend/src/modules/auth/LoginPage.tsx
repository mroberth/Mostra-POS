import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  ArrowRightIcon,
  Button,
  DmrAttribution,
  EyeIcon,
  EyeOffIcon,
  InputField,
  KeyRoundIcon,
  Modal,
  MostraSoftwareBadge,
  StoreMark,
} from "../../design-system";
import mostraMarkLight from "../../assets/mostra-mark-light.png";
import { ApiClientError, resolveMediaUrl } from "../../shared/api/client";
import { useHelp } from "../../shared/help";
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
  const { openHelp } = useHelp();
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
      {/* Panel izquierdo Navy (#0A1136) — Marca Mostra + arquitectura geométrica del escudo */}
      <aside className="relative overflow-hidden bg-hero-bg text-brand-primary-fg flex flex-col justify-between gap-4 lg:gap-0 px-5 py-4 sm:px-8 sm:py-5 lg:px-12 lg:py-10">
        {/* Franja superior acento mint (#26D3B4) */}
        <div className="absolute top-0 inset-x-0 h-[3px] bg-brand-accent z-20" />

        {/* Silueta geométrica derivada del escudo hexagonal de Mostra (trazo vectorial exacto, sin blur ni glow) */}
        <svg
          aria-hidden="true"
          viewBox="0 0 440 680"
          fill="none"
          className="hidden lg:block pointer-events-none select-none absolute -right-12 top-1/2 -translate-y-1/2 h-[108%] w-auto"
        >
          {/* Hexágonos concéntricos (punta arriba, fieles al contorno del logotipo Mostra) */}
          <polygon
            points="360,-20 692,188 692,604 360,812 28,604 28,188"
            stroke="var(--hero-line-subtle)"
            strokeWidth="1"
          />
          <polygon
            points="360,72 612,230 612,546 360,704 108,546 108,230"
            stroke="var(--hero-line-mid)"
            strokeWidth="1"
          />
          <polygon
            points="360,164 532,272 532,488 360,596 188,488 188,272"
            stroke="var(--hero-line-accent)"
            strokeWidth="1"
          />
          <polygon
            points="360,254 452,312 452,428 360,486 268,428 268,312"
            stroke="var(--hero-line-mid)"
            strokeWidth="1"
          />
          {/* Ejes estructurales sutiles */}
          <line x1="28" y1="188" x2="188" y2="272" stroke="var(--hero-line-subtle)" strokeWidth="1" />
          <line x1="28" y1="604" x2="188" y2="488" stroke="var(--hero-line-subtle)" strokeWidth="1" />
          <line x1="360" y1="-20" x2="360" y2="164" stroke="var(--hero-line-subtle)" strokeWidth="1" />
          <line x1="360" y1="596" x2="360" y2="812" stroke="var(--hero-line-subtle)" strokeWidth="1" />
          {/* Un único acento vertical en menta sobre la arista interior */}
          <line
            x1="188"
            y1="272"
            x2="188"
            y2="488"
            stroke="var(--brand-accent)"
            strokeOpacity="0.42"
            strokeWidth="1.5"
          />
        </svg>

        {/* Marca principal del software: Mostra (emblema blanco directo sobre Navy, sin caja pegada) */}
        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <img
              src={mostraMarkLight}
              alt="Mostra"
              className="h-11 w-11 sm:h-12 sm:w-12 shrink-0 object-contain"
            />
            <div className="min-w-0">
              <p className="text-[24px] sm:text-[26px] font-bold tracking-[-0.03em] text-brand-primary-fg leading-none">
                Mostra
              </p>
              <p className="mt-1 text-[12px] font-medium text-[var(--hero-muted)] truncate">
                Sistema de punto de venta
              </p>
            </div>
          </div>

          {/* Identidad compacta del comercio en móvil / tablet */}
          <div className="flex lg:hidden items-center gap-2 min-w-0 max-w-[46%]">
            <StoreMark name={storeName} logoUrl={logoUrl} size="sm" tone="mint" />
            <span className="text-[12px] font-semibold text-brand-primary-fg truncate">
              {storeName}
            </span>
          </div>
        </div>

        {/* Declaración directa + tabla de especificaciones en líneas finas (sin tarjetas ni cajas de íconos) */}
        <div className="relative z-10 hidden lg:block max-w-[410px] my-8">
          <h1 className="text-[36px] xl:text-[40px] font-bold leading-[1.08] tracking-[-0.035em] text-brand-primary-fg text-balance">
            Punto de venta y gestión en red local.
          </h1>

          <dl className="mt-10 border-t border-[var(--hero-border-soft)] divide-y divide-[var(--hero-border-soft)]">
            <div className="py-3.5 flex items-baseline gap-5">
              <dt className="w-[88px] shrink-0 font-mono text-[12px] font-medium text-brand-accent tabular-nums">
                USD / Bs.
              </dt>
              <dd className="text-[13px] leading-snug text-[var(--hero-subtext)]">
                Cobro mixto e IGTF con tasa BCV vigente
              </dd>
            </div>
            <div className="py-3.5 flex items-baseline gap-5">
              <dt className="w-[88px] shrink-0 font-mono text-[12px] font-medium text-brand-accent tabular-nums">
                LAN local
              </dt>
              <dd className="text-[13px] leading-snug text-[var(--hero-subtext)]">
                Opera sin interrupciones aunque caiga internet
              </dd>
            </div>
            <div className="py-3.5 flex items-baseline gap-5">
              <dt className="w-[88px] shrink-0 font-mono text-[12px] font-medium text-brand-accent tabular-nums">
                Corte X / Z
              </dt>
              <dd className="text-[13px] leading-snug text-[var(--hero-subtext)]">
                Cuadre separado por gaveta y turno de caja
              </dd>
            </div>
          </dl>
        </div>

        {/* Identidad del comercio + estado del servidor local (plano sobre Navy, sin tarjeta de cristal ni kicker) */}
        <div className="relative z-10">
          <div className="hidden lg:flex items-center gap-3.5 pt-4 border-t border-[var(--hero-border-soft)]">
            <StoreMark name={storeName} logoUrl={logoUrl} size="md" tone="mint" />
            <div className="min-w-0">
              <p className="text-[15px] font-semibold tracking-[-0.01em] text-brand-primary-fg truncate leading-snug">
                {storeName}
              </p>
              <p className="text-[12px] font-mono text-[var(--hero-muted)] truncate">
                {storeMeta || "Red local configurada"}
              </p>
            </div>
          </div>

          <div
            data-tour="login-status"
            className="pt-3 lg:mt-4 lg:pt-3.5 border-t border-[var(--hero-border-soft)] flex flex-wrap items-center justify-between gap-2 lg:gap-3 text-[11px] sm:text-[12px] font-mono tabular-nums"
          >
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
              data-tour="login-form"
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
            <div data-tour="login-pin" className="mt-6 pt-5 border-t border-border-subtle">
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
          <span className="hidden sm:inline text-ink-disabled">·</span>
          <button
            type="button"
            onClick={() => openHelp("screen")}
            className="text-[12px] font-medium text-brand-interactive hover:text-brand-interactive-hover transition-colors cursor-pointer"
          >
            Ayuda (F1)
          </button>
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
