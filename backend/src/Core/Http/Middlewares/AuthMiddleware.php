<?php

declare(strict_types=1);

namespace PosCore\Core\Http\Middlewares;

use PosCore\Core\Database\Connection;
use PosCore\Core\Exceptions\AuthException;
use PosCore\Core\Http\Request;
use PosCore\Core\Security\TokenManager;
use PosCore\Modules\Auth\AuthRepository;

final class AuthMiddleware implements MiddlewareInterface
{
    public function __construct(
        private readonly ?TokenManager $tokenManager = null,
        private readonly ?AuthRepository $authRepository = null,
    ) {}

    public function handle(Request $request, callable $next): void
    {
        $authHeader = $request->header('authorization');
        if ($authHeader === null || !preg_match('/^Bearer\s+(.+)$/i', trim($authHeader), $matches)) {
            throw AuthException::unauthorized('Se requiere un token de autenticación Bearer.');
        }

        $tokenManager = $this->tokenManager ?? new TokenManager();
        $claims = $tokenManager->verify($matches[1]);

        $userId = (int) $claims['sub'];
        $repo = $this->authRepository ?? new AuthRepository(Connection::get());
        $user = $repo->findActiveUserContextById($userId);

        if ($user === null) {
            throw AuthException::unauthorized('Usuario inactivo o no encontrado.');
        }

        // Aislamiento estricto fail-closed del rol tecnico 'soporte' (DIA-01):
        // solo puede acceder a /api/auth/me y /api/sistema/*; cero acceso comercial.
        $roleCode = (string) ($user['rol_codigo'] ?? '');
        if ($roleCode === 'soporte' && !self::isAllowedForSupportRole($request->path())) {
            throw AuthException::forbidden(
                'El rol soporte esta aislado y solo puede acceder al modulo de diagnostico.',
            );
        }

        $request->setUser($user);
        $next($request);
    }

    public static function isAllowedForSupportRole(string $path): bool
    {
        return $path === '/api/auth/me'
            || $path === '/api/sistema'
            || str_starts_with($path, '/api/sistema/');
    }
}
