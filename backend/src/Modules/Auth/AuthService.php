<?php

declare(strict_types=1);

namespace PosCore\Modules\Auth;

use InvalidArgumentException;
use PDO;
use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Exceptions\AuthException;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\NotFoundException;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Core\Security\TokenManager;
use Throwable;

final class AuthService
{
    // Hash dummy precomputado para mitigar enumeración de usuarios por diferencia de tiempo
    private const string DUMMY_PASSWORD_HASH = '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi';

    public function __construct(
        private readonly PDO $pdo,
        private readonly AuthRepository $authRepo,
        private readonly TokenManager $tokenManager,
        private readonly AuditLogger $auditLogger,
        private readonly ?LoginThrottle $loginThrottle = null,
    ) {}

    /**
     * @param array<string, mixed> $payload
     * @return array<string, mixed>
     */
    public function login(array $payload, string $ip): array
    {
        $rawUsername = $payload['nombre_usuario'] ?? null;
        $rawPassword = $payload['clave'] ?? null;

        $fieldErrors = [];
        if (!is_string($rawUsername)) {
            $fieldErrors['nombre_usuario'] = 'Ingresa tu usuario.';
            $username = '';
        } else {
            $username = strtolower(trim($rawUsername));
            if ($username === '') {
                $fieldErrors['nombre_usuario'] = 'Ingresa tu usuario.';
            } elseif (mb_strlen($username) > 60) {
                $fieldErrors['nombre_usuario'] = 'El usuario no puede exceder 60 caracteres.';
            }
        }

        if (!is_string($rawPassword) || $rawPassword === '') {
            $fieldErrors['clave'] = 'Ingresa tu contraseña.';
            $password = '';
        } elseif (mb_strlen($rawPassword) > 128) {
            $fieldErrors['clave'] = 'La contraseña no puede exceder 128 caracteres.';
            $password = '';
        } else {
            $password = $rawPassword;
        }

        if ($fieldErrors !== []) {
            throw new ValidationException(
                message: 'Ingresa tu usuario y contraseña para continuar.',
                details: $fieldErrors,
            );
        }

        $throttle = $this->loginThrottle ?? new LoginThrottle();
        $throttle->assertNotLocked($ip, $username);

        $record = $this->authRepo->findUserForLogin($username);
        $hashToVerify = $record !== null ? (string) $record['clave_hash'] : self::DUMMY_PASSWORD_HASH;
        $passwordOk = password_verify($password, $hashToVerify);

        if ($record === null || !$passwordOk) {
            $attempts = $throttle->recordFailure($ip, $username);
            try {
                $this->auditLogger->record(
                    userId: $record !== null ? (int) $record['id'] : null,
                    action: 'auth.login_failed',
                    entityType: 'usuarios',
                    entityId: $record !== null ? (int) $record['id'] : $username,
                    before: null,
                    after: ['nombre_usuario' => $username, 'intentos' => $attempts],
                    ipAddress: $ip,
                );
            } catch (Throwable) {
                // No ocultar el error 401 si falla el log de auditoría
            }

            throw AuthException::unauthorized('Usuario o contraseña incorrectos.');
        }

        if ((int) $record['activo'] !== 1) {
            throw AuthException::forbidden('Esta cuenta está desactivada. Contacta al administrador.');
        }

        $throttle->clear($ip, $username);

        $userId = (int) $record['id'];
        $canonicalUsername = (string) $record['nombre_usuario'];
        $roleCode = (string) $record['rol_codigo'];
        $permissions = $this->authRepo->findPermissionsByRoleId((int) $record['rol_id']);

        $this->pdo->beginTransaction();
        try {
            $this->authRepo->updateLastLogin($userId);
            $this->auditLogger->record(
                userId: $userId,
                action: 'auth.login',
                entityType: 'usuarios',
                entityId: $userId,
                before: null,
                after: ['nombre_usuario' => $canonicalUsername, 'rol' => $roleCode],
                ipAddress: $ip,
            );
            $this->pdo->commit();
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        $token = $this->tokenManager->issue($userId, $roleCode);

        return [
            'token' => $token,
            'expires_in' => $this->tokenManager->ttlSeconds(),
            'usuario' => [
                'id' => $userId,
                'nombre_usuario' => $canonicalUsername,
                'nombre_completo' => (string) $record['nombre_completo'],
                'rol_id' => (int) $record['rol_id'],
                'rol_codigo' => $roleCode,
                'rol_nombre' => (string) $record['rol_nombre'],
                'permisos' => $permissions,
            ],
        ];
    }

    /**
     * @param array<string, mixed> $authUser
     * @return array<string, mixed>
     */
    public function me(array $authUser): array
    {
        return [
            'id' => (int) $authUser['id'],
            'nombre_usuario' => (string) $authUser['nombre_usuario'],
            'nombre_completo' => (string) $authUser['nombre_completo'],
            'rol_id' => (int) $authUser['rol_id'],
            'rol_codigo' => (string) $authUser['rol_codigo'],
            'rol_nombre' => (string) $authUser['rol_nombre'],
            'permisos' => $authUser['permisos'],
        ];
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listUsers(): array
    {
        return $this->authRepo->listUsers();
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listRoles(): array
    {
        return $this->authRepo->listRoles();
    }

    public static function parseStrictBool(mixed $value): bool
    {
        if (is_bool($value)) {
            return $value;
        }
        if ($value === 1 || $value === '1') {
            return true;
        }
        if ($value === 0 || $value === '0') {
            return false;
        }
        if (is_string($value)) {
            $lower = strtolower(trim($value));
            if ($lower === 'true') {
                return true;
            }
            if ($lower === 'false') {
                return false;
            }
        }
        throw new InvalidArgumentException('Debe ser un valor booleano (true o false).');
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function createUser(array $payload, array $actor, string $ip): array
    {
        $username = strtolower(trim((string) ($payload['nombre_usuario'] ?? '')));
        $fullName = trim((string) ($payload['nombre_completo'] ?? ''));
        $password = (string) ($payload['clave'] ?? '');
        $roleId = (int) ($payload['rol_id'] ?? 0);

        $errors = [];
        $active = true;
        try {
            $active = array_key_exists('activo', $payload) ? self::parseStrictBool($payload['activo']) : true;
        } catch (InvalidArgumentException $e) {
            $errors['activo'] = $e->getMessage();
        }

        if ($username === '' || preg_match('/^[a-z0-9._-]{3,60}$/', $username) !== 1) {
            $errors['nombre_usuario'] = 'Usa entre 3 y 60 caracteres en minusculas (letras, numeros, punto, guion).';
        }
        if ($fullName === '' || mb_strlen($fullName) > 120) {
            $errors['nombre_completo'] = 'El nombre completo es obligatorio (maximo 120 caracteres).';
        }
        if (mb_strlen($password) < 8) {
            $errors['clave'] = 'La clave debe tener al menos 8 caracteres.';
        } elseif (mb_strlen($password) > 128) {
            $errors['clave'] = 'La clave no puede exceder 128 caracteres.';
        }
        $targetRole = $roleId > 0 ? $this->authRepo->findRoleById($roleId) : null;
        if ($targetRole === null) {
            $errors['rol_id'] = 'Selecciona un rol valido.';
        } elseif ((string) ($targetRole['codigo'] ?? '') === 'soporte') {
            throw new DomainException(
                'El usuario soporte solo puede crearse mediante el script CLI backend/bin/support_user.php.',
                403,
                'SUPPORT_CLI_ONLY',
            );
        }

        if ($errors !== []) {
            throw new ValidationException('Revisa los datos del usuario.', $errors);
        }

        if ($this->authRepo->existsUsername($username)) {
            throw new DomainException('Ya existe un usuario registrado con ese nombre de usuario.', 409, 'DUPLICATE_USERNAME');
        }

        $algo = defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT;
        $passwordHash = password_hash($password, $algo);

        $this->pdo->beginTransaction();
        try {
            $userId = $this->authRepo->createUser($roleId, $username, $fullName, $passwordHash, $active);
            $created = $this->authRepo->findUserById($userId);

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'usuario.crear',
                entityType: 'usuarios',
                entityId: $userId,
                before: null,
                after: $created,
                ipAddress: $ip,
            );
            $this->pdo->commit();

            return $created ?? [];
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function updateUser(int $userId, array $payload, array $actor, string $ip): array
    {
        $this->pdo->beginTransaction();
        try {
            $existing = $this->authRepo->findUserByIdForUpdate($userId);
            if ($existing === null) {
                throw new NotFoundException('Usuario no encontrado.');
            }
            if ((string) ($existing['rol_codigo'] ?? '') === 'soporte') {
                throw new DomainException(
                    'El usuario soporte solo puede gestionarse mediante el script CLI backend/bin/support_user.php.',
                    403,
                    'SUPPORT_CLI_ONLY',
                );
            }

            $fullName = trim((string) ($payload['nombre_completo'] ?? $existing['nombre_completo']));
            $roleId = (int) ($payload['rol_id'] ?? $existing['rol_id']);
            $newPassword = isset($payload['clave']) && is_string($payload['clave']) && $payload['clave'] !== ''
                ? $payload['clave']
                : null;

            $errors = [];
            $active = (bool) $existing['activo'];
            try {
                if (array_key_exists('activo', $payload)) {
                    $active = self::parseStrictBool($payload['activo']);
                }
            } catch (InvalidArgumentException $e) {
                $errors['activo'] = $e->getMessage();
            }

            if ($fullName === '' || mb_strlen($fullName) > 120) {
                $errors['nombre_completo'] = 'El nombre completo es obligatorio (maximo 120 caracteres).';
            }
            $targetRole = $roleId > 0 ? $this->authRepo->findRoleById($roleId) : null;
            if ($targetRole === null) {
                $errors['rol_id'] = 'Selecciona un rol valido.';
            }
            if ($newPassword !== null && mb_strlen($newPassword) < 8) {
                $errors['clave'] = 'La nueva clave debe tener al menos 8 caracteres.';
            } elseif ($newPassword !== null && mb_strlen($newPassword) > 128) {
                $errors['clave'] = 'La nueva clave no puede exceder 128 caracteres.';
            }
            if ($errors !== []) {
                throw new ValidationException('Revisa los datos del usuario.', $errors);
            }

            $targetRoleCode = (string) ($targetRole['codigo'] ?? '');
            if ($targetRoleCode === 'soporte') {
                throw new DomainException(
                    'El rol soporte no puede asignarse desde la API web. Usa backend/bin/support_user.php.',
                    403,
                    'SUPPORT_CLI_ONLY',
                );
            }
            $wasActiveAdmin = (bool) $existing['activo'] && (string) $existing['rol_codigo'] === 'admin';
            $staysActiveAdmin = $active && $targetRoleCode === 'admin';

            if ($userId === (int) $actor['id'] && !$active) {
                throw new DomainException('No puedes desactivar tu propia cuenta mientras tienes la sesion abierta.', 422, 'SELF_DEACTIVATE');
            }
            if ($userId === (int) $actor['id'] && (string) $existing['rol_codigo'] === 'admin' && $targetRoleCode !== 'admin') {
                throw new DomainException('No puedes quitarte el rol de administrador mientras tienes la sesion abierta.', 422, 'SELF_DEMOTE');
            }
            if ($wasActiveAdmin && !$staysActiveAdmin && $this->authRepo->countActiveAdminsForUpdate($userId) === 0) {
                throw new DomainException('Debe quedar al menos un administrador activo en el sistema.', 422, 'LAST_ADMIN_REQUIRED');
            }

            $newPasswordHash = null;
            if ($newPassword !== null) {
                $algo = defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT;
                $newPasswordHash = password_hash($newPassword, $algo);
            }

            $this->authRepo->updateUser($userId, $roleId, $fullName, $active, $newPasswordHash);
            $updated = $this->authRepo->findUserById($userId);

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'usuario.actualizar',
                entityType: 'usuarios',
                entityId: $userId,
                before: $existing,
                after: $updated,
                ipAddress: $ip,
            );
            $this->pdo->commit();

            return $updated ?? [];
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }
}
