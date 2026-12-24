<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Inventory;

use PHPUnit\Framework\TestCase;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Modules\Inventory\InventoryService;

final class InventoryRbacTest extends TestCase
{
    public function testStripsCostFieldsForNonAdminInStockAndKardex(): void
    {
        $stockRow = [
            'producto_id' => 1,
            'sku' => 'LAB-01',
            'codigo_barras' => '000001',
            'nombre' => 'Labial',
            'unidad_medida' => 'UND',
            'permite_cantidad_decimal' => 0,
            'categoria_nombre' => 'Cosmeticos',
            'almacen_id' => 1,
            'almacen_codigo' => 'PRINCIPAL',
            'almacen_nombre' => 'Almacen Principal',
            'cantidad' => '5.000',
            'alerta_inventario_minimo' => '2.000',
            'costo_usd' => '1.5000',
            'actualizado_en' => '2026-12-22 10:00:00',
        ];

        $cashierStock = InventoryService::projectStockRow($stockRow, isAdmin: false);
        self::assertArrayNotHasKey('costo_usd', $cashierStock);
        self::assertArrayNotHasKey('valor_inventario_usd', $cashierStock);

        $adminStock = InventoryService::projectStockRow($stockRow, isAdmin: true);
        self::assertSame('1.5000', $adminStock['costo_usd']);
        self::assertSame('7.50', $adminStock['valor_inventario_usd']);

        $kardexRow = [
            'id' => 1,
            'producto_id' => 1,
            'sku' => 'LAB-01',
            'producto_nombre' => 'Labial',
            'unidad_medida' => 'UND',
            'almacen_id' => 1,
            'almacen_codigo' => 'PRINCIPAL',
            'almacen_nombre' => 'Almacen Principal',
            'tipo_movimiento' => 'entrada_compra',
            'variacion_cantidad' => '5.000',
            'saldo_posterior' => '5.000',
            'costo_unitario_usd' => '1.5000',
            'tipo_referencia' => 'manual',
            'referencia_id' => null,
            'nota' => 'Compra inicial',
            'usuario_nombre' => 'Admin',
            'creado_en' => '2026-12-22 10:00:00',
        ];

        $cashierKardex = InventoryService::projectKardexRow($kardexRow, isAdmin: false);
        self::assertArrayNotHasKey('costo_unitario_usd', $cashierKardex);

        $adminKardex = InventoryService::projectKardexRow($kardexRow, isAdmin: true);
        self::assertSame('1.5000', $adminKardex['costo_unitario_usd']);
    }

    public function testResolveHigherUnitCostOnlyReplacesWhenHigher(): void
    {
        self::assertSame('12.5000', InventoryService::resolveHigherUnitCost('10.0000', '12.5000'));
        self::assertNull(InventoryService::resolveHigherUnitCost('10.0000', '10.0000'));
        self::assertNull(InventoryService::resolveHigherUnitCost('10.0000', '8.5000'));
        self::assertNull(InventoryService::resolveHigherUnitCost('10.0000', '0.0000'));
        self::assertNull(InventoryService::resolveHigherUnitCost('10.0000', null));
    }

    public function testBlocksTransferOrOutboundExceedingAvailableStock(): void
    {
        InventoryService::assertSufficientOriginStock('10.000', '10.000', 'PRINCIPAL');
        $this->expectException(DomainException::class);
        InventoryService::assertSufficientOriginStock('3.000', '4.000', 'PRINCIPAL');
    }

    public function testParseDecimalQtyRejectsRawFractionForIntegerProductAndOverflow(): void
    {
        self::assertSame('5.000', InventoryService::parseDecimalQty('5', 'cantidad', allowDecimal: false));
        self::assertSame('2.500', InventoryService::parseDecimalQty('2,5', 'cantidad', allowDecimal: true));

        foreach (['1.0004', '1.500,00', '1,500.00', '1.2345', '9999999999'] as $bad) {
            try {
                InventoryService::parseDecimalQty($bad, 'cantidad', allowDecimal: false);
                self::fail("Debio rechazar '$bad'");
            } catch (ValidationException) {
                self::assertTrue(true);
            }
        }
    }
}
