<?php

declare(strict_types=1);

namespace PosCore\Modules\Diagnostics;

use InvalidArgumentException;
use PDO;
use PosCore\Core\Audit\AuditLogger;
use RuntimeException;

/**
 * Gestor exclusivo CLI para la cuenta tecnica 'soporte' (DIA-01).
 * Garantiza que el usuario soporte:
 * - Solo use el rol 'soporte' (permiso exclusivo 'sistema.diagnosticar').
 * - Se cree desactivado por defecto (activo = false).
 * - Nunca exponga su hash de clave.
 */
final class SupportUserCliManager
{
    public const string SUPPORT_ROLE_CODE = 'soporte';
    public const string DEFAULT_USERNAME = 'soporte';
    public const string DEFAULT_FULL_NAME = 'Soporte tecnico';
    public const int MIN_PASSWORD_LENGTH = 12;

    public function __construct(
        private readonly PDO $pdo,
        private readonly ?AuditLogger $auditLogger = null,
    ) {}

    public static function generateStrongPassword(int $length = 20): string
    {
        $length = max(self::MIN_PASSWORD_LENGTH, min(64, $length));
        $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*_-+=';
        $maxIndex = strlen($alphabet) - 1;
        $result = '';
        for ($i = 0; $i < $length; $i++) {
            $result .= $alphabet[random_int(0, $maxIndex)];
        }
        return $result;
    }

    public static function validateUsername(string $username): string
    {
        $clean = strtolower(trim($username));
        if (preg_match('/^[a-z0-9._-]{3,60}$/', $clean) !== 1) {
            throw new InvalidArgumentException(
                'El usuario debe tener entre 3 y 60 caracteres (minusculas, numeros, punto, guion o guion bajo).',
            );
        }
        return $clean;
    }

    public static function validatePassword(string $password): string
    {
        $len = mb_strlen($password);
        if ($len < self::MIN_PASSWORD_LENGTH) {
            throw new InvalidArgumentException(
                sprintf('La clave de soporte debe tener al menos %d caracteres.', self::MIN_PASSWORD_LENGTH),
            );
        }
        if ($len > 128) {
            throw new InvalidArgumentException('La clave de soporte no puede exceder 128 caracteres.');
        }
        return $password;
    }

    /**
     * @return array<string, mixed>
     */
    public function create(
        string $username = self::DEFAULT_USERNAME,
        string $fullName = self::DEFAULT_FULL_NAME,
        ?string $password = null,
        bool $activate = false,
    ): array {
        $cleanUsername = self::validateUsername($username);
        $cleanFullName = trim($fullName);
        if ($cleanFullName === '' || mb_strlen($cleanFullName) > 120) {
            throw new InvalidArgumentException('El nombre completo es obligatorio (maximo 120 caracteres).');
        }

        $plainPassword = $password !== null && $password !== ''
            ? self::validatePassword($password)
            : self::generateStrongPassword();
        $generatedPassword = $password === null || $password === '';

        $roleId = $this->requireSupportRoleId();
        $existing = $this->findSupportUserByUsername($cleanUsername);
        if ($existing !== null) {
            throw new RuntimeException(sprintf('El usuario "%s" ya existe. Usa activar, desactivar o rotar-clave.', $cleanUsername));
        }

        if ($this->usernameExistsAnyRole($cleanUsername)) {
            throw new RuntimeException(sprintf('El nombre de usuario "%s" ya esta ocupado por otro rol comercial.', $cleanUsername));
        }

        $algo = defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT;
        $hash = password_hash($plainPassword, $algo);

        $this->pdo->beginTransaction();
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO usuarios (rol_id, nombre_usuario, nombre_completo, clave_hash, activo)
VALUES (:rol_id, :nombre_usuario, :nombre_completo, :clave_hash, :activo)
SQL);
            $stmt->execute([
                ':rol_id' => $roleId,
                ':nombre_usuario' => $cleanUsername,
                ':nombre_completo' => $cleanFullName,
                ':clave_hash' => $hash,
                ':activo' => $activate ? 1 : 0,
            ]);
            $userId = (int) $this->pdo->lastInsertId();

            $this->audit('soporte.crear', $userId, null, [
                'nombre_usuario' => $cleanUsername,
                'rol_codigo' => self::SUPPORT_ROLE_CODE,
                'activo' => $activate,
                'clave_generada' => $generatedPassword,
            ]);

            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        $result = [
            'id' => $userId,
            'nombre_usuario' => $cleanUsername,
            'nombre_completo' => $cleanFullName,
            'rol_codigo' => self::SUPPORT_ROLE_CODE,
            'activo' => $activate,
        ];
        if ($generatedPassword) {
            $result['clave_generada'] = $plainPassword;
        }

