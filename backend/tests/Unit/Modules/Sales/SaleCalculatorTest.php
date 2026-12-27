<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Sales;

use PHPUnit\Framework\TestCase;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Modules\Sales\SaleCalculator;
use PosCore\Modules\Sales\SaleService;

final class SaleCalculatorTest extends TestCase
{
    /**
     * @return array<string, mixed>
     */
    private function sampleProduct(array $overrides = []): array
    {
        return array_merge([
            'id' => 1,
            'sku' => 'PROD-01',
            'nombre' => 'Producto Demo',
            'permite_cantidad_decimal' => 0,
            'costo_usd' => '6.0000',
            'precio_detal_usd' => '10.0000',
            'precio_mayor_usd' => '8.0000',
            'cantidad_minima_mayor' => '5.000',
            'es_precio_fijo_ves' => 0,
            'precio_fijo_ves' => null,
            'controla_inventario' => 1,
            'impuesto_tasa' => '16.0000',
        ], $overrides);
    }

    public function testMixedPaymentWithDualCurrencyChangeAndNoIgtf(): void
    {
        // 1 unidad * $10.00 + IVA 16% = $11.60 => Bs. 580.00 (tasa 50.0000)
        // Paga: $10.00 USD (Bs. 500.00) + Pago Movil Bs. 200.00 = Bs. 700.00 (exceso Bs. 120.00)
        // Vuelto: $1.00 USD (Bs. 50.00) + Efectivo Bs. 70.00 = Bs. 120.00
        $result = SaleCalculator::calculate(
            rawLines: [
                ['product' => $this->sampleProduct(), 'cantidad' => '1'],
            ],
            rawPayments: [
                ['metodo_pago' => 'efectivo_usd', 'monto' => '10.00'],
                ['metodo_pago' => 'pago_movil', 'monto' => '200.00', 'referencia' => 'PM-88412'],
            ],
            rawChanges: [
                ['metodo_pago' => 'efectivo_usd', 'monto' => '1.00'],
                ['metodo_pago' => 'efectivo_ves', 'monto' => '70.00'],
            ],
            bcvRate: '50.0000',
            igtfEnabled: false,
            igtfRatePercent: '3.00',
        );

        self::assertSame('detal', $result['modo_tarifa']);
        self::assertSame('10.00', $result['totales']['subtotal_usd']);
        self::assertSame('1.60', $result['totales']['impuesto_iva_usd']);
        self::assertSame('0.00', $result['totales']['igtf_usd']);
        self::assertSame('11.60', $result['totales']['total_usd']);
        self::assertSame('580.00', $result['totales']['total_ves']);
        self::assertSame('700.00', $result['totales']['total_pagado_equivalente_ves']);
        self::assertSame('120.00', $result['totales']['total_vuelto_equivalente_ves']);
        self::assertSame('1.00', $result['totales']['total_vuelto_usd']);
        self::assertSame('70.00', $result['totales']['total_vuelto_ves']);
        self::assertCount(2, $result['pagos']);
        self::assertCount(2, $result['vueltos']);
    }

    public function testIgtfAppliesOnlyToNetForeignCurrencyAfterUsdChange(): void
    {
        // Producto exento $12.50, paga billete de $20.00 y recibe $5.00 USD + Bs. 106.25 de vuelto
        // Divisa neta = 20.00 - 5.00 = $15.00 -> tope = $12.50 (total sin IGTF)
        // IGTF 3% sobre $12.50 = $0.38 -> Total = $12.88 => Bs. 644.00 (tasa 50)
        // Paga $20 (Bs. 1000.00), vuelto $5 (Bs. 250.00) + Bs. 106.00 = Bs. 356.00 -> 1000 - 356 = 644.00
        $result = SaleCalculator::calculate(
            rawLines: [
                [
                    'product' => $this->sampleProduct([
                        'precio_detal_usd' => '12.5000',
                        'impuesto_tasa' => '0.0000',
                    ]),
                    'cantidad' => '1',
                ],
            ],
            rawPayments: [
                ['metodo_pago' => 'efectivo_usd', 'monto' => '20.00'],
            ],
            rawChanges: [
                ['metodo_pago' => 'efectivo_usd', 'monto' => '5.00'],
                ['metodo_pago' => 'efectivo_ves', 'monto' => '106.00'],
            ],
            bcvRate: '50.0000',
            igtfEnabled: true,
            igtfRatePercent: '3.00',
        );

        self::assertSame('12.50', $result['totales']['base_igtf_usd']);
        self::assertSame('0.38', $result['totales']['igtf_usd']);
        self::assertSame('19.00', $result['totales']['igtf_ves']);
        self::assertSame('12.88', $result['totales']['total_usd']);
        self::assertSame('644.00', $result['totales']['total_ves']);
        self::assertSame(1, $result['pagos'][0]['aplica_igtf']);
    }

