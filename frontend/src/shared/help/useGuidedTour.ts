import { useCallback, useEffect, useRef } from 'react';
import { driver, type Config, type DriveStep, type Driver } from 'driver.js';
import 'driver.js/dist/driver.css';
import './driver-theme.css';
import { filterTourStepsByRole, getScreenGuide } from './catalog';
import { markTourSeen } from './tourStorage';
import type { HelpScreenId, UserRoleCode } from './types';

function isElementVisible(selector: string): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  const style = window.getComputedStyle(el);
  return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
}

function restoreScannerFocus(): void {
  if (typeof window === 'undefined') return;
  if (!window.matchMedia('(pointer: fine)').matches) return;
  const scanner = document.querySelector<HTMLInputElement>('[data-scanner-input="true"]');
  if (scanner && !scanner.disabled) {
    scanner.focus();
  }
}

export interface UseGuidedTourOptions {
  screenId: HelpScreenId;
  roleCode: UserRoleCode;
  userId?: number | null;
}

export function useGuidedTour({ screenId, roleCode, userId }: UseGuidedTourOptions) {
  const driverRef = useRef<Driver | null>(null);

  const stopTour = useCallback(() => {
    if (driverRef.current) {
      driverRef.current.destroy();
      driverRef.current = null;
    }
  }, []);

  // Destruir recorrido si el usuario cambia de pantalla
  useEffect(() => {
    return () => {
      stopTour();
    };
  }, [screenId, stopTour]);

  const startTour = useCallback((): boolean => {
    stopTour();

    const guide = getScreenGuide(screenId);
    const roleSteps = filterTourStepsByRole(guide.tourSteps, roleCode);
    const steps: DriveStep[] = roleSteps
      .filter((step) => isElementVisible(step.element))
      .map((step) => ({
        element: step.element,
        popover: {
          title: step.title,
          description: step.description,
          side: step.side,
          align: step.align,
        },
      }));

    if (steps.length === 0) {
      return false;
    }

    const config: Config = {
      showProgress: true,
      animate: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      allowClose: true,
      overlayColor: 'var(--overlay)',
      overlayOpacity: 0.72,
      stagePadding: 6,
      stageRadius: 8,
      popoverClass: 'mostra-tour-popover',
      nextBtnText: 'Siguiente',
      prevBtnText: 'Anterior',
      doneBtnText: 'Entendido',
      progressText: '{{current}} de {{total}}',
      steps,
      onDestroyed: () => {
        markTourSeen(userId, screenId);
        driverRef.current = null;
        window.requestAnimationFrame(restoreScannerFocus);
      },
    };

    const instance = driver(config);
    driverRef.current = instance;
    instance.drive();
    return true;
  }, [roleCode, screenId, stopTour, userId]);

  const countAvailableSteps = useCallback((): number => {
    const guide = getScreenGuide(screenId);
    return filterTourStepsByRole(guide.tourSteps, roleCode).filter((step) =>
      isElementVisible(step.element),
    ).length;
  }, [roleCode, screenId]);

  return { startTour, stopTour, countAvailableSteps };
}
