import { driver, type Config, type DriveStep } from 'driver.js';
import 'driver.js/dist/driver.css';
import './driver-theme.css';
import type { HelpScreenId, HelpTourStep } from './types';

const SEEN_TOURS_STORAGE_KEY = 'mostra_v2_tours_seen';

function getUserStorageScope(userKey: string | null | undefined): string {
  return (userKey ?? 'anon').trim().toLowerCase() || 'anon';
}

export function loadSeenTours(userKey?: string | null): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SEEN_TOURS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const list = parsed?.[getUserStorageScope(userKey)];
    if (!Array.isArray(list)) return [];
    return list.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

export function saveSeenTour(tourId: string, userKey?: string | null): string[] {
  if (typeof window === 'undefined') return [];
  const scope = getUserStorageScope(userKey);
  try {
    const raw = window.localStorage.getItem(SEEN_TOURS_STORAGE_KEY);
    const parsed: Record<string, string[]> =
      raw && typeof JSON.parse(raw) === 'object' ? JSON.parse(raw) : {};
    const current = Array.isArray(parsed[scope]) ? parsed[scope] : [];
    const next = current.includes(tourId) ? current : [...current, tourId];
    parsed[scope] = next;
    window.localStorage.setItem(SEEN_TOURS_STORAGE_KEY, JSON.stringify(parsed));
    return next;
  } catch {
    return [];
  }
}

function isElementVisible(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function restorePosScannerFocus(screenId: HelpScreenId | null, fallbackEl: Element | null) {
  window.setTimeout(() => {
    if (screenId === 'caja') {
      const scanner = document.querySelector('[data-tour="pos-search"] input');
      if (scanner instanceof HTMLInputElement) {
        scanner.focus();
        return;
      }
    }
    if (fallbackEl instanceof HTMLElement && document.body.contains(fallbackEl)) {
      fallbackEl.focus();
    }
  }, 40);
}

export interface RunTourOptions {
  screenId: HelpScreenId;
  steps: HelpTourStep[];
  focusTarget?: string;
  onComplete?: () => void;
}

/**
 * Ejecuta un recorrido spotlight de driver.js usando exclusivamente elementos visibles en el DOM.
 * Devuelve true si pudo iniciar al menos un paso.
 */
export function runGuidedTour({
  screenId,
  steps,
  focusTarget,
  onComplete,
}: RunTourOptions): boolean {
  if (typeof window === 'undefined') return false;

  const previousActive = document.activeElement;

  const filtered = focusTarget
    ? steps.filter((s) => s.target === focusTarget)
    : steps;

  const candidates = filtered.length > 0 ? filtered : steps;
  const visibleSteps: DriveStep[] = [];

  for (const step of candidates) {
    const el = document.querySelector(step.target);
    if (!isElementVisible(el)) continue;
    visibleSteps.push({
      element: el,
      popover: {
        title: step.title,
        description: step.description,
        side: step.side,
        align: step.align ?? 'start',
      },
    });
  }

  // Fallback directo si un FAQ apunta a un selector puntual fuera de los tourSteps
  if (visibleSteps.length === 0 && focusTarget) {
    const el = document.querySelector(focusTarget);
    if (isElementVisible(el)) {
      visibleSteps.push({
        element: el,
        popover: {
          title: 'Aquí está esta opción',
          description: 'Puedes interactuar directamente con esta zona al cerrar la guía.',
          side: 'bottom',
          align: 'start',
        },
      });
    }
  }

  if (visibleSteps.length === 0) {
    return false;
  }

  const isSingleFocus = visibleSteps.length === 1;

  const config: Config = {
    showProgress: !isSingleFocus,
    progressText: '{{current}} de {{total}}',
    nextBtnText: isSingleFocus ? 'Entendido' : 'Siguiente',
    prevBtnText: 'Anterior',
    doneBtnText: 'Listo',
    allowClose: true,
    animate: true,
    stagePadding: 6,
    stageRadius: 10,
    popoverClass: 'mostra-tour-popover',
    overlayOpacity: 0.56,
    steps: visibleSteps,
    onDestroyed: () => {
      onComplete?.();
      restorePosScannerFocus(screenId, previousActive);
    },
  };

  const tourObj = driver(config);
  tourObj.drive();
  return true;
}
