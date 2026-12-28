import type { ProductItem } from '../../shared/api/catalogApi';
import type { CartLine, PaymentEntry, PriceMode } from '../../shared/api/salesApi';
import {
  decAdd,
  decCompare,
  decDiv,
  decIsPositive,
  decMul,
  decRound,
  decSub,
  decToUsd,
  decToVes,
} from '../../shared/utils/decimal';

export interface CalculatedLine {
  product: ProductItem;
  cantidad: string;
  rawCantidad: string;
  rawDescuento: string;
  tarifa_aplicada: 'detal' | 'mayor';
  precio_unitario_usd: string;
  precio_unitario_ves: string;
  subtotal_usd: string;
  descuento_usd: string;
  iva_usd: string;
  total_usd: string;
  subtotal_ves: string;
  descuento_ves: string;
  iva_ves: string;
  total_ves: string;
  sin_stock: boolean;
}

export interface CalculatedCart {
  lines: CalculatedLine[];
  subtotal_usd: string;
  descuento_usd: string;
  iva_usd: string;
  total_sin_igtf_usd: string;
  subtotal_ves: string;
  descuento_ves: string;
  iva_ves: string;
  total_sin_igtf_ves: string;
}

export function resolveUnitPrice(
  product: ProductItem,
  cantidad: string,
  forcedMode: PriceMode,
): { tarifa: 'detal' | 'mayor'; precio_unitario_usd: string } {
  const retail = decRound(product.precio_detal_usd, 4);
  const wholesale = product.precio_mayor_usd ? decRound(product.precio_mayor_usd, 4) : null;
  const minQty = product.cantidad_minima_mayor ? decRound(product.cantidad_minima_mayor, 3) : null;

  if (forcedMode === 'mayor' && wholesale !== null) {
    return { tarifa: 'mayor', precio_unitario_usd: wholesale };
  }

  if (
    forcedMode === 'auto' &&
    wholesale !== null &&
    minQty !== null &&
    decIsPositive(minQty, 3) &&
    decCompare(cantidad, minQty, 3) >= 0
  ) {
    return { tarifa: 'mayor', precio_unitario_usd: wholesale };
  }

  return { tarifa: 'detal', precio_unitario_usd: retail };
}

export function resolveCatalogDisplayPrice(
  product: ProductItem,
  globalMode: PriceMode,
  bcvRate: string | null,
): { tarifa: 'detal' | 'mayor'; isFixedVes: boolean; unitUsd: string; unitVes: string | null } {
  const { tarifa, precio_unitario_usd: resolvedUsd } = resolveUnitPrice(
    product,
    '1.000',
    globalMode,
  );
  const isFixedVes = Boolean(product.es_precio_fijo_ves && product.precio_fijo_ves);
  const hasRate = Boolean(bcvRate && decIsPositive(bcvRate, 4));

  if (isFixedVes && product.precio_fijo_ves) {
    const unitVes = decRound(product.precio_fijo_ves, 2);
    const unitUsd = hasRate && bcvRate ? decToUsd(unitVes, bcvRate, 2) : decRound(resolvedUsd, 2);
    return { tarifa, isFixedVes: true, unitUsd, unitVes };
  }

  const unitUsd = decRound(resolvedUsd, 2);
  const unitVes = hasRate && bcvRate ? decToVes(unitUsd, bcvRate, 2) : product.precio_detal_ves;
  return { tarifa, isFixedVes: false, unitUsd, unitVes };
}

