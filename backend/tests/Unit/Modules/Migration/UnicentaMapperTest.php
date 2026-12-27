<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Migration;

use PHPUnit\Framework\TestCase;
use PosCore\Modules\Migration\UnicentaMapper;

final class UnicentaMapperTest extends TestCase
{
    public function testNormalizeLegacyDecimalHandlesCommonAndScientificFormats(): void
    {
        self::assertSame('0.00', UnicentaMapper::normalizeLegacyDecimal(null, 2));
        self::assertSame('0.00', UnicentaMapper::normalizeLegacyDecimal('', 2));
        self::assertSame('0.00', UnicentaMapper::normalizeLegacyDecimal('abc', 2));
        self::assertSame('12.35', UnicentaMapper::normalizeLegacyDecimal('12,345', 2));
        self::assertSame('15.5000', UnicentaMapper::normalizeLegacyDecimal('15.5', 4));
        self::assertSame('0.000010', UnicentaMapper::normalizeLegacyDecimal('1E-5', 6));
        self::assertSame('-3.250', UnicentaMapper::normalizeLegacyDecimal('-3.25', 3));
    }

    public function testParseVenezuelanDocumentExtractsTypeAndDigitsOrDeterministicFallback(): void
    {
        self::assertSame(['V', '12345678'], UnicentaMapper::parseVenezuelanDocument('v-12.345.678'));
        self::assertSame(['J', '401234567'], UnicentaMapper::parseVenezuelanDocument('J-40123456-7'));
        self::assertSame(['G', '200001234'], UnicentaMapper::parseVenezuelanDocument('g 200001234'));
        self::assertSame(['V', '18999000'], UnicentaMapper::parseVenezuelanDocument('18999000'));

        $fallback1 = UnicentaMapper::parseVenezuelanDocument('', 'cust-legacy-1');
        $fallback2 = UnicentaMapper::parseVenezuelanDocument('', 'cust-legacy-1');
        self::assertSame($fallback1, $fallback2);
        self::assertSame('V', $fallback1[0]);
        self::assertStringStartsWith('LEG', $fallback1[1]);
    }

    public function testMapCustomerSanitizesEmailAndCreditLimit(): void
    {
        $mapped = UnicentaMapper::mapCustomer([
            'ID' => 'cust-01',
            'TAXID' => 'J-31234567-8',
            'NAME' => 'Abastos La Esquina C.A.',
            'PHONE' => '0414-5551234',
            'EMAIL' => 'correo-invalido',
            'ADDRESS' => 'Av. Bolivar',
            'CITY' => 'Valencia',
            'MAXDEBT' => '150.5',
            'VISIBLE' => 1,
        ]);

        self::assertSame('cust-01', $mapped['legacy_id']);
        self::assertSame('J', $mapped['tipo_documento']);
        self::assertSame('312345678', $mapped['numero_documento']);
        self::assertNull($mapped['correo']);
        self::assertSame('Av. Bolivar, Valencia', $mapped['direccion']);
        self::assertSame('150.50', $mapped['limite_credito_usd']);
        self::assertSame(15, $mapped['dias_credito']);
        self::assertTrue($mapped['activo']);
    }

    public function testMapCategoryPreservesParentLegacyId(): void
    {
        $mapped = UnicentaMapper::mapCategory([
            'ID' => 'cat-bebidas',
            'PARENTID' => 'cat-raiz',
            'NAME' => 'Bebidas Frias',
        ], 3);

        self::assertSame('cat-bebidas', $mapped['legacy_id']);
        self::assertSame('cat-raiz', $mapped['parent_legacy_id']);
        self::assertSame('Bebidas Frias', $mapped['nombre']);
        self::assertSame(3, $mapped['orden']);
        self::assertTrue($mapped['activo']);
    }

    public function testMapProductSupportsUsdAndVesConversionWithBcmath(): void
    {
        $usdProduct = UnicentaMapper::mapProduct([
            'ID' => 'prod-1',
            'REFERENCE' => 'REF-001',
            'CODE' => '7591234567890',
            'NAME' => 'Café Molido 500g',
            'PRICEBUY' => '2.50',
            'PRICESELL' => '3.75',
            'ISSCALE' => 1,
            'ISSERVICE' => 0,
        ], 2, 10, 'usd', '50.0000');

        self::assertSame('2.5000', $usdProduct['costo_usd']);
        self::assertSame('3.7500', $usdProduct['precio_detal_usd']);
        self::assertSame('KG', $usdProduct['unidad_medida']);
        self::assertTrue($usdProduct['permite_cantidad_decimal']);
        self::assertTrue($usdProduct['controla_inventario']);
        self::assertStringContainsString('cafe molido 500g', $usdProduct['texto_busqueda']);

        $vesProduct = UnicentaMapper::mapProduct([
            'ID' => 'prod-2',
            'REFERENCE' => 'REF-002',
            'NAME' => 'Servicio Tecnico',
            'PRICEBUY' => '0',
            'PRICESELL' => '100.00',
            'ISSERVICE' => 1,
        ], 1, null, 'ves', '50.0000');

        self::assertSame('2.0000', $vesProduct['precio_detal_usd']);
        self::assertFalse($vesProduct['controla_inventario']);
    }

    public function testMatchTaxIdFromLegacyRateHandlesFractionsAndPercentages(): void
    {
        $mostraTaxes = [
            ['id' => 1, 'tasa' => '0.0000'],
            ['id' => 2, 'tasa' => '16.0000'],
            ['id' => 3, 'tasa' => '8.0000'],
        ];

        self::assertSame(2, UnicentaMapper::matchTaxIdFromLegacyRate('0.16', $mostraTaxes, 1));
        self::assertSame(2, UnicentaMapper::matchTaxIdFromLegacyRate('16.00', $mostraTaxes, 1));
        self::assertSame(3, UnicentaMapper::matchTaxIdFromLegacyRate('0.08', $mostraTaxes, 1));
        self::assertSame(1, UnicentaMapper::matchTaxIdFromLegacyRate('0', $mostraTaxes, 2));
        self::assertSame(2, UnicentaMapper::matchTaxIdFromLegacyRate('0.21', $mostraTaxes, 2));
    }

    public function testExtractBlobImageToDiskWritesValidImageAndRejectsGarbage(): void
    {
        $tmpDir = sys_get_temp_dir() . '/mostra_mig_test_' . bin2hex(random_bytes(4));
        mkdir($tmpDir, 0775, true);

        try {
            // 1x1 PNG valido (base64)
            $pngBytes = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=');
            self::assertIsString($pngBytes);

            $extracted = UnicentaMapper::extractBlobImageToDisk($pngBytes, $tmpDir, 'productos', 'legacy-prod-99');
            self::assertNotNull($extracted);
            self::assertStringStartsWith('/uploads/productos/leg_', $extracted['thumb_path']);
            self::assertFileExists($tmpDir . $extracted['thumb_path']);
            self::assertFileExists($tmpDir . $extracted['large_path']);

            $rejected = UnicentaMapper::extractBlobImageToDisk('not-an-image-at-all-123456', $tmpDir, 'productos', 'bad-id');
            self::assertNull($rejected);
        } finally {
            $iterator = new \RecursiveIteratorIterator(
                new \RecursiveDirectoryIterator($tmpDir, \FilesystemIterator::SKIP_DOTS),
                \RecursiveIteratorIterator::CHILD_FIRST,
            );
            foreach ($iterator as $item) {
                $item->isDir() ? @rmdir($item->getPathname()) : @unlink($item->getPathname());
            }
            @rmdir($tmpDir);
        }
    }
}
