import type { ScannerConnectionState } from '../scanning/useBarcodeScanner';
import { formatRateBCV } from '../utils/money';
import { Button } from './Button';
import { HelpCircleIcon, LogOutIcon, MenuIcon, MonitorIcon, MoonIcon, RefreshIcon, SunIcon } from './Icons';
import { StatusBadge, type StatusBadgeVariant } from './StatusBadge';

export type LanConnectionStatus = 'checking' | 'online' | 'degraded' | 'offline';

export interface TelemetryTopBarProps {
  terminalCode?: string;
  merchantName?: string | null;
  activeBcvRate?: string | null;
  bcvRateStale?: boolean;
  bcvRateStaleHours?: number | null;
  onClickBcvRate?: () => void;
  userName?: string | null;
  userRoleLabel?: string | null;
  connectionStatus: LanConnectionStatus;
  scannerStatus?: ScannerConnectionState;
  latencyMs: number | null;
  statusDetail: string;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onOpenHelp?: () => void;
  onRefreshHealth: () => void;
  onToggleSidebar?: () => void;
  onLogout?: () => void;
}

const STATUS_META: Record<
  LanConnectionStatus,
  { label: string; variant: StatusBadgeVariant; pulse?: boolean }
> = {
  checking: {
    label: 'Verificando conexión',
    variant: 'info',
    pulse: true,
  },
  online: {
    label: 'Conectado',
    variant: 'success',
  },
  degraded: {
    label: 'Servicio no disponible',
    variant: 'warning',
  },
  offline: {
    label: 'Sin conexión',
    variant: 'danger',
  },
};

