/**
 * Decodificador offline de códigos EAN-13 de balanzas electrónicas (COM-04).
 * Estándar comercial Venezuela / GS1 uso interno (prefijos 20–29):
 * - Prefijos 20–24: peso variable  (PP IIIII WWWWW C) -> gramos / 1000 = kg
 * - Prefijos 25–29: precio variable (PP IIIII VVVVV C) -> monto con 2 decimales
 */

export interface DecodedScaleBarcode {
  raw: string;
  prefix: string;
  plu: string;
  mode: 'peso' | 'precio';
  /** Peso en kg (string con 3 decimales exactos) cuando mode === 'peso' */
  weightKg: string | null;
  /** Valor monetario codificado (string con 2 decimales) cuando mode === 'precio' */
  encodedPrice: string | null;
}

export function isValidEan13CheckDigit(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const digit = parseInt(code[i], 10);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  const expected = (10 - (sum % 10)) % 10;
  return expected === parseInt(code[12], 10);
}

export function decodeScaleEan13(rawCode: string): DecodedScaleBarcode | null {
  const clean = rawCode.trim();
  if (!/^\d{13}$/.test(clean)) return null;

  const prefixNum = parseInt(clean.slice(0, 2), 10);
  if (prefixNum < 20 || prefixNum > 29) return null;
  if (!isValidEan13CheckDigit(clean)) return null;

  const prefix = clean.slice(0, 2);
  const plu = clean.slice(2, 7);
  const payload = clean.slice(7, 12);
  const payloadInt = parseInt(payload, 10);
  if (payloadInt <= 0) return null;

  if (prefixNum <= 24) {
    const whole = Math.floor(payloadInt / 1000);
    const frac = String(payloadInt % 1000).padStart(3, '0');
    return {
      raw: clean,
      prefix,
      plu,
      mode: 'peso',
      weightKg: `${whole}.${frac}`,
      encodedPrice: null,
    };
  }

  const whole = Math.floor(payloadInt / 100);
  const frac = String(payloadInt % 100).padStart(2, '0');
  return {
    raw: clean,
    prefix,
    plu,
    mode: 'precio',
    weightKg: null,
    encodedPrice: `${whole}.${frac}`,
  };
}
