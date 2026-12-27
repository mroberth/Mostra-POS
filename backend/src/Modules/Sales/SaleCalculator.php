<?php

declare(strict_types=1);

namespace PosCore\Modules\Sales;

use InvalidArgumentException;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Core\Money\Decimal;
use PosCore\Modules\Catalog\CatalogService;

/**
 * Motor puro de calculo financiero bimonetario (USD / VES) para ventas, impuestos y vueltos mixtos.
 * 100% bcmath; cero operadores flotantes. Diseñado para ser unit-testeado sin base de datos.
 */
final class SaleCalculator
{
    /** @var array<string, 'VES'|'USD'> */
    public const array PAYMENT_METHOD_CURRENCY = [
        'efectivo_ves' => 'VES',
        'debito' => 'VES',
        'credito' => 'VES',
        'pago_movil' => 'VES',
        'biopago' => 'VES',
        'efectivo_usd' => 'USD',
        'zelle' => 'USD',
    ];

    /**
     * @param list<array{
     *   product: array<string, mixed>,
     *   cantidad: string,
     *   tarifa_forzada?: 'auto'|'detal'|'mayor',
     *   descuento_usd?: string
     * }> $rawLines
     * @param list<array{
     *   metodo_pago: string,
     *   moneda?: string,
     *   monto: string,
     *   referencia?: string|null
     * }> $rawPayments
     * @param list<array{
     *   metodo_pago: string,
     *   moneda?: string,
     *   monto: string,
     *   referencia?: string|null
     * }> $rawChanges
     * @return array{
     *   tasa_bcv: string,
     *   modo_tarifa: 'detal'|'mayor'|'mixto',
     *   lineas: list<array<string, mixed>>,
     *   pagos: list<array<string, mixed>>,
     *   vueltos: list<array<string, mixed>>,
     *   totales: array<string, string>
     * }
     */
    public static function calculate(
        array $rawLines,
        array $rawPayments,
        array $rawChanges,
        string $bcvRate,
        bool $igtfEnabled,
        string $igtfRatePercent,
        string $globalMode = 'auto',
    ): array {
        if ($rawLines === []) {
            throw new ValidationException('La venta debe contener al menos un producto.');
        }

        if ($rawPayments === []) {
            throw new ValidationException('Debes registrar al menos un metodo de pago.');
        }

        Decimal::validateDecimal($bcvRate);
        if (!Decimal::isPositive($bcvRate, Decimal::RATE_SCALE)) {
            throw new DomainException('No existe una tasa BCV vigente valida para calcular la venta.', 422, 'MISSING_EXCHANGE_RATE');
        }
        $rate = Decimal::roundHalfUp($bcvRate, Decimal::RATE_SCALE);

        $normalizedIgtfPercent = $igtfEnabled ? Decimal::roundHalfUp($igtfRatePercent, Decimal::MONEY_SCALE) : '0.00';

        $lines = [];
        $subtotalUsd = '0.00';
        $totalDiscountUsd = '0.00';
        $totalIvaUsd = '0.00';
        $subtotalVes = '0.00';
        $totalDiscountVes = '0.00';
        $totalIvaVes = '0.00';
        $hasRetail = false;
        $hasWholesale = false;

        foreach ($rawLines as $idx => $entry) {
            $product = $entry['product'];
            $qtyRaw = str_replace(',', '.', trim((string) $entry['cantidad']));
            try {
                Decimal::validateDecimal($qtyRaw);
            } catch (InvalidArgumentException) {
                throw new ValidationException("Cantidad invalida en la linea " . ($idx + 1) . '.');
            }
            $qty = Decimal::roundHalfUp($qtyRaw, Decimal::QTY_SCALE);
            if (!Decimal::isPositive($qty, Decimal::QTY_SCALE)) {
                throw new ValidationException("La cantidad en la linea " . ($idx + 1) . ' debe ser mayor a cero.');
            }

            $allowDecimal = (bool) ($product['permite_cantidad_decimal'] ?? false);
            if (!$allowDecimal && !Decimal::equals($qty, Decimal::roundHalfUp($qty, 0), Decimal::QTY_SCALE)) {
                throw new ValidationException(
                    sprintf('El producto "%s" no permite cantidades decimales.', (string) ($product['nombre'] ?? '')),
                );
            }

            $forcedMode = $entry['tarifa_forzada'] ?? $globalMode;
            if (!in_array($forcedMode, ['auto', 'detal', 'mayor'], true)) {
                $forcedMode = 'auto';
            }

            $priceResolution = CatalogService::resolveUnitPriceUsd($product, $qty, $forcedMode);
            $tier = $priceResolution['tarifa'];
            if ($tier === 'mayor') {
                $hasWholesale = true;
            } else {
                $hasRetail = true;
            }

            $taxRate = Decimal::roundHalfUp((string) ($product['impuesto_tasa'] ?? '0.0000'), Decimal::RATE_SCALE);
            $isFixedVes = (bool) ($product['es_precio_fijo_ves'] ?? false)
                && isset($product['precio_fijo_ves'])
                && is_string($product['precio_fijo_ves']);

            if ($isFixedVes) {
                $unitPriceVes = Decimal::roundHalfUp((string) $product['precio_fijo_ves'], Decimal::RATE_SCALE);
                $unitPriceUsd = Decimal::toUsd($unitPriceVes, $rate, Decimal::RATE_SCALE);
            } else {
                $unitPriceUsd = $priceResolution['precio_unitario_usd'];
                $unitPriceVes = Decimal::toVes($unitPriceUsd, $rate, Decimal::RATE_SCALE);
            }

            $lineSubtotalUsd = Decimal::mul($unitPriceUsd, $qty, Decimal::MONEY_SCALE);
            $lineDiscountUsdRaw = str_replace(',', '.', trim((string) ($entry['descuento_usd'] ?? '0.00')));
            try {
                Decimal::validateDecimal($lineDiscountUsdRaw);
            } catch (InvalidArgumentException) {
                throw new ValidationException('Descuento invalido en la linea ' . ($idx + 1) . '.');
            }
            $lineDiscountUsd = Decimal::roundHalfUp($lineDiscountUsdRaw, Decimal::MONEY_SCALE);

            if (Decimal::isNegative($lineDiscountUsd, Decimal::MONEY_SCALE)) {
                throw new ValidationException('El descuento no puede ser negativo en la linea ' . ($idx + 1) . '.');
            }
            if (Decimal::greaterThan($lineDiscountUsd, $lineSubtotalUsd, Decimal::MONEY_SCALE)) {
                throw new ValidationException(
                    sprintf('El descuento en "%s" excede el subtotal de la linea.', (string) ($product['nombre'] ?? '')),
                );
            }

            $taxableBaseUsd = Decimal::sub($lineSubtotalUsd, $lineDiscountUsd, Decimal::MONEY_SCALE);
            $lineIvaUsd = Decimal::isPositive($taxRate, Decimal::RATE_SCALE)
                ? Decimal::mul($taxableBaseUsd, Decimal::div($taxRate, '100', 6), Decimal::MONEY_SCALE)
                : '0.00';
            $lineTotalUsd = Decimal::add($taxableBaseUsd, $lineIvaUsd, Decimal::MONEY_SCALE);

            if ($isFixedVes) {
                $lineSubtotalVes = Decimal::mul($unitPriceVes, $qty, Decimal::MONEY_SCALE);
                $lineDiscountVes = Decimal::isPositive($lineDiscountUsd, Decimal::MONEY_SCALE)
                    ? Decimal::toVes($lineDiscountUsd, $rate, Decimal::MONEY_SCALE)
                    : '0.00';
                if (Decimal::greaterThan($lineDiscountVes, $lineSubtotalVes, Decimal::MONEY_SCALE)) {
                    $lineDiscountVes = $lineSubtotalVes;
                }
            } else {
                $lineSubtotalVes = Decimal::toVes($lineSubtotalUsd, $rate, Decimal::MONEY_SCALE);
                $lineDiscountVes = Decimal::toVes($lineDiscountUsd, $rate, Decimal::MONEY_SCALE);
            }

            $taxableBaseVes = Decimal::sub($lineSubtotalVes, $lineDiscountVes, Decimal::MONEY_SCALE);
            $lineIvaVes = Decimal::isPositive($taxRate, Decimal::RATE_SCALE)
                ? Decimal::mul($taxableBaseVes, Decimal::div($taxRate, '100', 6), Decimal::MONEY_SCALE)
                : '0.00';
            $lineTotalVes = Decimal::add($taxableBaseVes, $lineIvaVes, Decimal::MONEY_SCALE);

            $subtotalUsd = Decimal::add($subtotalUsd, $lineSubtotalUsd, Decimal::MONEY_SCALE);
            $totalDiscountUsd = Decimal::add($totalDiscountUsd, $lineDiscountUsd, Decimal::MONEY_SCALE);
            $totalIvaUsd = Decimal::add($totalIvaUsd, $lineIvaUsd, Decimal::MONEY_SCALE);

            $subtotalVes = Decimal::add($subtotalVes, $lineSubtotalVes, Decimal::MONEY_SCALE);
            $totalDiscountVes = Decimal::add($totalDiscountVes, $lineDiscountVes, Decimal::MONEY_SCALE);
            $totalIvaVes = Decimal::add($totalIvaVes, $lineIvaVes, Decimal::MONEY_SCALE);

            $lines[] = [
                'producto_id' => (int) $product['id'],
                'sku_producto_historico' => (string) $product['sku'],
                'nombre_producto_historico' => (string) $product['nombre'],
                'cantidad' => $qty,
                'tarifa_precio' => $tier,
                'costo_usd_historico' => Decimal::roundHalfUp((string) ($product['costo_usd'] ?? '0.0000'), Decimal::RATE_SCALE),
                'precio_unitario_usd' => $unitPriceUsd,
                'precio_unitario_ves' => $unitPriceVes,
                'descuento_usd' => $lineDiscountUsd,
                'descuento_ves' => $lineDiscountVes,
                'tasa_impuesto_historico' => $taxRate,
                'impuesto_iva_usd' => $lineIvaUsd,
                'impuesto_iva_ves' => $lineIvaVes,
                'total_linea_usd' => $lineTotalUsd,
                'total_linea_ves' => $lineTotalVes,
                'controla_inventario' => (bool) ($product['controla_inventario'] ?? true),
            ];
        }

        $saleMode = ($hasRetail && $hasWholesale) ? 'mixto' : ($hasWholesale ? 'mayor' : 'detal');

        $totalBeforeIgtfUsd = Decimal::add(Decimal::sub($subtotalUsd, $totalDiscountUsd, Decimal::MONEY_SCALE), $totalIvaUsd, Decimal::MONEY_SCALE);
        $totalBeforeIgtfVes = Decimal::add(Decimal::sub($subtotalVes, $totalDiscountVes, Decimal::MONEY_SCALE), $totalIvaVes, Decimal::MONEY_SCALE);

        // Validar y normalizar pagos recibidos
        $payments = [];
        $paidVes = '0.00';
        $paidUsd = '0.00';
        $paidTotalEqVes = '0.00';
        $hasVesPayment = false;
        $hasUsdPayment = false;

        foreach ($rawPayments as $idx => $p) {
            $normalized = self::normalizePaymentRow($p, 'pago', $rate, $idx);
            $payments[] = $normalized;
            $paidTotalEqVes = Decimal::add($paidTotalEqVes, $normalized['monto_equivalente_ves'], Decimal::MONEY_SCALE);
            if ($normalized['moneda'] === 'USD') {
                $paidUsd = Decimal::add($paidUsd, $normalized['monto'], Decimal::MONEY_SCALE);
                $hasUsdPayment = true;
            } else {
                $paidVes = Decimal::add($paidVes, $normalized['monto'], Decimal::MONEY_SCALE);
                $hasVesPayment = true;
            }
        }

        // Validar y normalizar vueltos entregados (en USD y/o VES)
        $changes = [];
        $changeVes = '0.00';
        $changeUsd = '0.00';
        $changeTotalEqVes = '0.00';

        foreach ($rawChanges as $idx => $c) {
            $normalized = self::normalizePaymentRow($c, 'vuelto', $rate, $idx);
            if (!in_array($normalized['metodo_pago'], ['efectivo_ves', 'efectivo_usd', 'pago_movil', 'zelle'], true)) {
                throw new ValidationException('Metodo de vuelto no permitido: ' . $normalized['metodo_pago']);
            }
            $changes[] = $normalized;
            $changeTotalEqVes = Decimal::add($changeTotalEqVes, $normalized['monto_equivalente_ves'], Decimal::MONEY_SCALE);
            if ($normalized['moneda'] === 'USD') {
                $changeUsd = Decimal::add($changeUsd, $normalized['monto'], Decimal::MONEY_SCALE);
            } else {
                $changeVes = Decimal::add($changeVes, $normalized['monto'], Decimal::MONEY_SCALE);
            }
        }

        // Calculo de IGTF solo sobre la porcion efectivamente pagada en divisas (restando vuelto en USD)
        $baseIgtfUsd = '0.00';
        $igtfUsd = '0.00';
        $igtfVes = '0.00';

        if ($igtfEnabled && Decimal::isPositive($normalizedIgtfPercent, Decimal::MONEY_SCALE) && Decimal::isPositive($paidUsd, Decimal::MONEY_SCALE)) {
            $netForeignCurrencyUsd = Decimal::sub($paidUsd, $changeUsd, Decimal::MONEY_SCALE);
            if (Decimal::isPositive($netForeignCurrencyUsd, Decimal::MONEY_SCALE)) {
                $baseIgtfUsd = Decimal::lessThan($netForeignCurrencyUsd, $totalBeforeIgtfUsd, Decimal::MONEY_SCALE)
                    ? $netForeignCurrencyUsd
                    : $totalBeforeIgtfUsd;
                $igtfUsd = Decimal::mul($baseIgtfUsd, Decimal::div($normalizedIgtfPercent, '100', 6), Decimal::MONEY_SCALE);
                $igtfVes = Decimal::toVes($igtfUsd, $rate, Decimal::MONEY_SCALE);
            }
        }

        // Marcar aplica_igtf en pagos USD si esta habilitado
        foreach ($payments as &$paymentRow) {
            $paymentRow['aplica_igtf'] = ($igtfEnabled && $paymentRow['moneda'] === 'USD' && Decimal::isPositive($igtfUsd, Decimal::MONEY_SCALE)) ? 1 : 0;
        }
        unset($paymentRow);

        $totalUsd = Decimal::add($totalBeforeIgtfUsd, $igtfUsd, Decimal::MONEY_SCALE);
        $totalVes = Decimal::add($totalBeforeIgtfVes, $igtfVes, Decimal::MONEY_SCALE);

        // Validar cobertura del pago sin permitir subpago
        $excessVes = Decimal::sub($paidTotalEqVes, $totalVes, Decimal::MONEY_SCALE);
        $pureUsdCovers = !$hasVesPayment && $hasUsdPayment && Decimal::compare($paidUsd, $totalUsd, Decimal::MONEY_SCALE) >= 0;
        $coveredVes = Decimal::compare($excessVes, '0.00', Decimal::MONEY_SCALE) >= 0;

        if (!$coveredVes && !$pureUsdCovers) {
            $missingVes = Decimal::sub($totalVes, $paidTotalEqVes, Decimal::MONEY_SCALE);
            throw new DomainException(
                'El monto pagado no cubre el total de la venta.',
                422,
                'INSUFFICIENT_PAYMENT',
                [
                    'total_usd' => $totalUsd,
                    'total_ves' => $totalVes,
                    'pagado_equivalente_ves' => $paidTotalEqVes,
                    'faltante_ves' => $missingVes,
                ],
            );
        }

        // Validar que el vuelto no exceda el excedente pagado (tolerancia de 0.01 Bs por redondeo bimonetario)
        $maxAllowedChangeVes = Decimal::add(
            Decimal::isNegative($excessVes, Decimal::MONEY_SCALE) ? '0.00' : $excessVes,
            '0.01',
            Decimal::MONEY_SCALE,
        );
        if (Decimal::greaterThan($changeTotalEqVes, $maxAllowedChangeVes, Decimal::MONEY_SCALE)) {
            throw new DomainException(
                'El monto del vuelto supera el excedente pagado por el cliente.',
                422,
                'EXCESSIVE_CHANGE',
                [
                    'excedente_ves' => Decimal::isNegative($excessVes, Decimal::MONEY_SCALE) ? '0.00' : $excessVes,
                    'vuelto_equivalente_ves' => $changeTotalEqVes,
                ],
            );
        }

        return [
            'tasa_bcv' => $rate,
            'modo_tarifa' => $saleMode,
            'lineas' => $lines,
            'pagos' => $payments,
            'vueltos' => $changes,
            'totales' => [
                'subtotal_usd' => $subtotalUsd,
                'descuento_usd' => $totalDiscountUsd,
                'impuesto_iva_usd' => $totalIvaUsd,
                'base_igtf_usd' => $baseIgtfUsd,
                'igtf_usd' => $igtfUsd,
                'total_usd' => $totalUsd,
                'subtotal_ves' => $subtotalVes,
                'descuento_ves' => $totalDiscountVes,
                'impuesto_iva_ves' => $totalIvaVes,
                'igtf_ves' => $igtfVes,
                'total_ves' => $totalVes,
                'total_pagado_ves' => $paidVes,
                'total_pagado_usd' => $paidUsd,
                'total_pagado_equivalente_ves' => $paidTotalEqVes,
                'total_vuelto_ves' => $changeVes,
                'total_vuelto_usd' => $changeUsd,
                'total_vuelto_equivalente_ves' => $changeTotalEqVes,
                'excedente_ves' => Decimal::isNegative($excessVes, Decimal::MONEY_SCALE) ? '0.00' : $excessVes,
            ],
        ];
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private static function normalizePaymentRow(array $row, string $operationType, string $rate, int $index): array
    {
        $method = trim((string) ($row['metodo_pago'] ?? ''));
        if (!isset(self::PAYMENT_METHOD_CURRENCY[$method])) {
            throw new ValidationException(
                sprintf('Metodo de %s invalido en la posicion %d: "%s".', $operationType, $index + 1, $method),
            );
        }

        $expectedCurrency = self::PAYMENT_METHOD_CURRENCY[$method];
        if (isset($row['moneda']) && trim((string) $row['moneda']) !== '') {
            $providedCurrency = strtoupper(trim((string) $row['moneda']));
            if ($providedCurrency !== $expectedCurrency) {
                throw new ValidationException(
                    sprintf('El metodo "%s" debe registrarse en %s.', $method, $expectedCurrency),
                );
            }
        }

        $amountRaw = str_replace(',', '.', trim((string) ($row['monto'] ?? '')));
        try {
            Decimal::validateDecimal($amountRaw);
        } catch (InvalidArgumentException) {
            throw new ValidationException(sprintf('Monto invalido en %s #%d.', $operationType, $index + 1));
        }

        $amount = Decimal::roundHalfUp($amountRaw, Decimal::MONEY_SCALE);
        if (!Decimal::isPositive($amount, Decimal::MONEY_SCALE)) {
            throw new ValidationException(sprintf('El monto en %s #%d debe ser mayor a cero.', $operationType, $index + 1));
        }

        $equivalentVes = $expectedCurrency === 'USD'
            ? Decimal::toVes($amount, $rate, Decimal::MONEY_SCALE)
            : $amount;

        $refRaw = isset($row['referencia']) ? trim((string) $row['referencia']) : '';
        $reference = $refRaw !== '' ? mb_substr($refRaw, 0, 100) : null;

        $bankRaw = isset($row['banco_codigo']) ? strtoupper(trim((string) $row['banco_codigo'])) : '';
        $bankCode = null;
        if ($bankRaw !== '') {
            if (preg_match('/^[A-Z0-9]{2,10}$/', $bankRaw) !== 1) {
                throw new ValidationException(
                    sprintf('Codigo de banco invalido en %s #%d (usa el codigo de 4 digitos, ej. 0102).', $operationType, $index + 1),
                );
            }
            $bankCode = $bankRaw;
        }

        $payerRaw = isset($row['dato_pagador']) ? trim((string) $row['dato_pagador']) : '';
        $payerData = $payerRaw !== '' ? mb_substr($payerRaw, 0, 100) : null;

        return [
            'tipo_operacion' => $operationType,
            'metodo_pago' => $method,
            'moneda' => $expectedCurrency,
            'monto' => $amount,
            'tasa_bcv' => $rate,
            'monto_equivalente_ves' => $equivalentVes,
            'aplica_igtf' => 0,
            'referencia' => $reference,
            'banco_codigo' => $bankCode,
            'dato_pagador' => $payerData,
        ];
    }
}
