import {
  decCompare,
  decIsPositive,
  decMul,
  decRound,
  decSub,
  decToUsd,
  decToVes,
} from '../../shared/utils/decimal';
import { formatUSD, formatVES } from '../../shared/utils/money';

export type CashRoundingStep = 0 | 1 | 5 | 10;

export interface ChangeSuggestionLeg {
  metodo_pago: 'efectivo_usd' | 'efectivo_ves';
  moneda: 'USD' | 'VES';
  monto: string;
}

export interface ChangeSuggestion {
  id: string;
  label: string;
  detail?: string;
  legs: ChangeSuggestionLeg[];
}

function floorWholeUnits(raw: string): bigint {
  const rounded = decRound(raw, 2);
  const dot = rounded.indexOf('.');
  const intPart = dot >= 0 ? rounded.slice(0, dot) : rounded;
  const parsed = intPart.startsWith('-') ? 0n : BigInt(intPart || '0');
  return parsed < 0n ? 0n : parsed;
}

export function applyVesCashRounding(amountVes: string, step: CashRoundingStep): {
  roundedVes: string;
  diffVes: string;
} {
  const normalized = decRound(amountVes, 2);
  if (step === 0 || !decIsPositive(normalized, 2)) {
    return { roundedVes: normalized, diffVes: '0.00' };
  }
  const whole = floorWholeUnits(normalized);
  const stepBig = BigInt(step);
  const floored = (whole / stepBig) * stepBig;
  const roundedVes = `${floored.toString()}.00`;
  const diffVes = decSub(normalized, roundedVes, 2);
  return { roundedVes, diffVes };
}

/**
 * Sugiere combinaciones practicas de vuelto (USD / Bs / Mixto) usando aritmetica decimal exacta.
 * Respeta el efectivo USD disponible en caja cuando se conoce (nunca sugiere mas dolares de los disponibles).
 */
export function buildChangeSuggestions(params: {
  unassignedVes: string;
  bcvRate: string;
  roundingStepVes?: CashRoundingStep;
  availableDrawerUsd?: string | null;
}): ChangeSuggestion[] {
  const { unassignedVes, bcvRate, roundingStepVes = 0, availableDrawerUsd = null } = params;
  if (!decIsPositive(unassignedVes, 2) || !decIsPositive(bcvRate, 4)) {
    return [];
  }

  const exactVes = decRound(unassignedVes, 2);
  const exactUsd = decToUsd(exactVes, bcvRate, 2);
  const suggestions: ChangeSuggestion[] = [];

  // 1) Mixto optimo: dolares enteros (limitados a lo disponible en caja) + resto en Bs
  const idealWholeUsd = floorWholeUnits(exactUsd);
  let chosenWholeUsd = idealWholeUsd;

  if (availableDrawerUsd !== null && decCompare(availableDrawerUsd, '0.00', 2) >= 0) {
    const availWhole = floorWholeUnits(availableDrawerUsd);
    if (availWhole < chosenWholeUsd) {
      chosenWholeUsd = availWhole;
    }
  }

  if (chosenWholeUsd > 0n) {
    const usdStr = `${chosenWholeUsd.toString()}.00`;
    const usdEqVes = decToVes(usdStr, bcvRate, 2);
    const remVesRaw = decSub(exactVes, usdEqVes, 2);

    if (decIsPositive(remVesRaw, 2)) {
      const { roundedVes: remVes, diffVes } = applyVesCashRounding(remVesRaw, roundingStepVes);
      const legs: ChangeSuggestionLeg[] = [
        { metodo_pago: 'efectivo_usd', moneda: 'USD', monto: usdStr },
      ];
      if (decIsPositive(remVes, 2)) {
        legs.push({ metodo_pago: 'efectivo_ves', moneda: 'VES', monto: remVes });
      }
      suggestions.push({
        id: 'mixed',
        label: decIsPositive(remVes, 2)
          ? `Mixto: ${formatUSD(usdStr)} + ${formatVES(remVes)}`
          : `Todo USD: ${formatUSD(usdStr)}`,
        detail: decIsPositive(diffVes, 2)
          ? `Redondeo efectivo Bs (${roundingStepVes}): -${formatVES(diffVes)}`
          : undefined,
        legs,
      });
    }
  }

  // 2) Todo en efectivo Bs (con redondeo opcional si esta configurado)
  const { roundedVes: fullVesRounded, diffVes: fullDiff } = applyVesCashRounding(
    exactVes,
    roundingStepVes,
  );
  if (decIsPositive(fullVesRounded, 2)) {
    suggestions.push({
      id: 'all_ves',
      label: `Todo Bs: ${formatVES(fullVesRounded)}`,
      detail: decIsPositive(fullDiff, 2)
        ? `Redondeo ${roundingStepVes} Bs (-${formatVES(fullDiff)})`
        : undefined,
      legs: [{ metodo_pago: 'efectivo_ves', moneda: 'VES', monto: fullVesRounded }],
    });
  }

  // 3) Todo en USD (si alcanza el efectivo USD en caja o si se desconoce por cierre ciego)
  const canUseAllUsd =
    decIsPositive(exactUsd, 2) &&
    (availableDrawerUsd === null || decCompare(availableDrawerUsd, exactUsd, 2) >= 0);

  if (canUseAllUsd) {
    const roundedBackVes = decMul(exactUsd, bcvRate, 2);
    const alreadyMixedSame =
      suggestions.some(
        (s) => s.legs.length === 1 && s.legs[0].moneda === 'USD' && s.legs[0].monto === exactUsd,
      );
    if (!alreadyMixedSame && decIsPositive(roundedBackVes, 2)) {
      suggestions.push({
        id: 'all_usd',
        label: `Todo USD: ${formatUSD(exactUsd)}`,
        legs: [{ metodo_pago: 'efectivo_usd', moneda: 'USD', monto: exactUsd }],
      });
    }
  }

  return suggestions;
}
