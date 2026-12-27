<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\CashRegister;

use PHPUnit\Framework\TestCase;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Modules\CashRegister\CashRegisterService;

final class CashRegisterFlowTest extends TestCase
{
    public function testComputesSeparateVesAndUsdExpectedCashWithMixedChangeAndMovements(): void
    {
        $result = CashRegisterService::computeSeparateCurrencyFlow(
            initialVes: '500.00',
            initialUsd: '20.00',
            paymentRows: [
                [
                    'moneda' => 'USD',
                    'metodo_pago' => 'efectivo_usd',
                    'total_entradas' => '20.00',
                    'total_salidas' => '5.00',
                    'monto_neto' => '15.00',
                ],
                [
                    'moneda' => 'VES',
                    'metodo_pago' => 'efectivo_ves',
                    'total_entradas' => '300.00',
                    'total_salidas' => '125.00',
                    'monto_neto' => '175.00',
                ],
                [
                    'moneda' => 'VES',
                    'metodo_pago' => 'pago_movil',
                    'total_entradas' => '450.00',
                    'total_salidas' => '0.00',
                    'monto_neto' => '450.00',
                ],
                [
                    'moneda' => 'USD',
                    'metodo_pago' => 'zelle',
                    'total_entradas' => '30.00',
                    'total_salidas' => '0.00',
                    'monto_neto' => '30.00',
                ],
            ],
            movements: [
                ['tipo_movimiento' => 'ingreso_efectivo', 'moneda' => 'VES', 'monto' => '100.00'],
                ['tipo_movimiento' => 'egreso_efectivo', 'moneda' => 'USD', 'monto' => '10.00'],
            ],
        );

        // VES esperado = 500.00 + 175.00 + 100.00 = 775.00 (NO incluye pago_movil)
        self::assertSame('775.00', $result['ves']['efectivo_esperado']);
        self::assertSame('450.00', $result['ves']['otros_metodos_neto']);
        self::assertSame('625.00', $result['ves']['total_neto_moneda']);

        // USD esperado = 20.00 + 15.00 - 10.00 = 25.00 (NO incluye zelle)
        self::assertSame('25.00', $result['usd']['efectivo_esperado']);
        self::assertSame('30.00', $result['usd']['otros_metodos_neto']);
        self::assertSame('45.00', $result['usd']['total_neto_moneda']);
    }

    public function testAllowsWithdrawalUpToAvailableCash(): void
    {
        CashRegisterService::assertSufficientDrawerCash('50.00', '50.00', 'USD');
        CashRegisterService::assertSufficientDrawerCash('500.00', '125.50', 'VES');
        self::assertTrue(true);
    }

    public function testBlocksWithdrawalExceedingAvailableCash(): void
    {
        $this->expectException(DomainException::class);
        CashRegisterService::assertSufficientDrawerCash('50.00', '50.01', 'USD');
    }

    public function testAllowsEmptyNotesWhenSessionBalances(): void
    {
        CashRegisterService::assertDiscrepancyNote('0.00', '0.00', null);
        CashRegisterService::assertDiscrepancyNote('0.00', '0.00', '');
        self::assertTrue(true);
    }

    public function testRequiresNotesWhenCloseHasVariance(): void
    {
        $this->expectException(ValidationException::class);
        CashRegisterService::assertDiscrepancyNote('-5.00', '0.00', '   ');
    }

    public function testRequiresNotesWhenUsdHasPositiveVariance(): void
    {
        $this->expectException(ValidationException::class);
        CashRegisterService::assertDiscrepancyNote('0.00', '1.00', null);
    }

    public function testAllowsVarianceWhenNotesAreProvided(): void
    {
        CashRegisterService::assertDiscrepancyNote('-5.00', '0.00', 'Redondeo de vuelto');
        self::assertTrue(true);
    }

    public function testParseNonNegativeMoneyAcceptsValidValuesAndRejectsBadInputs(): void
    {
        $errors = [];
        self::assertSame('1500.50', CashRegisterService::parseNonNegativeMoney('1500,50', 'monto', 'err', $errors));
        self::assertSame('0.00', CashRegisterService::parseNonNegativeMoney('0', 'monto', 'err', $errors));
        self::assertSame([], $errors);

        foreach (['', '   ', '-1.00', '1.500,00', '1,500.00', '10.559', '99999999999999'] as $bad) {
            $err = [];
            CashRegisterService::parseNonNegativeMoney($bad, 'monto', 'invalido', $err);
            self::assertArrayHasKey('monto', $err, "Debio rechazar '$bad'");
        }
    }

    public function testBlindClosingMasksExpectedTotalsOnlyForCashier(): void
    {
        $flow = [
            'sesion' => [
                'id' => 1,
                'efectivo_esperado_ves' => '4000.00',
                'efectivo_esperado_usd' => '100.00',
            ],
            'resumen_ventas' => [
                'ventas_completadas' => 5,
                'ventas_anuladas' => 1,
                'total_facturado_usd' => '150.00',
                'total_facturado_ves' => '7500.00',
                'total_iva_usd' => '10.00',
                'total_iva_ves' => '500.00',
                'total_igtf_usd' => '0.00',
                'total_igtf_ves' => '0.00',
            ],
            'flujo_por_metodo' => [
                ['moneda' => 'USD', 'metodo_pago' => 'efectivo_usd', 'monto_neto' => '100.00'],
            ],
            'totales_ves' => [
                'efectivo_inicial' => '1000.00',
                'ventas_efectivo_entradas' => '3000.00',
                'ventas_efectivo_salidas' => '0.00',
                'ventas_efectivo_neto' => '3000.00',
                'ingresos_manuales' => '0.00',
                'egresos_manuales' => '0.00',
                'efectivo_esperado' => '4000.00',
                'otros_metodos_neto' => '0.00',
                'total_neto_moneda' => '3000.00',
            ],
            'totales_usd' => [
                'efectivo_inicial' => '20.00',
                'ventas_efectivo_entradas' => '80.00',
                'ventas_efectivo_salidas' => '0.00',
                'ventas_efectivo_neto' => '80.00',
                'ingresos_manuales' => '0.00',
                'egresos_manuales' => '0.00',
                'efectivo_esperado' => '100.00',
                'otros_metodos_neto' => '50.00',
                'total_neto_moneda' => '130.00',
            ],
        ];

        $masked = CashRegisterService::maskFlowForBlindClosing($flow, true, 'cajero');
        self::assertTrue($masked['cierre_ciego_activo']);
        self::assertNull($masked['sesion']['efectivo_esperado_ves']);
        self::assertNull($masked['sesion']['efectivo_esperado_usd']);
        self::assertNull($masked['totales_ves']['efectivo_esperado']);
        self::assertNull($masked['totales_usd']['efectivo_esperado']);
        self::assertSame([], $masked['flujo_por_metodo']);
        self::assertNull($masked['resumen_ventas']['total_facturado_usd']);
        self::assertNull($masked['resumen_ventas']['total_facturado_ves']);
        self::assertSame(5, $masked['resumen_ventas']['ventas_completadas']);

        $supervisorView = CashRegisterService::maskFlowForBlindClosing($flow, true, 'supervisor');
        self::assertFalse($supervisorView['cierre_ciego_activo']);
        self::assertSame('4000.00', $supervisorView['totales_ves']['efectivo_esperado']);

        $disabledView = CashRegisterService::maskFlowForBlindClosing($flow, false, 'cajero');
        self::assertFalse($disabledView['cierre_ciego_activo']);
        self::assertSame('100.00', $disabledView['totales_usd']['efectivo_esperado']);
    }
}