        return $result;
    }

    /**
     * @return array<string, mixed>
     */
    public function setActive(string $username, bool $active): array
    {
        $cleanUsername = self::validateUsername($username);
        $user = $this->findSupportUserByUsername($cleanUsername);
        if ($user === null) {
            throw new RuntimeException(sprintf('No existe un usuario con rol soporte llamado "%s".', $cleanUsername));
        }

        $userId = (int) $user['id'];
        $previousActive = (bool) $user['activo'];

        $this->pdo->beginTransaction();
        try {
            $stmt = $this->pdo->prepare('UPDATE usuarios SET activo = :activo WHERE id = :id');
            $stmt->execute([
                ':activo' => $active ? 1 : 0,
                ':id' => $userId,
            ]);

            $this->audit(
                $active ? 'soporte.activar' : 'soporte.desactivar',
                $userId,
                ['nombre_usuario' => $cleanUsername, 'activo' => $previousActive],
                ['nombre_usuario' => $cleanUsername, 'activo' => $active],
            );

            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        return [
            'id' => $userId,
            'nombre_usuario' => $cleanUsername,
            'rol_codigo' => self::SUPPORT_ROLE_CODE,
            'activo' => $active,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function rotatePassword(string $username, ?string $newPassword = null): array
    {
        $cleanUsername = self::validateUsername($username);
        $user = $this->findSupportUserByUsername($cleanUsername);
        if ($user === null) {
            throw new RuntimeException(sprintf('No existe un usuario con rol soporte llamado "%s".', $cleanUsername));
        }

        $plainPassword = $newPassword !== null && $newPassword !== ''
            ? self::validatePassword($newPassword)
            : self::generateStrongPassword();
        $generatedPassword = $newPassword === null || $newPassword === '';

        $algo = defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT;
        $hash = password_hash($plainPassword, $algo);
        $userId = (int) $user['id'];

        $this->pdo->beginTransaction();
        try {
            $stmt = $this->pdo->prepare('UPDATE usuarios SET clave_hash = :clave_hash WHERE id = :id');
            $stmt->execute([
                ':clave_hash' => $hash,
                ':id' => $userId,
            ]);

            $this->audit('soporte.rotar_clave', $userId, null, [
                'nombre_usuario' => $cleanUsername,
                'clave_generada' => $generatedPassword,
            ]);

            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        $result = [
            'id' => $userId,
            'nombre_usuario' => $cleanUsername,
            'rol_codigo' => self::SUPPORT_ROLE_CODE,
            'activo' => (bool) $user['activo'],
            'clave_rotada' => true,
        ];
        if ($generatedPassword) {
            $result['clave_generada'] = $plainPassword;
        }

        return $result;
    }

    /**
     * @return array<string, mixed>|null
     */
    public function getStatus(string $username = self::DEFAULT_USERNAME): ?array
    {
        $cleanUsername = self::validateUsername($username);
        $user = $this->findSupportUserByUsername($cleanUsername);
        if ($user === null) {
            return null;
        }

        return [
            'id' => (int) $user['id'],
            'nombre_usuario' => (string) $user['nombre_usuario'],
            'nombre_completo' => (string) $user['nombre_completo'],
            'rol_codigo' => (string) $user['rol_codigo'],
            'activo' => (bool) $user['activo'],
            'ultimo_acceso_en' => $user['ultimo_acceso_en'],
            'creado_en' => $user['creado_en'],
        ];
    }

    private function requireSupportRoleId(): int
    {
        $stmt = $this->pdo->prepare('SELECT id FROM roles WHERE codigo = :codigo LIMIT 1');
        $stmt->execute([':codigo' => self::SUPPORT_ROLE_CODE]);
        $id = $stmt->fetchColumn();
        if ($id === false) {
            throw new RuntimeException(
                'El rol "soporte" no existe en la base de datos. Ejecuta primero las migraciones Phinx.',
            );
        }
        return (int) $id;
    }

    /**
     * @return array<string, mixed>|null
     */
    private function findSupportUserByUsername(string $username): ?array
    {
        $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    u.id,
    u.nombre_usuario,
    u.nombre_completo,
    u.activo,
    u.ultimo_acceso_en,
    u.creado_en,
    r.codigo AS rol_codigo
FROM usuarios u
INNER JOIN roles r ON r.id = u.rol_id
WHERE u.nombre_usuario = :nombre_usuario
  AND r.codigo = :rol_codigo
LIMIT 1
SQL);
        $stmt->execute([
            ':nombre_usuario' => $username,
            ':rol_codigo' => self::SUPPORT_ROLE_CODE,
        ]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row !== false ? $row : null;
    }

    private function usernameExistsAnyRole(string $username): bool
    {
        $stmt = $this->pdo->prepare('SELECT 1 FROM usuarios WHERE nombre_usuario = :u LIMIT 1');
        $stmt->execute([':u' => $username]);
        return $stmt->fetchColumn() !== false;
    }

    /**
     * @param array<string, mixed>|null $before
     * @param array<string, mixed>|null $after
     */
    private function audit(string $action, int $entityId, ?array $before, ?array $after): void
    {
        if ($this->auditLogger === null) {
            return;
        }
        try {
            $this->auditLogger->record(
                userId: null,
                action: $action,
                entityType: 'usuarios',
                entityId: $entityId,
                before: $before,
                after: $after,
                ipAddress: 'cli',
            );
        } catch (\Throwable) {
            // No bloquear operacion CLI por auditoria opcional
        }
    }
}
