<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Diagnostics;

use PHPUnit\Framework\TestCase;
use PosCore\Core\Http\Middlewares\AuthMiddleware;

final class SupportIsolationTest extends TestCase
{
    public function testSupportRoleIsStrictlyIsolatedFromCommercialRoutes(): void
    {
        self::assertTrue(AuthMiddleware::isAllowedForSupportRole('/api/auth/me'));
        self::assertTrue(AuthMiddleware::isAllowedForSupportRole('/api/sistema/diagnostico/resumen'));
        self::assertTrue(AuthMiddleware::isAllowedForSupportRole('/api/sistema/diagnostico/errores'));
        self::assertTrue(AuthMiddleware::isAllowedForSupportRole('/api/sistema/diagnostico/self-test'));
        self::assertTrue(AuthMiddleware::isAllowedForSupportRole('/api/sistema/errores-cliente'));

        // Bloqueo total de rutas comerciales, configuraciones y reportes
        self::assertFalse(AuthMiddleware::isAllowedForSupportRole('/api/ventas'));
        self::assertFalse(AuthMiddleware::isAllowedForSupportRole('/api/ventas/12/ticket-pos80c'));
        self::assertFalse(AuthMiddleware::isAllowedForSupportRole('/api/productos'));
        self::assertFalse(AuthMiddleware::isAllowedForSupportRole('/api/clientes'));
        self::assertFalse(AuthMiddleware::isAllowedForSupportRole('/api/caja/sesiones/activa'));
        self::assertFalse(AuthMiddleware::isAllowedForSupportRole('/api/configuraciones'));
        self::assertFalse(AuthMiddleware::isAllowedForSupportRole('/api/tasas-cambio/vigente'));
        self::assertFalse(AuthMiddleware::isAllowedForSupportRole('/api/reportes/ganancias'));
        self::assertFalse(AuthMiddleware::isAllowedForSupportRole('/api/fiscal/documentos'));
        self::assertFalse(AuthMiddleware::isAllowedForSupportRole('/api/usuarios'));
    }
}
