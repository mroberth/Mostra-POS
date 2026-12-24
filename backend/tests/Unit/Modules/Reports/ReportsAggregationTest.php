<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Reports;

use PHPUnit\Framework\TestCase;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Modules\Reports\ReportsService;

final class ReportsAggregationTest extends TestCase
{
    public function testDetailedFlowKeepsVesAndUsdSeparatedAndExcludesVoidedFromTotals(): void
    {
        $rows = [
            [
                'id' => 1,
                'numero_venta' => 'V-00000001',
                'creado_en' => '2026-12-22 09:00:00',
                'estado' => 'completada',
                'modo_tarifa' => 'detal',
                'terminal_codigo' => 'CAJA-01',
                'cajero_nombre' => 'Ana',
                'cliente_tipo_documento' => 'V',
                'cliente_numero_documento' => '12345678',
                'cliente_nombre' => 'Carlos',
                'tasa_bcv' => '50.0000',
                'subtotal_usd' => '20.00',
                'descuento_usd' => '2.00',
                'impuesto_iva_usd' => '2.88',
                'igtf_usd' => '0.00',
                'total_usd' => '20.88',
                'subtotal_ves' => '1000.00',
                'descuento_ves' => '100.00',
                'impuesto_iva_ves' => '144.00',
                'igtf_ves' => '0.00',
                'total_ves' => '1044.00',
                'costo_total_usd' => '10.0000',
                'pago_efectivo_usd' => '20.00',
                'pago_zelle_usd' => '0.00',
                'pago_efectivo_ves' => '300.00',
                'pago_pago_movil_ves' => '0.00',
                'pago_debito_ves' => '0.00',
                'pago_credito_ves' => '0.00',
                'pago_biopago_ves' => '0.00',
                'vuelto_usd' => '5.00',
                'vuelto_ves' => '6.00',
            ],
            [
                'id' => 2,
                'numero_venta' => 'V-00000002',
                'creado_en' => '2026-12-22 09:30:00',
                'estado' => 'anulada',
                'modo_tarifa' => 'detal',
                'terminal_codigo' => 'CAJA-01',
                'cajero_nombre' => 'Ana',
                'cliente_tipo_documento' => null,
                'cliente_numero_documento' => null,
                'cliente_nombre' => null,
                'tasa_bcv' => '50.0000',
                'subtotal_usd' => '99.00',
                'descuento_usd' => '0.00',
                'impuesto_iva_usd' => '0.00',
                'igtf_usd' => '0.00',
                'total_usd' => '99.00',
                'subtotal_ves' => '4950.00',
                'descuento_ves' => '0.00',
                'impuesto_iva_ves' => '0.00',
                'igtf_ves' => '0.00',
                'total_ves' => '4950.00',
                'costo_total_usd' => '40.0000',
                'pago_efectivo_usd' => '99.00',
                'pago_zelle_usd' => '0.00',
                'pago_efectivo_ves' => '0.00',
                'pago_pago_movil_ves' => '0.00',
                'pago_debito_ves' => '0.00',
                'pago_credito_ves' => '0.00',
                'pago_biopago_ves' => '0.00',
                'vuelto_usd' => '0.00',
                'vuelto_ves' => '0.00',
            ],
        ];

        $result = ReportsService::aggregateDetailedFlow($rows, '2026-12-01', '2026-12-22');

        self::assertCount(2, $result['items']); // 1 fila por factura (incluye anulada marcada)
        self::assertSame(1, $result['resumen']['ventas_completadas']);
        self::assertSame(1, $result['resumen']['ventas_anuladas']);
        self::assertSame('20.88', $result['resumen']['totales_usd']['total_usd']);
        self::assertSame('8.00', $result['resumen']['totales_usd']['utilidad_bruta_usd']); // (20 - 2) - 10 = 8.00
        self::assertSame('15.00', $result['resumen']['totales_usd']['efectivo_usd_neto']); // 20 - 5
        self::assertSame('294.00', $result['resumen']['totales_ves']['efectivo_ves_neto']); // 300 - 6
    }