export function calculateCart(
  cart: CartLine[],
  bcvRate: string | null,
  globalMode: PriceMode,
): CalculatedCart {
  const safeRate = bcvRate && decIsPositive(bcvRate, 4) ? bcvRate : '1.0000';
  let subtotalUsd = '0.00';
  let descuentoUsd = '0.00';
  let ivaUsd = '0.00';
  let subtotalVes = '0.00';
  let descuentoVes = '0.00';
  let ivaVes = '0.00';

  const lines: CalculatedLine[] = cart.map((entry) => {
    const qty = decRound(entry.cantidad, 3);
    const effectiveMode: PriceMode = entry.tarifa_forzada === 'auto' ? globalMode : entry.tarifa_forzada;
    const { tarifa, precio_unitario_usd: resolvedUsd } = resolveUnitPrice(
      entry.product,
      qty,
      effectiveMode,
    );

    const isFixedVes = Boolean(entry.product.es_precio_fijo_ves && entry.product.precio_fijo_ves);
    const unitVes = isFixedVes
      ? decRound(entry.product.precio_fijo_ves ?? '0.00', 4)
      : decToVes(resolvedUsd, safeRate, 4);
    const unitUsd = isFixedVes ? decToUsd(unitVes, safeRate, 4) : resolvedUsd;

    const lineSubUsd = decMul(unitUsd, qty, 2);
    const rawDisc = decRound(entry.descuento_usd || '0.00', 2);
    const lineDiscUsd =
      decCompare(rawDisc, lineSubUsd, 2) > 0
        ? lineSubUsd
        : decCompare(rawDisc, '0.00', 2) < 0
          ? '0.00'
          : rawDisc;

    const baseUsd = decSub(lineSubUsd, lineDiscUsd, 2);
    const taxRate = entry.product.impuesto_tasa || '0.0000';
    const taxFactor = decIsPositive(taxRate, 4) ? decDiv(taxRate, '100', 6) : '0.000000';
    const lineIvaUsd = decIsPositive(taxRate, 4) ? decMul(baseUsd, taxFactor, 2) : '0.00';
    const lineTotalUsd = decAdd(baseUsd, lineIvaUsd, 2);

    const lineSubVes = isFixedVes ? decMul(unitVes, qty, 2) : decToVes(lineSubUsd, safeRate, 2);
    const lineDiscVes = decIsPositive(lineDiscUsd, 2) ? decToVes(lineDiscUsd, safeRate, 2) : '0.00';
    const safeDiscVes = decCompare(lineDiscVes, lineSubVes, 2) > 0 ? lineSubVes : lineDiscVes;
    const baseVes = decSub(lineSubVes, safeDiscVes, 2);
    const lineIvaVes = decIsPositive(taxRate, 4) ? decMul(baseVes, taxFactor, 2) : '0.00';
    const lineTotalVes = decAdd(baseVes, lineIvaVes, 2);

    subtotalUsd = decAdd(subtotalUsd, lineSubUsd, 2);
    descuentoUsd = decAdd(descuentoUsd, lineDiscUsd, 2);
    ivaUsd = decAdd(ivaUsd, lineIvaUsd, 2);

    subtotalVes = decAdd(subtotalVes, lineSubVes, 2);
    descuentoVes = decAdd(descuentoVes, safeDiscVes, 2);
    ivaVes = decAdd(ivaVes, lineIvaVes, 2);

    const remainingStock = decSub(entry.product.stock_actual || '0.000', qty, 3);
    const sinStock = entry.product.controla_inventario && decCompare(remainingStock, '0.000', 3) < 0;

    return {
      product: entry.product,
      cantidad: qty,
      rawCantidad: entry.cantidad,
      rawDescuento: entry.descuento_usd,
      tarifa_aplicada: tarifa,
      precio_unitario_usd: unitUsd,
      precio_unitario_ves: unitVes,
      subtotal_usd: lineSubUsd,
      descuento_usd: lineDiscUsd,
      iva_usd: lineIvaUsd,
      total_usd: lineTotalUsd,
      subtotal_ves: lineSubVes,
      descuento_ves: safeDiscVes,
      iva_ves: lineIvaVes,
      total_ves: lineTotalVes,
      sin_stock: sinStock,
    };
  });

  const totalSinIgtfUsd = decAdd(decSub(subtotalUsd, descuentoUsd, 2), ivaUsd, 2);
  const totalSinIgtfVes = decAdd(decSub(subtotalVes, descuentoVes, 2), ivaVes, 2);

  return {
    lines,
    subtotal_usd: subtotalUsd,
    descuento_usd: descuentoUsd,
    iva_usd: ivaUsd,
    total_sin_igtf_usd: totalSinIgtfUsd,
    subtotal_ves: subtotalVes,
    descuento_ves: descuentoVes,
    iva_ves: ivaVes,
    total_sin_igtf_ves: totalSinIgtfVes,
  };
}

