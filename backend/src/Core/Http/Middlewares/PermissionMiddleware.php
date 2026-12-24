<?php

declare(strict_types=1);

namespace PosCore\Core\Http\Middlewares;

use PosCore\Core\Exceptions\AuthException;
use PosCore\Core\Http\Request;

final class PermissionMiddleware implements MiddlewareInterface
{
    /**
     * @param list<string> $requiredPermissions
     * @param list<string> $allowedRoles
     */
    private function __construct(
        private readonly array $requiredPermissions = [],
        private readonly array $allowedRoles = [],
    ) {}

    public static function require(string ...$permissions): self
    {
        return new self(requiredPermissions: array_values($permissions));
    }

    public static function requireRole(string ...$roles): self
    {
        return new self(allowedRoles: array_values($roles));
    }

    public function handle(Request $request, callable $next): void
    {
        $user = $request->user();
        if ($user === null) {
            throw AuthException::unauthorized('Sesion no autenticada.');
        }

        $roleCode = (string) ($user['rol_codigo'] ?? '');
        if ($this->allowedRoles !== [] && !in_array($roleCode, $this->allowedRoles, true)) {
            throw AuthException::forbidden('Tu rol no tiene acceso a este recurso.');
        }

        if ($this->requiredPermissions !== []) {
            /** @var list<string> $userPerms */
            $userPerms = is_array($user['permisos'] ?? null) ? $user['permisos'] : [];
            foreach ($this->requiredPermissions as $permission) {
                if (!in_array($permission, $userPerms, true)) {
                    throw AuthException::forbidden(
                        sprintf('No cuentas con el permiso requerido (%s).', $permission),
                    );
                }
            }
        }

        $next($request);
    }
}
