<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Quotes;

use PHPUnit\Framework\TestCase;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Modules\Quotes\QuoteService;

final class QuoteServiceTest extends TestCase
{
    /**
     * @param array<string, mixed> $overrides
     * @return array<string, mixed>
     */
    private function sampleProduct(array $overrides = []): array
    {
        return array_merge([
            'id' => 1,
            'sku' => 'FER-01',
            'nombre' => 'Martillo de uña',
            'costo_usd' => '5.0000',
            'precio_detal_usd' => '10.0000',
            'precio_mayor_usd' => '8.0000',
            'cantidad_minima_mayor' => '6.000',
            'es_precio_fijo_ves' => 0,
            'precio_fijo_ves' => null,
            'impuesto_tasa' => '16.0000',
        ], $overrides);
    }

    public function testCalculatesBimonetaryTotalsWithAutoWholesaleAndIva(): void
    {
        $result = QuoteService::calculateQuote(
            rawLines: [
                ['product' => $this->sampleProduct(), 'cantidad' => '6'],
                [
                    'product' => $this->sampleProduct(['id' => 2, 'sku' => 'EX-01', 'nombre' => 'Harina', 'precio_detal_usd' => '2.0000', 'precio_mayor_usd' => null, 'impuesto_tasa' => '0.0000']),
                    'cantidad' => '2',
                ],
            ],
            bcvRate: '50.0000',
            globalMode: 'auto',
        );

        self::assertSame('mixto', $result['modo_tarifa']);
        // Linea 1: 6 * $8.00 = $48.00 + 16% ($7.68) = $55.68
        // Linea 2: 2 * $2.00 = $4.00 exento
        self::assertSame('52.00', $result['totales']['subtotal_usd']);
        self::assertSame('7.68', $result['totales']['impuesto_iva_usd']);
        self::assertSame('59.68', $result['totales']['total_usd']);
        self::assertSame('2984.00', $result['totales']['total_ves']);
    }

    public function testRejectsEmptyQuoteLines(): void
    {
        $this->expectException(ValidationException::class);
        QuoteService::calculateQuote([], '50.0000');
    }

    public function testProjectSummaryFlagsExpiredQuoteWithoutMutatingRawState(): void
    {
        $row = [
            'id' => 3,
            'numero_presupuesto' => 'P-00000003',
            'usuario_nombre' => 'Admin',
            'cliente_nombre' => 'Juan',
            'cliente_tipo_documento' => 'V',
            'cliente_numero_documento' => '12345678',
            'tasa_bcv' => '50.0000',
            'modo_tarifa' => 'detal',
            'subtotal_usd' => '10.00',
            'descuento_usd' => '0.00',
            'impuesto_iva_usd' => '0.00',
            'total_usd' => '10.00',
            'subtotal_ves' => '500.00',
            'descuento_ves' => '0.00',
            'impuesto_iva_ves' => '0.00',
            'total_ves' => '500.00',
            'valido_hasta' => '2026-12-20',
            'notas' => null,
            'estado' => 'vigente',
            'venta_id' => null,
            'venta_numero' => null,
            'convertido_en' => null,
            'creado_en' => '2026-12-13 10:00:00',
        ];

        $expired = QuoteService::projectSummary($row, '2026-12-26');
        self::assertSame('vencido', $expired['estado']);
        self::assertSame('V-12345678', $expired['cliente_documento']);

        $valid = QuoteService::projectSummary($row, '2026-12-19');
        self::assertSame('vigente', $valid['estado']);
    }
}