export function calculatePaymentTotals(
  totalBeforeIgtfUsd: string,
  totalBeforeIgtfVes: string,
  bcvRate: string,
  payments: PaymentEntry[],
  changes: PaymentEntry[],
  igtfEnabled: boolean,
  igtfRatePercent: string,
) {
  let paidUsd = '0.00';
  let paidVes = '0.00';
  let paidEqVes = '0.00';

  for (const p of payments) {
    const amt = decRound(p.monto || '0.00', 2);
    if (!decIsPositive(amt, 2)) continue;
    if (p.moneda === 'USD') {
      paidUsd = decAdd(paidUsd, amt, 2);
      paidEqVes = decAdd(paidEqVes, decToVes(amt, bcvRate, 2), 2);
    } else {
      paidVes = decAdd(paidVes, amt, 2);
      paidEqVes = decAdd(paidEqVes, amt, 2);
    }
  }

  let changeUsd = '0.00';
  let changeVes = '0.00';
  let changeEqVes = '0.00';

  for (const c of changes) {
    const amt = decRound(c.monto || '0.00', 2);
    if (!decIsPositive(amt, 2)) continue;
    if (c.moneda === 'USD') {
      changeUsd = decAdd(changeUsd, amt, 2);
      changeEqVes = decAdd(changeEqVes, decToVes(amt, bcvRate, 2), 2);
    } else {
      changeVes = decAdd(changeVes, amt, 2);
      changeEqVes = decAdd(changeEqVes, amt, 2);
    }
  }

  let baseIgtfUsd = '0.00';
  let igtfUsd = '0.00';
  let igtfVes = '0.00';

  if (igtfEnabled && decIsPositive(igtfRatePercent, 2) && decIsPositive(paidUsd, 2)) {
    const netUsd = decSub(paidUsd, changeUsd, 2);
    if (decIsPositive(netUsd, 2)) {
      baseIgtfUsd = decCompare(netUsd, totalBeforeIgtfUsd, 2) < 0 ? netUsd : totalBeforeIgtfUsd;
      igtfUsd = decMul(baseIgtfUsd, decDiv(igtfRatePercent, '100', 6), 2);
      igtfVes = decToVes(igtfUsd, bcvRate, 2);
    }
  }

  const totalUsd = decAdd(totalBeforeIgtfUsd, igtfUsd, 2);
  const totalVes = decAdd(totalBeforeIgtfVes, igtfVes, 2);
  const diffVes = decSub(paidEqVes, totalVes, 2);
  const missingVes = decCompare(diffVes, '0.00', 2) < 0 ? decSub(totalVes, paidEqVes, 2) : '0.00';
  const missingUsd = decIsPositive(missingVes, 2) ? decToUsd(missingVes, bcvRate, 2) : '0.00';
  const excessVes = decCompare(diffVes, '0.00', 2) > 0 ? diffVes : '0.00';
  const excessUsd = decIsPositive(excessVes, 2) ? decToUsd(excessVes, bcvRate, 2) : '0.00';
  const unassignedChangeVes =
    decCompare(excessVes, changeEqVes, 2) > 0 ? decSub(excessVes, changeEqVes, 2) : '0.00';
  const unassignedChangeUsd = decIsPositive(unassignedChangeVes, 2)
    ? decToUsd(unassignedChangeVes, bcvRate, 2)
    : '0.00';
  // Tolerancia de 0.01 Bs alineada con backend (SaleCalculator.php)
  const hasUnassignedChange = decCompare(unassignedChangeVes, '0.01', 2) > 0;
  const excessiveChange = decCompare(changeEqVes, decAdd(excessVes, '0.01', 2), 2) > 0;

  return {
    baseIgtfUsd,
    igtfUsd,
    igtfVes,
    totalUsd,
    totalVes,
    paidUsd,
    paidVes,
    paidEqVes,
    changeUsd,
    changeVes,
    changeEqVes,
    missingVes,
    missingUsd,
    excessVes,
    excessUsd,
    unassignedChangeVes,
    unassignedChangeUsd,
    hasUnassignedChange,
    excessiveChange,
    isCovered:
      decIsPositive(paidEqVes, 2) &&
      decCompare(missingVes, '0.00', 2) === 0 &&
      !excessiveChange &&
      !hasUnassignedChange,
  };
}
