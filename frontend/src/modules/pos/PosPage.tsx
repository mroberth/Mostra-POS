import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent,
} from 'react';
import {
  Button,
  ClockIcon,
  LogOutIcon,
  MinusIcon,
  PackageIcon,
  PlusIcon,
  PrinterIcon,
  SearchIcon,
  StarIcon,
  StateView,
  StatusBadge,
  StoreMark,
  TrashIcon,
  UserIcon,
  ZoomInIcon,
  useToast,
} from '../../design-system';
import { cashApi, type CashSession } from '../../shared/api/cashApi';
import {
  catalogApi,
  type CategoryItem,
  type ProductItem,
} from '../../shared/api/catalogApi';
import { ApiClientError, resolveMediaUrl } from '../../shared/api/client';
import type { CustomerItem } from '../../shared/api/customersApi';
import {
  salesApi,
  type CartLine,
  type HeldTicketItem,
  type PaymentEntry,
  type PriceMode,
  type SaleDetail,
} from '../../shared/api/salesApi';
import { settingsApi } from '../../shared/api/settingsApi';
import {
  STATION_CHANGED_EVENT,
  STATION_STORAGE_KEY,
  getStationConfig,
} from '../../shared/config/stationConfig';
import { useLiveSync } from '../../shared/hooks/useLiveSync';
import { HelpTriggerButton } from '../../shared/help';
import { Link, useRouter } from '../../shared/router/Router';
import { decodeScaleEan13 } from '../../shared/scanning/ean13Scale';
import { useBarcodeScanner } from '../../shared/scanning/useBarcodeScanner';
import {
  decAdd,
  decCompare,
  decDiv,
  decIsPositive,
  decMul,
} from '../../shared/utils/decimal';
import { formatQtyDisplay } from '../../shared/utils/localeVe';
import { formatRateBCVCompact, formatUSD, formatVES } from '../../shared/utils/money';
import { useAuth } from '../auth/AuthContext';
import type { CashRoundingStep } from './changeSuggester';
import { CustomerModal } from './CustomerModal';
import { HeldTicketsModal } from './HeldTicketsModal';
import { OpenCashSessionModal } from './OpenCashSessionModal';
import { PaymentModal } from './PaymentModal';
import { calculateCart, resolveCatalogDisplayPrice } from './posMath';
import { ProductPhotoModal } from './ProductPhotoModal';
import { SaleSuccessModal } from './SaleSuccessModal';

const LONG_PRESS_MS = 450;

function formatShortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]} ${parts[1][0]}.`;
  }
  return fullName.trim() || 'Cajero';
}

function getStockVisual(product: ProductItem): {
  label: string;
  variant: 'success' | 'warning' | 'danger' | 'neutral';
  isOut: boolean;
} {
  if (!product.controla_inventario) {
    return { label: 'Disponible', variant: 'neutral', isOut: false };
  }
  const stock = product.stock_actual || '0.000';
  const minAlert = product.alerta_inventario_minimo || '0.000';
  if (decCompare(stock, '0.000', 3) <= 0) {
    return { label: 'Sin existencia', variant: 'danger', isOut: true };
  }
  if (decIsPositive(minAlert, 3) && decCompare(stock, minAlert, 3) <= 0) {
    return { label: `Por agotarse · ${formatQtyDisplay(stock)}`, variant: 'warning', isOut: false };
  }
  return { label: `Existencia ${formatQtyDisplay(stock)}`, variant: 'success', isOut: false };
}

/**
 * Pantalla Principal de Caja — POS Opción A (04-pos-caja-principal.png).
 * Diseñada para 1366×768 y 1024×768 sin scroll vertical en totales ni CTA Cobrar · F8.
 * En < 1024px cambia a pestañas Catálogo / Ticket.
 */
export function PosPage() {
  const { user, branding, logout } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  // Estación / terminal configurada para este equipo (multi-caja)
  const [station, setStation] = useState(() => getStationConfig());
  const terminalCode = station.terminalCode;

  useEffect(() => {
    const syncStation = () => setStation(getStationConfig());
    const onStorage = (event: StorageEvent) => {
      if (event.key === STATION_STORAGE_KEY) syncStation();
    };
    window.addEventListener(STATION_CHANGED_EVENT, syncStation);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(STATION_CHANGED_EVENT, syncStation);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // Estado operativo de caja y configuración fiscal
  const [printerStatus, setPrinterStatus] = useState<'online' | 'offline' | 'disabled'>(
    station.printerMode === 'ninguno' ? 'disabled' : 'offline',
  );
  const [activeSession, setActiveSession] = useState<CashSession | null>(null);
  const [availableDrawerUsd, setAvailableDrawerUsd] = useState<string | null>(null);
  const [igtfEnabled, setIgtfEnabled] = useState(false);
  const [igtfRatePercent, setIgtfRatePercent] = useState('3.00');
  const [roundingStepVes, setRoundingStepVes] = useState<CashRoundingStep>(0);
  const [favoriteIds, setFavoriteIds] = useState<number[]>([]);

  // Catálogo
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [productsLoading, setProductsLoading] = useState(true);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all'); // 'all' | 'favorites' | '<id>'
  const [priceMode, setPriceMode] = useState<PriceMode>('detal');

  // Ticket / carrito
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customer, setCustomer] = useState<CustomerItem | null>(null);
  const [heldTicketId, setHeldTicketId] = useState<number | null>(null);
  const [heldTickets, setHeldTickets] = useState<HeldTicketItem[]>([]);
  const [heldLoading, setHeldLoading] = useState(false);
  const [mobileTab, setMobileTab] = useState<'catalog' | 'ticket'>('catalog');

  // Modales
  const [photoProduct, setPhotoProduct] = useState<ProductItem | null>(null);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [heldModalOpen, setHeldModalOpen] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [openSessionModalOpen, setOpenSessionModalOpen] = useState(false);
  const [emittedSale, setEmittedSale] = useState<SaleDetail | null>(null);

  // Estado de cobro
  const [submittingSale, setSubmittingSale] = useState(false);
  const [saleError, setSaleError] = useState<string | null>(null);

  // Refs de UX y long-press táctil
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);

  const loadSettingsSnapshot = useCallback(async () => {
    try {
      const res = await settingsApi.getAll();
      const vals = res.data.valores;
      setIgtfEnabled(vals['fiscal.igtf_habilitado'] === true);
      if (typeof vals['fiscal.tasa_igtf'] === 'string' || typeof vals['fiscal.tasa_igtf'] === 'number') {
        setIgtfRatePercent(String(vals['fiscal.tasa_igtf']));
      }
      const roundVal = Number(vals['caja.redondeo_efectivo_ves'] ?? 0);
      if (roundVal === 0 || roundVal === 1 || roundVal === 5 || roundVal === 10) {
        setRoundingStepVes(roundVal);
      }
    } catch {
      // Mantener valores actuales si falla temporalmente
    }
  }, []);

  // Sincronización LAN cada 15 s (detecta cambios de tasa BCV e impuestos sin interrumpir cobros)
  const liveSync = useLiveSync({
    mode: 'caja',
    onBcvRateChange: (nextRate) => {
      if (nextRate) {
        notify({
          variant: 'info',
          title: `Tasa BCV actualizada a ${formatRateBCVCompact(nextRate.tasa_ves)}`,
          description: 'Las nuevas ventas usarán esta tasa automáticamente.',
        });
      }
    },
    onTaxesChange: () => {
      void loadSettingsSnapshot();
      notify({
        variant: 'info',
        title: 'Impuestos actualizados',
        description: 'Se sincronizaron las reglas de IVA / IGTF vigentes.',
      });
    },
  });

  const activeBcvRate = liveSync.pulse?.tasa_bcv?.tasa_ves ?? null;

  const refreshHeldTickets = useCallback(async () => {
    setHeldLoading(true);
    try {
      const res = await salesApi.listHeldTickets(terminalCode);
      setHeldTickets(res.data);
    } catch {
      // Silencioso en carga inicial
    } finally {
      setHeldLoading(false);
    }
  }, [terminalCode]);

  const refreshCashSession = useCallback(async () => {
    try {
      const res = await cashApi.getActiveSession(terminalCode);
      setActiveSession(res.data);
      if (res.data) {
        try {
          const flowRes = await cashApi.getSessionFlow(res.data.id);
          setAvailableDrawerUsd(flowRes.data.totales_usd.efectivo_esperado);
        } catch {
          setAvailableDrawerUsd(null);
        }
      } else {
        setAvailableDrawerUsd(null);
      }
    } catch {
      setActiveSession(null);
    }
  }, [terminalCode]);

  // Carga inicial de sesión, configuración, categorías, preferencias y tickets en espera
  useEffect(() => {
    if (station.printerMode === 'ninguno') {
      setPrinterStatus('disabled');
      return;
    }

    let active = true;
    const probePrinter = async () => {
      try {
        const res = await fetch(`${station.printAgentUrl}/health`, {
          signal: AbortSignal.timeout(2500),
        });
        if (active) setPrinterStatus(res.ok ? 'online' : 'offline');
      } catch {
        if (active) setPrinterStatus('offline');
      }
    };

    void probePrinter();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void probePrinter();
      }
    }, 30000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [station.printAgentUrl, station.printerMode]);

  useEffect(() => {
    void loadSettingsSnapshot();
    void refreshCashSession();
    void refreshHeldTickets();

    const controller = new AbortController();
    void catalogApi
      .listCategories(false, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setCategories(res.data);
      })
      .catch(() => {});

    void settingsApi
      .getUserPreferences(terminalCode, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setFavoriteIds(res.data.productos_favoritos ?? []);
        }
      })
      .catch(() => {});

    return () => controller.abort();
  }, [loadSettingsSnapshot, refreshCashSession, refreshHeldTickets, terminalCode]);

  // Carga de productos con debounce por búsqueda / categoría
  const fetchProducts = useCallback(
    async (query: string, categoryFilter: string, signal?: AbortSignal) => {
      setProductsLoading(true);
      setProductsError(null);
      try {
        const res = await catalogApi.listProducts({
          q: query,
          categoria_id:
            categoryFilter !== 'all' && categoryFilter !== 'favorites'
              ? categoryFilter
              : undefined,
          activo: '1',
          limite: 60,
          signal,
        });
        if (!signal?.aborted) {
          setProducts(res.data.items);
        }
      } catch (err) {
        if (signal?.aborted) return;
        setProductsError(
          err instanceof Error ? err.message : 'No se pudo cargar el catálogo de productos.',
        );
      } finally {
        if (!signal?.aborted) setProductsLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    const delay = searchQuery.trim() ? 180 : 0;
    const timer = window.setTimeout(() => {
      void fetchProducts(searchQuery, selectedCategoryId, controller.signal);
    }, delay);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, selectedCategoryId, fetchProducts]);

  // Productos filtrados (incluye Favoritos)
  const visibleProducts = useMemo(() => {
    if (selectedCategoryId === 'favorites') {
      const favSet = new Set(favoriteIds);
      return products.filter((p) => favSet.has(p.id));
    }
    return products;
  }, [products, selectedCategoryId, favoriteIds]);

  // Cálculos exactos del carrito (BigInt vía posMath.ts)
  const cartCalc = useMemo(
    () => calculateCart(cart, activeBcvRate, priceMode),
    [cart, activeBcvRate, priceMode],
  );

  const totalArticlesCount = useMemo(() => {
    let sum = '0';
    for (const line of cart) {
      sum = decAdd(sum, line.cantidad, 3);
    }
    return formatQtyDisplay(sum);
  }, [cart]);

  const estimatedIgtfUsd = useMemo(() => {
    if (!igtfEnabled || !decIsPositive(cartCalc.total_sin_igtf_usd, 2)) {
      return '0.00';
    }
    return decMul(cartCalc.total_sin_igtf_usd, decDiv(igtfRatePercent, '100', 6), 2);
  }, [igtfEnabled, igtfRatePercent, cartCalc.total_sin_igtf_usd]);

  // Map de cantidad en carrito por product_id para badge discreto
  const qtyInCartMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const line of cart) {
      map.set(line.product.id, formatQtyDisplay(line.cantidad));
    }
    return map;
  }, [cart]);

  const addProductToCart = useCallback(
    (product: ProductItem, deltaQty = '1.000') => {
      setCart((prev) => {
        const idx = prev.findIndex((item) => item.product.id === product.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = {
            ...next[idx],
            cantidad: decAdd(next[idx].cantidad, deltaQty, 3),
          };
          return next;
        }
        return [
          ...prev,
          {
            product,
            cantidad: deltaQty,
            tarifa_forzada: 'auto',
            descuento_usd: '0.00',
          },
        ];
      });

      // Alerta no bloqueante si se vende sin existencia
      if (product.controla_inventario && decCompare(product.stock_actual || '0', '0', 3) <= 0) {
        notify({
          variant: 'warning',
          title: `${product.nombre} sin existencia`,
          description: 'Agregado al ticket. La venta quedará auditada.',
          durationMs: 3000,
        });
      }
    },
    [notify],
  );

  const updateLineQty = useCallback((productId: number, delta: string) => {
    setCart((prev) => {
      const idx = prev.findIndex((item) => item.product.id === productId);
      if (idx < 0) return prev;
      const nextQty = decAdd(prev[idx].cantidad, delta, 3);
      if (!decIsPositive(nextQty, 3)) {
        return prev.filter((item) => item.product.id !== productId);
      }
      const copy = [...prev];
      copy[idx] = { ...copy[idx], cantidad: nextQty };
      return copy;
    });
  }, []);

  const removeLine = useCallback((productId: number) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  }, []);

  const handleToggleFavorite = useCallback(
    async (productId: number) => {
      const exists = favoriteIds.includes(productId);
      const nextFavs = exists
        ? favoriteIds.filter((id) => id !== productId)
        : [...favoriteIds, productId];
      setFavoriteIds(nextFavs);
      try {
        await settingsApi.updateUserPreferences({
          terminal_codigo: terminalCode,
          productos_favoritos: nextFavs,
        });
      } catch {
        // Mantener en sesión local si falla red momentáneamente
      }
    },
    [favoriteIds, terminalCode],
  );

  // Escaneo unificado (HID + WebSocket print-agent + balanzas EAN-13)
  const handleBarcodeLookup = useCallback(
    async (rawCode: string) => {
      const code = rawCode.trim();
      if (!code) return;

      // Decodificar EAN-13 de balanza (peso/precio variable)
      const scaleData = decodeScaleEan13(code);
      if (scaleData) {
        try {
          const res = await catalogApi.findByCode(scaleData.plu, { silentErrorReport: true });
          const product = res.data;
          const qty =
            scaleData.mode === 'peso' && scaleData.weightKg ? scaleData.weightKg : '1.000';
          addProductToCart(product, qty);
          setSearchQuery('');
          return;
        } catch {
          // Intentar código completo por si está guardado tal cual
        }
      }

      try {
        const res = await catalogApi.findByCode(code, { silentErrorReport: true });
        addProductToCart(res.data, '1.000');
        setSearchQuery('');
      } catch {
        notify({
          variant: 'warning',
          title: 'Producto no encontrado',
          description: `No existe un producto activo con el código "${code}".`,
        });
      }
    },
    [addProductToCart, notify],
  );

  const anyModalOpen =
    Boolean(photoProduct) ||
    customerModalOpen ||
    heldModalOpen ||
    paymentModalOpen ||
    openSessionModalOpen ||
    Boolean(emittedSale);

  useBarcodeScanner({
    enabled: !anyModalOpen,
    agentUrl: station.printAgentUrl,
    onScan: (code) => {
      void handleBarcodeLookup(code);
    },
  });

  const handleSearchSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = searchQuery.trim();
    if (!trimmed) return;
    if (visibleProducts.length === 1) {
      addProductToCart(visibleProducts[0]);
      setSearchQuery('');
      return;
    }
    void handleBarcodeLookup(trimmed);
  };

  // Long-press táctil (450 ms) para abrir modal de foto
  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleCardPointerDown = (product: ProductItem, event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    longPressFiredRef.current = false;
    clearLongPress();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressFiredRef.current = true;
      setPhotoProduct(product);
    }, LONG_PRESS_MS);
  };

  const handleOpenChargeModal = useCallback(() => {
    if (cart.length === 0) {
      notify({
        variant: 'info',
        title: 'Ticket vacío',
        description: 'Agrega al menos un producto antes de cobrar.',
      });
      return;
    }
    if (!activeSession) {
      setOpenSessionModalOpen(true);
      return;
    }
    if (!activeBcvRate) {
      notify({
        variant: 'error',
        title: 'Tasa BCV requerida',
        description: 'No hay tasa BCV registrada para calcular el total en bolívares.',
      });
      return;
    }
    setSaleError(null);
    setPaymentModalOpen(true);
  }, [cart.length, activeSession, activeBcvRate, notify]);

  const handleConfirmSale = async (payments: PaymentEntry[], changes: PaymentEntry[]) => {
    if (!activeBcvRate || submittingSale) return;
    setSubmittingSale(true);
    setSaleError(null);

    try {
      const res = await salesApi.createSale({
        terminal_codigo: terminalCode,
        cliente_id: customer?.id ?? null,
        modo_tarifa: priceMode,
        expected_exchange_rate: activeBcvRate,
        ticket_en_espera_id: heldTicketId,
        items: cart.map((line) => ({
          producto_id: line.product.id,
          cantidad: line.cantidad,
          tarifa_forzada: line.tarifa_forzada,
          descuento_usd: line.descuento_usd,
        })),
        pagos: payments.map((p) => ({
          metodo_pago: p.metodo_pago,
          moneda: p.moneda,
          monto: p.monto,
          referencia: p.referencia.trim() || null,
          banco_codigo: p.banco_codigo || null,
          dato_pagador: p.dato_pagador || null,
        })),
        vueltos: changes.map((c) => ({
          metodo_pago: c.metodo_pago,
          moneda: c.moneda,
          monto: c.monto,
          referencia: c.referencia.trim() || null,
        })),
      });

      setPaymentModalOpen(false);
      setEmittedSale(res.data);
      setCart([]);
      setCustomer(null);
      setHeldTicketId(null);

      notify({
        variant: 'success',
        title: `Venta #${res.data.numero_venta} guardada en caja`,
        description: 'Ticket emitido y listo para imprimir.',
      });

      void refreshHeldTickets();
      void refreshCashSession();
      void fetchProducts(searchQuery, selectedCategoryId);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'EXCHANGE_RATE_CHANGED') {
        void liveSync.refreshNow();
      }
      setSaleError(
        err instanceof ApiClientError
          ? err.message
          : 'No se pudo emitir la venta. Verifica la conexión LAN.',
      );
    } finally {
      setSubmittingSale(false);
    }
  };

  const handleHoldCurrentTicket = async (label: string) => {
    try {
      await salesApi.createHeldTicket({
        terminal_codigo: terminalCode,
        etiqueta: label || null,
        datos_carrito: {
          items: cart,
          modo_tarifa: priceMode,
          cliente: customer,
        },
      });
      setCart([]);
      setCustomer(null);
      setHeldTicketId(null);
      setHeldModalOpen(false);
      await refreshHeldTickets();
      notify({
        variant: 'success',
        title: 'Ticket puesto en espera',
        description: 'Puedes retomarlo en cualquier momento con F6.',
      });
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo guardar en espera',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    }
  };

  const handleRestoreHeldTicket = async (ticket: HeldTicketItem) => {
    setCart(ticket.datos_carrito?.items ?? []);
    setCustomer(ticket.datos_carrito?.cliente ?? null);
    if (ticket.datos_carrito?.modo_tarifa) {
      setPriceMode(ticket.datos_carrito.modo_tarifa);
    }
    setHeldTicketId(ticket.id);
    setHeldModalOpen(false);
    setMobileTab('ticket');
    notify({
      variant: 'info',
      title: 'Ticket retomado',
      description: 'Listo para seguir agregando productos o cobrar (F8).',
    });
  };

  const handleDeleteHeldTicket = async (ticketId: number) => {
    try {
      await salesApi.deleteHeldTicket(ticketId);
      if (heldTicketId === ticketId) setHeldTicketId(null);
      await refreshHeldTickets();
      notify({ variant: 'success', title: 'Ticket eliminado de espera' });
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo eliminar el ticket',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    }
  };

  const handleNewSaleAfterEmit = useCallback(() => {
    setEmittedSale(null);
    setMobileTab('catalog');
    window.setTimeout(() => searchInputRef.current?.focus(), 60);
  }, []);

  // Atajos definitivos de Caja (F2, F4, F6, F8, F10, Esc)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (anyModalOpen) return;

      switch (event.key) {
        case 'F2':
          event.preventDefault();
          setMobileTab('catalog');
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
          break;
        case 'F4':
          event.preventDefault();
          setCustomerModalOpen(true);
          break;
        case 'F6':
          event.preventDefault();
          void refreshHeldTickets();
          setHeldModalOpen(true);
          break;
        case 'F8':
          event.preventDefault();
          handleOpenChargeModal();
          break;
        case 'F10':
          event.preventDefault();
          setPriceMode((prev) => (prev === 'mayor' ? 'detal' : 'mayor'));
          break;
        case 'Escape':
          if (searchQuery) {
            event.preventDefault();
            setSearchQuery('');
          }
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [anyModalOpen, searchQuery, refreshHeldTickets, handleOpenChargeModal]);

  const logoUrl = resolveMediaUrl(branding.ruta_logo);
  const isAdmin = user?.rol_codigo === 'admin';
  const bcvRateDisplay = activeBcvRate
    ? `BCV ${formatRateBCVCompact(activeBcvRate)} / USD`
    : 'BCV sin registrar';

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden bg-canvas flex flex-col">
      {/* Topbar compacta */}
      <header className="h-14 shrink-0 border-b border-border-subtle bg-surface px-3 sm:px-4 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <StoreMark name={branding.nombre} logoUrl={logoUrl} size="sm" tone="navy" />
          <span className="text-[14px] sm:text-[15px] font-bold text-ink-primary truncate max-w-[160px] sm:max-w-[220px]">
            {branding.nombre}
          </span>

          {liveSync.status === 'offline' ? (
            <StatusBadge variant="danger" dot>
              Sin conexión
            </StatusBadge>
          ) : activeSession ? (
            <StatusBadge variant="success" dot>
              {activeSession.terminal_nombre} · En línea
            </StatusBadge>
          ) : (
            <button
              type="button"
              onClick={() => setOpenSessionModalOpen(true)}
              className="cursor-pointer"
            >
              <StatusBadge variant="warning" dot>
                {terminalCode} cerrada · Abrir
              </StatusBadge>
            </button>
          )}

          <span className="hidden md:inline text-[12px] text-ink-muted truncate">
            Cajero: <strong className="font-medium text-ink-secondary">{formatShortName(user?.nombre_completo ?? 'Usuario')}</strong>
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            title={
              printerStatus === 'online'
                ? `Impresora en línea (${station.printAgentUrl})`
                : printerStatus === 'disabled'
                  ? 'Sin impresora física (respaldo PDF)'
                  : `Sin respuesta del agente de impresión (${station.printAgentUrl})`
            }
            className={[
              'hidden md:inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border px-2 py-1 text-[11px] font-semibold',
              printerStatus === 'online'
                ? 'border-status-success-border bg-status-success-bg text-status-success'
                : printerStatus === 'disabled'
                  ? 'border-border-subtle bg-canvas text-ink-muted'
                  : 'border-status-warning-border bg-status-warning-bg text-status-warning',
            ].join(' ')}
          >
            <PrinterIcon size={14} />
            <span>
              {printerStatus === 'online'
                ? 'Impresora'
                : printerStatus === 'disabled'
                  ? 'PDF'
                  : 'Impr. offline'}
            </span>
          </span>

          <span
            data-tour="pos-bcv"
            className={[
              'hidden sm:inline-flex items-center rounded-[var(--radius-md)] border px-2.5 py-1 text-[12px] font-mono font-semibold tabular-nums',
              liveSync.pulse?.tasa_bcv?.esta_vencida
                ? 'border-status-warning-border bg-status-warning-bg text-status-warning'
                : 'border-border-subtle bg-canvas text-ink-primary',
            ].join(' ')}
          >
            {bcvRateDisplay}
          </span>

          <button
            data-tour="pos-held"
            type="button"
            onClick={() => {
              void refreshHeldTickets();
              setHeldModalOpen(true);
            }}
            className="h-9 px-3 rounded-[var(--radius-md)] border border-border-subtle bg-surface text-[12px] font-semibold text-ink-primary hover:bg-subtle inline-flex items-center gap-1.5 cursor-pointer tabular-nums"
          >
            <ClockIcon size={14} className="text-ink-muted" />
            <span>En espera ({heldTickets.length})</span>
            <kbd className="hidden md:inline font-mono text-[11px] text-ink-muted">· F6</kbd>
          </button>

          {isAdmin && (
            <Link to="/elegir-modo" className="hidden sm:block">
              <Button variant="ghost" size="sm">
                Modo
              </Button>
            </Link>
          )}

          <HelpTriggerButton compact />

          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/login', { replace: true });
            }}
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
            className="h-9 w-9 rounded-[var(--radius-md)] border border-transparent inline-flex items-center justify-center text-ink-muted hover:bg-subtle hover:text-status-danger transition-colors cursor-pointer"
          >
            <LogOutIcon size={16} />
          </button>
        </div>
      </header>

      {/* Tabs móviles (< 1024px) */}
      <div className="lg:hidden grid grid-cols-2 border-b border-border-subtle bg-surface shrink-0">
        <button
          type="button"
          onClick={() => setMobileTab('catalog')}
          className={[
            'h-11 text-[13px] font-semibold border-b-2 transition-colors cursor-pointer',
            mobileTab === 'catalog'
              ? 'border-brand-interactive text-brand-interactive'
              : 'border-transparent text-ink-secondary',
          ].join(' ')}
        >
          Catálogo
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('ticket')}
          className={[
            'h-11 text-[13px] font-semibold border-b-2 transition-colors cursor-pointer tabular-nums',
            mobileTab === 'ticket'
              ? 'border-brand-interactive text-brand-interactive'
              : 'border-transparent text-ink-secondary',
          ].join(' ')}
        >
          Ticket ({totalArticlesCount}) · {formatUSD(cartCalc.total_sin_igtf_usd)}
        </button>
      </div>

      {/* Layout principal de 2 columnas fijas */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1fr_368px] xl:grid-cols-[1fr_412px]">
        {/* Columna Izquierda: Búsqueda + Categorías + Grilla 3x3 */}
        <section
          className={[
            'flex-col min-h-0 bg-canvas p-3 lg:p-3.5 gap-2.5',
            mobileTab === 'catalog' ? 'flex' : 'hidden lg:flex',
          ].join(' ')}
        >
          {/* Fila Buscador F2 + Toggle Detal / Mayor F10 */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <form data-tour="pos-search" onSubmit={handleSearchSubmit} className="flex-1 min-w-0">
              <div className="h-[44px] rounded-[var(--radius-md)] border border-border-strong bg-surface px-3 flex items-center gap-2 focus-within:border-border-focus focus-within:shadow-[var(--focus-ring)] transition-shadow">
                <SearchIcon size={18} className="text-ink-muted shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder="Buscar por nombre o escanear código de barras…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-transparent text-[14px] text-ink-primary placeholder:text-ink-muted focus:outline-none"
                />
                <kbd className="hidden sm:inline-flex items-center justify-center rounded-[var(--radius-xs)] border border-border-subtle bg-subtle px-1.5 py-0.5 text-[11px] font-mono font-semibold text-ink-muted shrink-0">
                  F2
                </kbd>
              </div>
            </form>

            {/* Toggle Detal / Mayor · F10 */}
            <div
              data-tour="pos-price-mode"
              role="group"
              aria-label="Modo de precio"
              className="h-[44px] rounded-[var(--radius-md)] border border-border-subtle bg-surface p-1 flex items-center gap-1 shrink-0"
            >
              <button
                type="button"
                onClick={() => setPriceMode('detal')}
                className={[
                  'h-full px-3 rounded-[var(--radius-sm)] text-[13px] font-semibold transition-colors cursor-pointer',
                  priceMode !== 'mayor'
                    ? 'bg-brand-primary text-brand-primary-fg'
                    : 'text-ink-secondary hover:bg-subtle hover:text-ink-primary',
                ].join(' ')}
              >
                Detal
              </button>
              <button
                type="button"
                onClick={() => setPriceMode('mayor')}
                className={[
                  'h-full px-3 rounded-[var(--radius-sm)] text-[13px] font-semibold transition-colors cursor-pointer',
                  priceMode === 'mayor'
                    ? 'bg-brand-primary text-brand-primary-fg'
                    : 'text-ink-secondary hover:bg-subtle hover:text-ink-primary',
                ].join(' ')}
              >
                Mayor · F10
              </button>
            </div>
          </div>

          {/* Pills de Categorías + Favoritos */}
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setSelectedCategoryId('all')}
              className={[
                'h-8 px-3.5 rounded-full text-[12px] font-semibold whitespace-nowrap border transition-colors cursor-pointer shrink-0',
                selectedCategoryId === 'all'
                  ? 'bg-brand-primary text-brand-primary-fg border-transparent'
                  : 'bg-surface text-ink-secondary border-border-subtle hover:border-border-strong hover:text-ink-primary',
              ].join(' ')}
            >
              Todos
            </button>

            {categories.map((cat) => {
              const active = selectedCategoryId === String(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategoryId(String(cat.id))}
                  className={[
                    'h-8 px-3.5 rounded-full text-[12px] font-semibold whitespace-nowrap border transition-colors cursor-pointer shrink-0',
                    active
                      ? 'bg-brand-primary text-brand-primary-fg border-transparent'
                      : 'bg-surface text-ink-secondary border-border-subtle hover:border-border-strong hover:text-ink-primary',
                  ].join(' ')}
                >
                  {cat.nombre}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setSelectedCategoryId('favorites')}
              className={[
                'h-8 px-3.5 rounded-full text-[12px] font-semibold whitespace-nowrap border transition-colors cursor-pointer shrink-0 inline-flex items-center gap-1',
                selectedCategoryId === 'favorites'
                  ? 'bg-brand-interactive text-brand-primary-fg border-transparent'
                  : 'bg-surface text-brand-interactive border-brand-interactive hover:bg-selected',
              ].join(' ')}
            >
              <StarIcon size={14} />
              <span>Favoritos</span>
            </button>
          </div>

          {/* Grilla 3x3 scrollable */}
          <div data-tour="pos-grid" className="flex-1 min-h-0 overflow-y-auto pr-0.5">
            {productsLoading ? (
              <StateView status="loading" rows={4} />
            ) : productsError ? (
              <StateView
                status="error"
                description={productsError}
                onRetry={() => void fetchProducts(searchQuery, selectedCategoryId)}
              />
            ) : visibleProducts.length === 0 ? (
              <StateView
                status="empty"
                title={
                  selectedCategoryId === 'favorites'
                    ? 'Aún no tienes favoritos'
                    : 'No encontramos productos'
                }
                description={
                  selectedCategoryId === 'favorites'
                    ? 'Abre la foto de cualquier producto (clic derecho o mantener) y márcalo con la estrella.'
                    : 'Intenta con otro nombre, código o selecciona otra categoría.'
                }
              />
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {visibleProducts.map((product) => {
                  const stockInfo = getStockVisual(product);
                  const displayPrice = resolveCatalogDisplayPrice(
                    product,
                    priceMode,
                    activeBcvRate,
                  );
                  const thumbUrl = resolveMediaUrl(
                    product.ruta_imagen_miniatura ?? product.ruta_imagen_grande,
                  );
                  const qtyInCart = qtyInCartMap.get(product.id);

                  return (
                    <div
                      key={product.id}
                      role="button"
                      tabIndex={0}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setPhotoProduct(product);
                      }}
                      onPointerDown={(e) => handleCardPointerDown(product, e)}
                      onPointerUp={clearLongPress}
                      onPointerLeave={clearLongPress}
                      onPointerCancel={clearLongPress}
                      onClick={() => {
                        if (longPressFiredRef.current) {
                          longPressFiredRef.current = false;
                          return;
                        }
                        addProductToCart(product);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          addProductToCart(product);
                        }
                      }}
                      className={[
                        'group rounded-[var(--radius-lg)] bg-surface border p-2.5 flex flex-col gap-2 text-left select-none cursor-pointer transition-colors',
                        stockInfo.isOut
                          ? 'border-status-danger-border hover:border-status-danger'
                          : 'border-border-subtle hover:border-brand-interactive',
                      ].join(' ')}
                    >
                      {/* Miniatura object-contain sobre #F1F5F9 */}
                      <div className="relative h-[86px] xl:h-[98px] w-full rounded-[var(--radius-md)] bg-subtle flex items-center justify-center overflow-hidden p-1.5">
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={product.nombre}
                            loading="lazy"
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <PackageIcon size={24} className="text-ink-muted" />
                        )}

                        {qtyInCart && (
                          <span className="absolute top-1.5 left-1.5 rounded-full bg-brand-primary text-brand-primary-fg px-2 py-0.5 text-[11px] font-mono font-bold tabular-nums">
                            x{qtyInCart}
                          </span>
                        )}

                        <button
                          type="button"
                          aria-label={`Ver foto de ${product.nombre}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPhotoProduct(product);
                          }}
                          className="absolute top-1.5 right-1.5 h-7 w-7 rounded-full border border-border-subtle bg-surface/95 text-ink-muted hover:text-brand-interactive hover:border-brand-interactive inline-flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <ZoomInIcon size={14} />
                        </button>
                      </div>

                      {/* Código + Estado existencia */}
                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                        <span className="text-[11px] font-mono text-ink-muted tabular-nums truncate">
                          {product.sku}
                        </span>
                        <StatusBadge variant={stockInfo.variant} className="shrink-0">
                          {stockInfo.label}
                        </StatusBadge>
                      </div>

                      {/* Nombre */}
                      <p className="text-[13px] font-bold text-ink-primary truncate leading-snug">
                        {product.nombre}
                      </p>

                      {/* Precios USD / Bs. */}
                      <div className="flex items-baseline justify-between gap-1.5 font-mono tabular-nums pt-0.5">
                        <span
                          className={[
                            'text-[16px] font-bold leading-none',
                            displayPrice.tarifa === 'mayor'
                              ? 'text-brand-interactive'
                              : 'text-ink-primary',
                          ].join(' ')}
                        >
                          {formatUSD(displayPrice.unitUsd)}
                        </span>
                        <span className="text-[12px] text-ink-muted truncate">
                          {displayPrice.unitVes ? formatVES(displayPrice.unitVes) : '—'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Pista discreta de interacción */}
          <div className="hidden lg:flex items-center justify-between gap-2 text-[11px] text-ink-muted shrink-0">
            <span className="inline-flex items-center gap-1.5">
              <ZoomInIcon size={14} />
              <span>Clic derecho o mantener: ver foto</span>
            </span>
            <span className="font-mono">
              {priceMode === 'mayor' ? 'Modo Mayor activo' : 'Modo Detal activo'}
            </span>
          </div>
        </section>

        {/* Columna Derecha: Ticket fijo sin scroll en totales ni CTA */}
        <aside
          className={[
            'flex-col min-h-0 bg-surface lg:border-l border-border-subtle',
            mobileTab === 'ticket' ? 'flex' : 'hidden lg:flex',
          ].join(' ')}
        >
          {/* Cabecera Cliente F4 */}
          <div data-tour="pos-customer" className="px-4 py-3 border-b border-border-subtle flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <UserIcon size={16} className="text-brand-interactive shrink-0" />
              <div className="min-w-0">
                <p className="text-[14px] font-bold text-ink-primary truncate">
                  {customer ? customer.nombre : 'Consumidor final'}
                </p>
                {customer && (
                  <p className="text-[11px] font-mono text-ink-muted truncate">
                    {customer.documento_completo}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setCustomerModalOpen(true)}
              className="h-8 px-2.5 rounded-[var(--radius-sm)] border border-border-subtle bg-canvas text-[12px] font-semibold text-ink-secondary hover:border-border-strong hover:text-ink-primary cursor-pointer shrink-0 font-mono"
            >
              Cliente · F4
            </button>
          </div>

          {/* Líneas del ticket (única parte con scroll interno) */}
          <div className="flex-1 min-h-0 overflow-y-auto px-4 divide-y divide-border-subtle">
            {cartCalc.lines.length === 0 ? (
              <div className="h-full min-h-[180px] flex flex-col items-center justify-center text-center gap-2 py-8 px-4">
                <span className="h-11 w-11 rounded-full bg-subtle text-ink-muted flex items-center justify-center">
                  <PackageIcon size={20} />
                </span>
                <p className="text-[13px] font-semibold text-ink-primary">
                  Ticket listo para nueva venta
                </p>
                <p className="text-[12px] text-ink-muted max-w-[240px]">
                  Escanea un código de barras o toca un producto para agregarlo.
                </p>
              </div>
            ) : (
              cartCalc.lines.map((line) => (
                <div
                  key={line.product.id}
                  className="py-2.5 flex items-center justify-between gap-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="text-[13px] font-semibold text-ink-primary truncate">
                        {line.product.nombre}
                      </p>
                      {line.tarifa_aplicada === 'mayor' && (
                        <StatusBadge variant="mint">Mayor</StatusBadge>
                      )}
                    </div>
                    <p className="text-[11px] font-mono text-ink-muted tabular-nums">
                      {formatUSD(line.precio_unitario_usd)} c/u
                      {line.sin_stock && (
                        <span className="ml-1.5 text-status-danger font-sans font-semibold">
                          Sin existencia
                        </span>
                      )}
                    </p>
                  </div>

                  {/* Stepper - [qty] + */}
                  <div className="h-8 rounded-[var(--radius-sm)] border border-border-subtle bg-canvas flex items-center shrink-0">
                    <button
                      type="button"
                      aria-label={`Restar ${line.product.nombre}`}
                      onClick={() => updateLineQty(line.product.id, '-1.000')}
                      className="h-full w-7 inline-flex items-center justify-center text-ink-secondary hover:bg-subtle hover:text-ink-primary cursor-pointer"
                    >
                      <MinusIcon size={14} />
                    </button>
                    <span className="px-2 text-[12px] font-mono font-bold text-ink-primary tabular-nums min-w-[28px] text-center">
                      {formatQtyDisplay(line.cantidad)}
                    </span>
                    <button
                      type="button"
                      aria-label={`Sumar ${line.product.nombre}`}
                      onClick={() => updateLineQty(line.product.id, '1.000')}
                      className="h-full w-7 inline-flex items-center justify-center text-ink-secondary hover:bg-subtle hover:text-ink-primary cursor-pointer"
                    >
                      <PlusIcon size={14} />
                    </button>
                  </div>

                  {/* Total línea */}
                  <div className="text-right font-mono tabular-nums min-w-[66px] shrink-0">
                    <p className="text-[13px] font-bold text-ink-primary leading-tight">
                      {formatUSD(line.total_usd)}
                    </p>
                    <p className="text-[11px] text-ink-muted leading-tight">
                      {formatVES(line.total_ves)}
                    </p>
                  </div>

                  <button
                    type="button"
                    aria-label={`Quitar ${line.product.nombre}`}
                    onClick={() => removeLine(line.product.id)}
                    className="h-7 w-7 rounded-[var(--radius-xs)] inline-flex items-center justify-center text-ink-muted hover:bg-status-danger-bg hover:text-status-danger transition-colors cursor-pointer shrink-0"
                  >
                    <TrashIcon size={14} />
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Bloque fijo de totales y CTA Cobrar · F8 */}
          <div data-tour="pos-totals" className="shrink-0 border-t border-border-subtle bg-surface px-4 py-3 space-y-2.5">
            <div className="space-y-1 text-[12px] tabular-nums">
              <div className="flex justify-between text-ink-secondary">
                <span>Subtotal ({totalArticlesCount} artículos)</span>
                <span className="font-mono font-medium text-ink-primary">
                  {formatUSD(cartCalc.subtotal_usd)}
                </span>
              </div>
              {decIsPositive(cartCalc.descuento_usd, 2) && (
                <div className="flex justify-between text-ink-secondary">
                  <span>Descuento</span>
                  <span className="font-mono font-medium text-status-success">
                    -{formatUSD(cartCalc.descuento_usd)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-ink-secondary">
                <span>IVA</span>
                <span className="font-mono font-medium text-ink-primary">
                  {formatUSD(cartCalc.iva_usd)}
                </span>
              </div>
              {igtfEnabled && (
                <div className="flex justify-between text-ink-muted">
                  <span>IGTF ({igtfRatePercent}% solo en divisas)</span>
                  <span className="font-mono">+{formatUSD(estimatedIgtfUsd)} si aplica</span>
                </div>
              )}
            </div>

            {/* Caja destacada Total a pagar */}
            <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-canvas px-4 py-2.5 flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-ink-primary">Total a pagar</span>
              <div className="text-right font-mono tabular-nums">
                <p className="text-[26px] font-bold text-ink-primary leading-none">
                  {formatUSD(cartCalc.total_sin_igtf_usd)}
                </p>
                <p className="text-[11px] text-ink-muted mt-1">
                  {formatVES(cartCalc.total_sin_igtf_ves)} BCV
                </p>
              </div>
            </div>

            {/* Botones Espera · F6 + Cobrar · F8 */}
            <div className="flex items-center gap-2.5">
              <Button
                variant="secondary"
                size="pos"
                onClick={() => {
                  void refreshHeldTickets();
                  setHeldModalOpen(true);
                }}
              >
                Espera · F6
              </Button>
              <Button
                data-tour="pos-charge"
                variant="primary"
                size="pos"
                onClick={handleOpenChargeModal}
                className="flex-1"
              >
                Cobrar · F8
              </Button>
            </div>
          </div>
        </aside>
      </div>

      {/* Barra inferior de atajos definitivos (solo escritorio) */}
      <footer className="hidden lg:flex h-8 shrink-0 border-t border-border-subtle bg-surface px-4 items-center justify-between text-[11px] font-mono text-ink-muted">
        <div className="flex items-center gap-4">
          <span>
            <strong className="text-ink-secondary">F2</strong> Buscar
          </span>
          <span>
            <strong className="text-ink-secondary">F4</strong> Cliente
          </span>
          <span>
            <strong className="text-ink-secondary">F6</strong> Espera
          </span>
          <span>
            <strong className="text-ink-secondary">F8</strong> Cobrar
          </span>
          <span>
            <strong className="text-ink-secondary">F10</strong> Mayor
          </span>
          <span>
            <strong className="text-ink-secondary">Esc</strong> Limpiar
          </span>
          <span>
            <strong className="text-ink-secondary">F1</strong> Ayuda
          </span>
        </div>
        <span>Mostra POS · Red LAN local</span>
      </footer>

      {/* Modales del flujo de venta */}
      <ProductPhotoModal
        product={photoProduct}
        bcvRate={activeBcvRate}
        isFavorite={photoProduct ? favoriteIds.includes(photoProduct.id) : false}
        onToggleFavorite={(id) => void handleToggleFavorite(id)}
        onAddToCart={(product) => addProductToCart(product)}
        onClose={() => setPhotoProduct(null)}
      />

      <CustomerModal
        open={customerModalOpen}
        selectedCustomer={customer}
        onSelect={setCustomer}
        onClose={() => setCustomerModalOpen(false)}
      />

      <HeldTicketsModal
        open={heldModalOpen}
        tickets={heldTickets}
        loading={heldLoading}
        hasActiveCartItems={cart.length > 0}
        bcvRate={activeBcvRate}
        onHoldCurrent={handleHoldCurrentTicket}
        onRestoreTicket={handleRestoreHeldTicket}
        onDeleteTicket={handleDeleteHeldTicket}
        onClose={() => setHeldModalOpen(false)}
      />

      <OpenCashSessionModal
        open={openSessionModalOpen}
        terminalCode={terminalCode}
        onOpened={(session) => {
          setActiveSession(session);
          setAvailableDrawerUsd(session.efectivo_inicial_usd);
          notify({
            variant: 'success',
            title: 'Turno de caja abierto',
            description: `${session.terminal_nombre} lista para facturar.`,
          });
        }}
        onClose={() => setOpenSessionModalOpen(false)}
      />

      <PaymentModal
        open={paymentModalOpen}
        itemCount={Number(totalArticlesCount) || cart.length}
        subtotalUsd={cartCalc.subtotal_usd}
        discountUsd={cartCalc.descuento_usd}
        ivaUsd={cartCalc.iva_usd}
        totalBeforeIgtfUsd={cartCalc.total_sin_igtf_usd}
        totalBeforeIgtfVes={cartCalc.total_sin_igtf_ves}
        bcvRate={activeBcvRate ?? '1.0000'}
        igtfEnabled={igtfEnabled}
        igtfRatePercent={igtfRatePercent}
        roundingStepVes={roundingStepVes}
        availableDrawerUsd={availableDrawerUsd}
        customer={customer}
        submitting={submittingSale}
        errorMessage={saleError}
        onClose={() => setPaymentModalOpen(false)}
        onConfirm={(payments, changes) => void handleConfirmSale(payments, changes)}
      />

      <SaleSuccessModal sale={emittedSale} onNewSale={handleNewSaleAfterEmit} />
    </div>
  );
}
