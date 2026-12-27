<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Settings;

use InvalidArgumentException;
use PHPUnit\Framework\TestCase;
use PosCore\Modules\Settings\SettingsService;

final class SettingsValidationTest extends TestCase
{
    public function testCastsSettingValuesByDeclaredType(): void
    {
        self::assertTrue(SettingsService::castValue('true', 'booleano'));
        self::assertFalse(SettingsService::castValue('false', 'booleano'));
        self::assertSame('3.00', SettingsService::castValue('3.00', 'numero'));
        self::assertSame(['a' => 1], SettingsService::castValue('{"a":1}', 'json'));
        self::assertNull(SettingsService::castValue(null, 'texto'));
    }

    public function testValidatesVenezuelanRifIgtfAndTicketColumns(): void
    {
        self::assertSame('J-12345678-9', SettingsService::normalizeAndValidateSetting('comercio.rif', 'J-12345678-9', 'texto'));
        self::assertSame('3.00', SettingsService::normalizeAndValidateSetting('fiscal.tasa_igtf', '3', 'numero'));
        self::assertSame('42', SettingsService::normalizeAndValidateSetting('impresion.columnas_ticket', '42', 'numero'));
        self::assertSame('true', SettingsService::normalizeAndValidateSetting('fiscal.igtf_habilitado', true, 'booleano'));
    }

    public function testRejectsInvalidRifFormat(): void
    {
        $this->expectException(InvalidArgumentException::class);
        SettingsService::normalizeAndValidateSetting('comercio.rif', 'X-123', 'texto');
    }

    public function testRejectsOutOfRangeTicketColumns(): void
    {
        $this->expectException(InvalidArgumentException::class);
        SettingsService::normalizeAndValidateSetting('impresion.columnas_ticket', '18', 'numero');
    }

    public function testAcceptsVenezuelanCommaAndRejectsSilentRounding(): void
    {
        self::assertSame('3.00', SettingsService::normalizeAndValidateSetting('fiscal.tasa_igtf', '3,00', 'numero'));
        self::assertSame('16.2500', SettingsService::parseStrictFlexibleDecimal('16,2500', 4));
        self::assertSame('1200.50', SettingsService::parseStrictFlexibleDecimal('1.200,50', 2));
        self::assertSame('J-12345678-9', SettingsService::normalizeAndValidateSetting('comercio.rif', 'j123456789', 'texto'));

        $this->expectException(InvalidArgumentException::class);
        SettingsService::normalizeAndValidateSetting('fiscal.tasa_igtf', '3.129', 'numero');
    }

    public function testRejectsNonIntegerTicketColumns(): void
    {
        $this->expectException(InvalidArgumentException::class);
        SettingsService::normalizeAndValidateSetting('impresion.columnas_ticket', '42.6', 'numero');
    }

    public function testStrictBooleanParsingRejectsAmbiguousStrings(): void
    {
        self::assertFalse(SettingsService::parseStrictBool('false'));
        self::assertTrue(SettingsService::parseStrictBool('true'));
        $this->expectException(InvalidArgumentException::class);
        SettingsService::parseStrictBool('talvez');
    }

    public function testRejectsOversizedMerchantName(): void
    {
        $this->expectException(InvalidArgumentException::class);
        SettingsService::normalizeAndValidateSetting('comercio.nombre', str_repeat('A', 121), 'texto');
    }

    public function testValidatesStaleRateHoursAndCashRoundingStep(): void
    {
        self::assertSame('24', SettingsService::normalizeAndValidateSetting('tasas.alerta_horas_vencimiento', '24', 'numero'));
        self::assertSame('0', SettingsService::normalizeAndValidateSetting('caja.redondeo_efectivo_ves', '0', 'numero'));
        self::assertSame('5', SettingsService::normalizeAndValidateSetting('caja.redondeo_efectivo_ves', '5', 'numero'));
        self::assertSame('10', SettingsService::normalizeAndValidateSetting('caja.redondeo_efectivo_ves', '10', 'numero'));

        $this->expectException(InvalidArgumentException::class);
        SettingsService::normalizeAndValidateSetting('caja.redondeo_efectivo_ves', '7', 'numero');
    }

    public function testRejectsInvalidStaleRateThreshold(): void
    {
        $this->expectException(InvalidArgumentException::class);
        SettingsService::normalizeAndValidateSetting('tasas.alerta_horas_vencimiento', '0', 'numero');
    }

    public function testValidatesFase6ProfileBrandAndReceiptSettings(): void
    {
        self::assertSame('ferreteria', SettingsService::normalizeAndValidateSetting('perfil.rubro', 'Ferreteria', 'texto'));
        self::assertSame('VES', SettingsService::normalizeAndValidateSetting('perfil.moneda_protagonista', 'ves', 'texto'));
        self::assertSame('#0A1136', SettingsService::normalizeAndValidateSetting('marca.color_primario', '#0a1136', 'texto'));
        self::assertSame('#26D3B4', SettingsService::normalizeAndValidateSetting('marca.color_acento', '26d3b4', 'texto'));
        self::assertSame('https://wa.me/584121234567', SettingsService::normalizeAndValidateSetting('impresion.qr_url', 'https://wa.me/584121234567', 'texto'));

        $order = SettingsService::normalizePaymentMethodOrder(['zelle', 'pago_movil', 'zelle', 'invalido']);
        self::assertSame('zelle', $order[0]);
        self::assertSame('pago_movil', $order[1]);
        self::assertCount(7, $order);
    }

    public function testRejectsInvalidQrUrlAndBusinessProfile(): void
    {
        $this->expectException(InvalidArgumentException::class);
        SettingsService::normalizeAndValidateSetting('impresion.qr_url', 'javascript:alert(1)', 'texto');
    }

    public function testRejectsUnknownBusinessProfile(): void
    {
        $this->expectException(InvalidArgumentException::class);
        SettingsService::normalizeAndValidateSetting('perfil.rubro', 'panaderia_fantasma', 'texto');
    }
}
