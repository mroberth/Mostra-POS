<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Settings;

use InvalidArgumentException;
use PHPUnit\Framework\TestCase;
use PosCore\Modules\Settings\BrandThemeValidator;
use PosCore\Modules\Settings\BusinessProfiles;
use PosCore\Modules\Settings\ReceiptBlocks;

final class Fase6PersonalizationTest extends TestCase
{
    public function testBrandThemeValidatorAcceptsDefaultDmrPaletteAndPicksAccessibleForeground(): void
    {
        $result = BrandThemeValidator::evaluatePalette('#0A1136', '#26D3B4', '#008BA5');

        self::assertTrue($result['cumple_wcag_aa']);
        self::assertSame('#FFFFFF', $result['fg_primario']);
        self::assertSame('#0A1136', $result['fg_acento']);
        self::assertGreaterThanOrEqual(4.5, $result['contraste_primario']);
        self::assertGreaterThanOrEqual(4.5, $result['contraste_acento']);
        self::assertSame([], $result['errores']);
    }

    public function testBrandThemeValidatorRejectsLowContrastInteractiveColor(): void
    {
        $result = BrandThemeValidator::evaluatePalette('#0F172A', '#38BDF8', '#E2E8F0');

        self::assertFalse($result['cumple_wcag_aa']);
        self::assertArrayHasKey('marca.color_interactivo', $result['errores']);
    }

    public function testBrandThemeValidatorRejectsInvalidHex(): void
    {
        $this->expectException(InvalidArgumentException::class);
        BrandThemeValidator::normalizeHex('azul');
    }

    public function testBusinessProfilesExposeFiveRequiredPresets(): void
    {
        $profiles = BusinessProfiles::all();
        $codes = array_column($profiles, 'codigo');

        self::assertCount(5, $profiles);
        self::assertSame(['bodegon', 'ferreteria', 'repuestos', 'licoreria', 'distribuidora'], $codes);
        self::assertSame('VES', BusinessProfiles::find('licoreria')['configuraciones']['perfil.moneda_protagonista']);
        self::assertFalse(BusinessProfiles::find('repuestos')['configuraciones']['pos.permitir_inventario_negativo']);
        self::assertTrue(BusinessProfiles::find('ferreteria')['configuraciones']['perfil.manejar_garantia_seriales']);
    }

    public function testReceiptBlocksNormalizesOrderAndCompletesMissingDefaults(): void
    {
        $normalized = ReceiptBlocks::normalizeList([
            ['id' => 'datos_comercio', 'activo' => true],
            ['id' => 'qr', 'activo' => true],
            ['id' => 'qr', 'activo' => false],
        ]);

        self::assertSame('datos_comercio', $normalized[0]['id']);
        self::assertSame('qr', $normalized[1]['id']);
        self::assertTrue($normalized[1]['activo']);
        self::assertCount(count(ReceiptBlocks::ALLOWED_IDS), $normalized);
    }

    public function testReceiptBlocksValidatesCategoryWarranties(): void
    {
        $warranties = ReceiptBlocks::normalizeCategoryWarranties([
            '1' => 'Garantia 30 dias por defectos de fabrica',
            '2' => '   ',
        ]);

        self::assertSame(['1' => 'Garantia 30 dias por defectos de fabrica'], $warranties);

        $this->expectException(InvalidArgumentException::class);
        ReceiptBlocks::normalizeCategoryWarranties(['no_num' => 'Texto']);
    }
}
