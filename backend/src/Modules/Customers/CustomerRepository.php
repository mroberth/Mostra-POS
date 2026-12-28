<?php

declare(strict_types=1);

namespace PosCore\Modules\Customers;

use PDO;
use PDOException;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\RepositoryException;

final class CustomerRepository
{
    public function __construct(private readonly PDO $pdo) {}

    /**
     * @param array{q?: string, activo?: bool|null, limite?: int, desplazamiento?: int} $filters
     * @return array{items: list<array<string, mixed>>, total: int}
     */
    public function search(array $filters): array
    {
        $conditions = [];
        $params = [];

        $q = trim((string) ($filters['q'] ?? ''));
        if ($q !== '') {
            $conditions[] = '(c.nombre LIKE :q_like OR c.numero_documento LIKE :q_doc OR c.telefono LIKE :q_tel)';
            $like = '%' . $q . '%';
            $params[':q_like'] = $like;
            $params[':q_doc'] = '%' . preg_replace('/[^A-Za-z0-9]/', '', $q) . '%';
            $params[':q_tel'] = $like;
        }

        if (array_key_exists('activo', $filters) && $filters['activo'] !== null) {
            $conditions[] = 'c.activo = :activo';
            $params[':activo'] = $filters['activo'] ? 1 : 0;
        }

        $where = $conditions !== [] ? 'WHERE ' . implode(' AND ', $conditions) : '';
        $limit = max(1, min(200, (int) ($filters['limite'] ?? 50)));
        $offset = max(0, (int) ($filters['desplazamiento'] ?? 0));

        try {
            $countStmt = $this->pdo->prepare("SELECT COUNT(*) FROM clientes c {$where}");
            $countStmt->execute($params);
            $total = (int) $countStmt->fetchColumn();

            $sql = <<<SQL
SELECT
    c.id,
    c.legacy_id,
    c.tipo_documento,
    c.numero_documento,
    c.nombre,
    c.telefono,
    c.correo,
    c.direccion,
    c.limite_credito_usd,
    c.dias_credito,
    c.activo,
    c.creado_en,
    c.actualizado_en
FROM clientes c
{$where}
ORDER BY c.nombre ASC, c.id ASC
LIMIT {$limit} OFFSET {$offset}
SQL;
            $stmt = $this->pdo->prepare($sql);
            $stmt->execute($params);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            return [
                'items' => array_map([self::class, 'hydrate'], $rows),
                'total' => $total,
            ];
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando clientes.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findById(int $id): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    id, legacy_id, tipo_documento, numero_documento, nombre,
    telefono, correo, direccion, limite_credito_usd, dias_credito, activo, creado_en, actualizado_en
FROM clientes
WHERE id = :id
LIMIT 1
SQL);
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            return $row !== false ? self::hydrate($row) : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando el cliente.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findByDocument(string $docType, string $docNumber): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    id, legacy_id, tipo_documento, numero_documento, nombre,
    telefono, correo, direccion, limite_credito_usd, dias_credito, activo, creado_en, actualizado_en
FROM clientes
WHERE tipo_documento = :tipo_documento
  AND numero_documento = :numero_documento
LIMIT 1
SQL);
            $stmt->execute([
                ':tipo_documento' => $docType,
                ':numero_documento' => $docNumber,
            ]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            return $row !== false ? self::hydrate($row) : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error buscando cliente por documento.', previous: $e);
        }
    }

    public function existsDocument(string $docType, string $docNumber, ?int $excludeId = null): bool
    {
        try {
            if ($excludeId !== null) {
                $stmt = $this->pdo->prepare(<<<'SQL'
SELECT 1 FROM clientes
WHERE tipo_documento = :tipo_documento
  AND numero_documento = :numero_documento
  AND id <> :exclude_id
LIMIT 1
SQL);
                $stmt->execute([
                    ':tipo_documento' => $docType,
                    ':numero_documento' => $docNumber,
                    ':exclude_id' => $excludeId,
                ]);
            } else {
                $stmt = $this->pdo->prepare(<<<'SQL'
SELECT 1 FROM clientes
WHERE tipo_documento = :tipo_documento
  AND numero_documento = :numero_documento
LIMIT 1
SQL);
                $stmt->execute([
                    ':tipo_documento' => $docType,
                    ':numero_documento' => $docNumber,
                ]);
            }

            return $stmt->fetchColumn() !== false;
        } catch (PDOException $e) {
            throw new RepositoryException('Error verificando documento del cliente.', previous: $e);
        }
    }

    /**
     * Verifica si un teléfono ya está registrado en clientes o proveedores.
     *
     * @return 'cliente'|'proveedor'|null
     */
    public function findPhoneOwner(string $packedPhone, ?int $excludeCustomerId = null): ?string
    {
        try {
            if ($excludeCustomerId !== null) {
                $stmt = $this->pdo->prepare(
                    'SELECT 1 FROM clientes WHERE telefono = :tel AND id <> :exclude_id LIMIT 1',
                );
                $stmt->execute([
                    ':tel' => $packedPhone,
                    ':exclude_id' => $excludeCustomerId,
                ]);
            } else {
                $stmt = $this->pdo->prepare(
                    'SELECT 1 FROM clientes WHERE telefono = :tel LIMIT 1',
                );
                $stmt->execute([':tel' => $packedPhone]);
            }
            if ($stmt->fetchColumn() !== false) {
                return 'cliente';
            }

            $supStmt = $this->pdo->prepare(
                'SELECT 1 FROM proveedores WHERE telefono = :tel LIMIT 1',
            );
            $supStmt->execute([':tel' => $packedPhone]);
            if ($supStmt->fetchColumn() !== false) {
                return 'proveedor';
            }

            return null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error verificando teléfono del cliente.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $data
     */
    public function create(array $data): int
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO clientes (
    tipo_documento, numero_documento, nombre, telefono, correo, direccion, limite_credito_usd, dias_credito, activo
) VALUES (
    :tipo_documento, :numero_documento, :nombre, :telefono, :correo, :direccion, :limite_credito_usd, :dias_credito, :activo
)
SQL);
            $stmt->execute([
                ':tipo_documento' => $data['tipo_documento'],
                ':numero_documento' => $data['numero_documento'],
                ':nombre' => $data['nombre'],
                ':telefono' => $data['telefono'],
                ':correo' => $data['correo'],
                ':direccion' => $data['direccion'],
                ':limite_credito_usd' => $data['limite_credito_usd'] ?? '0.00',
                ':dias_credito' => $data['dias_credito'] ?? 0,
                ':activo' => $data['activo'] ? 1 : 0,
            ]);

            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            if (($e->errorInfo[1] ?? null) === 1062) {
                if (str_contains($e->getMessage(), 'telefono')) {
                    throw new DomainException(
                        'Ese número de teléfono ya está registrado en otro cliente.',
                        409,
                        'DUPLICATE_PHONE',
                    );
                }
                throw new DomainException(
                    'Ya existe un cliente registrado con ese documento.',
                    409,
                    'DUPLICATE_CUSTOMER_DOCUMENT',
                );
            }
            throw new RepositoryException('Error registrando el cliente.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $data
     */
    public function update(int $id, array $data): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE clientes
SET tipo_documento = :tipo_documento,
    numero_documento = :numero_documento,
    nombre = :nombre,
    telefono = :telefono,
    correo = :correo,
    direccion = :direccion,
    limite_credito_usd = :limite_credito_usd,
    dias_credito = :dias_credito,
    activo = :activo
WHERE id = :id
SQL);
            $stmt->execute([
                ':tipo_documento' => $data['tipo_documento'],
                ':numero_documento' => $data['numero_documento'],
                ':nombre' => $data['nombre'],
                ':telefono' => $data['telefono'],
                ':correo' => $data['correo'],
                ':direccion' => $data['direccion'],
                ':limite_credito_usd' => $data['limite_credito_usd'] ?? '0.00',
                ':dias_credito' => $data['dias_credito'] ?? 0,
                ':activo' => $data['activo'] ? 1 : 0,
                ':id' => $id,
            ]);
        } catch (PDOException $e) {
            if (($e->errorInfo[1] ?? null) === 1062) {
                if (str_contains($e->getMessage(), 'telefono')) {
                    throw new DomainException(
                        'Ese número de teléfono ya está registrado en otro cliente.',
                        409,
                        'DUPLICATE_PHONE',
                    );
                }
                throw new DomainException(
                    'Ya existe otro cliente registrado con ese documento.',
                    409,
                    'DUPLICATE_CUSTOMER_DOCUMENT',
                );
            }
            throw new RepositoryException('Error actualizando el cliente.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private static function hydrate(array $row): array
    {
        return [
            'id' => (int) $row['id'],
            'legacy_id' => $row['legacy_id'],
            'tipo_documento' => (string) $row['tipo_documento'],
            'numero_documento' => (string) $row['numero_documento'],
            'documento_completo' => (string) $row['tipo_documento'] . '-' . (string) $row['numero_documento'],
            'nombre' => (string) $row['nombre'],
            'telefono' => $row['telefono'],
            'correo' => $row['correo'],
            'direccion' => $row['direccion'],
            'limite_credito_usd' => isset($row['limite_credito_usd']) ? (string) $row['limite_credito_usd'] : '0.00',
            'dias_credito' => isset($row['dias_credito']) ? (int) $row['dias_credito'] : 0,
            'activo' => (bool) $row['activo'],
            'creado_en' => (string) $row['creado_en'],
            'actualizado_en' => (string) $row['actualizado_en'],
        ];
    }
}
