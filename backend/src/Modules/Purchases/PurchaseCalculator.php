<?php

declare(strict_types=1);

namespace PosCore\Modules\Purchases;

use PosCore\Core\Money\Decimal;

/**
 * Calculos exactos con bcmath para facturas de compra y recalculo opcional de precios Detal/Mayor (COM-02).
 */
final class PurchaseCalculator
{
    /**
     * @param list<array{cantidad: string, costo_unitario_usd: string, tasa_impuesto: string}> $lines
     * @return array{
     *   lineas: list<array{base_usd: string, iva_usd: string, total_usd: string}>,
     *   subtotal_usd: string,
     *   impuesto_iva_usd: string,
     *   total_usd: string,
     *   subtotal_ves: string,
     *   impuesto_iva_ves: string,
     *   total_ves: string
     * }
     */
    public static function calculateInvoice(array $lines, string $bcvRate): array
    {
        $subtotalUsd = '0.00';
        $taxUsd = '0.00';
        $calculatedLines = [];

        foreach ($lines as $line) {
            $qty = Decimal::roundHalfUp($line['cantidad'], Decimal::QTY_SCALE);
            $unitCost = Decimal::roundHalfUp($line['costo_unitario_usd'], Decimal::RATE_SCALE);
            $taxRate = Decimal::roundHalfUp($line['tasa_impuesto'], Decimal::RATE_SCALE);

            $lineBase = Decimal::mul($qty, $unitCost, Decimal::MONEY_SCALE);
            $lineTax = Decimal::isPositive($taxRate, Decimal::RATE_SCALE)
                ? Decimal::mul($lineBase, Decimal::div($taxRate, '100', 6), Decimal::MONEY_SCALE)
                : '0.00';
            $lineTotal = Decimal::add($lineBase, $lineTax, Decimal::MONEY_SCALE);

            $subtotalUsd = Decimal::add($subtotalUsd, $lineBase, Decimal::MONEY_SCALE);
            $taxUsd = Decimal::add($taxUsd, $lineTax, Decimal::MONEY_SCALE);

            $calculatedLines[] = [
                'base_usd' => $lineBase,
                'iva_usd' => $lineTax,
                'total_usd' => $lineTotal,
            ];
        }

        $totalUsd = Decimal::add($subtotalUsd, $taxUsd, Decimal::MONEY_SCALE);

        return [
            'lineas' => $calculatedLines,
            'subtotal_usd' => $subtotalUsd,
            'impuesto_iva_usd' => $taxUsd,
            'total_usd' => $totalUsd,
            'subtotal_ves' => Decimal::toVes($subtotalUsd, $bcvRate, Decimal::MONEY_SCALE),
            'impuesto_iva_ves' => Decimal::toVes($taxUsd, $bcvRate, Decimal::MONEY_SCALE),
            'total_ves' => Decimal::toVes($totalUsd, $bcvRate, Decimal::MONEY_SCALE),
        ];
    }

    /**
     * Recalcula precio de venta desde costo unitario USD aplicando porcentaje de recargo (markup).
     */
    public static function applyMarkup(string $unitCostUsd, string $markupPercent): string
    {
        $factor = Decimal::add('1.000000', Decimal::div($markupPercent, '100', 6), 6);
        return Decimal::mul($unitCostUsd, $factor, Decimal::RATE_SCALE);
    }
}
