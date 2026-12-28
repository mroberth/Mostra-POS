/**
 * Utilidades compartidas de formato venezolano (punto miles, coma decimal, fechas DD/MM/AAAA)
 * y parseo estricto de entradas numéricas sin aritmética de punto flotante.
 */

export function parseFlexibleDecimalInput(
  raw: string,
  maxScale: number,
): string | null {
  const clean = raw.trim();
  if (clean === '') {
    return null;
  }

  let normalized = clean;
  if (clean.includes(',')) {
    if (!/^\d{1,3}(\.\d{3})*(,\d+)?$|^\d+(,\d+)?$/.test(clean)) {
      return null;
    }
    normalized = clean.replace(/\./g, '').replace(',', '.');
  } else if ((clean.match(/\./g) ?? []).length > 1) {
    return null;
  }

  if (!/^\d+(\.\d+)?$/.test(normalized)) {
    return null;
  }

  const dotIdx = normalized.indexOf('.');
  if (dotIdx !== -1 && normalized.length - dotIdx - 1 > maxScale) {
    return null;
  }

  return normalized;
}

export function formatDecimalVE(raw: string | number | null | undefined, scale = 2): string {
  if (raw === null || raw === undefined) {
    return `0,${'0'.repeat(scale)}`;
  }
  const str = String(raw).trim().replace(',', '.');
  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(str);
  if (!match) {
    return `0,${'0'.repeat(scale)}`;
  }

  const negative = match[1] === '-';
  const rawInt = match[2].replace(/^0+(?=\d)/, '') || '0';
  const rawFrac = match[3] ?? '';
  const padded = rawFrac.padEnd(scale + 1, '0');
  const kept = padded.slice(0, scale);
  const nextDigit = padded.charCodeAt(scale) - 48;

  let units = BigInt(rawInt + kept);
  if (nextDigit >= 5) {
    units += 1n;
  }

  if (units === 0n) {
    return scale > 0 ? `0,${'0'.repeat(scale)}` : '0';
  }

  const digits = units.toString().padStart(scale + 1, '0');
  const intDigits = scale > 0 ? digits.slice(0, digits.length - scale) : digits;
  const fracDigits = scale > 0 ? digits.slice(digits.length - scale) : '';
  const grouped = intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const sign = negative ? '-' : '';
  return scale > 0 ? `${sign}${grouped},${fracDigits}` : `${sign}${grouped}`;
}

export function formatQtyDisplay(raw: string | number | null | undefined): string {
  const str = String(raw ?? '0').trim().replace(',', '.');
  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(str);
  if (!match) return '0';
  const sign = match[1] === '-' ? '-' : '';
  const rawInt = match[2].replace(/^0+(?=\d)/, '') || '0';
  const intPart = rawInt.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fracPart = (match[3] ?? '').replace(/0+$/, '');
  return fracPart ? `${sign}${intPart},${fracPart}` : `${sign}${intPart}`;
}

export function formatDateVE(isoDate: string | null | undefined): string {
  if (!isoDate) {
    return '—';
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) {
    return isoDate;
  }
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function formatPercentVE(raw: string | number | null | undefined, scale = 2): string {
  return `${formatDecimalVE(raw, scale)}%`;
}

export function formatDateTimeVE(timestamp: string | null | undefined): string {
  if (!timestamp) {
    return '—';
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(timestamp.trim());
  if (!match) {
    return timestamp;
  }
  const hour24 = parseInt(match[4], 10);
  const suffix = hour24 >= 12 ? 'p. m.' : 'a. m.';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${match[3]}/${match[2]}/${match[1]} ${String(hour12).padStart(2, '0')}:${match[5]} ${suffix}`;
}
