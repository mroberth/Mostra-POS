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
      : raw.trim().replace(',', '.');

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

/** Formatea USD con estándar venezolano: punto miles, coma decimal (ej. "$1.428,50"). */
export function formatUSD(value: string | number): string {
  const { negative, intDigits, fracDigits } = normalizeDecimalParts(value, 2);
  const grouped = groupThousands(intDigits, '.');
  const sign = negative ? '-' : '';
  return `${sign}$${grouped},${fracDigits}`;
}

/** Formatea costo unitario USD a 4 decimales exactos con estándar venezolano (ej. "$0,0450", "$1,1500"). */
export function formatUnitCostUSD(value: string | number): string {
  const { negative, intDigits, fracDigits } = normalizeDecimalParts(value, 4);
  const grouped = groupThousands(intDigits, '.');
  const sign = negative ? '-' : '';
  return `${sign}$${grouped},${fracDigits}`;
}

/** Formatea Bolivares con estandar venezolano (ej. "Bs. 57.140,00"). */
export function formatVES(value: string | number): string {
  const { negative, intDigits, fracDigits } = normalizeDecimalParts(value, 2);
  const grouped = groupThousands(intDigits, '.');
  const sign = negative ? '-' : '';
  return `${sign}Bs. ${grouped},${fracDigits}`;
}

/** Formatea tasa BCV a 2 decimales visibles en barras compactas (ej. "Bs. 40,00"). */
export function formatRateBCVCompact(value: string | number): string {
  const { negative, intDigits, fracDigits } = normalizeDecimalParts(value, 2);
  const grouped = groupThousands(intDigits, '.');
  const sign = negative ? '-' : '';
  return `${sign}Bs. ${grouped},${fracDigits}`;
}

/** Formatea tasa BCV a 4 decimales exactos (ej. "Bs. 52,1893"). */
export function formatRateBCV(value: string | number): string {
  const { negative, intDigits, fracDigits } = normalizeDecimalParts(value, 4);
  const grouped = groupThousands(intDigits, '.');
  const sign = negative ? '-' : '';
  return `${sign}Bs. ${grouped},${fracDigits}`;
}
