<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Receivables;

use PHPUnit\Framework\TestCase;
use PosCore\Modules\Receivables\ReceivableCalculator;

final class ReceivableCalculatorTest extends TestCase
{
    public function testConvertsVesPaymentToIndexedUsdAtPaymentDayRate(): void
    {
        $converted = ReceivableCalculator::convertPaymentAmount('500.00', 'VES', '50.0000');

        self::assertSame('10.00', $converted['monto_usd']);
        self::assertSame('500.00', $converted['monto_ves']);
    }

    public function testConvertsUsdPaymentToVesAtPaymentDayRate(): void
    {
        $converted = ReceivableCalculator::convertPaymentAmount('12.50', 'USD', '52.4000');

        self::assertSame('12.50', $converted['monto_usd']);
        self::assertSame('655.00', $converted['monto_ves']);
    }

    public function testAppliesPartialAndFullPaymentsToBalance(): void
    {
        $partial = ReceivableCalculator::applyPaymentToBalance('100.00', '35.25');
        self::assertSame('64.75', $partial['nuevo_saldo_usd']);
        self::assertSame('parcial', $partial['estado']);

        $full = ReceivableCalculator::applyPaymentToBalance('64.75', '64.75');
        self::assertSame('0.00', $full['nuevo_saldo_usd']);
        self::assertSame('pagada', $full['estado']);
    }

    public function testCalculatesIvaAndIslrRetentionsWithExactBcmath(): void
    {
        $iva75 = ReceivableCalculator::calculateRetention('16.00', '75.00', '50.0000');
        self::assertSame('12.00', $iva75['monto_retenido_usd']);
        self::assertSame('600.00', $iva75['monto_retenido_ves']);

        $iva100 = ReceivableCalculator::calculateRetention('16.00', '100.00', '50.0000');
        self::assertSame('16.00', $iva100['monto_retenido_usd']);
        self::assertSame('800.00', $iva100['monto_retenido_ves']);

        $islr2 = ReceivableCalculator::calculateRetention('250.00', '2.00', '52.0000');
        self::assertSame('5.00', $islr2['monto_retenido_usd']);
        self::assertSame('260.00', $islr2['monto_retenido_ves']);
    }
}
