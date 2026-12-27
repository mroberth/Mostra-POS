<?php

declare(strict_types=1);

namespace PosCore\Modules\Auth;

use PDO;
use PDOException;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\RepositoryException;

final class AuthRepository
{
    public function __construct(private readonly PDO $pdo) {}

    /**
     * @return array<string, mixed>|null
     */
    public function findUserForLogin(string $username): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    u.id,
    u.rol_id,
    u.nombre_usuario,
    u.nombre_completo,
    u.clave_hash,
    u.activo,
    r.codigo AS rol_codigo,
    r.nombre AS rol_nombre
FROM usuarios u
INNER JOIN roles r ON r.id = u.rol_id
WHERE u.nombre_usuario = :nombre_usuario
LIMIT 1
SQL);
            $stmt->execute([':nombre_usuario' => $username]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            return $row !== false ? $row : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando credenciales de usuario.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findActiveUserContextById(int $userId): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    u.id,
    u.rol_id,
    u.nombre_usuario,
    u.nombre_completo,
    u.activo,
    u.ultimo_acceso_en,
    r.codigo AS rol_codigo,
    r.nombre AS rol_nombre
FROM usuarios u
INNER JOIN roles r ON r.id = u.rol_id
WHERE u.id = :id
  AND u.activo = 1
LIMIT 1
SQL);
            $stmt->execute([':id' => $userId]);
            $user = $stmt->fetch(PDO::FETCH_ASSOC);

            if ($user === false) {
                return null;
            }

            $user['id'] = (int) $user['id'];
            $user['rol_id'] = (int) $user['rol_id'];
            $user['activo'] = (bool) $user['activo'];
            $user['permisos'] = $this->findPermissionsByRoleId((int) $user['rol_id']);

            return $user;
        } catch (PDOException $e) {
            throw new RepositoryException('Error cargando contexto de usuario.', previous: $e);
        }
    }

    /**
     * @return list<string>
     */
    public function findPermissionsByRoleId(int $roleId): array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT p.codigo
