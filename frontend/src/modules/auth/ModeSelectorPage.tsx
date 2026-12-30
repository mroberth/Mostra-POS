import {
  ArrowRightIcon,
  BarChartIcon,
  Button,
  CreditCardIcon,
  DmrAttribution,
  ExternalLinkIcon,
  LogOutIcon,
  StatusBadge,
  StoreMark,
} from '../../design-system';
import { resolveMediaUrl } from '../../shared/api/client';
import { useLiveSync } from '../../shared/hooks/useLiveSync';
import { HelpTriggerButton } from '../../shared/help';
import { useRouter } from '../../shared/router/Router';
import { formatRateBCVCompact, formatUSD } from '../../shared/utils/money';
import { useAuth } from './AuthContext';

function getAvatarInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return (parts[0] ?? 'AD').slice(0, 2).toUpperCase();
}

function getShortAdminName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]} ${parts[1][0]}.`;
  }
  return fullName.trim() || 'Administrador';
}

function getShortCashierName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]} ${parts[1][0]}.`;
  }
  return fullName.trim();
}

/**
 * Selector de modo exclusivo para rol 'admin' (03-selector-modo.png).
 * Permite abrir /caja y /gestion en la misma ventana o en pestanas separadas en tiempo real.
 */
export function ModeSelectorPage() {
  const { user, branding, logout } = useAuth();
  const { navigate } = useRouter();
  const liveSync = useLiveSync({ mode: 'gestion' });

  const logoUrl = resolveMediaUrl(branding.ruta_logo);
  const storeName = branding.nombre?.trim() || 'Mi Comercio C.A.';
  const bcvLabel = liveSync.pulse?.tasa_bcv
    ? `BCV ${formatRateBCVCompact(liveSync.pulse.tasa_bcv.tasa_ves)} / USD`
    : 'BCV sin registrar';

  const primaryOpenSession = liveSync.pulse?.cajas_abiertas[0] ?? null;
  const openSessionsCount = liveSync.pulse?.cajas_abiertas.length ?? 0;
  const summary = liveSync.pulse?.resumen_hoy ?? null;

  const lowStockCount = summary?.productos_por_agotarse ?? 0;
  const outOfStockCount = summary?.productos_sin_existencia ?? 0;
  const totalSalesToday = summary ? formatUSD(summary.ventas_total_usd) : '$0,00';

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-canvas flex flex-col">
      {/* Topbar limpia del comercio + BCV + Usuario + Cerrar sesion */}
      <header className="h-16 bg-surface border-b border-border-subtle px-4 sm:px-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <StoreMark name={storeName} logoUrl={logoUrl} size="sm" tone="navy" />
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="text-[15px] font-bold text-ink-primary truncate">{storeName}</span>
            <span className="text-[12px] font-medium text-ink-muted hidden sm:inline">Mostra</span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="hidden md:inline-flex items-center rounded-[var(--radius-md)] border border-border-subtle bg-canvas px-3 py-1.5 text-[12px] font-mono font-semibold text-ink-primary tabular-nums">
            {bcvLabel}
          </span>

          <div className="inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-border-subtle bg-surface px-2.5 py-1 text-[13px] font-semibold text-ink-primary">
            <span className="h-6 w-6 rounded-full bg-brand-primary text-brand-primary-fg text-[11px] font-bold flex items-center justify-center shrink-0">
              {getAvatarInitials(user?.nombre_completo ?? 'Admin')}
            </span>
            <span className="hidden sm:inline">
              {getShortAdminName(user?.nombre_completo ?? 'Administrador')} · Admin
            </span>
          </div>

          <HelpTriggerButton compact />

          <Button
            variant="secondary"
            size="sm"
            leftIcon={<LogOutIcon size={14} />}
            onClick={handleLogout}
          >
            <span className="hidden sm:inline">Cerrar sesión</span>
            <span className="sm:hidden">Salir</span>
          </Button>
        </div>
      </header>

      {/* Cuerpo centrado */}
      <main className="flex-1 flex flex-col items-center justify-center px-4 sm:px-6 py-10">
        <div className="text-center max-w-xl">
          <h1 className="text-[26px] sm:text-[28px] font-bold tracking-tight text-ink-primary leading-tight">
            ¿Dónde deseas entrar?
          </h1>
          <p className="mt-2 text-[14px] text-ink-secondary">
            Puedes abrir ambos modos en pestañas distintas para supervisar ventas en tiempo real.
          </p>
        </div>

        {/* 2 tarjetas lado a lado */}
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-6 w-full max-w-[840px]">
          {/* Tarjeta 1: Abrir Caja (POS) — Destacada con borde Teal y unico CTA Navy dominante */}
          <section data-tour="mode-pos" className="rounded-[var(--radius-xl)] border-2 border-brand-interactive bg-surface p-6 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="h-11 w-11 rounded-[var(--radius-lg)] bg-brand-accent-soft text-brand-interactive flex items-center justify-center shrink-0">
                  <CreditCardIcon size={20} />
                </div>
                <StatusBadge variant="mint">Punto de venta</StatusBadge>
              </div>

              <div>
                <h2 className="text-[20px] font-bold text-ink-primary leading-snug">
                  Abrir Caja (POS)
                </h2>
                <p className="mt-1.5 text-[14px] text-ink-secondary leading-relaxed">
                  Facturar rápido, cobrar en $ o Bs., dar vueltos mixtos e imprimir tickets.
                </p>
              </div>

              <div className="rounded-[var(--radius-md)] bg-subtle px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12px]">
                {primaryOpenSession ? (
                  <>
                    <span className="font-semibold text-ink-primary truncate">
                      {primaryOpenSession.terminal_nombre} · Abierta (
                      {getShortCashierName(primaryOpenSession.cajero_nombre)})
                      {openSessionsCount > 1 ? ` +${openSessionsCount - 1}` : ''}
                    </span>
                    <span className="font-mono text-ink-secondary tabular-nums shrink-0">
                      {primaryOpenSession.ventas_turno}{' '}
                      {primaryOpenSession.ventas_turno === 1 ? 'venta hoy' : 'ventas hoy'}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="font-semibold text-ink-secondary">
                      Sin turno de caja abierto
                    </span>
                    <span className="font-mono text-ink-muted tabular-nums shrink-0">
                      Lista para abrir
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <Button
                variant="primary"
                size="pos"
                fullWidth
                rightIcon={<ArrowRightIcon size={16} />}
                onClick={() => navigate('/caja')}
              >
                Entrar a Caja
              </Button>

              <div className="text-center">
                <a
                  href="/caja"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-brand-interactive hover:text-brand-interactive-hover transition-colors"
                >
                  <span>Abrir en otra pestaña</span>
                  <ExternalLinkIcon size={14} />
                </a>
              </div>
            </div>
          </section>

          {/* Tarjeta 2: Ir a Gestion — Borde sutil + boton secundario outline */}
          <section data-tour="mode-gestion" className="rounded-[var(--radius-xl)] border border-border-subtle bg-surface p-6 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="h-11 w-11 rounded-[var(--radius-lg)] bg-subtle text-ink-primary flex items-center justify-center shrink-0">
                  <BarChartIcon size={20} />
                </div>
                <StatusBadge variant="neutral">Backoffice</StatusBadge>
              </div>

              <div>
                <h2 className="text-[20px] font-bold text-ink-primary leading-snug">
                  Ir a Gestión
                </h2>
                <p className="mt-1.5 text-[14px] text-ink-secondary leading-relaxed">
                  Ver ventas en vivo, productos, movimientos, compras, créditos y cuadre de caja.
                </p>
              </div>

              <div className="rounded-[var(--radius-md)] bg-subtle px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12px]">
                <span className="font-mono font-semibold text-ink-primary tabular-nums truncate">
                  {liveSync.status === 'live' ? `En vivo · ${totalSalesToday} hoy` : 'Conectando…'}
                </span>

                {lowStockCount > 0 ? (
                  <span className="font-semibold text-status-warning shrink-0 tabular-nums">
                    {lowStockCount}{' '}
                    {lowStockCount === 1 ? 'producto por agotarse' : 'productos por agotarse'}
                  </span>
                ) : outOfStockCount > 0 ? (
                  <span className="font-semibold text-status-danger shrink-0 tabular-nums">
                    {outOfStockCount} sin existencia
                  </span>
                ) : (
                  <span className="font-semibold text-status-success shrink-0">
                    Inventario al día
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <Button
                variant="secondary"
                size="pos"
                fullWidth
                rightIcon={<ArrowRightIcon size={16} />}
                onClick={() => navigate('/gestion/resumen')}
              >
                Entrar a Gestión
              </Button>

              <p className="text-[12px] text-ink-muted text-center">
                Acceso completo de Administrador
              </p>
            </div>
          </section>
        </div>
      </main>

      {/* Pie discreto */}
      <footer className="py-5 px-4 text-center">
        <DmrAttribution prefix="Mostra v2.0 · Red LAN local" />
      </footer>
    </div>
  );
}
