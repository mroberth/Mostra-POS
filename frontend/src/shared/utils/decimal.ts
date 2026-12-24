/**
 * Aritmetica decimal exacta en el cliente basada en BigInt.
 * Garantiza respuesta 0 ms en caja sin errores de punto flotante (ej. 0.1 + 0.2 !== 0.3).
 */

function parseScaled(raw: string | number | null | undefined, scale: number): bigint {
  if (raw === null || raw === undefined) {
    return 0n;
  }
  const normalized =
    typeof raw === 'number'
      ? Number.isFinite(raw)
        ? raw.toFixed(Math.max(scale + 4, 6))
        : '0'
      : raw.trim().replace(',', '.');

  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(normalized);
  if (!match) {
    return 0n;
  }

  const negative = match[1] === '-';
  const intPart = match[2];
  const fracPart = match[3] ?? '';
  const padded = fracPart.padEnd(scale + 1, '0');
  const kept = padded.slice(0, scale);
  const nextDigit = padded.charCodeAt(scale) - 48;

  let value = BigInt(intPart + kept);
  if (nextDigit >= 5) {
    value += 1n;
  }

  return negative && value !== 0n ? -value : value;
}

function formatScaled(units: bigint, scale: number): string {
  const negative = units < 0n;
  const abs = negative ? -units : units;
  const digits = abs.toString().padStart(scale + 1, '0');
  if (scale === 0) {
    return negative && abs !== 0n ? `-${digits}` : digits;
  }
  const intPart = digits.slice(0, digits.length - scale);
  const fracPart = digits.slice(digits.length - scale);
  return `${negative && abs !== 0n ? '-' : ''}${intPart}.${fracPart}`;
}

function roundDivHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) {
    return 0n;
  }
  const negative = (numerator < 0n) !== (denominator < 0n);
  const absNum = numerator < 0n ? -numerator : numerator;
  const absDen = denominator < 0n ? -denominator : denominator;

  let quotient = absNum / absDen;
  const remainder = absNum % absDen;
  if (remainder * 2n >= absDen) {
    quotient += 1n;
  }
  return negative && quotient !== 0n ? -quotient : quotient;
}

function pow10(exp: number): bigint {
  return 10n ** BigInt(exp);
}

export function decAdd(a: string, b: string, scale = 2): string {
  return formatScaled(parseScaled(a, scale) + parseScaled(b, scale), scale);
}

export function decSub(a: string, b: string, scale = 2): string {
  return formatScaled(parseScaled(a, scale) - parseScaled(b, scale), scale);
}

export function decMul(a: string, b: string, scale = 2): string {
  const workScale = Math.max(scale, 4);
  const ua = parseScaled(a, workScale);
  const ub = parseScaled(b, workScale);
  const divisor = pow10(workScale * 2 - scale);
  return formatScaled(roundDivHalfUp(ua * ub, divisor), scale);
}

export function decDiv(a: string, b: string, scale = 4): string {
  const workScale = 6;
  const ua = parseScaled(a, workScale);
  const ub = parseScaled(b, workScale);
  if (ub === 0n) {
    return formatScaled(0n, scale);
  }
  return formatScaled(roundDivHalfUp(ua * pow10(scale), ub), scale);
}

export function decToVes(usd: string, bcvRate: string, scale = 2): string {
  return decMul(usd, bcvRate, scale);
}

export function decToUsd(ves: string, bcvRate: string, scale = 2): string {
  return decDiv(ves, bcvRate, scale);
}

export function decCompare(a: string, b: string, scale = 4): number {
  const ua = parseScaled(a, scale);
  const ub = parseScaled(b, scale);
  if (ua < ub) return -1;
  if (ua > ub) return 1;
  return 0;
}

export function decRound(a: string, scale = 2): string {
  return formatScaled(parseScaled(a, scale), scale);
}

export function decIsPositive(a: string, scale = 4): boolean {
  return parseScaled(a, scale) > 0n;
}

export function decIsNegative(a: string, scale = 4): boolean {
  return parseScaled(a, scale) < 0n;
}

export function decIsZero(a: string, scale = 4): boolean {
  return parseScaled(a, scale) === 0n;
}
