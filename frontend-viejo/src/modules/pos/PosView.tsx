import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ApiClientError, resolveMediaUrl } from '../../shared/api/client';
import {
  AlertTriangleIcon,
  Button,
  ClockIcon,
  ConfirmDialog,
  DialogShell,
  FormModal,
  InputField,
  MinusIcon,
  PackageIcon,
  PlusIcon,
  ReceiptIcon,
  SearchIcon,
  SelectField,
  SettingsIcon,
  StateView,
  StatusBadge,
  TrashIcon,
  UsersIcon,
  WalletIcon,
  XIcon,
  useToast,
} from '../../shared/components';
import { decAdd, decCompare, decIsPositive, decRound } from '../../shared/utils/decimal';
import {
  useBarcodeScanner,
  type BarcodeScanMeta,
  type ScannerConnectionState,
} from '../../shared/scanning/useBarcodeScanner';
import { decodeScaleEan13 } from '../../shared/scanning/ean13Scale';
import { formatRateBCV, formatUSD, formatVES } from '../../shared/utils/money';
import { cashApi } from '../cash/cashApi';
import type { CashSession, CashSessionFlow } from '../cash/types';
import { catalogApi } from '../catalog/catalogApi';
import type { ProductItem } from '../catalog/types';
import { settingsApi } from '../settings/settingsApi';
import type { UserTerminalPreferences } from '../settings/types';
import { customersApi } from './customersApi';
import type { CustomerItem, DocumentType } from './customerTypes';
import { PaymentModal } from './PaymentModal';
import { quotesApi, type PreparedQuoteCart } from './quotesApi';
import type { CashRoundingStep } from './changeSuggester';
import { HelpTip } from '../../shared/help';
import { calculateCart, resolveCatalogDisplayPrice } from './posMath';
import { ReceiptPreviewModal } from './ReceiptPreviewModal';
import { salesApi } from './salesApi';
import {
  PAYMENT_METHODS_META,
  type CartLine,
  type HeldTicketItem,
  type PaymentEntry,
  type PaymentMethod,
  type PriceMode,
  type SaleDetail,
} from './types';

export interface PosViewProps {
  terminalCode?: string;
  activeBcvRate: string | null;
  canDiscountManual: boolean;
  canOpenCash: boolean;
  canViewFlow: boolean;
  pendingQuote?: PreparedQuoteCart | null;
  onPendingQuoteConsumed?: () => void;
  onRateRefresh: (newRate: string | null) => void;
  onGoToCash: () => void;
  onScannerStatusChange?: (status: ScannerConnectionState) => void;
}

const PRICE_MODE_ORDER: PriceMode[] = ['auto', 'mayor', 'detal'];
const PRICE_MODE_LABELS: Record<PriceMode, string> = {
  auto: 'Auto',
  mayor: 'Mayor',
  detal: 'Detal',
};

const DOC_TYPE_OPTIONS = [
  { value: 'V', label: 'V - Venezolano' },
  { value: 'E', label: 'E - Extranjero' },
  { value: 'J', label: 'J - Jurídico' },
  { value: 'G', label: 'G - Gubernamental' },
  { value: 'P', label: 'P - Pasaporte' },
];

