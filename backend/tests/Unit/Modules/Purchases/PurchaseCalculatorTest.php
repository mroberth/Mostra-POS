<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Purchases;

use PHPUnit\Framework\TestCase;
use PosCore\Modules\Purchases\PurchaseCalculator;

final class PurchaseCalculatorTest extends TestCase
{
    public function testCalculatesPurchaseInvoiceTotalsInUsdAndVes(): void
    {
        $totals = PurchaseCalculator::calculateInvoice([
            [
                'cantidad' => '10.000',
                'costo_unitario_usd' => '2.5000',
                'tasa_impuesto' => '16.0000',
            ],
            [
                'cantidad' => '4.000',
                'costo_unitario_usd' => '5.0000',
                'tasa_impuesto' => '0.0000',
            ],
        ], '50.0000');

        self::assertSame('25.00', $totals['lineas'][0]['base_usd']);
        self::assertSame('4.00', $totals['lineas'][0]['iva_usd']);
        self::assertSame('29.00', $totals['lineas'][0]['total_usd']);

        self::assertSame('45.00', $totals['subtotal_usd']);
        self::assertSame('4.00', $totals['impuesto_iva_usd']);
        self::assertSame('49.00', $totals['total_usd']);

        self::assertSame('2250.00', $totals['subtotal_ves']);
        self::assertSame('200.00', $totals['impuesto_iva_ves']);
        self::assertSame('2450.00', $totals['total_ves']);
    }

    public function testRecalculatesUnitPricesWithExactMarkup(): void
    {
        self::assertSame('13.0000', PurchaseCalculator::applyMarkup('10.0000', '30.00'));
        self::assertSame('11.5000', PurchaseCalculator::applyMarkup('10.0000', '15.00'));
    }
}
