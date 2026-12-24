<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Core\Money;

use DivisionByZeroError;
use InvalidArgumentException;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use PosCore\Core\Money\Decimal;

final class DecimalTest extends TestCase
{
    public function testEliminatesFloatingPointPrecisionDriftInAdditionAndSubtraction(): void
    {
        // En IEEE-754 float: 0.1 + 0.2 = 0.30000000000000004
        self::assertSame('0.30', Decimal::add('0.1', '0.2', 2));
        self::assertSame('0.3000', Decimal::add('0.1', '0.2', 4));

        // En IEEE-754 float: 19.99 - 19.98 = 0.010000000000001563
        self::assertSame('0.01', Decimal::sub('19.99', '19.98', 2));

        // Montos grandes dentro de DECIMAL(14,2)
        self::assertSame('999999999999.99', Decimal::add('999999999900.49', '99.50', 2));
        self::assertSame('-5.25', Decimal::sub('10.00', '15.25', 2));
    }

    #[DataProvider('halfUpRoundingProvider')]
    public function testSymmetricAccountingHalfUpRounding(string $input, int $scale, string $expected): void
    {
        self::assertSame($expected, Decimal::roundHalfUp($input, $scale));
    }

    /**
     * @return iterable<string, array{string, int, string}>
     */
    public static function halfUpRoundingProvider(): iterable
    {
        // Casos clasicos donde round(float, 2, PHP_ROUND_HALF_UP) falla en IEEE-754
        yield '1.005 rounds up to 1.01' => ['1.005', 2, '1.01'];
        yield '35.855 rounds up to 35.86' => ['35.855', 2, '35.86'];
        yield '2.675 rounds up to 2.68' => ['2.675', 2, '2.68'];

        // Regla estricta half-up: solo >= 5 en el siguiente digito sube
        yield '12.345 rounds up to 12.35' => ['12.345', 2, '12.35'];
        yield '12.344999 stays 12.34' => ['12.344999', 2, '12.34'];
        yield '99.995 carries over to 100.00' => ['99.995', 2, '100.00'];
        yield 'scale 0 half-up 0.5 to 1' => ['0.5', 0, '1'];
        yield 'scale 0 below half 0.49 to 0' => ['0.49', 0, '0'];
        yield 'scale 4 unit cost rounding' => ['3.14155', 4, '3.1416'];

        // Simetria contable en negativos y prevencion de "-0.00"
        yield 'negative -12.345 rounds symmetrically to -12.35' => ['-12.345', 2, '-12.35'];
        yield 'negative -1.005 rounds symmetrically to -1.01' => ['-1.005', 2, '-1.01'];
        yield 'negative tiny fraction avoids -0.00' => ['-0.004', 2, '0.00'];
        yield 'negative zero normalized to 0.00' => ['-0.00', 2, '0.00'];
    }

    public function testMultiplicationAndDivisionWithDecimalQuantitiesAndCosts(): void
    {
        // Producto pesable: 1.250 kg * $3.9900/kg = $4.9875 -> $4.99 a escala 2
        self::assertSame('4.9875', Decimal::mul('1.250', '3.9900', 4));
        self::assertSame('4.99', Decimal::mul('1.250', '3.9900', 2));

        // Calculo de IVA 16% sobre base $12.50 = $2.00
        self::assertSame('2.00', Decimal::mul('12.50', '0.16', 2));

        // Calculo de IGTF 3% sobre $15.35 = 0.4605 -> $0.46
        self::assertSame('0.46', Decimal::mul('15.35', '0.03', 2));

        // Division con redondeo half-up: 100 / 3 = 33.3333... y 200 / 3 = 66.6666... -> 66.67
        self::assertSame('33.3333', Decimal::div('100', '3', 4));
        self::assertSame('66.67', Decimal::div('200', '3', 2));
    }

