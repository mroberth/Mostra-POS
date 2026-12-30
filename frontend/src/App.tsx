import { lazy, Suspense, useEffect } from 'react';
import { StateView, ToastProvider } from './design-system';
import { AuthProvider, useAuth } from './modules/auth/AuthContext';
import { LoginPage } from './modules/auth/LoginPage';
import { ModeSelectorPage } from './modules/auth/ModeSelectorPage';
import { HelpDrawer, HelpProvider } from './shared/help';
import { RouterProvider, useRouter } from './shared/router/Router';

// Code-splitting por módulo para carga instantánea en LAN
const PosPage = lazy(() =>
  import('./modules/pos/PosPage').then((m) => ({ default: m.PosPage })),
);
const SetupWizardPage = lazy(() =>
  import('./modules/setup/SetupWizardPage').then((m) => ({ default: m.SetupWizardPage })),
);
const ResumenEnVivoPage = lazy(() =>
  import('./modules/gestion/ResumenEnVivoPage').then((m) => ({ default: m.ResumenEnVivoPage })),
);
const CuadreCajaPage = lazy(() =>
  import('./modules/gestion/CuadreCajaPage').then((m) => ({ default: m.CuadreCajaPage })),
);
const VentasPage = lazy(() =>
  import('./modules/gestion/VentasPage').then((m) => ({ default: m.VentasPage })),
);
const ProductosPage = lazy(() =>
  import('./modules/gestion/ProductosPage').then((m) => ({ default: m.ProductosPage })),
);
const MovimientosPage = lazy(() =>
  import('./modules/gestion/MovimientosPage').then((m) => ({ default: m.MovimientosPage })),
);
const ComprasProveedoresPage = lazy(() =>
  import('./modules/gestion/ComprasProveedoresPage').then((m) => ({
    default: m.ComprasProveedoresPage,
  })),
);
const ClientesPage = lazy(() =>
  import('./modules/gestion/ClientesPage').then((m) => ({ default: m.ClientesPage })),
);
const CreditosAbonosPage = lazy(() =>
  import('./modules/gestion/CreditosAbonosPage').then((m) => ({ default: m.CreditosAbonosPage })),
);
const ReportesPage = lazy(() =>
  import('./modules/gestion/ReportesPage').then((m) => ({ default: m.ReportesPage })),
);
const TasaBcvImpuestosPage = lazy(() =>
  import('./modules/gestion/TasaBcvImpuestosPage').then((m) => ({
    default: m.TasaBcvImpuestosPage,
  })),
);
const ConfiguracionPage = lazy(() =>
  import('./modules/gestion/ConfiguracionPage').then((m) => ({ default: m.ConfiguracionPage })),
);
const DiagnosticoPage = lazy(() =>
  import('./modules/gestion/DiagnosticoPage').then((m) => ({ default: m.DiagnosticoPage })),
);

function RouteLoader() {
  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
      <div className="w-full max-w-md">
        <StateView status="loading" rows={3} />
      </div>
    </div>
  );
}

function Redirect({ to }: { to: string }) {
  const { navigate } = useRouter();
  useEffect(() => {
    navigate(to, { replace: true });
  }, [navigate, to]);
  return null;
}

function renderGestionRoute(pathname: string) {
  switch (pathname) {
    case '/gestion':
    case '/gestion/resumen':
      return <ResumenEnVivoPage />;
    case '/gestion/cuadre':
      return <CuadreCajaPage />;
    case '/gestion/ventas':
      return <VentasPage />;
    case '/gestion/productos':
      return <ProductosPage />;
    case '/gestion/movimientos':
      return <MovimientosPage />;
    case '/gestion/compras':
      return <ComprasProveedoresPage />;
    case '/gestion/clientes':
      return <ClientesPage />;
    case '/gestion/creditos':
      return <CreditosAbonosPage />;
    case '/gestion/reportes':
      return <ReportesPage />;
    case '/gestion/tasa-bcv':
      return <TasaBcvImpuestosPage />;
    case '/gestion/configuracion':
      return <ConfiguracionPage />;
    default:
      return <ResumenEnVivoPage />;
  }
}

function AppRoutes() {
  const { user, initializing } = useAuth();
  const { pathname } = useRouter();

  if (initializing) {
    return <RouteLoader />;
  }

  // Ruta del Asistente de primera vez
  if (pathname === '/configurar') {
    return <SetupWizardPage />;
  }

  // Ruta Login
  if (pathname === '/login') {
    if (user) {
      if (user.rol_codigo === 'admin') return <Redirect to="/elegir-modo" />;
      if (user.rol_codigo === 'soporte') return <Redirect to="/diagnostico" />;
      return <Redirect to="/caja" />;
    }
    return <LoginPage />;
  }

  // Raiz '/'
  if (pathname === '/') {
    if (!user) return <Redirect to="/login" />;
    if (user.rol_codigo === 'admin') return <Redirect to="/elegir-modo" />;
    if (user.rol_codigo === 'soporte') return <Redirect to="/diagnostico" />;
    return <Redirect to="/caja" />;
  }

  // Rutas autenticadas
  if (!user) {
    return <Redirect to="/login" />;
  }

  // Rol soporte aislado exclusivamente a /diagnostico
  if (user.rol_codigo === 'soporte') {
    if (pathname === '/diagnostico') {
      return <DiagnosticoPage />;
    }
    return <Redirect to="/diagnostico" />;
  }

  if (pathname === '/diagnostico') {
    return <Redirect to={user.rol_codigo === 'admin' ? '/elegir-modo' : '/caja'} />;
  }

  // Selector de modo: exclusivo para admin
  if (pathname === '/elegir-modo') {
    if (user.rol_codigo !== 'admin') return <Redirect to="/caja" />;
    return <ModeSelectorPage />;
  }

  // Caja POS: cajero y admin
  if (pathname === '/caja' || pathname.startsWith('/caja/')) {
    return <PosPage />;
  }

  // Gestion (Backoffice ERP): exclusivo para admin
  if (pathname === '/gestion' || pathname.startsWith('/gestion/')) {
    if (user.rol_codigo !== 'admin') return <Redirect to="/caja" />;
    return renderGestionRoute(pathname);
  }

  return <Redirect to={user.rol_codigo === 'admin' ? '/elegir-modo' : '/caja'} />;
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <RouterProvider>
          <HelpProvider>
            <Suspense fallback={<RouteLoader />}>
              <AppRoutes />
            </Suspense>
            <HelpDrawer />
          </HelpProvider>
        </RouterProvider>
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