    public function testProfitReportComputesMarginUsingHistoricalCost(): void
    {
        $rows = [
            [
                'producto_id' => 1,
                'sku' => 'LAB-01',
                'nombre' => 'Labial Mate',
                'unidades_vendidas' => '10.000',
                'ingreso_neto_usd' => '100.00',
                'iva_usd' => '16.00',
                'total_facturado_usd' => '116.00',
                'costo_total_usd' => '60.0000',
            ],
        ];

        $result = ReportsService::aggregateProfitRows($rows, '2026-12-01', '2026-12-22');

        self::assertSame('40.00', $result['resumen']['utilidad_bruta_usd']);
        self::assertSame('40.00', $result['resumen']['margen_porcentaje']);
    }

    public function testCsvIncludesUtf8BomAndNeutralizesFormulaInjection(): void
    {
        $csv = ReportsService::buildCsv(
            ['Nombre', 'Monto', 'Nota'],
            [['=SUM(A1:A2)', '-12,50', " =CMD|' /C calc'!A0"]],
        );

        self::assertStringStartsWith("\xEF\xBB\xBF", $csv);
        self::assertStringContainsString('Nombre;Monto;Nota', $csv);
        self::assertStringContainsString("'=SUM(A1:A2)", $csv);
        self::assertStringContainsString('-12,50', $csv);
        self::assertStringContainsString("' =CMD", $csv);
        self::assertSame('1200,50', ReportsService::formatCsvDecimalVe('1200.50'));
    }

    public function testElectronicChangeDoesNotCorruptNetCashAndRefundsAreSeparated(): void
    {
        $rows = [
            [
                'id' => 1,
                'numero_venta' => 'V-00000010',
                'creado_en' => '2026-12-23 10:00:00',
                'estado' => 'completada',
                'sesion_estado' => 'abierta',
                'modo_tarifa' => 'detal',
                'terminal_codigo' => 'CAJA-01',
                'cajero_nombre' => 'Ana',
                'cliente_tipo_documento' => null,
                'cliente_numero_documento' => null,
                'cliente_nombre' => null,
                'tasa_bcv' => '50.0000',
                'subtotal_usd' => '12.00',
                'descuento_usd' => '0.00',
                'impuesto_iva_usd' => '0.00',
                'igtf_usd' => '0.00',
                'total_usd' => '12.00',
                'subtotal_ves' => '600.00',
                'descuento_ves' => '0.00',
                'impuesto_iva_ves' => '0.00',
                'igtf_ves' => '0.00',
                'total_ves' => '600.00',
                'costo_total_usd' => '8.0000',
                'tiene_sin_stock' => 1,
                'pago_efectivo_usd' => '20.00',
                'pago_zelle_usd' => '0.00',
                'pago_efectivo_ves' => '0.00',
                'pago_pago_movil_ves' => '0.00',
                'pago_debito_ves' => '0.00',
                'pago_credito_ves' => '0.00',
                'pago_biopago_ves' => '0.00',
                'vuelto_efectivo_usd' => '0.00',
                'vuelto_zelle_usd' => '0.00',
                'vuelto_efectivo_ves' => '0.00',
                'vuelto_pago_movil_ves' => '400.00',
                'vuelto_usd' => '0.00',
                'vuelto_ves' => '400.00',
            ],
            [
                'id' => 2,
                'numero_venta' => 'V-00000011',
                'creado_en' => '2026-12-23 11:00:00',
                'estado' => 'reembolsada',
                'sesion_estado' => 'cerrada',
                'modo_tarifa' => 'detal',
                'terminal_codigo' => 'CAJA-01',
                'cajero_nombre' => 'Ana',
                'cliente_tipo_documento' => null,
                'cliente_numero_documento' => null,
                'cliente_nombre' => null,
                'tasa_bcv' => '50.0000',
                'subtotal_usd' => '30.00',
                'descuento_usd' => '0.00',
                'impuesto_iva_usd' => '0.00',
                'igtf_usd' => '0.00',
                'total_usd' => '30.00',
                'subtotal_ves' => '1500.00',
                'descuento_ves' => '0.00',
                'impuesto_iva_ves' => '0.00',
                'igtf_ves' => '0.00',
                'total_ves' => '1500.00',
                'costo_total_usd' => '15.0000',
                'pago_efectivo_usd' => '30.00',
                'pago_zelle_usd' => '0.00',
                'pago_efectivo_ves' => '0.00',
                'pago_pago_movil_ves' => '0.00',
                'pago_debito_ves' => '0.00',
                'pago_credito_ves' => '0.00',
                'pago_biopago_ves' => '0.00',
                'vuelto_efectivo_usd' => '0.00',
                'vuelto_zelle_usd' => '0.00',
                'vuelto_efectivo_ves' => '0.00',
                'vuelto_pago_movil_ves' => '0.00',
                'vuelto_usd' => '0.00',
                'vuelto_ves' => '0.00',
            ],
        ];

        $result = ReportsService::aggregateDetailedFlow(
            $rows,
            '2026-12-23',
            '2026-12-23',
            ['tasa_ves' => '60.0000', 'fecha_vigencia' => '2026-12-23'],
        );

        self::assertSame(1, $result['resumen']['ventas_completadas']);
        self::assertSame(1, $result['resumen']['ventas_reembolsadas']);
        self::assertSame(0, $result['resumen']['ventas_anuladas']);
        self::assertTrue($result['resumen']['incluye_sesion_abierta']);
        self::assertSame(1, $result['resumen']['ventas_sin_stock']);
        self::assertSame('20.00', $result['resumen']['totales_usd']['efectivo_usd_neto']);
        self::assertSame('0.00', $result['resumen']['totales_ves']['efectivo_ves_neto']);
        self::assertSame('-400.00', $result['resumen']['totales_ves']['pago_movil_ves']);
        self::assertSame('720.00', $result['resumen']['total_ves_a_tasa_actual']); // 12 * 60
        self::assertSame('0.00', $result['items'][1]['utilidad_bruta_usd']); // reembolsada
    }