    public function testWholesaleThresholdAndLineDiscount(): void
    {
        // 5 unidades >= cantidad_minima_mayor (5) -> $8.00 c/u = $40.00
        // Descuento $5.00 -> base $35.00 -> IVA 16% = $5.60 -> Total $40.60
        $result = SaleCalculator::calculate(
            rawLines: [
                [
                    'product' => $this->sampleProduct(),
                    'cantidad' => '5',
                    'descuento_usd' => '5.00',
                ],
            ],
            rawPayments: [
                ['metodo_pago' => 'debito', 'monto' => '2030.00'],
            ],
            rawChanges: [],
            bcvRate: '50.0000',
            igtfEnabled: false,
            igtfRatePercent: '3.00',
        );

        self::assertSame('mayor', $result['modo_tarifa']);
        self::assertSame('40.00', $result['totales']['subtotal_usd']);
        self::assertSame('5.00', $result['totales']['descuento_usd']);
        self::assertSame('5.60', $result['totales']['impuesto_iva_usd']);
        self::assertSame('40.60', $result['totales']['total_usd']);
        self::assertSame('2030.00', $result['totales']['total_ves']);
    }

    public function testInsufficientPaymentThrowsDomainException(): void
    {
        $this->expectException(DomainException::class);

        SaleCalculator::calculate(
            rawLines: [
                ['product' => $this->sampleProduct(['impuesto_tasa' => '0.0000']), 'cantidad' => '1'],
            ],
            rawPayments: [
                ['metodo_pago' => 'efectivo_ves', 'monto' => '400.00'],
            ],
            rawChanges: [],
            bcvRate: '50.0000',
            igtfEnabled: false,
            igtfRatePercent: '3.00',
        );
    }

    public function testExcessiveChangeThrowsDomainException(): void
    {
        $this->expectException(DomainException::class);

        SaleCalculator::calculate(
            rawLines: [
                ['product' => $this->sampleProduct(['impuesto_tasa' => '0.0000']), 'cantidad' => '1'],
            ],
            rawPayments: [
                ['metodo_pago' => 'efectivo_usd', 'monto' => '15.00'],
            ],
            rawChanges: [
                ['metodo_pago' => 'efectivo_usd', 'monto' => '6.00'], // Exceso real es $5.00
            ],
            bcvRate: '50.0000',
            igtfEnabled: false,
            igtfRatePercent: '3.00',
        );
    }

    public function testCurrencyMethodMismatchThrowsValidationException(): void
    {
        $this->expectException(ValidationException::class);

        SaleCalculator::calculate(
            rawLines: [
                ['product' => $this->sampleProduct(['impuesto_tasa' => '0.0000']), 'cantidad' => '1'],
            ],
            rawPayments: [
                ['metodo_pago' => 'zelle', 'moneda' => 'VES', 'monto' => '500.00'],
            ],
            rawChanges: [],
            bcvRate: '50.0000',
            igtfEnabled: false,
            igtfRatePercent: '3.00',
        );
    }

