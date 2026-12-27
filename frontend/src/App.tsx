import { useCallback, useEffect, useState } from 'react';
import {
  ApiClientError,
  apiClient,
  getAuthToken,
  setAuthToken,
  setOnUnauthorized,
  type HealthCheckData,
} from './shared/api/client';
import {
  ActivityIcon,
  AppShell,
  BarChartIcon,
  BrandAttribution,
  DollarSignIcon,
  LayersIcon,
  PackageIcon,
  ReceiptIcon,
  SettingsIcon,
  ShieldCheckIcon,
  ShoppingCartIcon,
  StateView,
  UsersIcon,
  WalletIcon,
  type AppNavItem,
  type LanConnectionStatus,
} from './shared/components';
import { LoginScreen } from './modules/auth/LoginScreen';
import { authApi } from './modules/auth/authApi';
import type { AuthUser, PublicBranding } from './modules/auth/types';
import { CashRegisterView } from './modules/cash/CashRegisterView';
import { CatalogView } from './modules/catalog/CatalogView';
import { InventoryView } from './modules/inventory/InventoryView';
import { CustomersView } from './modules/pos/CustomersView';
import { PosView } from './modules/pos/PosView';
import { QuotesView } from './modules/pos/QuotesView';
import type { PreparedQuoteCart } from './modules/pos/quotesApi';
import { ReportsView } from './modules/reports/ReportsView';
import { ReceivablesView } from './modules/receivables/ReceivablesView';
import { PurchasesView } from './modules/purchases/PurchasesView';
import { FiscalView } from './modules/fiscal/FiscalView';
import { SystemDiagnosticsView } from './modules/diagnostics/SystemDiagnosticsView';
import { ExchangeRatesView } from './modules/settings/ExchangeRatesView';
import { SettingsView } from './modules/settings/SettingsView';
import type { ScannerConnectionState } from './shared/scanning/useBarcodeScanner';
import { settingsApi } from './modules/settings/settingsApi';
import { HelpDrawer, useGuidedTour, type HelpScreenId, type UserRoleCode } from './shared/help';
import { applyMerchantBrandTheme } from './shared/utils/brandTheme';

type ActiveModuleId =
  | 'pos'
  | 'quotes'
  | 'cash'
  | 'receivables'
  | 'purchases'
  | 'fiscal'
  | 'customers'
  | 'catalog'
  | 'inventory'
  | 'reports'
  | 'rates'
  | 'settings'
  | 'diagnostics';

