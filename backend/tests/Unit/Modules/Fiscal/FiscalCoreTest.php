<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Fiscal;

use InvalidArgumentException;
use PHPUnit\Framework\TestCase;
use PosCore\Modules\Fiscal\FiscalDocumentBuilder;
use PosCore\Modules\Fiscal\HttpDigitalPrinterAdapter;
use PosCore\Modules\Fiscal\SandboxDigitalPrinterAdapter;
use PosCore\Modules\Settings\SettingsService;

final class FiscalCoreTest extends TestCase
{
    public function testFormatsGaplessFiscalCorrelatives(): void
    {
        self::assertSame('FAC-00000001', FiscalDocumentBuilder::formatCorrelative('FAC-', 1, 8));
        self::assertSame('NCF-000042', FiscalDocumentBuilder::formatCorrelative('NCF-', 42, 6));

        $this->expectException(InvalidArgumentException::class);
        FiscalDocumentBuilder::formatCorrelative('FAC-', 0, 8);
    }

    public function testClassifiesSeniatTaxBucketsInExactVes(): void
    {
        $buckets = FiscalDocumentBuilder::classifyTaxBucketsVes([
            [
                'total_linea_ves' => '100.00',
                'impuesto_iva_ves' => '0.00',
                'tasa_impuesto_historico' => '0.0000',
            ],
            [
                'total_linea_ves' => '108.00',
                'impuesto_iva_ves' => '8.00',
                'tasa_impuesto_historico' => '8.0000',
            ],
            [
                'total_linea_ves' => '232.00',
                'impuesto_iva_ves' => '32.00',
                'tasa_impuesto_historico' => '16.0000',
            ],
        ]);

        self::assertSame('100.00', $buckets['exento_ves']);
        self::assertSame('100.00', $buckets['base_imponible_reducida_ves']);
        self::assertSame('8.00', $buckets['iva_reducido_ves']);
        self::assertSame('200.00', $buckets['base_imponible_general_ves']);
        self::assertSame('32.00', $buckets['iva_general_ves']);
    }

    public function testValidatesContingencyControlNumberRanges(): void
    {
        self::assertTrue(FiscalDocumentBuilder::isControlNumberWithinRange('00-00000150', '00-00000100', '00-00000200'));
        self::assertFalse(FiscalDocumentBuilder::isControlNumberWithinRange('00-00000099', '00-00000100', '00-00000200'));
        self::assertFalse(FiscalDocumentBuilder::isControlNumberWithinRange('00-00000201', '00-00000100', '00-00000200'));
        self::assertFalse(FiscalDocumentBuilder::isControlNumberWithinRange('SIN-DIGITOS', '00-00000100', '00-00000200'));
    }

    public function testProducesDeterministicSha256PreservationHashRegardlessOfKeyOrder(): void
    {
        $a = FiscalDocumentBuilder::canonicalizeForPreservation([
            'total_ves' => '232.00',
            'emisor' => ['rif' => 'J-12345678-9', 'nombre' => 'Comercio A'],
        ]);
        $b = FiscalDocumentBuilder::canonicalizeForPreservation([
            'emisor' => ['nombre' => 'Comercio A', 'rif' => 'J-12345678-9'],
            'total_ves' => '232.00',
        ]);

        self::assertSame($a['json'], $b['json']);
        self::assertSame($a['hash_sha256'], $b['hash_sha256']);
        self::assertSame(64, strlen($a['hash_sha256']));
    }

    public function testSandboxDigitalPrinterAdapterAssignsControlCodeAndHandlesFailure(): void
    {
        $okAdapter = new SandboxDigitalPrinterAdapter('01', false);
        $resOk = $okAdapter->assignAndTransmit([
            'documento_fiscal_id' => 17,
            'numero_documento' => 'FAC-00000017',
            'hash_sha256' => str_repeat('a', 64),
        ]);

        self::assertTrue($resOk->success);
        self::assertSame('01-00000017', $resOk->numeroControl);
        self::assertNotEmpty($resOk->codigoValidacion);
        self::assertStringContainsString('01-00000017', (string) $resOk->urlQr);

        $failAdapter = new SandboxDigitalPrinterAdapter('01', true);
        $resFail = $failAdapter->assignAndTransmit(['documento_fiscal_id' => 18]);
        self::assertFalse($resFail->success);
        self::assertSame(503, $resFail->httpStatus);
        self::assertNull($resFail->numeroControl);
    }

    public function testHttpDigitalPrinterAdapterRejectsNonHttpsUrls(): void
    {
        $adapter = new HttpDigitalPrinterAdapter('http://inseguro.local');
        $res = $adapter->assignAndTransmit(['documento_fiscal_id' => 1]);

        self::assertFalse($res->success);
        self::assertStringContainsString('HTTPS', (string) $res->errorMessage);
    }

    public function testSettingsServiceValidatesFase8FiscalKeys(): void
    {
        self::assertSame('imprenta_digital', SettingsService::normalizeAndValidateSetting('fiscal.modalidad_emision', 'IMPRENTA_DIGITAL', 'texto'));
        self::assertSame('sandbox_local', SettingsService::normalizeAndValidateSetting('fiscal.imprenta_proveedor', 'sandbox_local', 'texto'));
        self::assertSame('https://imprenta.ejemplo.ve/api', SettingsService::normalizeAndValidateSetting('fiscal.imprenta_url', 'https://imprenta.ejemplo.ve/api', 'texto'));
        self::assertSame('J-12345678-9', SettingsService::normalizeAndValidateSetting('fiscal.imprenta_rif', 'j123456789', 'texto'));
        self::assertSame('00', SettingsService::normalizeAndValidateSetting('fiscal.imprenta_prefijo_control', '00', 'texto'));

        $this->expectException(InvalidArgumentException::class);
        SettingsService::normalizeAndValidateSetting('fiscal.imprenta_url', 'http://inseguro.ve', 'texto');
    }
}