    public function testHistoricCostHiddenForNonAdminRole(): void
    {
        $header = [
            'id' => 1,
            'numero_venta' => 'V-00000001',
            'sesion_caja_id' => 1,
            'almacen_id' => 1,
            'terminal_id' => 1,
            'terminal_codigo' => 'CAJA-01',
            'cajero_nombre' => 'Ana Cajera',
            'cliente_id' => null,
            'cliente_nombre' => null,
            'tasa_bcv' => '50.0000',
            'modo_tarifa' => 'detal',
            'subtotal_usd' => '10.00',
            'descuento_usd' => '0.00',
            'impuesto_iva_usd' => '0.00',
            'base_igtf_usd' => '0.00',
            'igtf_usd' => '0.00',
            'total_usd' => '10.00',
            'subtotal_ves' => '500.00',
            'descuento_ves' => '0.00',
            'impuesto_iva_ves' => '0.00',
            'igtf_ves' => '0.00',
            'total_ves' => '500.00',
            'estado' => 'completada',
            'motivo_anulacion' => null,
            'anulado_por_nombre' => null,
            'anulado_en' => null,
            'estado_fiscal' => 'ninguno',
            'creado_en' => '2026-12-22 10:00:00',
        ];
        $lines = [[
            'id' => 10,
            'producto_id' => 1,
            'sku_producto_historico' => 'LAB-01',
            'nombre_producto_historico' => 'Labial Mate',
            'cantidad' => '1.000',
            'tarifa_precio' => 'detal',
            'costo_usd_historico' => '6.0000',
            'precio_unitario_usd' => '10.0000',
            'precio_unitario_ves' => '500.0000',
            'descuento_usd' => '0.00',
            'descuento_ves' => '0.00',
            'tasa_impuesto_historico' => '0.0000',
            'impuesto_iva_usd' => '0.00',
            'impuesto_iva_ves' => '0.00',
            'total_linea_usd' => '10.00',
            'total_linea_ves' => '500.00',
            'vendido_con_inventario_negativo' => 0,
        ]];

        $cashierView = SaleService::projectSaleDetail($header, $lines, [], [], isAdmin: false);
        self::assertArrayNotHasKey('costo_usd_historico', $cashierView['detalle'][0]);

        $adminView = SaleService::projectSaleDetail($header, $lines, [], [], isAdmin: true);
        self::assertSame('6.0000', $adminView['detalle'][0]['costo_usd_historico']);
    }

    public function testChangingBcvRateDoesNotMutateHistoricSaleTotal(): void
    {
        $saleAt50 = SaleCalculator::calculate(
            rawLines: [['product' => $this->sampleProduct(['impuesto_tasa' => '0.0000']), 'cantidad' => '2']],
            rawPayments: [['metodo_pago' => 'efectivo_ves', 'monto' => '1000.00']],
            rawChanges: [],
            bcvRate: '50.0000',
            igtfEnabled: false,
            igtfRatePercent: '3.00',
        );

        $saleAt60 = SaleCalculator::calculate(
            rawLines: [['product' => $this->sampleProduct(['impuesto_tasa' => '0.0000']), 'cantidad' => '2']],
            rawPayments: [['metodo_pago' => 'efectivo_ves', 'monto' => '1200.00']],
            rawChanges: [],
            bcvRate: '60.0000',
            igtfEnabled: false,
            igtfRatePercent: '3.00',
        );

        self::assertSame('50.0000', $saleAt50['tasa_bcv']);
        self::assertSame('1000.00', $saleAt50['totales']['total_ves']);
        self::assertSame('60.0000', $saleAt60['tasa_bcv']);
        self::assertSame('1200.00', $saleAt60['totales']['total_ves']);
    }

    public function testPaymentBankCodeAndPayerDataAreNormalizedAndValidated(): void
    {
        $sale = SaleCalculator::calculate(
            rawLines: [['product' => $this->sampleProduct(['impuesto_tasa' => '0.0000']), 'cantidad' => '1']],
            rawPayments: [[
                'metodo_pago' => 'pago_movil',
                'monto' => '500.00',
                'referencia' => ' 998877 ',
                'banco_codigo' => '0102',
                'dato_pagador' => ' 0412-5550199 ',
            ]],
            rawChanges: [],
            bcvRate: '50.0000',
            igtfEnabled: false,
            igtfRatePercent: '3.00',
        );

        self::assertSame('998877', $sale['pagos'][0]['referencia']);
        self::assertSame('0102', $sale['pagos'][0]['banco_codigo']);
        self::assertSame('0412-5550199', $sale['pagos'][0]['dato_pagador']);
    }