export function App() {
  // Salud del servidor LAN
  const [lanStatus, setLanStatus] = useState<LanConnectionStatus>('checking');
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>(
    'Consultando la disponibilidad del servidor local.',
  );

  // Sesión y contexto global
  const [bootingSession, setBootingSession] = useState<boolean>(Boolean(getAuthToken()));
  const [bootError, setBootError] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [branding, setBranding] = useState<PublicBranding | null>(null);
  const [activeBcvRate, setActiveBcvRate] = useState<string | null>(null);
  const [bcvRateStale, setBcvRateStale] = useState<boolean>(false);
  const [bcvRateStaleHours, setBcvRateStaleHours] = useState<number | null>(null);
  const [activeModule, setActiveModule] = useState<ActiveModuleId>('pos');
  const [scannerStatus, setScannerStatus] = useState<ScannerConnectionState>('disconnected');
  const [helpOpen, setHelpOpen] = useState(false);
  const [pendingQuote, setPendingQuote] = useState<PreparedQuoteCart | null>(null);

  const currentRoleCode: UserRoleCode =
    user?.rol_codigo === 'admin' || user?.rol_codigo === 'supervisor' || user?.rol_codigo === 'cajero'
      ? user.rol_codigo
      : 'cajero';
  const isSupportRole = user?.rol_codigo === 'soporte';
  const activeHelpScreen: HelpScreenId =
    user &&
    activeModule !== 'receivables' &&
    activeModule !== 'purchases' &&
    activeModule !== 'fiscal' &&
    activeModule !== 'diagnostics'
      ? activeModule
      : user
        ? 'pos'
        : 'login';

  const { startTour } = useGuidedTour({
    screenId: activeHelpScreen,
    roleCode: currentRoleCode,
    userId: user?.id,
  });

  useEffect(() => {
    const onHelpKey = (event: KeyboardEvent) => {
      if (event.key === 'F1') {
        event.preventDefault();
        setHelpOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onHelpKey);
    return () => window.removeEventListener('keydown', onHelpKey);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'light');
  }, []);

  useEffect(() => {
    applyMerchantBrandTheme(branding?.marca ?? null);
  }, [branding?.marca]);

  const handleLogout = useCallback((notice?: string) => {
    setAuthToken(null);
    setUser(null);
    setActiveBcvRate(null);
    setBcvRateStale(false);
    setBcvRateStaleHours(null);
    setBootError(null);
    setSessionNotice(typeof notice === 'string' && notice.trim() !== '' ? notice : null);
  }, []);

  const checkLanHealth = useCallback(async (silent = false) => {
    if (!silent) {
      setLanStatus('checking');
    }
    const start = performance.now();

    try {
      await apiClient.get<HealthCheckData>('/api/health', {
        timeoutMs: 4000,
        skipAuth: true,
      });
      const elapsed = Math.max(1, Math.round(performance.now() - start));
      setLatencyMs((prev) => (prev === elapsed ? prev : elapsed));
      setLanStatus((prev) => (prev === 'online' ? prev : 'online'));
      setStatusMessage((prev) =>
        prev === 'Conexión activa con el servidor del negocio.'
          ? prev
          : 'Conexión activa con el servidor del negocio.',
      );
    } catch (error) {
      const elapsed = Math.max(1, Math.round(performance.now() - start));
      if (error instanceof ApiClientError && error.code === 'DATABASE_UNAVAILABLE') {
        setLatencyMs((prev) => (prev === elapsed ? prev : elapsed));
        setLanStatus((prev) => (prev === 'degraded' ? prev : 'degraded'));
        setStatusMessage((prev) =>
          prev === 'El servidor responde, pero el servicio de datos no está disponible.'
            ? prev
            : 'El servidor responde, pero el servicio de datos no está disponible.',
        );
      } else {
        setLatencyMs(null);
        setLanStatus((prev) => (prev === 'offline' ? prev : 'offline'));
        setStatusMessage((prev) =>
          prev === 'Sin conexión con el servidor del negocio. Avise al encargado.'
            ? prev
            : 'Sin conexión con el servidor del negocio. Avise al encargado.',
        );
      }
    }
  }, []);

  const handleRateRefresh = useCallback((rate: string | null) => {
    if (!rate) return;
    setActiveBcvRate((prev) => (prev === rate ? prev : rate));
  }, []);

  const handleGoToCash = useCallback(() => {
    setActiveModule('cash');
  }, []);

  const loadPublicBranding = useCallback(async () => {
    try {
      const res = await authApi.fetchPublicBranding();
      setBranding(res.data);
    } catch {
      // Silencioso si el servidor aún está iniciando; la telemetría informa el estado LAN
    }
  }, []);

  const loadActiveRate = useCallback(async () => {
    try {
      const res = await settingsApi.getActiveRate();
      setActiveBcvRate(res.data ? res.data.tasa_ves : null);
      setBcvRateStale(Boolean(res.data?.esta_vencida));
      setBcvRateStaleHours(
        typeof res.data?.horas_sin_actualizar === 'number'
          ? res.data.horas_sin_actualizar
          : null,
      );
    } catch {
      setActiveBcvRate(null);
      setBcvRateStale(false);
      setBcvRateStaleHours(null);
    }
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      handleLogout('Tu sesión expiró o tu cuenta fue actualizada. Inicia turno nuevamente.');
    });
    return () => setOnUnauthorized(null);
  }, [handleLogout]);

  useEffect(() => {
    void checkLanHealth(false);
    void loadPublicBranding();

    const intervalId = window.setInterval(() => {
      void checkLanHealth(true);
    }, 15000);
    return () => window.clearInterval(intervalId);
  }, [checkLanHealth, loadPublicBranding]);

  const restoreSession = useCallback(async (signal?: AbortSignal) => {
    if (!getAuthToken()) {
      setBootingSession(false);
      setBootError(null);
      return;
    }

    setBootingSession(true);
    setBootError(null);
    try {
      const res = await authApi.fetchMe(signal);
      if (signal?.aborted) return;
      setUser(res.data);
      if (res.data.rol_codigo === 'soporte') {
        setActiveModule('diagnostics');
      }
    } catch (err) {
      if (
        signal?.aborted ||
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof ApiClientError && err.code === 'REQUEST_ABORTED')
      ) {
        return;
      }
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        setAuthToken(null);
        setUser(null);
        setSessionNotice('Tu sesión anterior expiró. Inicia turno nuevamente.');
      } else {
        // Error temporal de red o servicio: conservar token y permitir reintentar sin expulsar
        setBootError(
          err instanceof ApiClientError
            ? err.message
            : 'No fue posible verificar tu sesión. Revisa la conexión e intenta de nuevo.',
        );
      }
    } finally {
      if (!signal?.aborted) {
        setBootingSession(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void restoreSession(controller.signal);
    return () => controller.abort();
  }, [restoreSession]);

  useEffect(() => {
    if (user && user.rol_codigo !== 'soporte') {
      void loadActiveRate();
    }
  }, [user, loadActiveRate]);

  if (bootingSession) {
    return (
      <div className="flex min-h-dvh flex-col bg-canvas">
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center p-6">
          <div className="w-full rounded-xl border border-line-subtle bg-surface p-6 text-center">
            <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-line-subtle border-t-brand-accent" />
            <p className="text-[15px] font-bold text-ink-primary">Restaurando turno</p>
            <p className="mt-1 text-[13px] text-ink-secondary">
              Verificando tu acceso con el servidor del negocio.
            </p>
          </div>
        </div>
        <BrandAttribution />
      </div>
    );
  }

  if (bootError && !user) {
    return (
      <div className="flex min-h-dvh flex-col bg-canvas">
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center p-6">
          <StateView
            kind="error"
            title="No se pudo verificar el turno"
            description={bootError}
            actionLabel="Reintentar"
            onAction={() => void restoreSession()}
          />
          <button
            type="button"
            onClick={() => handleLogout()}
            className="mt-3 min-h-[44px] w-full cursor-pointer rounded-md border border-line-strong bg-surface text-[13px] font-semibold text-ink-primary hover:bg-subtle"
          >
            Volver al inicio de sesión
          </button>
        </div>
        <BrandAttribution />
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <LoginScreen
          branding={branding}
          connectionStatus={lanStatus}
          latencyMs={latencyMs}
          statusDetail={statusMessage}
          sessionNotice={sessionNotice}
          onDismissSessionNotice={() => setSessionNotice(null)}
          onRefreshHealth={() => void checkLanHealth()}
          onOpenHelp={() => setHelpOpen(true)}
          onAuthenticated={(authenticatedUser) => {
            setSessionNotice(null);
            setHelpOpen(false);
            setUser(authenticatedUser);
            setActiveModule(authenticatedUser.rol_codigo === 'soporte' ? 'diagnostics' : 'pos');
          }}
        />
        <HelpDrawer
          isOpen={helpOpen}
          screenId="login"
          roleCode="cajero"
          onClose={() => setHelpOpen(false)}
          onStartTour={startTour}
        />
      </>
    );
  }

  const hasPerm = (code: string) => user.permisos.includes(code);
  const isAdmin = user.rol_codigo === 'admin';

  const navItems: AppNavItem[] = isSupportRole
    ? [
        {
          id: 'diagnostics',
          label: 'Diagnóstico',
          icon: <ActivityIcon size={20} />,
        },
      ]
    : [
    {
      id: 'pos',
      label: 'Ventas (POS)',
      icon: <ShoppingCartIcon size={20} />,
    },
    ...(hasPerm('ventas.crear')
      ? [
          {
            id: 'quotes',
            label: 'Presupuestos',
            icon: <ReceiptIcon size={20} />,
          },
        ]
      : []),
    {
      id: 'cash',
      label: 'Caja y arqueo',
      icon: <WalletIcon size={20} />,
    },
    ...(hasPerm('cxc.gestionar') || hasPerm('retenciones.gestionar')
      ? [
          {
            id: 'receivables',
            label: 'Créditos y ret.',
            icon: <ReceiptIcon size={20} />,
          },
        ]
      : []),
    ...(hasPerm('proveedores.gestionar') || hasPerm('compras.gestionar')
      ? [
          {
            id: 'purchases',
            label: 'Compras',
            icon: <PackageIcon size={20} />,
          },
        ]
      : []),
    {
      id: 'customers',
      label: 'Clientes',
      icon: <UsersIcon size={20} />,
    },
    ...(hasPerm('catalogo.consultar') || hasPerm('catalogo.gestionar')
      ? [
          {
            id: 'catalog',
            label: 'Catálogo',
            icon: <PackageIcon size={20} />,
          },
        ]
      : []),
    ...(hasPerm('inventario.consultar')
      ? [
          {
            id: 'inventory',
            label: 'Inventario',
            icon: <LayersIcon size={20} />,
          },
        ]
      : []),
    ...(isAdmin && (hasPerm('reportes.flujo_detallado') || hasPerm('reportes.ganancias'))
      ? [
          {
            id: 'reports',
            label: 'Reportes',
            icon: <BarChartIcon size={20} />,
          },
        ]
      : []),
    ...(hasPerm('fiscal.consultar') || hasPerm('fiscal.emitir') || hasPerm('fiscal.configurar')
      ? [
          {
            id: 'fiscal',
            label: 'Fiscal SENIAT',
            icon: <ShieldCheckIcon size={20} />,
          },
        ]
      : []),
    {
      id: 'rates',
      label: 'Tasa BCV',
      icon: <DollarSignIcon size={20} />,
    },
    ...(hasPerm('configuraciones.gestionar') || hasPerm('usuarios.gestionar')
      ? [
          {
            id: 'settings',
            label: 'Configuración',
            icon: <SettingsIcon size={20} />,
          },
        ]
      : []),
  ];

  return (
    <>
      <AppShell
        navItems={navItems}
        activeNavId={activeModule}
        onSelectNav={(id) => {
          setHelpOpen(false);
          setActiveModule(id as ActiveModuleId);
        }}
        compactMain={activeModule === 'pos'}
        topBarProps={{
          terminalCode: 'CAJA-01',
          merchantName: branding?.nombre ?? null,
          activeBcvRate,
          bcvRateStale,
          bcvRateStaleHours,
          onClickBcvRate: () => setActiveModule('rates'),
          userName: user.nombre_completo,
          userRoleLabel: user.rol_nombre,
          connectionStatus: lanStatus,
          scannerStatus:
            activeModule === 'pos' || activeModule === 'catalog' ? scannerStatus : undefined,
          latencyMs,
          statusDetail: statusMessage,
          theme: 'light',
          onOpenHelp: () => setHelpOpen(true),
          onRefreshHealth: () => void checkLanHealth(),
          onLogout: () => handleLogout(),
        }}
      >
      {isSupportRole ? (
        <SystemDiagnosticsView latencyMs={latencyMs} />
      ) : (
      <>
      {activeModule === 'pos' && (
        <PosView
          terminalCode="CAJA-01"
          activeBcvRate={activeBcvRate}
          canDiscountManual={hasPerm('ventas.descuento_manual')}
          canOpenCash={hasPerm('caja.abrir_cerrar')}
          canViewFlow={hasPerm('caja.ver_flujo')}
          pendingQuote={pendingQuote}
          onPendingQuoteConsumed={() => setPendingQuote(null)}
          onRateRefresh={handleRateRefresh}
          onGoToCash={handleGoToCash}
          onScannerStatusChange={setScannerStatus}
        />
      )}

      {activeModule === 'quotes' && hasPerm('ventas.crear') && (
        <QuotesView
          onLoadQuoteInPos={(prepared) => {
            setPendingQuote(prepared);
            setActiveModule('pos');
          }}
          onGoToPos={() => setActiveModule('pos')}
        />
      )}

      {activeModule === 'cash' && (
        <CashRegisterView
          terminalCode="CAJA-01"
          canOpenClose={hasPerm('caja.abrir_cerrar')}
          canViewFlow={hasPerm('caja.ver_flujo')}
          canMoveCash={hasPerm('caja.movimientos_efectivo')}
          canVoidSale={hasPerm('ventas.anular')}
        />
      )}

      {activeModule === 'receivables' &&
        (hasPerm('cxc.gestionar') || hasPerm('retenciones.gestionar')) && (
          <ReceivablesView
            canManageCxc={hasPerm('cxc.gestionar')}
            canManageRetentions={hasPerm('retenciones.gestionar')}
          />
        )}

      {activeModule === 'purchases' &&
        (hasPerm('proveedores.gestionar') || hasPerm('compras.gestionar')) && (
          <PurchasesView
            canManageSuppliers={hasPerm('proveedores.gestionar')}
            canManagePurchases={hasPerm('compras.gestionar')}
          />
        )}

      {activeModule === 'customers' && (
        <CustomersView canManage={hasPerm('clientes.gestionar')} />
      )}

      {activeModule === 'catalog' && (
        <CatalogView
          isAdmin={isAdmin}
          canManageCatalog={hasPerm('catalogo.gestionar')}
          onScannerStatusChange={setScannerStatus}
        />
      )}

      {activeModule === 'inventory' && (
        <InventoryView
          isAdmin={isAdmin}
          canAdjust={hasPerm('inventario.ajustar')}
          canManageWarehouses={hasPerm('configuraciones.gestionar')}
        />
      )}

      {activeModule === 'reports' &&
        isAdmin &&
        (hasPerm('reportes.flujo_detallado') || hasPerm('reportes.ganancias')) && <ReportsView />}

      {activeModule === 'fiscal' &&
        (hasPerm('fiscal.consultar') || hasPerm('fiscal.emitir') || hasPerm('fiscal.configurar')) && (
          <FiscalView
            canEmit={hasPerm('fiscal.emitir')}
            canConfigure={hasPerm('fiscal.configurar')}
          />
        )}

      {activeModule === 'rates' && (
        <ExchangeRatesView
          canUpdateRate={hasPerm('tasas_cambio.actualizar')}
          onRateChanged={(rate) => {
            setActiveBcvRate(rate.tasa_ves);
            setBcvRateStale(Boolean(rate.esta_vencida));
            setBcvRateStaleHours(rate.horas_sin_actualizar ?? 0);
          }}
        />
      )}

      {activeModule === 'settings' &&
        (hasPerm('configuraciones.gestionar') || hasPerm('usuarios.gestionar')) && (
          <SettingsView
            canManageSettings={hasPerm('configuraciones.gestionar')}
            canManageUsers={hasPerm('usuarios.gestionar')}
            currentUserId={user.id}
            lanStatus={lanStatus}
            latencyMs={latencyMs}
            statusDetail={statusMessage}
            onRefreshHealth={() => void checkLanHealth()}
            onBrandingUpdated={(updated) => setBranding(updated)}
          />
        )}
      </>
      )}
      </AppShell>
      <HelpDrawer
        isOpen={helpOpen}
        screenId={activeHelpScreen}
        roleCode={currentRoleCode}
        userId={user.id}
        onClose={() => setHelpOpen(false)}
        onStartTour={startTour}
      />
    </>
  );
}

export default App;
