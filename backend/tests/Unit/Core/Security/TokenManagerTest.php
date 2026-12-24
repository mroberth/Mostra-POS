<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Core\Security;

use PHPUnit\Framework\TestCase;
use PosCore\Core\Exceptions\AuthException;
use PosCore\Core\Http\Middlewares\PermissionMiddleware;
use PosCore\Core\Http\Request;
use PosCore\Core\Security\TokenManager;

final class TokenManagerTest extends TestCase
{
    public function testIssuesAndVerifiesValidToken(): void
    {
        $manager = new TokenManager('secret-key-for-unit-tests-1234567890', 3600);
        $token = $manager->issue(42, 'admin');

        $claims = $manager->verify($token);

        self::assertSame(42, $claims['sub']);
        self::assertSame('admin', $claims['rol']);
        self::assertGreaterThan(time(), $claims['exp']);
    }

    public function testRejectsTamperedTokenSignature(): void
    {
        $manager = new TokenManager('secret-key-for-unit-tests-1234567890', 3600);
        $token = $manager->issue(7, 'cajero');

        $parts = explode('.', $token);
        $tampered = $parts[0] . '.' . $parts[1] . '.invalidSignaturePayload';

        $this->expectException(AuthException::class);
        $manager->verify($tampered);
    }

    public function testRejectsTokenSignedWithDifferentSecret(): void
    {
        $issuer = new TokenManager('secret-A-123456789012345678901234', 3600);
        $verifier = new TokenManager('secret-B-123456789012345678901234', 3600);

        $token = $issuer->issue(1, 'admin');

        $this->expectException(AuthException::class);
        $verifier->verify($token);
    }

    public function testPermissionMiddlewareBlocksCashierFromAdminOnlyPermission(): void
    {
        $request = new Request('PUT', '/api/configuraciones');
        $request->setUser([
            'id' => 2,
            'rol_codigo' => 'cajero',
            'permisos' => ['catalogo.consultar', 'ventas.crear'],
        ]);

        $middleware = PermissionMiddleware::require('configuraciones.gestionar');

        $this->expectException(AuthException::class);
        $middleware->handle($request, static function (): void {
            self::fail('No debe ejecutar el controlador sin el permiso requerido.');
        });
    }

    public function testPermissionMiddlewareAllowsAuthorizedUser(): void
    {
        $request = new Request('GET', '/api/productos');
        $request->setUser([
            'id' => 2,
            'rol_codigo' => 'cajero',
            'permisos' => ['catalogo.consultar', 'ventas.crear'],
        ]);

        $called = false;
        $middleware = PermissionMiddleware::require('catalogo.consultar');
        $middleware->handle($request, static function () use (&$called): void {
            $called = true;
        });

        self::assertTrue($called);
    }

    public function testRejectsDefaultSecretInProduction(): void
    {
        $this->expectException(\RuntimeException::class);
        new TokenManager(TokenManager::DEFAULT_DEV_SECRET, 3600, 'production');
    }

    public function testRejectsShortSecretInProduction(): void
    {
        $this->expectException(\RuntimeException::class);
        new TokenManager('short-secret', 3600, 'production');
    }

    public function testRejectsMissingTypHeader(): void
    {
        $secret = 'secret-key-for-unit-tests-1234567890';
        $manager = new TokenManager($secret, 3600, 'testing');
        $header = rtrim(strtr(base64_encode(json_encode(['alg' => 'HS256'], JSON_THROW_ON_ERROR)), '+/', '-_'), '=');
        $payload = rtrim(strtr(base64_encode(json_encode([
            'sub' => 1,
            'exp' => time() + 600,
        ], JSON_THROW_ON_ERROR)), '+/', '-_'), '=');
        $sig = rtrim(strtr(base64_encode(hash_hmac('sha256', "{$header}.{$payload}", $secret, true)), '+/', '-_'), '=');

        $this->expectException(AuthException::class);
        $manager->verify("{$header}.{$payload}.{$sig}");
    }
}