    public function testInvalidBankCodeThrowsValidationException(): void
    {
        $this->expectException(ValidationException::class);

        SaleCalculator::calculate(
            rawLines: [['product' => $this->sampleProduct(['impuesto_tasa' => '0.0000']), 'cantidad' => '1']],
            rawPayments: [[
                'metodo_pago' => 'pago_movil',
                'monto' => '500.00',
                'banco_codigo' => '01-INVALID!',
            ]],
            rawChanges: [],
            bcvRate: '50.0000',
            igtfEnabled: false,
            igtfRatePercent: '3.00',
        );
    }

    public function testProjectSaleDetailBuildsMultiRateIvaBreakdown(): void
    {
        $header = [
            'id' => 7,
            'numero_venta' => 'V-00000007',
            'sesion_caja_id' => 1,
            'almacen_id' => 1,
            'terminal_id' => 1,
            'terminal_codigo' => 'CAJA-01',
            'cajero_nombre' => 'Ana',
            'cliente_id' => null,
            'cliente_nombre' => null,
            'tasa_bcv' => '50.0000',
            'modo_tarifa' => 'detal',
            'subtotal_usd' => '3.00',
            'descuento_usd' => '0.00',
            'impuesto_iva_usd' => '0.32',
            'base_igtf_usd' => '2.00',
            'igtf_usd' => '0.06',
            'total_usd' => '3.38',
            'subtotal_ves' => '150.00',
            'descuento_ves' => '0.00',
            'impuesto_iva_ves' => '16.00',
            'igtf_ves' => '3.00',
            'total_ves' => '169.00',
            'estado' => 'completada',
            'motivo_anulacion' => null,
            'anulado_por_nombre' => null,
            'anulado_en' => null,
            'estado_fiscal' => 'ninguno',
            'numero_factura_fiscal' => null,
            'creado_en' => '2026-12-25 21:00:00',
        ];
        $lines = [
            [
                'id' => 1,
                'producto_id' => 1,
                'sku_producto_historico' => 'EX-1',
                'nombre_producto_historico' => 'Harina',
                'cantidad' => '1.000',
                'tarifa_precio' => 'detal',
                'costo_usd_historico' => '0.7000',
                'precio_unitario_usd' => '1.0000',
                'precio_unitario_ves' => '50.0000',
                'descuento_usd' => '0.00',
                'descuento_ves' => '0.00',
                'tasa_impuesto_historico' => '0.0000',
                'impuesto_iva_usd' => '0.00',
                'impuesto_iva_ves' => '0.00',
                'total_linea_usd' => '1.00',
                'total_linea_ves' => '50.00',
                'vendido_con_inventario_negativo' => 0,
            ],
            [
                'id' => 2,
                'producto_id' => 2,
                'sku_producto_historico' => 'GR-1',
                'nombre_producto_historico' => 'Refresco',
                'cantidad' => '1.000',
                'tarifa_precio' => 'detal',
                'costo_usd_historico' => '1.0000',
                'precio_unitario_usd' => '2.0000',
                'precio_unitario_ves' => '100.0000',
                'descuento_usd' => '0.00',
                'descuento_ves' => '0.00',
                'tasa_impuesto_historico' => '16.0000',
                'impuesto_iva_usd' => '0.32',
                'impuesto_iva_ves' => '16.00',
                'total_linea_usd' => '2.32',
                'total_linea_ves' => '116.00',
                'vendido_con_inventario_negativo' => 0,
            ],
        ];

        $projected = SaleService::projectSaleDetail($header, $lines, [], ['fiscal.tasa_igtf' => '3.00'], isAdmin: false);
        $breakdown = $projected['comprobante']['desglose_iva'];

        self::assertCount(2, $breakdown);
        self::assertTrue($breakdown[0]['exento']);
        self::assertSame('50.00', $breakdown[0]['base_ves']);
        self::assertSame('0.00', $breakdown[0]['impuesto_ves']);
        self::assertFalse($breakdown[1]['exento']);
        self::assertSame('100.00', $breakdown[1]['base_ves']);
        self::assertSame('16.00', $breakdown[1]['impuesto_ves']);
        self::assertSame('100.00', $projected['comprobante']['totales']['base_igtf_ves']);
        self::assertSame('3.00', $projected['comprobante']['totales']['tasa_igtf']);
    }
}
