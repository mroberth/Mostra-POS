import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PanelLeftCloseIcon, PanelLeftOpenIcon, XIcon } from './Icons';
import { TelemetryTopBar, type TelemetryTopBarProps } from './TelemetryTopBar';

export interface AppNavItem {
  id: string;
  label: string;
  icon: ReactNode;
  badgeText?: string;
}

export interface AppShellProps {
  navItems: AppNavItem[];
  activeNavId: string;
  onSelectNav: (id: string) => void;
  topBarProps: Omit<TelemetryTopBarProps, 'onToggleSidebar'>;
  footer?: ReactNode;
  compactMain?: boolean;
  children: ReactNode;
}

const SIDEBAR_STORAGE_KEY = 'pos_core_sidebar_collapsed';

export function AppShell({
  navItems,
  activeNavId,
  onSelectNav,
  topBarProps,
  footer,
  compactMain = false,
  children,
}: AppShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const saved = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
    return compactMain && window.innerWidth < 1280;
  });
  const drawerCloseRef = useRef<HTMLButtonElement | null>(null);

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      }
      return next;
    });
  };

  useEffect(() => {
    if (!drawerOpen) return;
    drawerCloseRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  const handleSelect = (id: string) => {
    onSelectNav(id);
    setDrawerOpen(false);
  };

  const renderNavList = (collapsed: boolean) => (
    <nav aria-label="Navegación principal" className="flex flex-1 flex-col gap-1 p-2.5">
      {navItems.map((item) => {
        const isActive = item.id === activeNavId;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => handleSelect(item.id)}
            aria-current={isActive ? 'page' : undefined}
            aria-label={collapsed ? item.label : undefined}
            title={collapsed ? item.label : undefined}
            className={`relative flex min-h-[44px] w-full cursor-pointer items-center rounded-md py-2 text-left text-[14px] font-semibold transition-colors ${
              collapsed ? 'justify-center px-0' : 'justify-between gap-3 px-3'
            } ${
              isActive
                ? 'bg-brand-tint text-ink-primary'
                : 'text-ink-secondary hover:bg-subtle hover:text-ink-primary'
            }`}
          >
            {isActive && (
              <span
                aria-hidden="true"
                className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-brand-accent"
              />
            )}
            <span className="flex min-w-0 items-center gap-3">
              <span className={`shrink-0 ${isActive ? 'text-ink-primary' : 'text-ink-secondary'}`}>
                {item.icon}
              </span>
              {!collapsed && <span className="truncate">{item.label}</span>}
            </span>

            {!collapsed && item.badgeText && (
              <span className="rounded-sm bg-subtle px-1.5 py-0.5 text-[11px] font-bold text-ink-secondary">
                {item.badgeText}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );

  return (
    <div
      data-print-shell
      className={`flex flex-col bg-canvas text-ink-primary ${
        compactMain ? 'min-h-dvh lg:h-dvh lg:overflow-hidden' : 'min-h-dvh'
      }`}
    >
      <div data-print-hide className="print:hidden">
        <TelemetryTopBar
          {...topBarProps}
          onToggleSidebar={() => setDrawerOpen((prev) => !prev)}
        />
      </div>

      <div
        data-print-shell-body
        className={`flex flex-1 ${compactMain ? 'min-h-0 lg:overflow-hidden' : ''}`}
      >
        {/* Barra lateral fija y colapsable en escritorio (>= 1024px) */}
        <aside
          data-print-hide
          className={`hidden shrink-0 flex-col border-r border-line-subtle bg-surface transition-[width] duration-150 lg:flex print:hidden ${
            sidebarCollapsed ? 'w-[64px]' : 'w-[240px]'
          }`}
        >
          {renderNavList(sidebarCollapsed)}
          {!sidebarCollapsed && footer}

          <div className="border-t border-line-subtle p-2">
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              aria-expanded={!sidebarCollapsed}
              aria-label={sidebarCollapsed ? 'Expandir menú lateral' : 'Contraer menú lateral'}
              title={sidebarCollapsed ? 'Expandir menú' : 'Contraer menú'}
              className={`flex min-h-[44px] w-full cursor-pointer items-center rounded-md text-[13px] font-semibold text-ink-secondary transition-colors hover:bg-subtle hover:text-ink-primary ${
                sidebarCollapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
              }`}
            >
              {sidebarCollapsed ? (
                <PanelLeftOpenIcon size={20} />
              ) : (
                <>
                  <PanelLeftCloseIcon size={20} />
                  <span>Contraer menú</span>
                </>
              )}
            </button>
          </div>
        </aside>

        {/* Drawer móvil / tablet (< 1024px) */}
        {drawerOpen && (
          <div
            data-print-hide
            className="fixed inset-0 z-40 flex lg:hidden print:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Menú de navegación"
          >
            <div
              className="fixed inset-0 bg-overlay"
              onClick={() => setDrawerOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-10 flex w-[264px] max-w-[82vw] flex-col border-r border-line-subtle bg-surface shadow-floating">
              <div className="flex h-14 items-center justify-between border-b border-line-subtle px-4">
                <span className="truncate text-[15px] font-bold text-ink-primary">
                  {topBarProps.merchantName?.trim() || 'Mostra'}
                </span>
                <button
                  ref={drawerCloseRef}
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Cerrar menú"
                  className="inline-flex h-11 w-11 -mr-1.5 cursor-pointer items-center justify-center rounded-md text-ink-secondary hover:bg-subtle"
                >
                  <XIcon size={20} />
                </button>
              </div>
              {renderNavList(false)}
              {footer}
            </aside>
          </div>
        )}

        <main
          data-print-main
          className={
            compactMain
              ? 'flex min-h-0 min-w-0 flex-1 flex-col p-2.5 sm:p-3 lg:overflow-hidden'
              : 'mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6'
          }
        >
          {children}
        </main>
      </div>
    </div>
  );
}