FROM rol_permisos rp
INNER JOIN permisos p ON p.id = rp.permiso_id
WHERE rp.rol_id = :rol_id
ORDER BY p.codigo ASC
SQL);
            $stmt->execute([':rol_id' => $roleId]);
            $rows = $stmt->fetchAll(PDO::FETCH_COLUMN);

            return array_values(array_map('strval', $rows));
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando permisos del rol.', previous: $e);
        }
    }

    public function updateLastLogin(int $userId): void
    {
        try {
            $stmt = $this->pdo->prepare('UPDATE usuarios SET ultimo_acceso_en = NOW() WHERE id = :id');
            $stmt->execute([':id' => $userId]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error actualizando ultimo acceso del usuario.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listUsers(): array
    {
        try {
            $stmt = $this->pdo->query(<<<'SQL'
SELECT
    u.id,
    u.rol_id,
    u.nombre_usuario,
    u.nombre_completo,
    u.activo,
    u.ultimo_acceso_en,
    u.creado_en,
    r.codigo AS rol_codigo,
    r.nombre AS rol_nombre
FROM usuarios u
INNER JOIN roles r ON r.id = u.rol_id
WHERE r.codigo <> 'soporte'
ORDER BY u.id ASC
SQL);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            return array_map(static function (array $row): array {
                return [
                    'id' => (int) $row['id'],
                    'rol_id' => (int) $row['rol_id'],
                    'rol_codigo' => (string) $row['rol_codigo'],
                    'rol_nombre' => (string) $row['rol_nombre'],
                    'nombre_usuario' => (string) $row['nombre_usuario'],
                    'nombre_completo' => (string) $row['nombre_completo'],
                    'activo' => (bool) $row['activo'],
                    'ultimo_acceso_en' => $row['ultimo_acceso_en'],
                    'creado_en' => $row['creado_en'],
                ];
            }, $rows);
        } catch (PDOException $e) {
            throw new RepositoryException('Error listando usuarios.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listRoles(): array
    {
        try {
            $stmt = $this->pdo->query("SELECT id, codigo, nombre, descripcion FROM roles WHERE codigo <> 'soporte' ORDER BY id ASC");
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            return array_map(static fn(array $row): array => [
                'id' => (int) $row['id'],
                'codigo' => (string) $row['codigo'],
                'nombre' => (string) $row['nombre'],
                'descripcion' => $row['descripcion'],
            ], $rows);
        } catch (PDOException $e) {
            throw new RepositoryException('Error listando roles.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findRoleById(int $roleId): ?array
    {
        try {
            $stmt = $this->pdo->prepare('SELECT id, codigo, nombre FROM roles WHERE id = :id LIMIT 1');
            $stmt->execute([':id' => $roleId]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            return $row !== false ? $row : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando rol.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findUserById(int $userId): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    u.id,
    u.rol_id,
    u.nombre_usuario,
    u.nombre_completo,
    u.activo,
    u.ultimo_acceso_en,
    u.creado_en,
    r.codigo AS rol_codigo,
    r.nombre AS rol_nombre
FROM usuarios u
INNER JOIN roles r ON r.id = u.rol_id
WHERE u.id = :id
LIMIT 1
SQL);
            $stmt->execute([':id' => $userId]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($row === false) {
                return null;
            }

            return [
                'id' => (int) $row['id'],
                'rol_id' => (int) $row['rol_id'],
                'rol_codigo' => (string) $row['rol_codigo'],
                'rol_nombre' => (string) $row['rol_nombre'],
                'nombre_usuario' => (string) $row['nombre_usuario'],
                'nombre_completo' => (string) $row['nombre_completo'],
                'activo' => (bool) $row['activo'],
                'ultimo_acceso_en' => $row['ultimo_acceso_en'],
                'creado_en' => $row['creado_en'],
            ];
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando usuario.', previous: $e);
        }
    }

    public function existsUsername(string $username, ?int $excludeUserId = null): bool
    {
        try {
            if ($excludeUserId !== null) {
                $stmt = $this->pdo->prepare('SELECT 1 FROM usuarios WHERE nombre_usuario = :u AND id <> :id LIMIT 1');
                $stmt->execute([':u' => $username, ':id' => $excludeUserId]);
            } else {
                $stmt = $this->pdo->prepare('SELECT 1 FROM usuarios WHERE nombre_usuario = :u LIMIT 1');
                $stmt->execute([':u' => $username]);
            }

            return $stmt->fetchColumn() !== false;
        } catch (PDOException $e) {
            throw new RepositoryException('Error validando disponibilidad del nombre de usuario.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findUserByIdForUpdate(int $userId): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    u.id,
    u.rol_id,
    u.nombre_usuario,
    u.nombre_completo,
    u.activo,
    u.ultimo_acceso_en,
    u.creado_en,
    r.codigo AS rol_codigo,
    r.nombre AS rol_nombre
FROM usuarios u
INNER JOIN roles r ON r.id = u.rol_id
WHERE u.id = :id
LIMIT 1
FOR UPDATE
SQL);
            $stmt->execute([':id' => $userId]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($row === false) {
                return null;
            }

            return [
                'id' => (int) $row['id'],
                'rol_id' => (int) $row['rol_id'],
                'rol_codigo' => (string) $row['rol_codigo'],
                'rol_nombre' => (string) $row['rol_nombre'],
                'nombre_usuario' => (string) $row['nombre_usuario'],
                'nombre_completo' => (string) $row['nombre_completo'],
                'activo' => (bool) $row['activo'],
                'ultimo_acceso_en' => $row['ultimo_acceso_en'],
                'creado_en' => $row['creado_en'],
            ];
        } catch (PDOException $e) {
            throw new RepositoryException('Error bloqueando usuario para actualizacion.', previous: $e);
        }
    }

    public function countActiveAdminsForUpdate(?int $excludeUserId = null): int
    {
        try {
            if ($excludeUserId !== null) {
                $stmt = $this->pdo->prepare(<<<'SQL'
SELECT u.id
FROM usuarios u
INNER JOIN roles r ON r.id = u.rol_id
WHERE r.codigo = 'admin' AND u.activo = 1 AND u.id <> :id
FOR UPDATE
SQL);
                $stmt->execute([':id' => $excludeUserId]);
            } else {
                $stmt = $this->pdo->query(<<<'SQL'
SELECT u.id
FROM usuarios u
INNER JOIN roles r ON r.id = u.rol_id
WHERE r.codigo = 'admin' AND u.activo = 1
FOR UPDATE
SQL);
            }

            return count($stmt->fetchAll(PDO::FETCH_COLUMN));
        } catch (PDOException $e) {
            throw new RepositoryException('Error verificando administradores activos.', previous: $e);
        }
    }

    public function createUser(
        int $roleId,
        string $username,
        string $fullName,
        string $passwordHash,
        bool $active,
    ): int {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO usuarios (rol_id, nombre_usuario, nombre_completo, clave_hash, activo)
VALUES (:rol_id, :nombre_usuario, :nombre_completo, :clave_hash, :activo)
SQL);
            $stmt->execute([
                ':rol_id' => $roleId,
                ':nombre_usuario' => $username,
                ':nombre_completo' => $fullName,
                ':clave_hash' => $passwordHash,
                ':activo' => $active ? 1 : 0,
            ]);

            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            if (($e->errorInfo[1] ?? null) === 1062) {
                throw new DomainException('Ya existe un usuario registrado con ese nombre de usuario.', 409, 'DUPLICATE_USERNAME');
            }
            throw new RepositoryException('Error creando usuario.', previous: $e);
        }
    }

    public function updateUser(
        int $userId,
        int $roleId,
        string $fullName,
        bool $active,
        ?string $newPasswordHash = null,
    ): void {
        try {
            if ($newPasswordHash !== null) {
                $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE usuarios
SET rol_id = :rol_id,
    nombre_completo = :nombre_completo,
    activo = :activo,
    clave_hash = :clave_hash
WHERE id = :id
SQL);
                $stmt->execute([
                    ':rol_id' => $roleId,
                    ':nombre_completo' => $fullName,
                    ':activo' => $active ? 1 : 0,
                    ':clave_hash' => $newPasswordHash,
                    ':id' => $userId,
                ]);
                return;
            }

            $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE usuarios
SET rol_id = :rol_id,
    nombre_completo = :nombre_completo,
    activo = :activo
WHERE id = :id
SQL);
            $stmt->execute([
                ':rol_id' => $roleId,
                ':nombre_completo' => $fullName,
                ':activo' => $active ? 1 : 0,
                ':id' => $userId,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error actualizando usuario.', previous: $e);
        }
    }
}