    public function testBimonetaryConversionsUsdAndVesAtOfficialBcvRates(): void
    {
        $bcvRate = '52.1893'; // DECIMAL(14,4)

        // $12.50 * 52.1893 = 652.36625 -> Bs. 652.37
        $vesTotal = Decimal::toVes('12.50', $bcvRate);
        self::assertSame('652.37', $vesTotal);

        // Simulacion de pago mixto con vuelto mixto:
        // Compra de $12.50, cliente entrega billete de $20.00 -> vuelto total = $7.50
        // Cajero entrega $5.00 en efectivo USD + resto ($2.50) en efectivo VES
        $totalSaleUsd = '12.50';
        $paidUsd = '20.00';
        $changeTotalUsd = Decimal::sub($paidUsd, $totalSaleUsd, 2);
        self::assertSame('7.50', $changeTotalUsd);

        $changeCashUsd = '5.00';
        $remainingChangeUsd = Decimal::sub($changeTotalUsd, $changeCashUsd, 2);
        self::assertSame('2.50', $remainingChangeUsd);

        // $2.50 * 52.1893 = 130.47325 -> Bs. 130.47
        $changeCashVes = Decimal::toVes($remainingChangeUsd, $bcvRate);
        self::assertSame('130.47', $changeCashVes);

        // Conversion inversa Bs -> USD: Bs. 130.47 / 52.1893 = 2.499937... -> $2.50
        self::assertSame('2.50', Decimal::toUsd($changeCashVes, $bcvRate, 2));
        self::assertSame('2.4999', Decimal::toUsd($changeCashVes, $bcvRate, 4));
    }

    public function testComparisonsRespectArbitraryScalesWithoutFloatCasting(): void
    {
        self::assertTrue(Decimal::equals('12.5', '12.5000'));
        self::assertTrue(Decimal::greaterThan('12.5001', '12.5000'));
        self::assertTrue(Decimal::lessThan('-0.01', '0.00'));
        self::assertTrue(Decimal::isZero('0.0000'));
        self::assertTrue(Decimal::isZero('-0.000'));
        self::assertTrue(Decimal::isPositive('0.0001'));
        self::assertTrue(Decimal::isNegative('-0.0001'));
    }

    public function testDivisionByZeroThrowsError(): void
    {
        $this->expectException(DivisionByZeroError::class);
        Decimal::div('50.00', '0.0000');
    }

    #[DataProvider('invalidBcvRateProvider')]
    public function testConversionRejectsZeroOrNegativeBcvRates(string $invalidRate): void
    {
        $this->expectException(InvalidArgumentException::class);
        Decimal::toVes('10.00', $invalidRate);
    }

    /**
     * @return iterable<string, array{string}>
     */
    public static function invalidBcvRateProvider(): iterable
    {
        yield 'zero rate' => ['0'];
        yield 'zero 4-decimal rate' => ['0.0000'];
        yield 'negative rate' => ['-36.4500'];
    }

    #[DataProvider('invalidScaleProvider')]
    public function testRejectsOutOfRangeScales(int $invalidScale): void
    {
        $this->expectException(InvalidArgumentException::class);
        Decimal::add('1.00', '2.00', $invalidScale);
    }

    /**
     * @return iterable<string, array{int}>
     */
    public static function invalidScaleProvider(): iterable
    {
        yield 'negative scale' => [-1];
        yield 'above max scale' => [13];
    }

    public function testAssertMaxScaleEnforcesColumnPrecisionLimits(): void
    {
        Decimal::assertMaxScale('125.50', 2);
        Decimal::assertMaxScale('52.1893', 4);

        $this->expectException(InvalidArgumentException::class);
        Decimal::assertMaxScale('125.505', 2);
    }

    #[DataProvider('malformedDecimalProvider')]
    public function testRejectsMalformedOrNonStrictDecimalStrings(string $malformed): void
    {
        $this->expectException(InvalidArgumentException::class);
        Decimal::validateDecimal($malformed);
    }

    /**
     * @return iterable<string, array{string}>
     */
    public static function malformedDecimalProvider(): iterable
    {
        yield 'empty string' => [''];
        yield 'whitespace padded' => [' 12.50 '];
        yield 'comma separator' => ['12,50'];
        yield 'scientific notation' => ['1.5e2'];
        yield 'leading plus sign' => ['+12.50'];
        yield 'leading dot' => ['.50'];
        yield 'trailing dot' => ['12.'];
        yield 'alphabetic' => ['abc'];
    }
}
