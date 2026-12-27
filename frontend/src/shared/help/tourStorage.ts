import type { HelpScreenId } from './types';

function storageKey(userId: number | null | undefined): string {
  return `pos_core_tours_seen_${userId ?? 'anon'}`;
}

export function getSeenTours(userId: number | null | undefined): HelpScreenId[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is HelpScreenId => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

export function hasSeenTour(userId: number | null | undefined, screenId: HelpScreenId): boolean {
  return getSeenTours(userId).includes(screenId);
}

export function markTourSeen(userId: number | null | undefined, screenId: HelpScreenId): void {
  if (typeof window === 'undefined') return;
  try {
    const current = new Set(getSeenTours(userId));
    current.add(screenId);
    window.localStorage.setItem(storageKey(userId), JSON.stringify(Array.from(current)));
  } catch {
    // Ignorar errores de almacenamiento (modo privado / cuota llena)
  }
}
