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

    public function testShowsNonFiscalNoticeMultiRateIvaBreakdownIgtfBaseAndBankInfo(): void
    {
        $text = Pos80cReceiptBuilder::buildPlainText([
            'numero_venta' => 'V-00000042',
            'fecha_emision' => '2026-12-25 21:15:30',
            'columnas' => 42,
            'estado_fiscal' => 'ninguno',
            'comercio' => ['nombre' => 'Bodegon Lara C.A.', 'rif' => 'J-50000001-2'],
            'tasa_bcv' => '50.0000',
            'items' => [
                [
                    'nombre' => 'Harina de Maiz',
                    'cantidad' => '1.000',
                    'precio_unitario_ves' => '50.00',
                    'total_linea_ves' => '50.00',
                    'exento' => true,
                ],
                [
                    'nombre' => 'Refresco 2L',
                    'cantidad' => '1.000',
                    'precio_unitario_ves' => '100.00',
                    'total_linea_ves' => '116.00',
                    'exento' => false,
                ],
            ],
            'desglose_iva' => [
                ['tasa' => '0.0000', 'base_ves' => '50.00', 'impuesto_ves' => '0.00', 'exento' => true],
                ['tasa' => '8.0000', 'base_ves' => '25.00', 'impuesto_ves' => '2.00', 'exento' => false],
                ['tasa' => '16.0000', 'base_ves' => '100.00', 'impuesto_ves' => '16.00', 'exento' => false],
            ],
            'totales' => [
                'subtotal_ves' => '175.00',
                'descuento_ves' => '0.00',
                'impuesto_iva_ves' => '18.00',
                'base_igtf_ves' => '100.00',
                'tasa_igtf' => '3.00',
                'igtf_ves' => '3.00',
                'total_ves' => '196.00',
                'total_usd' => '3.92',
            ],
            'pagos' => [
                [
                    'tipo_operacion' => 'pago',
                    'metodo_pago' => 'pago_movil',
                    'moneda' => 'VES',
                    'monto' => '96.00',
                    'referencia' => '123456',
                    'banco_codigo' => '0102',
                    'dato_pagador' => '0412-5550199',
                ],
            ],
        ], 42);

        self::assertStringContainsString('DOCUMENTO NO FISCAL', $text);
        self::assertStringContainsString('Fecha/Hora:', $text);
        self::assertStringContainsString('Exento (E):', $text);
        self::assertStringContainsString('BI (8%):', $text);
        self::assertStringContainsString('IVA (8%):', $text);
        self::assertStringContainsString('BI (16%):', $text);
        self::assertStringContainsString('IVA (16%):', $text);
        self::assertStringContainsString('Base IGTF:', $text);
        self::assertStringContainsString('IGTF (3%):', $text);
        self::assertStringContainsString('[0102] #123456', $text);
        self::assertStringContainsString('Pagador: 0412-5550199', $text);

        foreach (explode("\n", trim($text)) as $line) {
            self::assertLessThanOrEqual(42, mb_strlen($line, 'UTF-8'), "Linea excede 42 cols: {$line}");
        }
    }

    public function testFiscalPrintedReceiptOmitsNonFiscalNotice(): void
    {
        $text = Pos80cReceiptBuilder::buildPlainText([
            'numero_venta' => 'V-00000043',
            'fecha_emision' => '2026-12-25 21:20:00',
            'columnas' => 42,
            'estado_fiscal' => 'impresa',
            'numero_factura_fiscal' => '00001234',
            'comercio' => ['nombre' => 'Bodegon Lara C.A.'],
            'tasa_bcv' => '50.0000',
            'items' => [],
            'totales' => [
                'subtotal_ves' => '50.00',
                'descuento_ves' => '0.00',
                'impuesto_iva_ves' => '0.00',
                'igtf_ves' => '0.00',
                'total_ves' => '50.00',
                'total_usd' => '1.00',
            ],
            'pagos' => [],
        ], 42);

        self::assertStringNotContainsString('DOCUMENTO NO FISCAL', $text);
        self::assertStringContainsString('00001234', $text);
    }

    public function testSupportsDynamicBlocksWarrantyWholesaleSavingsQrAndThermalRaster(): void
    {
        $payload = [
            'numero_venta' => 'V-00000099',
            'fecha_emision' => '2026-12-26 19:00:00',
            'columnas' => 42,
            'vendedor' => 'Ana Perez',
            'logo_termico_escpos' => true,
            'ahorro_mayor_ves' => '150.00',
            'garantias_categoria' => ['Herramientas: 30 dias de garantia contra defecto'],
            'qr' => [
                'url' => 'https://wa.me/584121234567',
                'etiqueta' => 'Escribenos por WhatsApp',
            ],
            'bloques_ticket' => [
                ['id' => 'logo', 'activo' => true],
                ['id' => 'datos_comercio', 'activo' => true],
                ['id' => 'aviso_fiscal', 'activo' => true],
                ['id' => 'vendedor', 'activo' => true],
                ['id' => 'items', 'activo' => true],
                ['id' => 'ahorro_mayor', 'activo' => true],
                ['id' => 'totales', 'activo' => true],
                ['id' => 'garantias_categoria', 'activo' => true],
                ['id' => 'qr', 'activo' => true],
                ['id' => 'pie_ticket', 'activo' => false],
            ],
            'comercio' => [
                'nombre' => 'Ferreteria Central',
                'ruta_logo' => '/uploads/comercio/logo.webp',
                'pie_ticket' => 'No debe imprimirse',
            ],
            'tasa_bcv' => '50.0000',
            'items' => [],
            'totales' => [
                'subtotal_ves' => '500.00',
                'descuento_ves' => '0.00',
                'impuesto_iva_ves' => '0.00',
                'igtf_ves' => '0.00',
                'total_ves' => '500.00',
                'total_usd' => '10.00',
            ],
            'pagos' => [],
        ];

        $text = Pos80cReceiptBuilder::buildPlainText($payload, 42);
        self::assertStringContainsString('[LOGO COMERCIO]', $text);
        self::assertStringContainsString('Vendedor: Ana Perez', $text);
        self::assertStringContainsString('Ahorro Mayor (ref.):', $text);
        self::assertStringContainsString('Bs. 150,00', $text);
        self::assertStringContainsString('GARANTIA', $text);
        self::assertStringContainsString('Escribenos por WhatsApp', $text);
        self::assertStringNotContainsString('No debe imprimirse', $text);

        $raster = Pos80cReceiptBuilder::buildEscPosRasterBitmap(['10000001', '01111110']);
        self::assertStringStartsWith("\x1D\x76\x30\x00\x01\x00\x02\x00", $raster);
        self::assertSame("\x81\x7E", substr($raster, 8));

        $binary = Pos80cReceiptBuilder::buildEscPosBinary($payload, false, $raster);
        self::assertStringContainsString("\x1D\x76\x30\x00", $binary);
        self::assertStringContainsString("\x1D\x28\x6B", $binary);
        self::assertStringContainsString('https://wa.me/584121234567', $binary);
    }
}
