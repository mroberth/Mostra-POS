<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Auth;

use PHPUnit\Framework\TestCase;
use PosCore\Core\Exceptions\AppException;
use PosCore\Modules\Auth\LoginThrottle;

final class LoginThrottleTest extends TestCase
{
    private string $tempDir;

    protected function setUp(): void
    {
        $this->tempDir = sys_get_temp_dir() . '/pos_core_login_throttle_test_' . bin2hex(random_bytes(4));
        mkdir($this->tempDir, 0775, true);
    }

    protected function tearDown(): void
    {
        $files = glob($this->tempDir . '/*') ?: [];
        foreach ($files as $file) {
            @unlink($file);
        }
        @rmdir($this->tempDir);
    }

    public function testLocksAfterFiveFailuresAndClearsOnSuccess(): void
    {
        $throttle = new LoginThrottle($this->tempDir);

        for ($i = 1; $i <= 4; $i++) {
            self::assertSame($i, $throttle->recordFailure('127.0.0.1', 'cajero01'));
            $throttle->assertNotLocked('127.0.0.1', 'cajero01');
        }

        self::assertSame(5, $throttle->recordFailure('127.0.0.1', 'cajero01'));

        try {
            $throttle->assertNotLocked('127.0.0.1', 'cajero01');
            self::fail('Debio bloquear tras 5 intentos fallidos.');
        } catch (AppException $e) {
            self::assertSame(429, $e->httpStatus());
            self::assertSame('LOGIN_LOCKED', $e->errorCode());
        }

        // Otro usuario en la misma IP no queda bloqueado
        $throttle->assertNotLocked('127.0.0.1', 'admin');

        // Al limpiar tras login exitoso, vuelve a permitir acceso
        $throttle->clear('127.0.0.1', 'cajero01');
        $throttle->assertNotLocked('127.0.0.1', 'cajero01');
    }
}
