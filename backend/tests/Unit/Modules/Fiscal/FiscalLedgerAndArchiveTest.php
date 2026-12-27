<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Fiscal;

use PHPUnit\Framework\TestCase;
use PosCore\Modules\Fiscal\FiscalArchiveCrypto;
use PosCore\Modules\Fiscal\FiscalLedgerBuilder;
use RuntimeException;

final class FiscalLedgerAndArchiveTest extends TestCase
{
    public function testSalesBookSubtractsCreditNotesZerosVoidedAndTotalsRetentionsInBs(): void
    {
        $book = FiscalLedgerBuilder::buildSalesBook(
            fiscalDocs: [
                [
                    'fecha_emision' => '2026-12-26 10:00:00',
                    'tipo_documento' => 'factura',
                    'numero_documento' => 'FAC-00000001',
                    'numero_control' => '00-00000001',
                    'cliente_documento' => 'J-12345678-9',
                    'cliente_nombre' => 'Cliente Uno C.A.',
                    'estado_transmision' => 'emitido',
                    'venta_estado' => 'completada',
                    'tasa_bcv' => '50.0000',
                    'exento_ves' => '100.00',
                    'base_imponible_general_ves' => '200.00',
                    'iva_general_ves' => '32.00',
                    'base_imponible_reducida_ves' => '0.00',
                    'iva_reducido_ves' => '0.00',
                    'base_igtf_ves' => '100.00',
                    'igtf_ves' => '3.00',
                    'total_ves' => '335.00',
                    'total_usd' => '6.70',
                ],
                [
                    'fecha_emision' => '2026-12-26 11:00:00',
                    'tipo_documento' => 'nota_credito',
                    'numero_documento' => 'NCF-00000001',
                    'numero_control' => '00-00000002',
                    'numero_documento_origen' => 'FAC-00000001',
                    'cliente_documento' => 'J-12345678-9',
                    'cliente_nombre' => 'Cliente Uno C.A.',
                    'estado_transmision' => 'emitido',
                    'venta_estado' => 'completada',
                    'tasa_bcv' => '50.0000',
                    'exento_ves' => '0.00',
                    'base_imponible_general_ves' => '50.00',
                    'iva_general_ves' => '8.00',
                    'base_imponible_reducida_ves' => '0.00',
                    'iva_reducido_ves' => '0.00',
                    'base_igtf_ves' => '0.00',
                    'igtf_ves' => '0.00',
                    'total_ves' => '58.00',
                    'total_usd' => '1.16',
                ],
                [
                    'fecha_emision' => '2026-12-26 12:00:00',
                    'tipo_documento' => 'factura',
                    'numero_documento' => 'FAC-00000002',
                    'numero_control' => '00-00000003',
                    'venta_estado' => 'anulada',
                    'tasa_bcv' => '50.0000',
                    'total_ves' => '500.00',
                    'total_usd' => '10.00',
                ],
                [
                    'fecha_emision' => '2026-12-26 12:30:00',
                    'tipo_documento' => 'guia_despacho',
                    'numero_documento' => 'GD-00000001',
                    'total_ves' => '0.00',
                ],
            ],
            retentions: [
                [
                    'fecha_comprobante' => '2026-12-26',
                    'tipo' => 'iva',
                    'numero_comprobante' => '20261200000001',
                    'porcentaje' => '75.00',
                    'cliente_documento' => 'J-12345678-9',
                    'cliente_nombre' => 'Cliente Uno C.A.',
                    'numero_factura_afectada' => 'FAC-00000001',
                    'monto_retenido_ves' => '24.00',
                    'monto_retenido_usd' => '0.48',
                ],
            ],
            includeUsdRef: true,
        );

        self::assertCount(3, $book['filas']); // Excluye guia_despacho
        self::assertSame('100.00', $book['totales']['exento_ves']);
        self::assertSame('150.00', $book['totales']['base_general_ves']);
        self::assertSame('24.00', $book['totales']['iva_general_ves']);
        self::assertSame('3.00', $book['totales']['igtf_ves']);
        self::assertSame('277.00', $book['totales']['total_ves']);
        self::assertSame('24.00', $book['totales']['retenciones_iva_ves']);
        self::assertSame('5.54', $book['totales']['total_usd_ref']);
        self::assertSame('ANULADA', $book['filas'][2]['cliente_nombre']);
    }

    public function testPurchasesBookAndSafeCsvEscapeFormulas(): void
    {
        $book = FiscalLedgerBuilder::buildPurchasesBook([
            [
                'fecha_factura' => '2026-12-26',
                'numero_compra' => 'CMP-00000001',
                'numero_factura_proveedor' => '000998',
                'numero_control_proveedor' => '00-001122',
                'proveedor_tipo_documento' => 'J',
                'proveedor_numero_documento' => '312345678',
                'proveedor_nombre' => '=SUM(A1:A2)',
                'estado' => 'registrada',
                'tasa_bcv' => '50.0000',
                'subtotal_ves' => '1000.00',
                'impuesto_iva_ves' => '160.00',
                'total_ves' => '1160.00',
                'total_usd' => '23.20',
            ],
        ], includeUsdRef: false);

        self::assertArrayNotHasKey('total_usd_ref', $book['totales']);
        self::assertSame('1160.00', $book['totales']['total_ves']);

        $csv = FiscalLedgerBuilder::toSafeCsv(['Proveedor'], [['=SUM(A1:A2)']]);
        self::assertStringStartsWith("\xEF\xBB\xBF", $csv);
        self::assertStringContainsString("'=SUM(A1:A2)", $csv);
    }

    public function testAes256GcmArchiveRoundTripAndTamperDetection(): void
    {
        $packed = FiscalArchiveCrypto::buildVerifiableZip(
            [
                'libros/libro_ventas.csv' => "Fecha,Total\n2026-12-26,335.00\n",
                'documentos/FAC-00000001.json' => '{"numero_documento":"FAC-00000001"}',
            ],
            ['periodo_desde' => '2026-12-01', 'periodo_hasta' => '2026-12-31'],
        );

        self::assertArrayHasKey('libros/libro_ventas.csv', $packed['manifiesto']['archivos']);
        self::assertSame(64, strlen($packed['manifiesto']['archivos']['libros/libro_ventas.csv']['sha256']));

        $secret = 'clave-maestra-fiscal-2026';
        $encrypted = FiscalArchiveCrypto::encryptBytes($packed['zip_bytes'], $secret);
        self::assertStringStartsWith('MSTR1', $encrypted);

        $decrypted = FiscalArchiveCrypto::decryptBytes($encrypted, $secret);
        self::assertSame($packed['zip_bytes'], $decrypted);

        // Alterar un solo byte del ciphertext debe fallar autenticacion GCM
        $tampered = $encrypted;
        $tampered[strlen($tampered) - 1] = chr(ord($tampered[strlen($tampered) - 1]) ^ 0xFF);
        $this->expectException(RuntimeException::class);
        FiscalArchiveCrypto::decryptBytes($tampered, $secret);
    }
}
