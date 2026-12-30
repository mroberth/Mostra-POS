import { useState, type ReactNode } from 'react';
import {
  ActivityIcon,
  ClockIcon,
  CreditCardIcon,
  DollarSignIcon,
  ExternalLinkIcon,
  FileTextIcon,
  LayoutGridIcon,
  LogOutIcon,
  MenuIcon,
  PackageIcon,
  ReceiptIcon,
  SettingsIcon,
  ShoppingBagIcon,
  StoreMark,
  UsersIcon,
  XIcon,
} from '../../design-system';
import { resolveMediaUrl } from '../../shared/api/client';
import { useLiveSync } from '../../shared/hooks/useLiveSync';
import { HelpTriggerButton } from '../../shared/help';
import { Link, useRouter } from '../../shared/router/Router';
import { formatRateBCVCompact } from '../../shared/utils/money';
import { useAuth } from '../auth/AuthContext';

export interface GestionNavItem {
  path: string;
  label: string;
  icon: ReactNode;
}

export interface GestionNavGroup {
  title: string;
  items: GestionNavItem[];
}

export const GESTION_NAV_GROUPS: GestionNavGroup[] = [
  {
    title: 'Operación',
    items: [
      { path: '/gestion/resumen', label: 'Resumen en vivo', icon: <LayoutGridIcon size={18} /> },
      { path: '/gestion/cuadre', label: 'Cuadre de caja', icon: <CreditCardIcon size={18} /> },
      { path: '/gestion/ventas', label: 'Ventas', icon: <ReceiptIcon size={18} /> },
    ],
  },
  {
    title: 'Inventario',
    items: [
      { path: '/gestion/productos', label: 'Productos', icon: <PackageIcon size={18} /> },
      { path: '/gestion/movimientos', label: 'Movimientos', icon: <ActivityIcon size={18} /> },
      { path: '/gestion/compras', label: 'Compras', icon: <ShoppingBagIcon size={18} /> },
    ],
  },
  {
    title: 'Comercial',
    items: [
      { path: '/gestion/clientes', label: 'Clientes', icon: <UsersIcon size={18} /> },
      { path: '/gestion/creditos', label: 'Créditos y abonos', icon: <ClockIcon size={18} /> },
    ],
  },
  {
    title: 'Sistema',
    items: [
      { path: '/gestion/reportes', label: 'Reportes', icon: <FileTextIcon size={18} /> },
      { path: '/gestion/tasa-bcv', label: 'Tasa BCV', icon: <DollarSignIcon size={18} /> },
      { path: '/gestion/configuracion', label: 'Configuración', icon: <SettingsIcon size={18} /> },
    ],
  },
];

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return (parts[0] ?? 'AD').slice(0, 2).toUpperCase();
}

function formatShortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]} ${parts[1][0]}.`;
  }
  return fullName.trim() || 'Administrador';
}

export interface GestionLayoutProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
}

export function GestionLayout({ title, subtitle, children }: GestionLayoutProps) {
  const { user, branding, logout } = useAuth();
  const { pathname, navigate } = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const liveSync = useLiveSync({ mode: 'gestion' });
  const logoUrl = resolveMediaUrl(branding.ruta_logo);
  const bcvRateText = liveSync.pulse?.tasa_bcv
    ? `BCV ${formatRateBCVCompact(liveSync.pulse.tasa_bcv.tasa_ves)} / USD`
    : 'BCV sin registrar';

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-chrome">
      {/* Cabecera marca blanca tienda + Mostra */}
      <div className="flex items-center justify-between gap-2 px-4 py-4 border-b border-border-subtle">
        <Link
          to="/elegir-modo"
          onClick={() => setDrawerOpen(false)}
          className="flex items-center gap-3 min-w-0"
        >
          <StoreMark name={branding.nombre} logoUrl={logoUrl} size="sm" tone="navy" />
          <div className="min-w-0">
            <p className="text-[14px] font-bold text-ink-primary truncate leading-tight">
              {branding.nombre}
            </p>
            <p className="text-[11px] font-medium text-ink-muted truncate">Mostra · Gestión</p>
          </div>
        </Link>

        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          aria-label="Cerrar menú"
          className="lg:hidden h-8 w-8 rounded-[var(--radius-sm)] inline-flex items-center justify-center text-ink-secondary hover:bg-surface/70 cursor-pointer"
        >
          <XIcon size={18} />
        </button>
      </div>

      {/* Navegacion agrupada en 4 categorias */}
      <nav data-tour="gestion-nav" aria-label="Navegación de gestión" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {GESTION_NAV_GROUPS.map((group) => (
          <div key={group.title}>
            <p className="px-3 mb-1.5 text-[11px] font-semibold text-ink-muted">
              {group.title}
            </p>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const isActive =
                  pathname === item.path ||
                  (item.path === '/gestion/resumen' && pathname === '/gestion');
                return (
                  <li key={item.path}>
                    <Link
                      to={item.path}
                      onClick={() => setDrawerOpen(false)}
                      className={[
                        'flex items-center gap-2.5 rounded-[var(--radius-md)] px-3 py-2 text-[13px] font-semibold transition-colors',
                        isActive
                          ? 'bg-brand-primary text-brand-primary-fg'
                          : 'text-ink-secondary hover:bg-surface/80 hover:text-ink-primary',
                      ].join(' ')}
                    >
                      <span className={isActive ? 'text-brand-accent' : 'text-ink-muted'}>
                        {item.icon}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Pie de barra lateral: Abrir Caja (POS) en otra pestana + Usuario */}
      <div className="border-t border-border-subtle p-3 space-y-2.5">
        <a
          data-tour="gestion-open-pos"
          href="/caja"
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-border-strong bg-surface px-3 py-2.5 text-[13px] font-semibold text-ink-primary hover:border-brand-interactive hover:text-brand-interactive transition-colors"
        >
          <span>Abrir Caja (POS)</span>
          <ExternalLinkIcon size={16} className="text-ink-muted" />
        </a>

        <div className="flex items-center justify-between gap-2 px-1 pt-1">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-8 w-8 rounded-full bg-brand-primary text-brand-primary-fg text-[11px] font-bold flex items-center justify-center shrink-0">
              {getInitials(user?.nombre_completo ?? 'Admin')}
            </span>
            <div className="min-w-0">
              <p className="text-[12px] font-semibold text-ink-primary truncate">
                {formatShortName(user?.nombre_completo ?? 'Administrador')}
              </p>
              <p className="text-[11px] text-ink-muted truncate">Admin</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            title="Cerrar sesión"
            aria-label="Cerrar sesión"
            className="h-8 w-8 rounded-[var(--radius-sm)] inline-flex items-center justify-center text-ink-muted hover:bg-surface hover:text-status-danger transition-colors cursor-pointer shrink-0"
          >
            <LogOutIcon size={16} />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-canvas flex">
      {/* Sidebar fija en escritorio (>= 1024px) */}
      <aside className="hidden lg:block w-[248px] shrink-0 border-r border-border-subtle sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Drawer lateral en < 1024px */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          style={{ backgroundColor: 'var(--overlay)' }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setDrawerOpen(false);
            }
          }}
        >
          <aside className="w-[264px] max-w-[82vw] h-full shadow-[var(--shadow-modal)]">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Contenido principal + Topbar fija */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 border-b border-border-subtle bg-surface px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Abrir menú de navegación"
              className="lg:hidden h-10 w-10 rounded-[var(--radius-md)] border border-border-subtle inline-flex items-center justify-center text-ink-primary hover:bg-subtle cursor-pointer shrink-0"
            >
              <MenuIcon size={20} />
            </button>

            <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-3 min-w-0">
              <h1 className="text-[18px] sm:text-[20px] font-bold text-ink-primary truncate leading-tight">
                {title}
              </h1>
              {subtitle && (
                <p className="text-[12px] sm:text-[13px] text-ink-muted truncate">{subtitle}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Indicador En vivo conectado a GET /api/sistema/pulso */}
            <button
              data-tour="gestion-live"
              type="button"
              onClick={() => void liveSync.refreshNow()}
              title="Actualizar pulso ahora"
              className="hidden sm:inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-[12px] font-semibold hover:bg-subtle transition-colors cursor-pointer tabular-nums"
            >
              <span
                className={[
                  'h-2 w-2 rounded-full shrink-0',
                  liveSync.status === 'live'
                    ? 'bg-status-success'
                    : liveSync.status === 'offline'
                      ? 'bg-status-danger'
                      : 'bg-brand-interactive animate-pulse',
                ].join(' ')}
              />
              <span
                className={
                  liveSync.status === 'live'
                    ? 'text-status-success'
                    : liveSync.status === 'offline'
                      ? 'text-status-danger'
                      : 'text-ink-secondary'
                }
              >
                {liveSync.status === 'live'
                  ? `En vivo · hace ${liveSync.secondsAgo ?? 0} s`
                  : liveSync.status === 'offline'
                    ? 'Sin conexión LAN'
                    : 'Conectando…'}
              </span>
            </button>

            {/* Chip tasa BCV vigente */}
            <Link
              data-tour="gestion-bcv"
              to="/gestion/tasa-bcv"
              className={[
                'inline-flex items-center rounded-[var(--radius-md)] border px-3 py-1.5 text-[12px] sm:text-[13px] font-mono font-semibold tabular-nums transition-colors',
                liveSync.pulse?.tasa_bcv?.esta_vencida
                  ? 'border-status-warning-border bg-status-warning-bg text-status-warning'
                  : 'border-border-subtle bg-canvas text-ink-primary hover:border-border-strong',
              ].join(' ')}
            >
              {bcvRateText}
            </Link>

            <HelpTriggerButton compact />
          </div>
        </header>

        <main data-tour="gestion-main" className="flex-1 p-4 sm:p-6 max-w-[1400px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
