import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from '../../modules/auth/AuthContext';
import { useRouter } from '../router/Router';
import { HELP_SCREEN_GUIDES, resolveHelpScreenId } from './catalog';
import type { HelpFaqItem, HelpRole, HelpScreenId, HelpTabId } from './types';
import { loadSeenTours, runGuidedTour, saveSeenTour } from './useGuidedTour';

export interface HelpContextValue {
  isOpen: boolean;
  activeTab: HelpTabId;
  setActiveTab: (tab: HelpTabId) => void;
  role: HelpRole;
  currentScreenId: HelpScreenId;
  seenTours: string[];
  openHelp: (tab?: HelpTabId, initialQuery?: string) => void;
  closeHelp: () => void;
  toggleHelp: () => void;
  searchSeed: string;
  clearSearchSeed: () => void;
  startTour: (screenId?: HelpScreenId, focusTarget?: string) => void;
  launchFaqAction: (faq: HelpFaqItem) => void;
}

const HelpContext = createContext<HelpContextValue | null>(null);

function normalizeRole(rawRole: string | undefined | null): HelpRole {
  if (rawRole === 'admin') return 'admin';
  if (rawRole === 'soporte') return 'soporte';
  return 'cajero';
}

function canRoleAccessPath(role: HelpRole, path: string): boolean {
  if (path === '/login' || path === '/configurar') return true;
  if (role === 'admin') return true;
  if (role === 'soporte') return path === '/diagnostico';
  // cajero solo puede ir a /caja
  return path === '/caja' || path.startsWith('/caja/');
}

export function HelpProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { pathname, navigate } = useRouter();

  const role = normalizeRole(user?.rol_codigo);
  const userKey = user?.nombre_usuario ?? 'anon';
  const currentScreenId = useMemo(() => resolveHelpScreenId(pathname), [pathname]);

  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<HelpTabId>('screen');
  const [searchSeed, setSearchSeed] = useState('');
  const [seenTours, setSeenTours] = useState<string[]>(() => loadSeenTours(userKey));

  const pendingTourRef = useRef<{
    screenId: HelpScreenId;
    focusTarget?: string;
    attempts: number;
  } | null>(null);

  useEffect(() => {
    setSeenTours(loadSeenTours(userKey));
  }, [userKey]);

  const restoreFocusAfterClose = useCallback(() => {
    if (currentScreenId === 'caja') {
      window.setTimeout(() => {
        const scanner = document.querySelector('[data-tour="pos-search"] input');
        if (scanner instanceof HTMLInputElement) {
          scanner.focus();
        }
      }, 40);
    }
  }, [currentScreenId]);

  const openHelp = useCallback((tab?: HelpTabId, initialQuery?: string) => {
    if (tab) {
      setActiveTab(tab);
    } else {
      setActiveTab('screen');
    }
    if (typeof initialQuery === 'string') {
      setSearchSeed(initialQuery);
    }
    setIsOpen(true);
  }, []);

  const closeHelp = useCallback(() => {
    setIsOpen(false);
    restoreFocusAfterClose();
  }, [restoreFocusAfterClose]);

  const toggleHelp = useCallback(() => {
    setIsOpen((prev) => {
      if (prev) {
        restoreFocusAfterClose();
        return false;
      }
      setActiveTab('screen');
      return true;
    });
  }, [restoreFocusAfterClose]);

  const clearSearchSeed = useCallback(() => setSearchSeed(''), []);

  const runTourForScreen = useCallback(
    (screenId: HelpScreenId, focusTarget?: string): boolean => {
      const guide = HELP_SCREEN_GUIDES[screenId];
      if (!guide || (!focusTarget && guide.tourSteps.length === 0)) {
        return false;
      }
      return runGuidedTour({
        screenId,
        steps: guide.tourSteps,
        focusTarget,
        onComplete: () => {
          if (!focusTarget) {
            setSeenTours(saveSeenTour(screenId, userKey));
          }
        },
      });
    },
    [userKey],
  );

  // Ejecutar tour pendiente cuando la navegación termina y el lazy chunk monta en el DOM
  useEffect(() => {
    const pending = pendingTourRef.current;
    if (!pending) return;

    let cancelled = false;
    const tryRun = () => {
      if (cancelled || !pendingTourRef.current) return;
      const started = runTourForScreen(pending.screenId, pending.focusTarget);
      if (started) {
        pendingTourRef.current = null;
        return;
      }
      pending.attempts += 1;
      if (pending.attempts < 10) {
        window.setTimeout(tryRun, 120);
      } else {
        pendingTourRef.current = null;
      }
    };

    const timer = window.setTimeout(tryRun, 140);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pathname, runTourForScreen]);

  const startTour = useCallback(
    (screenId?: HelpScreenId, focusTarget?: string) => {
      const targetScreen = screenId ?? currentScreenId;
      setIsOpen(false);
      window.setTimeout(() => {
        runTourForScreen(targetScreen, focusTarget);
      }, 90);
    },
    [currentScreenId, runTourForScreen],
  );

  const launchFaqAction = useCallback(
    (faq: HelpFaqItem) => {
      setIsOpen(false);

      const targetPath = faq.navigateTo;
      const targetScreen = faq.screenId ?? currentScreenId;
      const canNavigate = targetPath && canRoleAccessPath(role, targetPath);

      if (canNavigate && targetPath !== pathname) {
        pendingTourRef.current = {
          screenId: targetScreen,
          focusTarget: faq.focusTarget,
          attempts: 0,
        };
        navigate(targetPath);
        return;
      }

      if (targetScreen === currentScreenId) {
        window.setTimeout(() => {
          runTourForScreen(targetScreen, faq.focusTarget);
        }, 90);
      }
    },
    [currentScreenId, navigate, pathname, role, runTourForScreen],
  );

  // Atajo global F1 (no choca con F2, F4, F6, F8, F10 ni Esc)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'F1') {
        event.preventDefault();
        toggleHelp();
        return;
      }
      if (event.key === 'Escape' && isOpen) {
        // Solo cerrar si no hay un tour de driver.js activo encima
        if (!document.querySelector('.driver-active')) {
          event.stopPropagation();
          closeHelp();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeHelp, isOpen, toggleHelp]);

  const value = useMemo<HelpContextValue>(
    () => ({
      isOpen,
      activeTab,
      setActiveTab,
      role,
      currentScreenId,
      seenTours,
      openHelp,
      closeHelp,
      toggleHelp,
      searchSeed,
      clearSearchSeed,
      startTour,
      launchFaqAction,
    }),
    [
      activeTab,
      clearSearchSeed,
      closeHelp,
      currentScreenId,
      isOpen,
      launchFaqAction,
      openHelp,
      role,
      searchSeed,
      seenTours,
      startTour,
      toggleHelp,
    ],
  );

  return <HelpContext.Provider value={value}>{children}</HelpContext.Provider>;
}

export function useHelp(): HelpContextValue {
  const ctx = useContext(HelpContext);
  if (!ctx) {
    throw new Error('useHelp debe usarse dentro de HelpProvider');
  }
  return ctx;
}
