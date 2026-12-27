<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\CreditNotes;

use PHPUnit\Framework\TestCase;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Modules\CreditNotes\CreditNoteService;

final class CreditNoteServiceTest extends TestCase
{
    /**
     * @return list<array<string, mixed>>
     */
    private function sampleSaleLines(): array
    {
        return [
            [
                'id' => 10,
                'producto_id' => 1,
                'sku_producto_historico' => 'SKU-1',
                'nombre_producto_historico' => 'Producto A',
                'costo_usd_historico' => '4.0000',
                'controla_inventario' => 1,
                'cantidad' => '4.000',
                'precio_unitario_usd' => '10.0000',
                'descuento_usd' => '0.00',
                'impuesto_iva_usd' => '6.40',
            ],
            [
                'id' => 11,
                'producto_id' => 2,
                'sku_producto_historico' => 'SKU-2',
                'nombre_producto_historico' => 'Producto B (Exento)',
                'costo_usd_historico' => '1.0000',
                'controla_inventario' => 1,
                'cantidad' => '2.000',
                'precio_unitario_usd' => '5.0000',
                'descuento_usd' => '0.00',
                'impuesto_iva_usd' => '0.00',
            ],
        ];
    }

    public function testPartialCreditNoteComputesProportionalIvaAndUsesHistoricRate(): void
    {
        $calc = CreditNoteService::calculateCreditNoteLines(
            saleLines: $this->sampleSaleLines(),
            alreadyReturnedByLineId: [],
            requestedItems: [['detalle_venta_id' => 10, 'cantidad' => '1']],
            saleBcvRate: '50.0000',
        );

        self::assertFalse($calc['totalmente_devuelta']);
        self::assertSame('10.00', $calc['totales']['subtotal_usd']);
        self::assertSame('1.60', $calc['totales']['impuesto_iva_usd']);
        self::assertSame('11.60', $calc['totales']['total_usd']);
        self::assertSame('580.00', $calc['totales']['total_ves']);
    }

    public function testRejectsReturningMoreThanAvailableQuantity(): void
    {
        $this->expectException(DomainException::class);

        CreditNoteService::calculateCreditNoteLines(
            saleLines: $this->sampleSaleLines(),
            alreadyReturnedByLineId: [10 => '3.000'],
            requestedItems: [['detalle_venta_id' => 10, 'cantidad' => '2']],
            saleBcvRate: '50.0000',
        );
    }

    public function testMarksSaleFullyReturnedWhenAllRemainingUnitsAreReturned(): void
    {
        $calc = CreditNoteService::calculateCreditNoteLines(
            saleLines: $this->sampleSaleLines(),
            alreadyReturnedByLineId: [10 => '3.000', 11 => '2.000'],
            requestedItems: [['detalle_venta_id' => 10, 'cantidad' => '1']],
            saleBcvRate: '50.0000',
        );

        self::assertTrue($calc['totalmente_devuelta']);
    }

    public function testDebitNoteCalculatesExactBimonetaryTotals(): void
    {
        $calc = CreditNoteService::calculateDebitNoteLines(
            requestedItems: [[
                'concepto' => 'Cargo por envio adicional',
                'cantidad' => '1',
                'monto_unitario_usd' => '5.00',
                'tasa_impuesto' => '16',
            ]],
            bcvRate: '50.0000',
        );

        self::assertSame('5.00', $calc['totales']['subtotal_usd']);
        self::assertSame('0.80', $calc['totales']['impuesto_iva_usd']);
        self::assertSame('5.80', $calc['totales']['total_usd']);
        self::assertSame('290.00', $calc['totales']['total_ves']);
    }
}
