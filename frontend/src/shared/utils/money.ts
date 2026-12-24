/**
 * Utilidades centrales de formato monetario bimonetario (USD / VES).
 * Prohibido formatear montos ad-hoc en JSX o usar punto flotante impreciso.
 */

function normalizeDecimalParts(
  raw: string | number,
  scale: number,
): { negative: boolean; intDigits: string; fracDigits: string } {
  const str =
    typeof raw === 'number'
      ? Number.isFinite(raw)
        ? raw.toFixed(Math.max(scale + 4, 6))
        : '0'
      : raw.trim();

  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(str);
  if (!match) {
    return {
      negative: false,
      intDigits: '0',
      fracDigits: '0'.repeat(scale),
    };
  }

  const isNegative = match[1] === '-';
  const rawInt = match[2].replace(/^0+(?=\d)/, '') || '0';
  const rawFrac = match[3] ?? '';

  const paddedFrac = rawFrac.padEnd(scale + 1, '0');
  const keptFrac = paddedFrac.slice(0, scale);
  const nextDigit = paddedFrac.charCodeAt(scale) - 48;

  let scaledUnits = BigInt(rawInt + keptFrac);
  if (nextDigit >= 5) {
    scaledUnits += 1n;
  }

  if (scaledUnits === 0n) {
    return {
      negative: false,
      intDigits: '0',
      fracDigits: '0'.repeat(scale),
    };
  }

  const digits = scaledUnits.toString().padStart(scale + 1, '0');
  const intDigits = scale > 0 ? digits.slice(0, digits.length - scale) : digits;
  const fracDigits = scale > 0 ? digits.slice(digits.length - scale) : '';

  return { negative: isNegative, intDigits, fracDigits };
}

function groupThousands(intDigits: string, separator: string): string {
  return intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
}

/**
 * Formatea un monto en dolares estadounidenses con estandar venezolano (ej. "$12,50", "$1.250,50").
 */
export function formatUSD(value: string | number): string {
  const { negative, intDigits, fracDigits } = normalizeDecimalParts(value, 2);
  const grouped = groupThousands(intDigits, '.');
  const sign = negative ? '-' : '';
  return `${sign}$${grouped},${fracDigits}`;
}

/**
 * Formatea un costo unitario en USD a 4 decimales exactos con estandar venezolano (ej. "$0,0450", "$1,1500").
 */
export function formatUnitCostUSD(value: string | number): string {
  const { negative, intDigits, fracDigits } = normalizeDecimalParts(value, 4);
  const grouped = groupThousands(intDigits, '.');
  const sign = negative ? '-' : '';
  return `${sign}$${grouped},${fracDigits}`;
}

/**
 * Formatea un monto en bolivares venezolanos (ej. "Bs. 625,00", "Bs. 1.250,50").
 */
export function formatVES(value: string | number): string {
  const { negative, intDigits, fracDigits } = normalizeDecimalParts(value, 2);
  const grouped = groupThousands(intDigits, '.');
  const sign = negative ? '-' : '';
  return `${sign}Bs. ${grouped},${fracDigits}`;
}

/**
 * Formatea una tasa de cambio BCV a 4 decimales (ej. "Bs. 52,1893").
 */
export function formatRateBCV(value: string | number): string {
  const { negative, intDigits, fracDigits } = normalizeDecimalParts(value, 4);
  const grouped = groupThousands(intDigits, '.');
  const sign = negative ? '-' : '';
  return `${sign}Bs. ${grouped},${fracDigits}`;
}
