/**
 * Identidad visual dinámica por comercio (PER-02).
 * Solo sustituye los tokens permitidos por DMR Stack brand-tokens.md §4:
 * --brand-primary, --brand-primary-hover, --brand-primary-fg,
 * --brand-interactive, --brand-accent, --brand-accent-fg,
 * --brand-accent-soft, --brand-tint y --hero-bg.
 */

export interface MerchantBrandPalette {
  usar_paleta_personalizada: boolean;
  color_primario: string;
  color_acento: string;
  color_interactivo: string;
  fg_primario?: string;
  fg_acento?: string;
}

export interface PaletteEvaluation {
  normalizedPrimary: string;
  normalizedAccent: string;
  normalizedInteractive: string;
  fgPrimary: string;
  fgAccent: string;
  contrastPrimary: number;
  contrastAccent: number;
  contrastInteractive: number;
  meetsWcagAa: boolean;
  errors: Record<string, string>;
}

const DEFAULT_LIGHT_PRIMARY = '#0A1136';
const DEFAULT_LIGHT_ACCENT = '#26D3B4';
const DEFAULT_LIGHT_INTERACTIVE = '#008BA5';
const WHITE = '#FFFFFF';
const NAVY = '#0A1136';

const MANAGED_CSS_VARS = [
  '--brand-primary',
  '--brand-primary-hover',
  '--brand-primary-fg',
  '--brand-interactive',
  '--brand-accent',
  '--brand-accent-fg',
  '--brand-accent-soft',
  '--brand-tint',
  '--hero-bg',
] as const;

export function normalizeHexColor(raw: string): string | null {
  const clean = raw.trim().toUpperCase();
  if (/^#[0-9A-F]{6}$/.test(clean)) return clean;
  if (/^[0-9A-F]{6}$/.test(clean)) return `#${clean}`;
  const short = /^#?([0-9A-F])([0-9A-F])([0-9A-F])$/.exec(clean);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  return null;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const norm = normalizeHexColor(hex) ?? DEFAULT_LIGHT_PRIMARY;
  return {
    r: parseInt(norm.slice(1, 3), 16),
    g: parseInt(norm.slice(3, 5), 16),
    b: parseInt(norm.slice(5, 7), 16),
  };
}

function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const linearize = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

export function pickForeground(bgHex: string): string {
  return contrastRatio(bgHex, NAVY) >= contrastRatio(bgHex, WHITE) ? NAVY : WHITE;
}

function shiftBrightness(hex: string, factor: number): string {
  const { r, g, b } = hexToRgb(hex);
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const nr = clamp(r * factor);
  const ng = clamp(g * factor);
  const nb = clamp(b * factor);
  return `#${nr.toString(16).padStart(2, '0')}${ng.toString(16).padStart(2, '0')}${nb.toString(16).padStart(2, '0')}`.toUpperCase();
}

function toSoftRgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function evaluateBrandPalette(
  primaryRaw: string,
  accentRaw: string,
  interactiveRaw: string,
): PaletteEvaluation {
  const primary = normalizeHexColor(primaryRaw) ?? DEFAULT_LIGHT_PRIMARY;
  const accent = normalizeHexColor(accentRaw) ?? DEFAULT_LIGHT_ACCENT;
  const interactive = normalizeHexColor(interactiveRaw) ?? DEFAULT_LIGHT_INTERACTIVE;

  const fgPrimary = pickForeground(primary);
  const fgAccent = pickForeground(accent);
  const contrastPrimary = contrastRatio(primary, fgPrimary);
  const contrastAccent = contrastRatio(accent, fgAccent);
  const contrastInteractive = contrastRatio(interactive, WHITE);

  const errors: Record<string, string> = {};
  if (contrastPrimary < 4.5) {
    errors['marca.color_primario'] = `Contraste ${contrastPrimary.toFixed(2)}:1 (mínimo WCAG AA: 4.5:1).`;
  }
  if (contrastAccent < 4.5) {
    errors['marca.color_acento'] = `Contraste ${contrastAccent.toFixed(2)}:1 (mínimo WCAG AA: 4.5:1).`;
  }
  if (contrastInteractive < 3.0) {
    errors['marca.color_interactivo'] = `Muy claro sobre fondo blanco (${contrastInteractive.toFixed(2)}:1; mínimo 3.0:1).`;
  }

  return {
    normalizedPrimary: primary,
    normalizedAccent: accent,
    normalizedInteractive: interactive,
    fgPrimary,
    fgAccent,
    contrastPrimary,
    contrastAccent,
    contrastInteractive,
    meetsWcagAa: Object.keys(errors).length === 0,
    errors,
  };
}

export function applyMerchantBrandTheme(palette?: MerchantBrandPalette | null): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  if (!palette || !palette.usar_paleta_personalizada) {
    for (const cssVar of MANAGED_CSS_VARS) {
      root.style.removeProperty(cssVar);
    }
    return;
  }

  const evalResult = evaluateBrandPalette(
    palette.color_primario,
    palette.color_acento,
    palette.color_interactivo,
  );
  if (!evalResult.meetsWcagAa) {
    for (const cssVar of MANAGED_CSS_VARS) {
      root.style.removeProperty(cssVar);
    }
    return;
  }

  const isDark = root.getAttribute('data-theme') === 'dark';
  const primaryHex = isDark ? evalResult.normalizedAccent : evalResult.normalizedPrimary;
  const primaryFg = isDark ? evalResult.fgAccent : evalResult.fgPrimary;
  const hoverFactor = relativeLuminance(primaryHex) < 0.2 ? 1.25 : 0.88;

  root.style.setProperty('--brand-primary', primaryHex);
  root.style.setProperty('--brand-primary-hover', shiftBrightness(primaryHex, hoverFactor));
  root.style.setProperty('--brand-primary-fg', primaryFg);
  root.style.setProperty('--brand-interactive', evalResult.normalizedInteractive);
  root.style.setProperty('--brand-accent', evalResult.normalizedAccent);
  root.style.setProperty('--brand-accent-fg', evalResult.fgAccent);
  root.style.setProperty('--brand-accent-soft', toSoftRgba(evalResult.normalizedAccent, isDark ? 0.16 : 0.12));
  root.style.setProperty('--brand-tint', toSoftRgba(evalResult.normalizedInteractive, isDark ? 0.14 : 0.1));
  root.style.setProperty(
    '--hero-bg',
    isDark ? shiftBrightness(evalResult.normalizedPrimary, 0.72) : evalResult.normalizedPrimary,
  );
}
