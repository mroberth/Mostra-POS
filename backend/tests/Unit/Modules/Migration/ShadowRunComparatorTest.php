<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Migration;

use PHPUnit\Framework\TestCase;
use PosCore\Modules\Migration\ShadowRunComparator;

final class ShadowRunComparatorTest extends TestCase
{
    public function testCompareStockMatchesExactBalances(): void
    {
        $result = ShadowRunComparator::compareStock(
            ['LEG-1' => '10.500', 'LEG-2' => '0'],
            ['LEG-1' => '10.5', 'LEG-2' => '0.000'],
        );

        self::assertTrue($result['coincide']);
        self::assertSame(2, $result['total_comparados']);
        self::assertSame([], $result['discrepancias']);
        self::assertSame([], $result['solo_en_unicenta']);
        self::assertSame([], $result['solo_en_mostra']);
    }

    public function testCompareStockReportsDifferencesAndMissingKeys(): void
    {
        $result = ShadowRunComparator::compareStock(
            ['LEG-1' => '10.000', 'LEG-ONLY-UNI' => '4.000'],
            ['LEG-1' => '9.250', 'LEG-ONLY-MOS' => '2.000'],
            '0.000',
        );

        self::assertFalse($result['coincide']);
        self::assertSame(1, $result['total_comparados']);
        self::assertCount(1, $result['discrepancias']);
        self::assertSame('LEG-1', $result['discrepancias'][0]['clave']);
        self::assertSame('-0.750', $result['discrepancias'][0]['diferencia']);
        self::assertSame(['LEG-ONLY-UNI'], $result['solo_en_unicenta']);
        self::assertSame(['LEG-ONLY-MOS'], $result['solo_en_mostra']);
    }

    public function testCompareCurrencyTotalsKeepsUsdAndVesStrictlySeparated(): void
    {
        $matching = ShadowRunComparator::compareCurrencyTotals(
            ['total_usd' => '125.00', 'total_ves' => '6500.00', 'efectivo_usd' => '80.00'],
            ['total_usd' => '125.01', 'total_ves' => '6500.00', 'efectivo_usd' => '80.00'],
            '0.01',
        );
        self::assertTrue($matching['coincide']);

        $divergent = ShadowRunComparator::compareCurrencyTotals(
            ['total_usd' => '125.00', 'total_ves' => '6500.00'],
            ['total_usd' => '125.00', 'total_ves' => '6510.50'],
            '0.01',
        );
        self::assertFalse($divergent['coincide']);

        $byMetric = [];
        foreach ($divergent['detalle'] as $row) {
            $byMetric[$row['metrica']] = $row;
        }
        self::assertTrue($byMetric['total_usd']['ok']);
        self::assertFalse($byMetric['total_ves']['ok']);
        self::assertSame('10.50', $byMetric['total_ves']['diferencia']);
    }
}