    public function testProfitReportFlagsMissingCostAndNegativeMargin(): void
    {
        $rows = [
            [
                'producto_id' => 1,
                'sku' => 'NOCOST',
                'nombre' => 'Sin Costo',
                'unidades_vendidas' => '1.000',
                'ingreso_neto_usd' => '10.00',
                'iva_usd' => '0.00',
                'total_facturado_usd' => '10.00',
                'costo_total_usd' => '0.0000',
                'tiene_sin_costo' => 1,
            ],
            [
                'producto_id' => 2,
                'sku' => 'LOSS',
                'nombre' => 'Con Perdida',
                'unidades_vendidas' => '1.000',
                'ingreso_neto_usd' => '10.00',
                'iva_usd' => '0.00',
                'total_facturado_usd' => '10.00',
                'costo_total_usd' => '15.0000',
                'tiene_sin_costo' => 0,
            ],
        ];

        $result = ReportsService::aggregateProfitRows($rows, '2026-12-01', '2026-12-23');

        self::assertTrue($result['items'][0]['sin_costo']);
        self::assertSame('100.00', $result['items'][0]['margen_porcentaje']);
        self::assertSame('-5.00', $result['items'][1]['utilidad_bruta_usd']);
        self::assertSame('-50.00', $result['items'][1]['margen_porcentaje']);
    }

    public function testResolveDateRangeRejectsInvalidDate(): void
    {
        $this->expectException(ValidationException::class);
        ReportsService::resolveDateRange(['desde' => '2026-02-31', 'hasta' => '2026-03-01']);
    }

    public function testResolveDateRangeRejectsOversizedSpan(): void
    {
        $this->expectException(ValidationException::class);
        ReportsService::resolveDateRange(['desde' => '2024-01-01', 'hasta' => '2026-12-31']);
    }
}