export function PosView({
  terminalCode = 'CAJA-01',
  activeBcvRate,
  canDiscountManual,
  canOpenCash,
  canViewFlow,
  pendingQuote = null,
  onPendingQuoteConsumed,
  onRateRefresh,
  onGoToCash,
  onScannerStatusChange,
}: PosViewProps) {
  const { showToast } = useToast();
  const scannerRef = useRef<HTMLInputElement | null>(null);
  const productsReqRef = useRef(0);
  const customerReqRef = useRef(0);
  const onRateRefreshRef = useRef(onRateRefresh);
  onRateRefreshRef.current = onRateRefresh;

  // Estado operativo de caja y config fiscal
  const [cashSession, setCashSession] = useState<CashSession | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [igtfEnabled, setIgtfEnabled] = useState(false);
  const [igtfRatePercent, setIgtfRatePercent] = useState('3.00');
  const [roundingStepVes, setRoundingStepVes] = useState<CashRoundingStep>(0);
  const [availableDrawerUsd, setAvailableDrawerUsd] = useState<string | null>(null);

  // Preferencias por usuario y terminal (PER-04)
  const [prefsModalOpen, setPrefsModalOpen] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<number[]>([]);
  const [showPhotos, setShowPhotos] = useState(true);
  const [catalogDensity, setCatalogDensity] = useState<'tactil' | 'compacta'>('tactil');
  const [primaryCurrency, setPrimaryCurrency] = useState<'USD' | 'VES'>('USD');
  const [paymentOrder, setPaymentOrder] = useState<PaymentMethod[]>([
    'efectivo_ves',
    'efectivo_usd',
    'pago_movil',
    'debito',
    'credito',
    'biopago',
    'zelle',
  ]);

  // Catálogo / escáner
  const [query, setQuery] = useState('');
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [productsTotal, setProductsTotal] = useState(0);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [scanningLookup, setScanningLookup] = useState(false);

  // Carrito local (0 ms de latencia)
  const [cart, setCart] = useState<CartLine[]>([]);
  const [globalMode, setGlobalMode] = useState<PriceMode>('auto');
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerItem | null>(null);
  const [activeHeldTicketId, setActiveHeldTicketId] = useState<number | null>(null);
  const [activeQuoteId, setActiveQuoteId] = useState<number | null>(null);
  const [activeQuoteNumber, setActiveQuoteNumber] = useState<string | null>(null);

  // Guardar carrito como presupuesto (OPE-05)
  const [quoteModalOpen, setQuoteModalOpen] = useState(false);
  const [quoteValidUntil, setQuoteValidUntil] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  });
  const [quoteNotes, setQuoteNotes] = useState('');
  const [savingQuote, setSavingQuote] = useState(false);

  // Confirmaciones destructivas
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [ticketToDiscard, setTicketToDiscard] = useState<HeldTicketItem | null>(null);
  const [discardingTicket, setDiscardingTicket] = useState(false);

  // Tickets en espera (F8)
  const [heldTickets, setHeldTickets] = useState<HeldTicketItem[]>([]);
  const [heldModalOpen, setHeldModalOpen] = useState(false);
  const [holdLabel, setHoldLabel] = useState('');
  const [holding, setHolding] = useState(false);

  // Ver flujo rápido (F6)
  const [flowModalOpen, setFlowModalOpen] = useState(false);
  const [liveFlow, setLiveFlow] = useState<CashSessionFlow | null>(null);
  const [loadingFlow, setLoadingFlow] = useState(false);
  const [flowError, setFlowError] = useState<string | null>(null);

  // Clientes rápido (modo Buscar vs modo Alta rápida)
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [customerTab, setCustomerTab] = useState<'search' | 'create'>('search');
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerResults, setCustomerResults] = useState<CustomerItem[]>([]);
  const [loadingCustomers, setLoadingCustomers] = useState(false);
  const [customersError, setCustomersError] = useState<string | null>(null);
  const [newDocType, setNewDocType] = useState<DocumentType>('V');
  const [newDocNumber, setNewDocNumber] = useState('');
  const [newCustomerName, setNewCustomerName] = useState('');
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [createCustomerError, setCreateCustomerError] = useState<string | null>(null);

  // Tab móvil/tablet (< 1024px): alterna entre Catálogo y Ticket sin perder estado
  const [mobilePane, setMobilePane] = useState<'catalog' | 'ticket'>('catalog');

  // Cobro (F10) y comprobante
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [submittingSale, setSubmittingSale] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [lastSale, setLastSale] = useState<SaleDetail | null>(null);

  const anyModalOpen =
    paymentModalOpen ||
    heldModalOpen ||
    quoteModalOpen ||
    customerModalOpen ||
    flowModalOpen ||
    prefsModalOpen ||
    lastSale !== null ||
    confirmClearOpen ||
    ticketToDiscard !== null;

  const focusScanner = useCallback((options?: { force?: boolean; select?: boolean }) => {
    const force = options?.force ?? false;
    const isFinePointer =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: fine)').matches;

    if (!force && !isFinePointer) {
      return;
    }

    window.setTimeout(() => {
      scannerRef.current?.focus();
      if (options?.select) {
        scannerRef.current?.select();
      }
    }, 30);
  }, []);

  const loadBootstrap = useCallback(async () => {
    setCheckingSession(true);
    setBootstrapError(null);
    try {
      const [sessionRes, settingsRes, heldRes, prefsRes] = await Promise.all([
        cashApi.getActiveSession(terminalCode),
        settingsApi.getAll(),
        salesApi.listHeldTickets(terminalCode),
        settingsApi.getUserPreferences(terminalCode).catch(() => null),
      ]);
      setCashSession(sessionRes.data);
      const vals = settingsRes.data.valores;
      setIgtfEnabled(Boolean(vals['fiscal.igtf_habilitado']));
      setIgtfRatePercent(String(vals['fiscal.tasa_igtf'] ?? '3.00'));
      const rawStep = Number(vals['caja.redondeo_efectivo_ves'] ?? '0');
      setRoundingStepVes(rawStep === 1 || rawStep === 5 || rawStep === 10 ? rawStep : 0);
      setHeldTickets(heldRes.data);
      if (prefsRes?.data) {
        const p: UserTerminalPreferences = prefsRes.data;
        setFavoriteIds(p.productos_favoritos ?? []);
        setShowPhotos(Boolean(p.mostrar_fotos));
        setCatalogDensity(p.densidad_catalogo === 'compacta' ? 'compacta' : 'tactil');
        setPrimaryCurrency(p.moneda_protagonista === 'VES' ? 'VES' : 'USD');
        if (Array.isArray(p.orden_metodos_pago) && p.orden_metodos_pago.length > 0) {
          setPaymentOrder(
            p.orden_metodos_pago.filter((m): m is PaymentMethod => m in PAYMENT_METHODS_META),
          );
        }
      } else if (vals['perfil.moneda_protagonista'] === 'VES') {
        setPrimaryCurrency('VES');
      }
    } catch (err) {
      setBootstrapError(
        err instanceof ApiClientError
          ? err.message
          : 'No se pudo verificar el estado de la caja ni la configuración fiscal (IGTF). Reintenta antes de cobrar.',
      );
    } finally {
      setCheckingSession(false);
    }
  }, [terminalCode]);

  const loadProducts = useCallback(
    async (searchText: string) => {
      const seq = ++productsReqRef.current;
      setLoadingProducts(true);
      setProductsError(null);
      try {
        const res = await catalogApi.listProducts({
          q: searchText,
          activo: '1',
          limite: 48,
        });
        if (seq !== productsReqRef.current) return;
        setProducts(res.data.items);
        setProductsTotal(res.data.total ?? res.data.items.length);
        if (res.data.tasa_bcv_vigente) {
          onRateRefreshRef.current(res.data.tasa_bcv_vigente);
        }
      } catch (err) {
        if (seq !== productsReqRef.current) return;
        setProductsError(
          err instanceof ApiClientError
            ? err.message
            : 'No fue posible consultar el catálogo local.',
        );
      } finally {
        if (seq === productsReqRef.current) {
          setLoadingProducts(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadProducts(query);
    }, 150);
    return () => window.clearTimeout(id);
  }, [query, loadProducts]);

  // Cargar presupuesto enviado desde la vista de Presupuestos (1 clic -> tasa BCV actual)
  useEffect(() => {
    if (!pendingQuote) return;
    setCart(
      pendingQuote.items.map((item) => ({
        product: item.product,
        cantidad: item.cantidad,
        tarifa_forzada: item.tarifa_forzada,
        descuento_usd: item.descuento_usd,
      })),
    );
    setGlobalMode(pendingQuote.modo_tarifa);
    setSelectedCustomer(pendingQuote.cliente);
    setActiveHeldTicketId(null);
    setActiveQuoteId(pendingQuote.presupuesto_id);
    setActiveQuoteNumber(pendingQuote.numero_presupuesto);
    setMobilePane('ticket');
    showToast(
      `Presupuesto ${pendingQuote.numero_presupuesto} cargado a la tasa BCV vigente`,
      'success',
    );
    onPendingQuoteConsumed?.();
  }, [pendingQuote, onPendingQuoteConsumed, showToast]);

  const cartSummary = useMemo(
    () => calculateCart(cart, activeBcvRate, globalMode),
    [cart, activeBcvRate, globalMode],
  );

  const addToCart = useCallback(
    (product: ProductItem, overrideQty?: string) => {
      const displayPrice = resolveCatalogDisplayPrice(product, globalMode, activeBcvRate);
      if (!decIsPositive(displayPrice.unitUsd, 2) && !(displayPrice.isFixedVes && displayPrice.unitVes && decIsPositive(displayPrice.unitVes, 2))) {
        showToast(
          `"${product.nombre}" no tiene precio ($0.00). Asígnalo en Catálogo antes de facturar.`,
          'warning',
        );
        return;
      }

      const qtyToAdd = overrideQty && decIsPositive(overrideQty, 3) ? overrideQty : '1.000';

      setCart((prev) => {
        const existingIdx = prev.findIndex((item) => item.product.id === product.id);
        if (existingIdx >= 0) {
          const next = [...prev];
          const currentQty = next[existingIdx].cantidad;
          next[existingIdx] = {
            ...next[existingIdx],
            product,
            cantidad: decAdd(currentQty, qtyToAdd, 3),
          };
          return next;
        }
        return [
          ...prev,
          {
            product,
            cantidad: qtyToAdd,
            tarifa_forzada: 'auto',
            descuento_usd: '0.00',
          },
        ];
      });
      focusScanner();
    },
    [focusScanner, globalMode, activeBcvRate, showToast],
  );

  const updateLineQty = (productId: number, rawQty: string) => {
    setCart((prev) =>
      prev.map((item) => (item.product.id === productId ? { ...item, cantidad: rawQty } : item)),
    );
  };

  const stepLineQty = (productId: number, delta: string) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.product.id !== productId) return item;
          const nextQty = decAdd(item.cantidad, delta, 3);
          return decCompare(nextQty, '0.000', 3) <= 0 ? null : { ...item, cantidad: nextQty };
        })
        .filter((x): x is CartLine => x !== null),
    );
  };

  const updateLineDiscount = (productId: number, rawDisc: string) => {
    setCart((prev) =>
      prev.map((item) =>
        item.product.id === productId ? { ...item, descuento_usd: rawDisc } : item,
      ),
    );
  };

  const removeLine = (productId: number) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const toggleGlobalMode = useCallback(() => {
    setGlobalMode((prev) => {
      const idx = PRICE_MODE_ORDER.indexOf(prev);
      const next = PRICE_MODE_ORDER[(idx + 1) % PRICE_MODE_ORDER.length];
      showToast(`Tarifa cambiada a ${PRICE_MODE_LABELS[next]}`, 'info');
      return next;
    });
  }, [showToast]);

  const fetchLiveFlow = useCallback(async () => {
    if (!cashSession) return;
    setLoadingFlow(true);
    setFlowError(null);
    try {
      const res = await cashApi.getSessionFlow(cashSession.id);
      setLiveFlow(res.data);
    } catch (err) {
      setLiveFlow(null);
      setFlowError(
        err instanceof ApiClientError
          ? err.message
          : 'No se pudo cargar el flujo en vivo. Verifica la conexión LAN e intenta de nuevo.',
      );
    } finally {
      setLoadingFlow(false);
    }
  }, [cashSession]);

  const handleOpenFlow = useCallback(() => {
    if (!canViewFlow) {
      return;
    }
    if (!cashSession) {
      showToast('Abre una sesión de caja para consultar el flujo.', 'warning');
      return;
    }
    setFlowModalOpen(true);
    void fetchLiveFlow();
  }, [cashSession, canViewFlow, showToast, fetchLiveFlow]);

  const lookupAndAddByCode = useCallback(
    async (rawCode: string, meta?: BarcodeScanMeta, options?: { allowSingleFallback?: boolean }) => {
      const trimmed = rawCode.trim();
      if (!trimmed) return;
      const lower = trimmed.toLowerCase();

      // Decodificador de balanza electrónica EAN-13 (prefijos 20-29, COM-04)
      const scaleData = decodeScaleEan13(trimmed);
      if (scaleData) {
        const pluClean = scaleData.plu.replace(/^0+/, '') || scaleData.plu;
        const scaleLocal = products.find(
          (p) =>
            p.sku === scaleData.plu ||
            p.sku === pluClean ||
            p.codigo_barras === scaleData.plu,
        );
        const resolveAndAddScale = (prod: ProductItem) => {
          const qty = scaleData.mode === 'peso' && scaleData.weightKg ? scaleData.weightKg : '1.000';
          addToCart(prod, qty);
          if (!meta) setQuery('');
          showToast(
            scaleData.mode === 'peso'
              ? `Balanza: ${prod.nombre} (${qty} kg)`
              : `Balanza: ${prod.nombre} (etiqueta precio ${scaleData.encodedPrice})`,
            'success',
          );
        };
        if (scaleLocal) {
          resolveAndAddScale(scaleLocal);
          return;
        }
        setScanningLookup(true);
        try {
          const res = await catalogApi.listProducts({ q: pluClean, activo: '1', limite: 10 });
          const found = res.data.items.find(
            (p) =>
              p.sku === scaleData.plu ||
              p.sku === pluClean ||
              p.codigo_barras === scaleData.plu,
          );
          if (found) {
            resolveAndAddScale(found);
            return;
          }
        } finally {
          setScanningLookup(false);
        }
      }

      const exactLocal = products.find(
        (p) =>
          (p.codigo_barras && p.codigo_barras.toLowerCase() === lower) ||
          p.sku.toLowerCase() === lower,
      );
      if (exactLocal) {
        addToCart(exactLocal);
        if (!meta) setQuery('');
        if (meta) {
          showToast(`Agregado: ${exactLocal.nombre}`, 'success');
        }
        return;
      }

      if (options?.allowSingleFallback && products.length === 1) {
        addToCart(products[0]);
        setQuery('');
        return;
      }

      setScanningLookup(true);
      try {
        const res = await catalogApi.listProducts({ q: trimmed, activo: '1', limite: 10 });
        const items = res.data.items;
        const exactRemote = items.find(
          (p) =>
            (p.codigo_barras && p.codigo_barras.toLowerCase() === lower) ||
            p.sku.toLowerCase() === lower,
        );
        const match = exactRemote ?? (options?.allowSingleFallback ? items[0] : undefined);

        if (match) {
          addToCart(match);
          if (!meta) setQuery('');
          if (meta) {
            showToast(`Agregado: ${match.nombre}`, 'success');
          }
        } else {
          showToast(
            meta
              ? `Código no encontrado en el catálogo: ${trimmed}`
              : 'No se encontró un producto con ese código.',
            'warning',
          );
        }
      } catch (err) {
        showToast(
          err instanceof ApiClientError
            ? err.message
            : 'No fue posible consultar el código en el servidor LAN.',
          'error',
        );
      } finally {
        setScanningLookup(false);
      }
    },
    [products, addToCart, showToast],
  );

  useBarcodeScanner({
    enabled: !paymentModalOpen && lastSale === null,
    onScan: (codigo, meta) => {
      void lookupAndAddByCode(codigo, meta, { allowSingleFallback: false });
    },
    onStatusChange: onScannerStatusChange,
  });

  const handleScannerKeyDown = async (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    await lookupAndAddByCode(query, undefined, { allowSingleFallback: true });
  };

  const hasValidBcvRate = Boolean(activeBcvRate && decIsPositive(activeBcvRate, 4));
  const canCharge =
    cart.length > 0 && Boolean(cashSession) && hasValidBcvRate && !bootstrapError;

  const disabledChargeReason = bootstrapError
    ? 'Verifica el estado de caja e IGTF antes de cobrar.'
    : !cashSession && !checkingSession
      ? 'Abre la caja antes de cobrar.'
      : !hasValidBcvRate
        ? 'Configura una tasa BCV vigente para cobrar.'
        : cart.length === 0
          ? 'Agrega al menos un producto al ticket.'
          : null;

  const openPaymentModal = useCallback(() => {
    if (bootstrapError) {
      showToast('Reintenta cargar el estado de caja e IGTF antes de cobrar.', 'warning');
      return;
    }
    if (cart.length === 0) {
      showToast('Agrega al menos un producto al ticket.', 'warning');
      return;
    }
    if (!cashSession) {
      showToast('Abre la caja antes de cobrar.', 'warning');
      return;
    }
    if (!hasValidBcvRate) {
      showToast('Configura una tasa BCV vigente antes de cobrar.', 'warning');
      return;
    }
    setPaymentError(null);
    setPaymentModalOpen(true);

    if (canViewFlow && cashSession) {
      cashApi
        .getSessionFlow(cashSession.id)
        .then((res) => {
          setAvailableDrawerUsd(
            res.data.cierre_ciego_activo ? null : res.data.totales_usd.efectivo_esperado,
          );
        })
        .catch(() => setAvailableDrawerUsd(null));
    } else {
      setAvailableDrawerUsd(null);
    }
  }, [bootstrapError, canViewFlow, cart.length, cashSession, hasValidBcvRate, showToast]);

  // Atajos de teclado oficiales: F2, F4, F6, F8, F10 (bloqueados si hay un modal abierto)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (anyModalOpen) {
        return;
      }
      if (event.key === 'F2') {
        event.preventDefault();
        setMobilePane('catalog');
        focusScanner({ force: true, select: true });
      } else if (event.key === 'F4') {
        event.preventDefault();
        toggleGlobalMode();
      } else if (event.key === 'F6') {
        event.preventDefault();
        handleOpenFlow();
      } else if (event.key === 'F8') {
        event.preventDefault();
        setHeldModalOpen(true);
      } else if (event.key === 'F10') {
        event.preventDefault();
        openPaymentModal();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [anyModalOpen, focusScanner, toggleGlobalMode, handleOpenFlow, openPaymentModal]);

  const handleConfirmSale = async (payments: PaymentEntry[], changes: PaymentEntry[]) => {
    if (!activeBcvRate) return;
    setSubmittingSale(true);
    setPaymentError(null);

    try {
      const res = await salesApi.createSale({
        terminal_codigo: terminalCode,
        cliente_id: selectedCustomer?.id ?? null,
        modo_tarifa: globalMode,
        expected_exchange_rate: activeBcvRate,
        ticket_en_espera_id: activeHeldTicketId,
        presupuesto_id: activeQuoteId,
        items: cart.map((item) => ({
          producto_id: item.product.id,
          cantidad: decRound(item.cantidad, 3),
          tarifa_forzada: item.tarifa_forzada,
          descuento_usd: decRound(item.descuento_usd || '0.00', 2),
        })),
        pagos: payments.map((p) => ({
          metodo_pago: p.metodo_pago,
          moneda: p.moneda,
          monto: decRound(p.monto, 2),
          referencia: p.referencia.trim() || null,
          banco_codigo: p.banco_codigo?.trim() || null,
          dato_pagador: p.dato_pagador?.trim() || null,
        })),
        vueltos: changes.map((c) => ({
          metodo_pago: c.metodo_pago,
          moneda: c.moneda,
          monto: decRound(c.monto, 2),
          referencia: c.referencia.trim() || null,
          banco_codigo: c.banco_codigo?.trim() || null,
          dato_pagador: c.dato_pagador?.trim() || null,
        })),
      });

      setPaymentModalOpen(false);
      setLastSale(res.data);
      setCart([]);
      setSelectedCustomer(null);
      setActiveHeldTicketId(null);
      setActiveQuoteId(null);
      setActiveQuoteNumber(null);
      showToast(`Venta ${res.data.numero_venta} completada`, 'success');
      void loadProducts(query);
      salesApi
        .listHeldTickets(terminalCode)
        .then((heldRes) => setHeldTickets(heldRes.data))
        .catch(() => {});
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'EXCHANGE_RATE_CHANGED') {
        const latestRate = String(err.details.active_exchange_rate ?? '');
        if (latestRate) {
          onRateRefresh(latestRate);
        }
        setPaymentError(
          `La tasa BCV se actualizó a ${latestRate ? formatRateBCV(latestRate) : 'un nuevo valor'}. Revisa el nuevo total en bolívares y confirma de nuevo.`,
        );
      } else {
        setPaymentError(
          err instanceof ApiClientError
            ? err.message
            : 'No fue posible registrar la venta.',
        );
      }
    } finally {
      setSubmittingSale(false);
    }
  };

  const handleSaveAsQuote = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (cart.length === 0) return;
    setSavingQuote(true);
    try {
      const res = await quotesApi.create({
        cliente_id: selectedCustomer?.id ?? null,
        modo_tarifa: globalMode,
        valido_hasta: quoteValidUntil,
        notas: quoteNotes.trim() || null,
        items: cart.map((item) => ({
          producto_id: item.product.id,
          cantidad: decRound(item.cantidad, 3),
          tarifa_forzada: item.tarifa_forzada,
          descuento_usd: decRound(item.descuento_usd || '0.00', 2),
        })),
      });
      setQuoteModalOpen(false);
      setQuoteNotes('');
      showToast(
        `Presupuesto ${res.data.numero_presupuesto} guardado (revísalo en Presupuestos)`,
        'success',
      );
      focusScanner();
    } catch (err) {
      showToast(
        err instanceof ApiClientError ? err.message : 'No se pudo guardar el presupuesto.',
        'error',
      );
    } finally {
      setSavingQuote(false);
    }
  };

  const handleHoldCart = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (cart.length === 0) return;
    setHolding(true);
    try {
      await salesApi.createHeldTicket({
        terminal_codigo: terminalCode,
        etiqueta: holdLabel.trim() || selectedCustomer?.nombre || null,
        datos_carrito: {
          items: cart,
          modo_tarifa: globalMode,
          cliente: selectedCustomer,
        },
      });
      setCart([]);
      setSelectedCustomer(null);
      setActiveHeldTicketId(null);
      setHoldLabel('');
      const refreshed = await salesApi.listHeldTickets(terminalCode);
      setHeldTickets(refreshed.data);
      setHeldModalOpen(false);
      showToast('Ticket puesto en espera', 'success');
      focusScanner();
    } catch (err) {
      showToast(
        err instanceof ApiClientError ? err.message : 'No se pudo guardar en espera.',
        'error',
      );
    } finally {
      setHolding(false);
    }
  };

  const handleResumeTicket = (ticket: HeldTicketItem) => {
    setCart(ticket.datos_carrito.items ?? []);
    setGlobalMode(ticket.datos_carrito.modo_tarifa ?? 'auto');
    setSelectedCustomer(ticket.datos_carrito.cliente ?? null);
    setActiveHeldTicketId(ticket.id);
    setHeldModalOpen(false);
    showToast('Ticket retomado', 'info');
    focusScanner();
  };

  const confirmDiscardTicket = async () => {
    if (!ticketToDiscard) return;
    setDiscardingTicket(true);
    try {
      await salesApi.deleteHeldTicket(ticketToDiscard.id);
      setHeldTickets((prev) => prev.filter((t) => t.id !== ticketToDiscard.id));
      if (activeHeldTicketId === ticketToDiscard.id) {
        setActiveHeldTicketId(null);
      }
      setTicketToDiscard(null);
      showToast('Ticket descartado', 'info');
    } catch (err) {
      showToast(
        err instanceof ApiClientError
          ? err.message
          : 'No se pudo eliminar el ticket en espera.',
        'error',
      );
    } finally {
      setDiscardingTicket(false);
    }
  };

  // Búsqueda rápida de clientes
  const loadCustomers = useCallback(async (searchText: string) => {
    const seq = ++customerReqRef.current;
    setLoadingCustomers(true);
    setCustomersError(null);
    try {
      const res = await customersApi.list({ q: searchText, activo: '1', limite: 12 });
      if (seq !== customerReqRef.current) return;
      setCustomerResults(res.data.items);
    } catch (err) {
      if (seq !== customerReqRef.current) return;
      setCustomersError(
        err instanceof ApiClientError
          ? err.message
          : 'No se pudo consultar el directorio de clientes.',
      );
    } finally {
      if (seq === customerReqRef.current) {
        setLoadingCustomers(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!customerModalOpen || customerTab !== 'search') return;
    const id = window.setTimeout(() => {
      void loadCustomers(customerSearch);
    }, 180);
    return () => window.clearTimeout(id);
  }, [customerModalOpen, customerTab, customerSearch, loadCustomers]);

  const closeCustomerModal = () => {
    setCustomerModalOpen(false);
    setCustomerTab('search');
    setCreateCustomerError(null);
    focusScanner();
  };

  const handleQuickCreateCustomer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCreatingCustomer(true);
    setCreateCustomerError(null);
    try {
      const res = await customersApi.create({
        tipo_documento: newDocType,
        numero_documento: newDocNumber.trim(),
        nombre: newCustomerName.trim(),
        telefono: null,
        correo: null,
        direccion: null,
      });
      setSelectedCustomer(res.data);
      setNewDocNumber('');
      setNewCustomerName('');
      closeCustomerModal();
      showToast('Cliente seleccionado', 'success');
    } catch (err) {
      setCreateCustomerError(
        err instanceof ApiClientError ? err.message : 'No se pudo registrar el cliente.',
      );
    } finally {
      setCreatingCustomer(false);
    }
  };

  const modeBadgeLabel = PRICE_MODE_LABELS[globalMode];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 lg:overflow-hidden">
      <h1 className="sr-only">Punto de venta</h1>

      {bootstrapError && (
        <div
          role="alert"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-lg border border-status-danger-border bg-status-danger-bg px-4 py-2 text-[13px] text-status-danger"
        >
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangleIcon size={16} className="shrink-0" />
            <span>{bootstrapError}</span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            className="min-h-[40px]"
            onClick={() => void loadBootstrap()}
          >
            Reintentar
          </Button>
        </div>
      )}

      {!bootstrapError && !checkingSession && !cashSession && (
        <div
          role="alert"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-lg border border-status-warning-border bg-status-warning-bg px-4 py-2 text-[13px] text-status-warning"
        >
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangleIcon size={16} className="shrink-0" />
            <span>
              La caja <strong>{terminalCode}</strong> está cerrada. Ábrela para emitir ventas.
            </span>
          </div>
          {canOpenCash && (
            <Button
              variant="primary"
              size="sm"
              className="min-h-[40px]"
              onClick={onGoToCash}
            >
              Abrir caja
            </Button>
          )}
        </div>
      )}

      {/* Selector de vista táctil en móvil/tablet (< 1024px) */}
      <div
        role="tablist"
        aria-label="Vista de punto de venta"
        className="grid shrink-0 grid-cols-2 gap-1 rounded-lg border border-line-subtle bg-surface p-1 lg:hidden"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'catalog'}
          onClick={() => setMobilePane('catalog')}
          className={`min-h-[44px] cursor-pointer rounded-md text-[13px] font-bold transition-colors ${
            mobilePane === 'catalog'
              ? 'bg-brand-primary text-brand-primary-fg'
              : 'text-ink-secondary hover:bg-subtle'
          }`}
        >
          Catálogo
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'ticket'}
          onClick={() => setMobilePane('ticket')}
          className={`min-h-[44px] cursor-pointer rounded-md text-[13px] font-bold transition-colors tabular-nums ${
            mobilePane === 'ticket'
              ? 'bg-brand-primary text-brand-primary-fg'
              : 'text-ink-secondary hover:bg-subtle'
          }`}
        >
          Ticket ({cart.length})
        </button>
      </div>

      {/* Layout fijo de 2 columnas en escritorio (>= 1024px) sin scroll en totales ni CTA */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2.5 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_400px]">
        {/* Columna izquierda: Escáner + herramientas + catálogo táctil */}
        <section
          aria-label="Catálogo de productos"
          className={`min-h-0 flex-col overflow-hidden rounded-xl border border-line-subtle bg-surface lg:flex ${
            mobilePane === 'catalog' ? 'flex' : 'hidden'
          }`}
        >
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line-subtle p-2.5">
            <div data-tour="pos-scanner" className="relative min-w-[200px] flex-1">
              <SearchIcon
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
              />
              <input
                ref={scannerRef}
                type="search"
                data-scanner-input="true"
                value={query}
                disabled={scanningLookup}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => void handleScannerKeyDown(e)}
                aria-label="Escanear código de barras o buscar producto"
                placeholder="Escanea código o busca producto (F2)"
                className="min-h-[44px] w-full rounded-md border border-line-strong bg-surface pl-9 pr-3 text-[14px] text-ink-primary placeholder:text-ink-muted focus:border-line-focus disabled:bg-subtle"
              />
            </div>

            <Button
              variant="secondary"
              size="md"
              data-tour="pos-held"
              className="min-h-[44px]"
              leftIcon={<ClockIcon size={16} />}
              onClick={() => setHeldModalOpen(true)}
            >
              Espera ({heldTickets.length}) (F8)
            </Button>

            {canViewFlow && (
              <Button
                variant="secondary"
                size="md"
                data-tour="pos-flow"
                className="min-h-[44px]"
                leftIcon={<WalletIcon size={16} />}
                onClick={handleOpenFlow}
              >
                Flujo (F6)
              </Button>
            )}

            <button
              type="button"
              aria-label="Preferencias de esta caja"
              title="Preferencias de esta caja (fotos, densidad, moneda, métodos)"
              onClick={() => setPrefsModalOpen(true)}
              className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md border border-line-strong bg-surface text-ink-secondary hover:bg-subtle hover:text-ink-primary"
            >
              <SettingsIcon size={16} />
            </button>
          </div>

          {/* Barra rápida de productos favoritos fijados por turno (PER-04) */}
          {favoriteIds.length > 0 && products.some((p) => favoriteIds.includes(p.id)) && (
            <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-line-subtle bg-canvas px-2.5 py-1.5">
              <span className="shrink-0 text-[11px] font-bold text-ink-secondary">Favoritos:</span>
              {products
                .filter((p) => favoriteIds.includes(p.id))
                .map((fav) => (
                  <button
                    key={fav.id}
                    type="button"
                    onClick={() => addToCart(fav)}
                    className="min-h-[34px] shrink-0 cursor-pointer rounded-md border border-line-subtle bg-surface px-2.5 text-[12px] font-semibold text-ink-primary hover:border-line-focus"
                  >
                    {fav.nombre}
                  </button>
                ))}
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
            {loadingProducts ? (
              <StateView
                kind="loading"
                title="Cargando catálogo"
                description="Consultando productos activos y precios actualizados."
                skeletonLines={3}
              />
            ) : productsError ? (
              <StateView
                kind="error"
                title="Error al cargar productos"
                description={productsError}
                actionLabel="Reintentar"
                onAction={() => void loadProducts(query)}
              />
            ) : products.length === 0 ? (
              <StateView
                kind="empty"
                title="Sin productos encontrados"
                description="Prueba con otro término, SKU o código de barras."
              />
            ) : (
              <>
                <div
                  className={`grid gap-2 ${
                    catalogDensity === 'compacta'
                      ? 'grid-cols-2 sm:grid-cols-4 xl:grid-cols-5'
                      : 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4'
                  }`}
                >
                  {products.map((product) => {
                    const thumb = showPhotos ? resolveMediaUrl(product.ruta_imagen_miniatura) : null;
                    const isFavorite = favoriteIds.includes(product.id);
                    const stockVal = product.stock_actual || '0';
                    const isOutOfStock =
                      product.controla_inventario && decCompare(stockVal, '0', 3) <= 0;
                    const displayPrice = resolveCatalogDisplayPrice(
                      product,
                      globalMode,
                      activeBcvRate,
                    );

                    return (
                      <div
                        key={product.id}
                        className={`group relative flex flex-col overflow-hidden rounded-lg border bg-surface transition-colors hover:border-line-focus ${
                          isFavorite ? 'border-line-focus' : 'border-line-subtle'
                        } ${catalogDensity === 'compacta' ? 'min-h-[70px]' : 'min-h-[88px]'}`}
                      >
                        <button
                          type="button"
                          aria-label={
                            isFavorite
                              ? `Quitar ${product.nombre} de favoritos`
                              : `Fijar ${product.nombre} como favorito`
                          }
                          title={isFavorite ? 'Quitar de favoritos' : 'Fijar como favorito'}
                          onClick={(e) => {
                            e.stopPropagation();
                            const nextFavs = isFavorite
                              ? favoriteIds.filter((id) => id !== product.id)
                              : favoriteIds.length >= 24
                                ? favoriteIds
                                : [...favoriteIds, product.id];
                            setFavoriteIds(nextFavs);
                            void settingsApi
                              .updateUserPreferences({
                                terminal_codigo: terminalCode,
                                productos_favoritos: nextFavs,
                              })
                              .catch(() => {
                                setFavoriteIds(favoriteIds);
                                showToast('No se pudo guardar el favorito.', 'warning');
                              });
                          }}
                          className={`absolute right-1.5 top-1.5 z-10 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border text-[12px] leading-none transition-colors ${
                            isFavorite
                              ? 'border-brand-accent bg-brand-accent text-brand-accent-fg'
                              : 'border-line-subtle bg-surface/90 text-ink-muted hover:text-ink-primary'
                          }`}
                        >
                          {isFavorite ? '★' : '☆'}
                        </button>
                        <button
                          type="button"
                          onClick={() => addToCart(product)}
                          className="flex flex-1 cursor-pointer flex-col text-left hover:bg-subtle/40 active:bg-subtle"
                        >
                        {thumb && (
                          <div
                            className={`relative w-full shrink-0 overflow-hidden bg-subtle ${
                              catalogDensity === 'compacta' ? 'h-14' : 'h-20'
                            }`}
                          >
                            <img
                              src={thumb}
                              alt={product.nombre}
                              width={160}
                              height={80}
                              className="h-full w-full object-cover"
                              loading="lazy"
                            />
                          </div>
                        )}

                        <div
                          className={`flex flex-1 flex-col justify-between gap-1 ${
                            catalogDensity === 'compacta' ? 'p-2 pr-8' : 'p-2.5 pr-8'
                          }`}
                        >
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1">
                              {isOutOfStock && (
                                <span className="rounded-sm border border-status-warning-border bg-status-warning-bg px-1.5 py-0.5 text-[11px] font-bold text-status-warning">
                                  {decCompare(stockVal, '0', 3) < 0
                                    ? `Stock ${decRound(stockVal, 0)}`
                                    : 'Agotado'}
                                </span>
                              )}
                              {displayPrice.tarifa === 'mayor' && (
                                <span className="rounded-sm border border-status-info-border bg-status-info-bg px-1.5 py-0.5 text-[11px] font-bold text-status-info">
                                  Mayor
                                </span>
                              )}
                              {displayPrice.isFixedVes && (
                                <span className="rounded-sm border border-line-subtle bg-subtle px-1.5 py-0.5 text-[11px] font-bold text-ink-secondary">
                                  Fijo Bs.
                                </span>
                              )}
                            </div>
                            <p className="line-clamp-2 text-[13px] leading-snug font-semibold text-ink-primary">
                              {product.nombre}
                            </p>
                            {catalogDensity !== 'compacta' && (
                              <p className="font-mono text-[11px] text-ink-secondary">
                                {product.sku}
                              </p>
                            )}
                          </div>
                          <div className="tabular-nums">
                            {primaryCurrency === 'VES' && displayPrice.unitVes ? (
                              <>
                                <p className="text-[14px] font-bold text-ink-primary">
                                  {formatVES(displayPrice.unitVes)}
                                </p>
                                <p className="text-[11px] font-semibold text-ink-secondary">
                                  {formatUSD(displayPrice.unitUsd)}
                                </p>
                              </>
                            ) : (
                              <>
                                <p className="text-[14px] font-bold text-ink-primary">
                                  {formatUSD(displayPrice.unitUsd)}
                                </p>
                                {displayPrice.unitVes && (
                                  <p className="text-[11px] font-semibold text-ink-secondary">
                                    {formatVES(displayPrice.unitVes)}
                                  </p>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                        </button>
                      </div>
                    );
                  })}
                </div>

                {productsTotal > products.length && (
                  <p className="mt-3 text-center text-[12px] font-medium text-ink-secondary tabular-nums">
                    Mostrando {products.length} de {productsTotal} productos. Usa el buscador para filtrar.
                  </p>
                )}
              </>
            )}
          </div>

          {/* Barra inferior móvil de confirmación rápida en pestaña Catálogo */}
          {cart.length > 0 && (
            <div className="flex shrink-0 items-center justify-between gap-3 border-t border-line-subtle bg-canvas px-3 py-2 lg:hidden">
              <div className="min-w-0 tabular-nums">
                <p className="text-[12px] font-semibold text-ink-secondary">
                  {cart.length} {cart.length === 1 ? 'producto' : 'productos'} en ticket
                </p>
                <p className="text-[15px] font-bold text-ink-primary">
                  {formatUSD(cartSummary.total_sin_igtf_usd)}
                </p>
              </div>
              <Button
                variant="primary"
                size="md"
                className="min-h-[44px] shrink-0"
                onClick={() => setMobilePane('ticket')}
              >
                Ver ticket
              </Button>
            </div>
          )}
        </section>

        {/* Columna derecha: Ticket activo + totales fijos + Cobrar (F10) */}
        <section
          aria-label="Ticket activo"
          className={`min-h-0 flex-col overflow-hidden rounded-xl border border-line-subtle bg-surface lg:flex ${
            mobilePane === 'ticket' ? 'flex' : 'hidden'
          }`}
        >
          {/* Cabecera compacta del ticket */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line-subtle px-3 py-2">
            <button
              type="button"
              data-tour="pos-customer"
              onClick={() => {
                setCustomerTab('search');
                setCreateCustomerError(null);
                setCustomerModalOpen(true);
              }}
              className="inline-flex min-h-[44px] min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md border border-line-subtle bg-subtle px-2.5 text-[13px] font-semibold text-ink-primary hover:border-line-strong"
            >
              <UsersIcon size={16} className="shrink-0 text-ink-secondary" />
              <span className="truncate">
                {selectedCustomer
                  ? `${selectedCustomer.nombre} (${selectedCustomer.documento_completo})`
                  : 'Consumidor final'}
              </span>
            </button>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                data-tour="pos-rate-mode"
                onClick={toggleGlobalMode}
                aria-pressed={globalMode !== 'auto'}
                title="Cambiar tarifa Auto / Mayor / Detal (F4)"
                className={`min-h-[44px] cursor-pointer rounded-md border px-2.5 text-[12px] font-bold transition-colors ${
                  globalMode === 'mayor'
                    ? 'border-brand-accent bg-brand-accent text-brand-accent-fg'
                    : globalMode === 'detal'
                      ? 'border-status-info-border bg-status-info-bg text-status-info'
                      : 'border-line-strong bg-surface text-ink-primary hover:bg-subtle'
                }`}
              >
                {modeBadgeLabel} (F4)
              </button>
              {cart.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setQuoteModalOpen(true)}
                    aria-label="Guardar como presupuesto"
                    title="Guardar como presupuesto"
                    className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md text-ink-secondary hover:bg-brand-tint hover:text-ink-primary"
                  >
                    <ReceiptIcon size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearOpen(true)}
                    aria-label="Vaciar ticket"
                    title="Vaciar ticket"
                    className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md text-ink-secondary hover:bg-status-danger-bg hover:text-status-danger"
                  >
                    <TrashIcon size={16} />
                  </button>
                </>
              )}
            </div>
          </div>

          {activeQuoteNumber && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line-subtle bg-brand-tint px-3 py-1.5 text-[12px] font-semibold text-ink-primary">
              <span>Convertido desde presupuesto {activeQuoteNumber} (tasa BCV actual)</span>
              <button
                type="button"
                onClick={() => {
                  setActiveQuoteId(null);
                  setActiveQuoteNumber(null);
                }}
                className="cursor-pointer text-[11px] font-bold text-ink-secondary hover:text-ink-primary"
              >
                Desvincular
              </button>
            </div>
          )}

          {/* Líneas del carrito (única área con scroll vertical) */}
          <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-line-subtle">
            {cartSummary.lines.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
                <PackageIcon size={24} className="text-ink-muted" />
                <p className="text-[14px] font-semibold text-ink-primary">Ticket vacío</p>
                <p className="max-w-[260px] text-[12px] text-ink-secondary">
                  Escanea un código de barras o toca un producto para comenzar a facturar.
                </p>
              </div>
            ) : (
              cartSummary.lines.map((line) => (
                <div key={line.product.id} className="space-y-2 px-3 py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-ink-primary">
                        {line.product.nombre}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-ink-secondary tabular-nums">
                        <span>{formatUSD(line.precio_unitario_usd)} c/u</span>
                        {line.tarifa_aplicada === 'mayor' && (
                          <StatusBadge variant="info">Mayor</StatusBadge>
                        )}
                        {line.sin_stock && (
                          <StatusBadge variant="warning">Sin stock</StatusBadge>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="text-[14px] font-bold text-ink-primary">
                        {formatUSD(line.total_usd)}
                      </p>
                      <p className="text-[11px] font-semibold text-ink-secondary">
                        {formatVES(line.total_ves)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center rounded-md border border-line-strong bg-surface">
                      <button
                        type="button"
                        onClick={() => stepLineQty(line.product.id, '-1')}
                        aria-label={`Restar cantidad de ${line.product.nombre}`}
                        className="inline-flex h-11 w-11 cursor-pointer items-center justify-center text-ink-secondary hover:bg-subtle"
                      >
                        <MinusIcon size={16} />
                      </button>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Cantidad de ${line.product.nombre}`}
                        value={line.rawCantidad}
                        onChange={(e) => updateLineQty(line.product.id, e.target.value)}
                        className="h-11 w-14 border-x border-line-subtle bg-surface text-center text-[13px] font-semibold text-ink-primary tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => stepLineQty(line.product.id, '1')}
                        aria-label={`Sumar cantidad de ${line.product.nombre}`}
                        className="inline-flex h-11 w-11 cursor-pointer items-center justify-center text-ink-secondary hover:bg-subtle"
                      >
                        <PlusIcon size={16} />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {canDiscountManual && (
                        <label className="flex items-center gap-1 text-[11px] font-semibold text-ink-secondary">
                          <span>Desc $</span>
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={`Descuento en dólares para ${line.product.nombre}`}
                            value={line.rawDescuento}
                            onChange={(e) => updateLineDiscount(line.product.id, e.target.value)}
                            className="h-11 w-16 rounded-md border border-line-strong bg-surface px-1.5 text-right text-[12px] font-semibold text-ink-primary tabular-nums"
                          />
                        </label>
                      )}
                      <button
                        type="button"
                        onClick={() => removeLine(line.product.id)}
                        aria-label={`Quitar ${line.product.nombre}`}
                        className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md text-ink-secondary hover:bg-status-danger-bg hover:text-status-danger"
                      >
                        <XIcon size={16} />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Zona fija inferior: totales bimonetarios + botón Cobrar (sin scroll) */}
          <div data-tour="pos-totals" className="shrink-0 space-y-2 border-t border-line-subtle bg-canvas p-3">
            <div className="grid grid-cols-2 items-center gap-x-4 gap-y-1 text-[12px] leading-none text-ink-secondary tabular-nums">
              <div className="flex min-h-5 items-center justify-between gap-2">
                <span>Subtotal</span>
                <span>{formatUSD(cartSummary.subtotal_usd)}</span>
              </div>
              <div className="flex min-h-5 items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1">
                  <span>IVA</span>
                  <HelpTip termId="iva" />
                </span>
                <span>{formatUSD(cartSummary.iva_usd)}</span>
              </div>
              {decIsPositive(cartSummary.descuento_usd, 2) && (
                <div className="col-span-2 flex justify-between gap-2 font-medium text-status-success">
                  <span>Descuento aplicado</span>
                  <span>-{formatUSD(cartSummary.descuento_usd)}</span>
                </div>
              )}
            </div>

            <div className="overflow-hidden rounded-lg border border-line-subtle bg-surface tabular-nums">
              <div className="h-[2px] w-full bg-brand-accent" aria-hidden="true" />
              <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1 px-3 py-2">
                {primaryCurrency === 'VES' ? (
                  <>
                    <div>
                      <p className="text-[11px] font-semibold text-ink-secondary">Total Bolívares</p>
                      <p className="text-[22px] leading-tight font-bold text-brand-interactive">
                        {formatVES(cartSummary.total_sin_igtf_ves)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] font-semibold text-ink-secondary">Total USD</p>
                      <p className="text-[19px] leading-tight font-bold text-ink-primary">
                        {formatUSD(cartSummary.total_sin_igtf_usd)}
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <p className="text-[11px] font-semibold text-ink-secondary">Total USD</p>
                      <p className="text-[22px] leading-tight font-bold text-ink-primary">
                        {formatUSD(cartSummary.total_sin_igtf_usd)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] font-semibold text-ink-secondary">Total Bolívares</p>
                      <p className="text-[19px] leading-tight font-bold text-brand-interactive">
                        {formatVES(cartSummary.total_sin_igtf_ves)}
                      </p>
                    </div>
                  </>
                )}
              </div>
            </div>

            {cartSummary.lines.some((l) => l.sin_stock) && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-status-warning-border bg-status-warning-bg px-3 py-2 text-[12px] font-semibold text-status-warning"
              >
                <AlertTriangleIcon size={16} className="mt-0.5 shrink-0" />
                <span>
                  {(() => {
                    const count = cartSummary.lines.filter((l) => l.sin_stock).length;
                    return `${count} ${count === 1 ? 'producto se facturará sin stock' : 'productos se facturarán sin stock'}. Recuerda reponer inventario.`;
                  })()}
                </span>
              </div>
            )}

            {!canCharge && disabledChargeReason && (
              <p className="text-center text-[11px] font-medium text-ink-secondary">
                {disabledChargeReason}
              </p>
            )}

            <Button
              variant="primary"
              size="lg"
              data-tour="pos-charge"
              className="min-h-[48px] w-full justify-between px-4 text-[15px]"
              disabled={!canCharge}
              onClick={openPaymentModal}
            >
              <span>Cobrar (F10)</span>
              <span className="tabular-nums">{formatUSD(cartSummary.total_sin_igtf_usd)}</span>
            </Button>
          </div>
        </section>
      </div>

      {/* Modal Preferencias por usuario y terminal (PER-04) */}
      <FormModal
        isOpen={prefsModalOpen}
        title="Preferencias de caja"
        subtitle={`Ajustes personales guardados para ${terminalCode}.`}
        onClose={() => {
          setPrefsModalOpen(false);
          focusScanner();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          setSavingPrefs(true);
          void settingsApi
            .updateUserPreferences({
              terminal_codigo: terminalCode,
              productos_favoritos: favoriteIds,
              mostrar_fotos: showPhotos,
              densidad_catalogo: catalogDensity,
              orden_metodos_pago: paymentOrder,
              moneda_protagonista: primaryCurrency,
            })
            .then(() => {
              showToast('Preferencias guardadas', 'success');
              setPrefsModalOpen(false);
              focusScanner();
            })
            .catch((err) => {
              showToast(
                err instanceof ApiClientError
                  ? err.message
                  : 'No se pudieron guardar las preferencias.',
                'error',
              );
            })
            .finally(() => setSavingPrefs(false));
        }}
        submitLabel="Guardar preferencias"
        isSubmitting={savingPrefs}
      >
        <div className="space-y-4">
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-md border border-line-subtle bg-canvas px-3 py-2 text-[14px] text-ink-primary">
            <input
              type="checkbox"
              checked={showPhotos}
              onChange={(e) => setShowPhotos(e.target.checked)}
              className="h-4 w-4 rounded-xs border border-line-strong"
            />
            <span>Mostrar fotografías en las tarjetas de producto</span>
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <SelectField
              label="Densidad del catálogo"
              value={catalogDensity}
              onChange={(e) =>
                setCatalogDensity(e.target.value === 'compacta' ? 'compacta' : 'tactil')
              }
              options={[
                { value: 'tactil', label: 'Táctil (tarjetas amplias)' },
                { value: 'compacta', label: 'Compacta (más productos)' },
              ]}
            />
            <SelectField
              label="Moneda protagonista"
              value={primaryCurrency}
              onChange={(e) => setPrimaryCurrency(e.target.value === 'VES' ? 'VES' : 'USD')}
              options={[
                { value: 'USD', label: 'Dólares (USD) primero' },
                { value: 'VES', label: 'Bolívares (Bs) primero' },
              ]}
            />
          </div>

          <div className="space-y-2 border-t border-line-subtle pt-3">
            <p className="text-[13px] font-bold text-ink-primary">
              Orden de métodos de pago rápido (los 4 primeros aparecen en Cobrar)
            </p>
            <ul className="divide-y divide-line-subtle rounded-md border border-line-subtle bg-canvas">
              {paymentOrder.map((method, idx) => (
                <li
                  key={method}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 text-[13px]"
                >
                  <span className="font-medium text-ink-primary">
                    {idx + 1}. {PAYMENT_METHODS_META[method]?.label ?? method}
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="min-h-[32px] min-w-[32px] px-1.5"
                      disabled={idx === 0}
                      aria-label={`Subir ${PAYMENT_METHODS_META[method]?.label ?? method}`}
                      onClick={() =>
                        setPaymentOrder((prev) => {
                          const copy = [...prev];
                          const [moved] = copy.splice(idx, 1);
                          copy.splice(idx - 1, 0, moved);
                          return copy;
                        })
                      }
                    >
                      ↑
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="min-h-[32px] min-w-[32px] px-1.5"
                      disabled={idx === paymentOrder.length - 1}
                      aria-label={`Bajar ${PAYMENT_METHODS_META[method]?.label ?? method}`}
                      onClick={() =>
                        setPaymentOrder((prev) => {
                          const copy = [...prev];
                          const [moved] = copy.splice(idx, 1);
                          copy.splice(idx + 1, 0, moved);
                          return copy;
                        })
                      }
                    >
                      ↓
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </FormModal>

      {/* Modal Cobro Mixto */}
      <PaymentModal
        isOpen={paymentModalOpen}
        totalBeforeIgtfUsd={cartSummary.total_sin_igtf_usd}
        totalBeforeIgtfVes={cartSummary.total_sin_igtf_ves}
        bcvRate={activeBcvRate ?? '1.0000'}
        igtfEnabled={igtfEnabled}
        igtfRatePercent={igtfRatePercent}
        roundingStepVes={roundingStepVes}
        availableDrawerUsd={availableDrawerUsd}
        paymentMethodOrder={paymentOrder}
        isSubmitting={submittingSale}
        errorMessage={paymentError}
        onClose={() => {
          setPaymentModalOpen(false);
          focusScanner();
        }}
        onConfirm={(p, c) => void handleConfirmSale(p, c)}
      />

      {/* Modal Tickets en Espera (F8) */}
      <FormModal
        isOpen={heldModalOpen}
        title="Tickets en espera"
        subtitle="Guarda el carrito actual o retoma uno pendiente."
        onClose={() => {
          setHeldModalOpen(false);
          focusScanner();
        }}
        onSubmit={handleHoldCart}
        submitLabel="Guardar ticket actual"
        submitDisabled={cart.length === 0}
        isSubmitting={holding}
      >
        {cart.length === 0 && (
          <p className="rounded-md border border-status-info-border bg-status-info-bg px-3 py-2 text-[12px] text-status-info">
            No tienes productos en el carrito actual; selecciona un ticket pendiente para retomarlo.
          </p>
        )}
        <InputField
          label="Etiqueta para guardar carrito actual"
          value={holdLabel}
          onChange={(e) => setHoldLabel(e.target.value)}
          placeholder="Ej. Cliente camisa azul"
          disabled={cart.length === 0}
        />

        <div className="space-y-2 border-t border-line-subtle pt-3">
          <p className="text-[12px] font-semibold text-ink-secondary">
            Pendientes en {terminalCode} ({heldTickets.length})
          </p>
          {heldTickets.length === 0 ? (
            <p className="text-[12px] text-ink-secondary">No hay tickets en espera.</p>
          ) : (
            <ul className="space-y-2">
              {heldTickets.map((t) => (
                <li
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line-subtle bg-surface p-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold text-ink-primary">
                      {t.etiqueta || `Ticket #${t.id}`}
                    </p>
                    <p className="text-[11px] text-ink-secondary tabular-nums">
                      {t.datos_carrito.items?.length ?? 0} productos - {t.creado_en}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      className="min-h-[44px]"
                      onClick={() => handleResumeTicket(t)}
                    >
                      Retomar
                    </Button>
                    <button
                      type="button"
                      onClick={() => setTicketToDiscard(t)}
                      aria-label={`Descartar ${t.etiqueta || `ticket ${t.id}`}`}
                      className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md text-ink-secondary hover:bg-status-danger-bg hover:text-status-danger"
                    >
                      <TrashIcon size={16} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </FormModal>

      {/* Modal Selector / Alta Rápida de Cliente (2 modos separados) */}
      <DialogShell
        isOpen={customerModalOpen}
        title="Asignar cliente"
        subtitle="Busca un cliente existente o registra uno nuevo."
        onClose={closeCustomerModal}
        closeDisabled={creatingCustomer}
      >
        <div
          role="tablist"
          aria-label="Modo de asignación de cliente"
          className="grid shrink-0 grid-cols-2 gap-1 border-b border-line-subtle bg-canvas p-2"
        >
          <button
            type="button"
            role="tab"
            aria-selected={customerTab === 'search'}
            onClick={() => setCustomerTab('search')}
            className={`min-h-[44px] cursor-pointer rounded-md text-[13px] font-semibold transition-colors ${
              customerTab === 'search'
                ? 'bg-brand-primary text-brand-primary-fg'
                : 'text-ink-secondary hover:bg-subtle'
            }`}
          >
            Buscar existente
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={customerTab === 'create'}
            onClick={() => setCustomerTab('create')}
            className={`min-h-[44px] cursor-pointer rounded-md text-[13px] font-semibold transition-colors ${
              customerTab === 'create'
                ? 'bg-brand-primary text-brand-primary-fg'
                : 'text-ink-secondary hover:bg-subtle'
            }`}
          >
            Alta rápida
          </button>
        </div>

        {customerTab === 'search' ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
              <InputField
                label="Buscar cliente existente"
                type="search"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Nombre, cédula o RIF..."
                autoFocus
              />

              {selectedCustomer && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-h-[44px]"
                  onClick={() => {
                    setSelectedCustomer(null);
                    closeCustomerModal();
                  }}
                >
                  Usar Consumidor final
                </Button>
              )}

              {loadingCustomers ? (
                <StateView
                  kind="loading"
                  title="Buscando clientes"
                  skeletonLines={1}
                />
              ) : customersError ? (
                <StateView
                  kind="error"
                  title="Error al buscar"
                  description={customersError}
                  actionLabel="Reintentar"
                  onAction={() => void loadCustomers(customerSearch)}
                />
              ) : customerResults.length === 0 ? (
                <StateView
                  kind="empty"
                  title="Sin coincidencias"
                  description="No encontramos clientes con ese criterio. Puedes crearlo en Alta rápida."
                  actionLabel="Crear cliente nuevo"
                  onAction={() => setCustomerTab('create')}
                />
              ) : (
                <ul className="divide-y divide-line-subtle overflow-hidden rounded-md border border-line-subtle">
                  {customerResults.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCustomer(c);
                          closeCustomerModal();
                        }}
                        className="flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-[13px] hover:bg-subtle"
                      >
                        <span className="truncate font-semibold text-ink-primary">
                          {c.nombre}
                        </span>
                        <span className="shrink-0 font-mono text-[12px] text-ink-secondary tabular-nums">
                          {c.documento_completo}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex justify-end border-t border-line-subtle bg-canvas px-5 py-3.5">
              <Button variant="secondary" size="md" className="min-h-[44px]" onClick={closeCustomerModal}>
                Cerrar
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleQuickCreateCustomer} className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {createCustomerError && (
                <div
                  role="alert"
                  className="rounded-md border border-status-danger-border bg-status-danger-bg px-3.5 py-2.5 text-[13px] font-medium text-status-danger"
                >
                  {createCustomerError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <SelectField
                  label="Tipo"
                  value={newDocType}
                  onChange={(e) => setNewDocType(e.target.value as DocumentType)}
                  options={DOC_TYPE_OPTIONS}
                />
                <div className="sm:col-span-2">
                  <InputField
                    label="Cédula o RIF"
                    hint="Sin guiones ni espacios"
                    value={newDocNumber}
                    onChange={(e) => setNewDocNumber(e.target.value.replace(/[\s-]+/g, ''))}
                    placeholder="18456123"
                    required
                    autoFocus
                  />
                </div>
              </div>
              <InputField
                label="Nombre o razón social"
                value={newCustomerName}
                onChange={(e) => setNewCustomerName(e.target.value)}
                placeholder="Nombre completo"
                required
              />
            </div>

            <div className="flex flex-col-reverse justify-end gap-2.5 border-t border-line-subtle bg-canvas px-5 py-3.5 sm:flex-row">
              <Button
                variant="secondary"
                size="md"
                className="min-h-[44px]"
                onClick={closeCustomerModal}
                disabled={creatingCustomer}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                className="min-h-[44px]"
                isLoading={creatingCustomer}
              >
                Crear y asignar
              </Button>
            </div>
          </form>
        )}
      </DialogShell>

      {/* Modal Ver Flujo en Vivo (F6) */}
      <DialogShell
        isOpen={flowModalOpen}
        title="Flujo en vivo (F6)"
        subtitle="Saldos de efectivo separados por moneda."
        onClose={() => {
          setFlowModalOpen(false);
          focusScanner();
        }}
        closeLabel="Cerrar flujo"
        maxWidthClass="max-w-[520px]"
      >
        <div className="overflow-y-auto p-5">
          {loadingFlow ? (
            <StateView
              kind="loading"
              title="Calculando arqueo"
              description="Consultando pagos, vueltos y movimientos de caja."
              skeletonLines={2}
            />
          ) : flowError || !liveFlow ? (
            <StateView
              kind="error"
              title="No se pudo cargar el flujo"
              description={flowError ?? 'Sin datos disponibles para la sesión actual.'}
              actionLabel="Reintentar"
              onAction={() => void fetchLiveFlow()}
            />
          ) : liveFlow.cierre_ciego_activo ? (
            <div className="space-y-3">
              <div
                role="status"
                className="rounded-lg border border-status-info-border bg-status-info-bg p-3.5 text-[13px] text-status-info"
              >
                <p className="font-bold">Cierre ciego activo</p>
                <p className="mt-0.5">
                  Los saldos esperados están ocultos para tu rol durante el turno.
                </p>
              </div>
              <div className="flex justify-between rounded-md border border-line-subtle px-3 py-2.5 text-[13px]">
                <span className="text-ink-secondary">Ventas completadas</span>
                <strong className="text-ink-primary tabular-nums">
                  {liveFlow.resumen_ventas.ventas_completadas}
                </strong>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 tabular-nums sm:grid-cols-2">
              <div className="rounded-lg border border-line-subtle bg-canvas p-3.5">
                <p className="text-[12px] font-semibold text-ink-secondary">Efectivo Bs</p>
                <p className="text-[20px] font-bold text-brand-interactive">
                  {liveFlow.totales_ves.efectivo_esperado !== null
                    ? formatVES(liveFlow.totales_ves.efectivo_esperado)
                    : '—'}
                </p>
                <p className="mt-1 text-[11px] text-ink-secondary">
                  Otros:{' '}
                  {liveFlow.totales_ves.otros_metodos_neto !== null
                    ? formatVES(liveFlow.totales_ves.otros_metodos_neto)
                    : '—'}
                </p>
              </div>
              <div className="rounded-lg border border-line-subtle bg-canvas p-3.5">
                <p className="text-[12px] font-semibold text-ink-secondary">Efectivo USD</p>
                <p className="text-[20px] font-bold text-ink-primary">
                  {liveFlow.totales_usd.efectivo_esperado !== null
                    ? formatUSD(liveFlow.totales_usd.efectivo_esperado)
                    : '—'}
                </p>
                <p className="mt-1 text-[11px] text-ink-secondary">
                  Otros:{' '}
                  {liveFlow.totales_usd.otros_metodos_neto !== null
                    ? formatUSD(liveFlow.totales_usd.otros_metodos_neto)
                    : '—'}
                </p>
              </div>
              <div className="flex justify-between rounded-md border border-line-subtle px-3 py-2.5 text-[13px] sm:col-span-2">
                <span className="text-ink-secondary">Ventas completadas</span>
                <strong className="text-ink-primary">
                  {liveFlow.resumen_ventas.ventas_completadas}
                </strong>
              </div>
            </div>
          )}
        </div>
      </DialogShell>

      <ConfirmDialog
        isOpen={confirmClearOpen}
        title="Vaciar ticket actual"
        description={`Se quitarán los ${cart.length} ${cart.length === 1 ? 'producto' : 'productos'} cargados en el ticket actual. Esta acción no afecta el inventario.`}
        confirmLabel="Vaciar ticket"
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={() => {
          setCart([]);
          setActiveHeldTicketId(null);
          setActiveQuoteId(null);
          setActiveQuoteNumber(null);
          setConfirmClearOpen(false);
          showToast('Ticket vaciado', 'info');
          focusScanner();
        }}
      />

      <FormModal
        isOpen={quoteModalOpen}
        title="Guardar como presupuesto"
        subtitle="Emite una cotización bimonetaria con fecha de vigencia sin descontar inventario."
        onClose={() => {
          setQuoteModalOpen(false);
          focusScanner();
        }}
        onSubmit={handleSaveAsQuote}
        submitLabel="Guardar presupuesto"
        isSubmitting={savingQuote}
      >
        <InputField
          label="Válido hasta"
          type="date"
          value={quoteValidUntil}
          onChange={(e) => setQuoteValidUntil(e.target.value)}
          required
        />
        <InputField
          label="Notas (opcional)"
          maxLength={500}
          value={quoteNotes}
          onChange={(e) => setQuoteNotes(e.target.value)}
          placeholder="Ej. Precios sujetos a cambio según tasa BCV"
        />
      </FormModal>

      <ConfirmDialog
        isOpen={ticketToDiscard !== null}
        title="Descartar ticket en espera"
        description={`Se eliminará "${ticketToDiscard?.etiqueta || `Ticket #${ticketToDiscard?.id ?? ''}`}" de los pendientes en ${terminalCode}.`}
        confirmLabel="Descartar ticket"
        isConfirming={discardingTicket}
        onCancel={() => setTicketToDiscard(null)}
        onConfirm={() => void confirmDiscardTicket()}
      />

      <ReceiptPreviewModal
        sale={lastSale}
        onClose={() => {
          setLastSale(null);
          focusScanner();
        }}
      />
    </div>
  );
}
