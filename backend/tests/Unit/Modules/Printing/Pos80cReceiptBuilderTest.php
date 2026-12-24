<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Printing;

use PHPUnit\Framework\TestCase;
use PosCore\Modules\Printing\Pos80cReceiptBuilder;

final class Pos80cReceiptBuilderTest extends TestCase
{
    public function testNeverTruncatesLongVesOrUsdAmountsAt42Columns(): void
    {
        $payload = [
            'numero_venta' => 'V-00001234',
            'fecha_emision' => '2026-12-22 10:15:00',
            'columnas' => 42,
            'comercio' => [
                'nombre' => 'Comercializadora Venezuela C.A.',
                'rif' => 'J-12345678-9',
                'direccion' => 'Av. Principal Barquisimeto Edo. Lara',
                'telefono' => '+58 412-5550101',
                'pie_ticket' => 'Gracias por su compra',
            ],
            'cliente' => [
                'documento' => 'V-18456123',
                'nombre' => 'Maria Fernanda Perez Gonzalez',
            ],
            'tasa_bcv' => '948.4600',
            'items' => [
                [
                    'sku' => 'EQ-01',
                    'nombre' => 'Equipo Industrial Multifuncional de Alta Capacidad',
                    'cantidad' => '10.000',
                    'precio_unitario_ves' => '99999999.99',
                    'precio_unitario_usd' => '105434.07',
                    'total_linea_ves' => '999999999.90',
                    'total_linea_usd' => '1054340.70',
                    'exento' => false,
                ],
            ],
            'totales' => [
                'subtotal_ves' => '999999999.90',
                'descuento_ves' => '0.00',
                'impuesto_iva_ves' => '159999999.98',
                'igtf_ves' => '34799999.99',
                'total_ves' => '1194799999.87',
                'total_usd' => '1259726.29',
            ],
            'pagos' => [
                [
                    'tipo_operacion' => 'pago',
                    'metodo_pago' => 'pago_movil',
                    'moneda' => 'VES',
                    'monto' => '1194799999.87',
                    'referencia' => 'PM998877665544332211',
                ],
            ],
        ];

        $text = Pos80cReceiptBuilder::buildPlainText($payload, 42);

        self::assertStringContainsString('Bs. 1.194.799.999,87', $text);
        self::assertStringContainsString('$1,259,726.29', $text);
        self::assertStringContainsString('Bs. 999.999.999,90', $text);
        self::assertStringContainsString('Bs. 159.999.999,98', $text);
        self::assertStringContainsString('Bs. 34.799.999,99', $text);

        // Ninguna linea debe exceder 42 columnas cuando el monto cabe en 42 chars
        foreach (explode("\n", trim($text)) as $line) {
            self::assertLessThanOrEqual(42, mb_strlen($line, 'UTF-8'), "Linea excede 42 cols: {$line}");
        }
    }

    public function testEscPosBinaryStartsWithInitAndEndsWithCut(): void
    {
        $binary = Pos80cReceiptBuilder::buildEscPosBinary([
            'numero_venta' => 'V-00000001',
            'fecha_emision' => '2026-12-22 10:00:00',
            'columnas' => 42,
            'comercio' => ['nombre' => 'Mi Comercio'],
            'tasa_bcv' => '50.0000',
            'items' => [],
            'totales' => [
                'subtotal_ves' => '100.00',
                'descuento_ves' => '0.00',
                'impuesto_iva_ves' => '0.00',
                'igtf_ves' => '0.00',
                'total_ves' => '100.00',
                'total_usd' => '2.00',
            ],
            'pagos' => [],
        ]);

        self::assertStringStartsWith("\x1B\x40", $binary);
        self::assertStringEndsWith("\x1D\x56\x42\x00", $binary);
    }
}