export function TelemetryTopBar({
  terminalCode = 'CAJA-01',
  merchantName = null,
  activeBcvRate = null,
  bcvRateStale = false,
  bcvRateStaleHours = null,
  onClickBcvRate,
  userName = null,
  userRoleLabel = null,
  connectionStatus,
  scannerStatus,
  latencyMs,
  statusDetail,
  theme = 'light',
  onToggleTheme,
  onOpenHelp,
  onRefreshHealth,
  onToggleSidebar,
  onLogout,
}: TelemetryTopBarProps) {
  const current = STATUS_META[connectionStatus];
  const displayTitle = merchantName?.trim() || 'Mostra';

  return (
    <header className="sticky top-0 z-30 flex min-h-14 shrink-0 w-full flex-wrap items-center justify-between gap-2 border-b border-line-subtle bg-surface px-3 py-1.5 sm:px-5 lg:h-14 lg:flex-nowrap lg:py-0">
      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
        {onToggleSidebar && (
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label="Abrir menú de navegación"
            className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md border border-line-subtle bg-surface text-ink-primary hover:bg-subtle lg:hidden"
          >
            <MenuIcon size={20} />
          </button>
        )}

        <span className="flex min-w-0 items-center gap-2 text-[15px] leading-[1.35] font-bold tracking-tight text-ink-primary">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-brand-accent" aria-hidden="true" />
          <span className="truncate max-w-[150px] sm:max-w-[200px] xl:max-w-none">{displayTitle}</span>
        </span>

        <span className="hidden h-4 w-px shrink-0 bg-line-subtle sm:inline-block" aria-hidden="true" />

        <span className="hidden shrink-0 items-center gap-1.5 rounded-sm border border-line-subtle bg-subtle px-2 py-1 text-[12px] font-medium text-ink-secondary sm:inline-flex">
          <MonitorIcon size={16} className="text-ink-muted" />
          <span className="font-mono font-semibold text-ink-primary">{terminalCode}</span>
        </span>

        {activeBcvRate && (
          <button
            type="button"
            onClick={onClickBcvRate}
            title={
              bcvRateStale
                ? `Tasa BCV con ${bcvRateStaleHours ?? 24} h sin actualizar. El BCV suele publicar a las 4:00 p. m. Pulsa para revisarla.`
                : 'Tasa oficial BCV vigente. Pulsa para gestionar.'
            }
            className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-sm border px-2 py-1 text-[12px] font-semibold tabular-nums transition-colors ${
              bcvRateStale
                ? 'border-status-warning-border bg-status-warning-bg text-status-warning'
                : 'border-line-subtle bg-brand-tint text-ink-primary'
            }`}
          >
            <span className={bcvRateStale ? 'text-status-warning' : 'text-ink-secondary'}>
              {bcvRateStale ? 'BCV!' : 'BCV'}
            </span>
            <span>{formatRateBCV(activeBcvRate)}</span>
          </button>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {scannerStatus && (
          <span className="hidden md:inline-flex">
            <StatusBadge
              variant={
                scannerStatus === 'connected'
                  ? 'success'
                  : scannerStatus === 'connecting'
                    ? 'info'
                    : 'neutral'
              }
              showDot
              pulseDot={scannerStatus === 'connecting'}
              title={
                scannerStatus === 'connected'
                  ? 'Escáner virtual conectado (WebSocket). También escucha lectores físicos USB/HID.'
                  : scannerStatus === 'connecting'
                    ? 'Conectando con el agente de escáner local…'
                    : 'Escáner virtual desconectado. Lectores físicos USB/HID siguen activos.'
              }
            >
              <span>
                {scannerStatus === 'connected'
                  ? 'Escáner'
                  : scannerStatus === 'connecting'
                    ? 'Escáner…'
                    : 'Escáner off'}
              </span>
            </StatusBadge>
          </span>
        )}

        <StatusBadge
          variant={current.variant}
          showDot
          pulseDot={current.pulse}
          title={statusDetail}
        >
          <span className="hidden sm:inline">{current.label}</span>
          <span className="sm:hidden">
            {connectionStatus === 'online'
              ? 'OK'
              : connectionStatus === 'checking'
                ? '…'
                : 'Off'}
          </span>
        </StatusBadge>

        {latencyMs !== null && connectionStatus !== 'offline' && (
          <span className="hidden text-[12px] font-medium text-ink-secondary tabular-nums xl:inline">
            {latencyMs} ms
          </span>
        )}

        {onToggleTheme && (
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
            title={theme === 'dark' ? 'Tema claro' : 'Tema oscuro'}
            className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md border border-line-subtle bg-surface text-ink-secondary transition-colors hover:bg-subtle hover:text-ink-primary"
          >
            {theme === 'dark' ? <SunIcon size={16} /> : <MoonIcon size={16} />}
          </button>
        )}

        {onOpenHelp && (
          <Button
            variant="secondary"
            size="sm"
            onClick={onOpenHelp}
            aria-label="Abrir ayuda de esta pantalla (F1)"
            title="Ayuda y recorrido guiado (F1)"
            className="min-h-[44px] min-w-[44px] px-2.5 xl:px-3"
            leftIcon={<HelpCircleIcon size={16} />}
          >
            <span className="hidden xl:inline">Ayuda</span>
          </Button>
        )}

        <Button
          variant="secondary"
          size="sm"
          onClick={onRefreshHealth}
          isLoading={connectionStatus === 'checking'}
          aria-label="Comprobar conexión con el servidor"
          title="Comprobar conexión"
          className="min-h-[44px] min-w-[44px] px-2.5 xl:px-3"
          leftIcon={
            <RefreshIcon
              size={16}
              className={connectionStatus === 'checking' ? 'animate-spin' : ''}
            />
          }
        >
          <span className="hidden xl:inline">Comprobar</span>
        </Button>

        {userName && (
          <div className="hidden max-w-[140px] items-center gap-2 border-l border-line-subtle pl-2.5 md:flex xl:max-w-[190px]">
            <div className="min-w-0 text-right leading-tight">
              <p className="truncate text-[13px] font-semibold text-ink-primary">{userName}</p>
              {userRoleLabel && (
                <p className="truncate text-[11px] font-medium text-ink-secondary">{userRoleLabel}</p>
              )}
            </div>
          </div>
        )}

        {onLogout && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onLogout}
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
            className="min-h-[44px] min-w-[44px] px-2.5 xl:px-3"
            leftIcon={<LogOutIcon size={16} />}
          >
            <span className="hidden xl:inline">Salir</span>
          </Button>
        )}
      </div>
    </header>
  );
}
