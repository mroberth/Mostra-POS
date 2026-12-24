<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Catalog;

use PHPUnit\Framework\TestCase;
use PosCore\Core\Text\SearchNormalizer;
use PosCore\Modules\Catalog\CatalogService;

final class CatalogPricingAndRbacTest extends TestCase
{
    /**
     * @return array<string, mixed>
     */
    private function sampleProduct(): array
    {
        return [
            'id' => 10,
            'sku' => 'HAR-001',
            'codigo_barras' => '7591001234567',
            'nombre' => 'Harina de Maíz P.A.N. 1kg',
            'costo_usd' => '1.1500',
            'precio_detal_usd' => '1.6500',
            'precio_mayor_usd' => '1.4500',
            'cantidad_minima_mayor' => '6.000',
            'es_precio_fijo_ves' => false,
            'precio_fijo_ves' => null,
        ];
    }

    public function testStripsCostoUsdAndMarginForCashierRole(): void
    {
        $projected = CatalogService::projectProductForActor(
            product: $this->sampleProduct(),
            actor: ['id' => 3, 'rol_codigo' => 'cajero'],
            bcvRate: '52.1893',
        );

        self::assertArrayNotHasKey('costo_usd', $projected);
        self::assertArrayNotHasKey('margen_detal_porcentaje', $projected);
        self::assertArrayNotHasKey('recargo_detal_porcentaje', $projected);
        self::assertArrayNotHasKey('margen_venta_detal_porcentaje', $projected);
        // 1.6500 * 52.1893 = 86.112345 -> Bs. 86.11
        self::assertSame('86.11', $projected['precio_detal_ves']);
        // 1.4500 * 52.1893 = 75.674485 -> Bs. 75.67
        self::assertSame('75.67', $projected['precio_mayor_ves']);
    }

    public function testStripsCostoUsdForSupervisorRole(): void
    {
        $projected = CatalogService::projectProductForActor(
            product: $this->sampleProduct(),
            actor: ['id' => 2, 'rol_codigo' => 'supervisor'],
            bcvRate: '52.1893',
        );

        self::assertArrayNotHasKey('costo_usd', $projected);
        self::assertArrayNotHasKey('margen_detal_porcentaje', $projected);
        self::assertArrayNotHasKey('recargo_detal_porcentaje', $projected);
        self::assertArrayNotHasKey('margen_venta_detal_porcentaje', $projected);
    }

    public function testExposesCostoUsdMarkupAndGrossMarginOnlyForAdminRole(): void
    {
        $projected = CatalogService::projectProductForActor(
            product: $this->sampleProduct(),
            actor: ['id' => 1, 'rol_codigo' => 'admin'],
            bcvRate: '52.1893',
        );

        self::assertSame('1.1500', $projected['costo_usd']);
        // Recargo sobre costo: (1.65 - 1.15) / 1.15 * 100 = 43.48%
        self::assertSame('43.48', $projected['margen_detal_porcentaje']);
        self::assertSame('43.48', $projected['recargo_detal_porcentaje']);
        // Margen bruto sobre venta: (1.65 - 1.15) / 1.65 * 100 = 30.30%
        self::assertSame('30.30', $projected['margen_venta_detal_porcentaje']);
    }

    public function testParseStrictDecimalRejectsAmbiguousSeparatorsScaleAndOverflow(): void
    {
        $ok = [];
        self::assertSame('1.6500', CatalogService::parseStrictDecimal('1,65', 'p', 4, CatalogService::MAX_DECIMAL_14_4, 'err', $ok));
        self::assertSame('0.0000', CatalogService::parseStrictDecimal('0', 'p', 4, CatalogService::MAX_DECIMAL_14_4, 'err', $ok));
        self::assertSame([], $ok);

        foreach (['', '-1.00', '1.500,00', '1,500.00', '1.23456', '99999999999'] as $bad) {
            $err = [];
            CatalogService::parseStrictDecimal($bad, 'p', 4, CatalogService::MAX_DECIMAL_14_4, 'err', $err);
            self::assertArrayHasKey('p', $err, "Debio rechazar '$bad'");
        }
    }

    public function testPricingRulesAllowZeroDraftAndLiquidationAtCostButBlockViolations(): void
    {
        // Borrador en $0.00 permitido
        $draftErrors = [];
        CatalogService::validatePricingRules('1.0000', '0.0000', null, null, $draftErrors);
        self::assertSame([], $draftErrors);

        // Liquidacion exacta al costo permitida
        $costFloorOk = [];
        CatalogService::validatePricingRules('2.0000', '2.0000', null, null, $costFloorOk);
        self::assertSame([], $costFloorOk);

        // Mayor >= detal rechazado
        $wholesaleHigh = [];
        CatalogService::validatePricingRules('1.0000', '2.0000', '2.0000', '6.000', $wholesaleHigh);
        self::assertArrayHasKey('precio_mayor_usd', $wholesaleHigh);

        // Detal bajo costo rechazado
        $belowCostRetail = [];
        CatalogService::validatePricingRules('2.0000', '1.5000', null, null, $belowCostRetail);
        self::assertArrayHasKey('precio_detal_usd', $belowCostRetail);

        // Mayor bajo costo rechazado
        $belowCostWholesale = [];
        CatalogService::validatePricingRules('2.0000', '3.0000', '1.8000', '6.000', $belowCostWholesale);
        self::assertArrayHasKey('precio_mayor_usd', $belowCostWholesale);

        // Cantidad minima mayor huerfana rechazada
        $orphanMin = [];
        CatalogService::validatePricingRules('1.0000', '2.0000', null, '6.000', $orphanMin);
        self::assertArrayHasKey('precio_mayor_usd', $orphanMin);
    }

    public function testFixedVesPriceIgnoresBcvConversion(): void
    {
        $product = $this->sampleProduct();
        $product['es_precio_fijo_ves'] = true;
        $product['precio_fijo_ves'] = '95.00';

        $projected = CatalogService::projectProductForActor(
            product: $product,
            actor: ['id' => 3, 'rol_codigo' => 'cajero'],
            bcvRate: '52.1893',
        );

        self::assertSame('95.00', $projected['precio_detal_ves']);
        self::assertNull($projected['precio_mayor_ves']);
    }

    public function testResolvesDetalVsMayorAutomaticallyByMinimumQuantity(): void
    {
        $product = $this->sampleProduct();

        $belowMin = CatalogService::resolveUnitPriceUsd($product, '5.000', 'auto');
        self::assertSame('detal', $belowMin['tarifa']);
        self::assertSame('1.6500', $belowMin['precio_unitario_usd']);

        $atMin = CatalogService::resolveUnitPriceUsd($product, '6.000', 'auto');
        self::assertSame('mayor', $atMin['tarifa']);
        self::assertSame('1.4500', $atMin['precio_unitario_usd']);

        $forcedMayor = CatalogService::resolveUnitPriceUsd($product, '1.000', 'mayor');
        self::assertSame('mayor', $forcedMayor['tarifa']);
        self::assertSame('1.4500', $forcedMayor['precio_unitario_usd']);
    }

    public function testNormalizesSearchTextRemovingAccentsCaseAndExtraSpaces(): void
    {
        $searchText = SearchNormalizer::buildProductSearchText(
            sku: 'BEB-014',
            barcode: '7591122334455',
            name: '  Café  Molido  El Peñón  500g ',
        );

        self::assertSame('beb-014 7591122334455 cafe molido el penon 500g', $searchText);
    }
}
