<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Diagnostics;

use PHPUnit\Framework\TestCase;
use PosCore\Core\Diagnostics\ErrorSanitizer;

final class ErrorSanitizerTest extends TestCase
{
    public function testRedactsSensitiveKeysRecursively(): void
    {
        $raw = [
            'usuario' => 'soporte',
            'clave' => 'SuperSecreta123!',
            'pin' => '1234',
            'nested' => [
                'token' => 'abc.def.ghi',
                'Authorization' => 'Bearer eyJhbGciOiJIUzI1NiJ9.payload1234567890.signature1234567890',
                'API_KEY' => 'sk_live_987654321',
                'detalle' => 'OK',
            ],
        ];

        $clean = ErrorSanitizer::sanitizeContext($raw);

        self::assertIsArray($clean);
        self::assertSame('soporte', $clean['usuario']);
        self::assertSame('[OCULTO]', $clean['clave']);
        self::assertSame('[OCULTO]', $clean['pin']);
        self::assertSame('[OCULTO]', $clean['nested']['token']);
        self::assertSame('[OCULTO]', $clean['nested']['Authorization']);
        self::assertSame('[OCULTO]', $clean['nested']['API_KEY']);
        self::assertSame('OK', $clean['nested']['detalle']);
    }

    public function testRedactsSecretsInsideFreeTextStrings(): void
    {
        $message = 'Fallo con Authorization: Bearer miTokenUltraSecreto12345 y clave=MiClave999 y mysql://root:dbpass@127.0.0.1:3306/pos';
        $sanitized = ErrorSanitizer::sanitizeString($message);

        self::assertStringNotContainsString('miTokenUltraSecreto12345', $sanitized);
        self::assertStringNotContainsString('MiClave999', $sanitized);
        self::assertStringNotContainsString('dbpass', $sanitized);
        self::assertStringContainsString('[OCULTO]', $sanitized);
    }

    public function testComputesDeterministicFingerprintIgnoringNumericIds(): void
    {
        $fp1 = ErrorSanitizer::computeFingerprint(
            'backend',
            'ventas',
            'PDO_ERROR',
            'backend/src/Modules/Sales/SaleService.php',
            120,
            'Venta 1042 fallo en 2026-12-26 10:15:00',
        );
        $fp2 = ErrorSanitizer::computeFingerprint(
            'backend',
            'ventas',
            'PDO_ERROR',
            'backend/src/Modules/Sales/SaleService.php',
            120,
            'Venta 9981 fallo en 2026-12-27 22:01:59',
        );

        self::assertSame(64, strlen($fp1));
        self::assertSame($fp1, $fp2);
    }
}
