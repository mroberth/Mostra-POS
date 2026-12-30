<?php

declare(strict_types=1);

namespace PosCore\Modules\Settings;

use PDO;
use PDOException;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\RepositoryException;

final class SettingsRepository
{
    public function __construct(private readonly PDO $pdo) {}

    /**
     * @return list<array<string, mixed>>
     */
    public function getAllSettings(): array
    {
        try {
            $stmt = $this->pdo->query(<<<'SQL'
SELECT clave, valor, tipo_valor, grupo, descripcion, actualizado_por, actualizado_en
FROM configuraciones
ORDER BY grupo ASC, clave ASC
SQL);
            return $stmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando configuraciones del comercio.', previous: $e);
        }
    }

    /**
     * @param list<string> $keys
     * @return array<string, string|null>
     */
    public function getByKeys(array $keys): array
    {
        if ($keys === []) {
            return [];
        }

        try {
            $placeholders = implode(', ', array_fill(0, count($keys), '?'));
            $stmt = $this->pdo->prepare("SELECT clave, valor FROM configuraciones WHERE clave IN ({$placeholders})");
            $stmt->execute($keys);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            $result = [];
            foreach ($rows as $row) {
                $result[(string) $row['clave']] = $row['valor'] !== null ? (string) $row['valor'] : null;
            }
            return $result;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando configuracion publica.', previous: $e);
        }
    }

    /**
     * @param array<string, string|null> $valuesByKey
     */
    public function updateExistingKeys(array $valuesByKey, int $userId): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE configuraciones
SET valor = :valor,
    actualizado_por = :actualizado_por
WHERE clave = :clave
SQL);

            foreach ($valuesByKey as $key => $value) {
                $stmt->execute([
                    ':valor' => $value,
                    ':actualizado_por' => $userId,
                    ':clave' => $key,
                ]);
            }
        } catch (PDOException $e) {
            throw new RepositoryException('Error guardando configuraciones del comercio.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listTaxes(bool $onlyActive = false): array
    {
        try {
            $sql = 'SELECT id, codigo, nombre, tasa, codigo_fiscal, por_defecto, activo FROM impuestos';
            if ($onlyActive) {
                $sql .= ' WHERE activo = 1';
            }
            $sql .= ' ORDER BY por_defecto DESC, tasa ASC, id ASC';

            $rows = $this->pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC);
            return array_map(static fn(array $row): array => [
                'id' => (int) $row['id'],
                'codigo' => (string) $row['codigo'],
                'nombre' => (string) $row['nombre'],
                'tasa' => (string) $row['tasa'],
                'codigo_fiscal' => $row['codigo_fiscal'],
                'por_defecto' => (bool) $row['por_defecto'],
                'activo' => (bool) $row['activo'],
            ], $rows);
        } catch (PDOException $e) {
            throw new RepositoryException('Error listando impuestos.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findTaxById(int $id): ?array
    {
        try {
            $stmt = $this->pdo->prepare('SELECT id, codigo, nombre, tasa, codigo_fiscal, por_defecto, activo FROM impuestos WHERE id = :id LIMIT 1');
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($row === false) {
                return null;
            }

            return [
                'id' => (int) $row['id'],
                'codigo' => (string) $row['codigo'],
                'nombre' => (string) $row['nombre'],
                'tasa' => (string) $row['tasa'],
                'codigo_fiscal' => $row['codigo_fiscal'],
                'por_defecto' => (bool) $row['por_defecto'],
                'activo' => (bool) $row['activo'],
            ];
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando impuesto.', previous: $e);
        }
    }

    public function existsTaxCode(string $code, ?int $excludeId = null): bool
    {
        try {
            if ($excludeId !== null) {
                $stmt = $this->pdo->prepare('SELECT 1 FROM impuestos WHERE codigo = :codigo AND id <> :id LIMIT 1');
                $stmt->execute([':codigo' => $code, ':id' => $excludeId]);
            } else {
                $stmt = $this->pdo->prepare('SELECT 1 FROM impuestos WHERE codigo = :codigo LIMIT 1');
                $stmt->execute([':codigo' => $code]);
            }

            return $stmt->fetchColumn() !== false;
        } catch (PDOException $e) {
            throw new RepositoryException('Error verificando codigo de impuesto.', previous: $e);
        }
    }

    public function clearDefaultTax(): void
    {
        try {
            $this->pdo->exec('UPDATE impuestos SET por_defecto = 0 WHERE por_defecto = 1');
        } catch (PDOException $e) {
            throw new RepositoryException('Error actualizando impuesto predeterminado.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findTaxByIdForUpdate(int $id): ?array
    {
        try {
            $stmt = $this->pdo->prepare('SELECT id, codigo, nombre, tasa, codigo_fiscal, por_defecto, activo FROM impuestos WHERE id = :id LIMIT 1 FOR UPDATE');
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($row === false) {
                return null;
            }

            return [
                'id' => (int) $row['id'],
                'codigo' => (string) $row['codigo'],
                'nombre' => (string) $row['nombre'],
                'tasa' => (string) $row['tasa'],
                'codigo_fiscal' => $row['codigo_fiscal'],
                'por_defecto' => (bool) $row['por_defecto'],
                'activo' => (bool) $row['activo'],
            ];
        } catch (PDOException $e) {
            throw new RepositoryException('Error bloqueando impuesto para actualizacion.', previous: $e);
        }
    }

    public function countActiveDefaultTaxes(?int $excludeId = null): int
    {
        try {
            if ($excludeId !== null) {
                $stmt = $this->pdo->prepare('SELECT COUNT(*) FROM impuestos WHERE activo = 1 AND por_defecto = 1 AND id <> :id');
                $stmt->execute([':id' => $excludeId]);
            } else {
                $stmt = $this->pdo->query('SELECT COUNT(*) FROM impuestos WHERE activo = 1 AND por_defecto = 1');
            }

            return (int) $stmt->fetchColumn();
        } catch (PDOException $e) {
            throw new RepositoryException('Error contando impuestos predeterminados activos.', previous: $e);
        }
    }

    public function lockAllSettingsForUpdate(): void
    {
        try {
            $this->pdo->query('SELECT clave FROM configuraciones FOR UPDATE')->fetchAll();
        } catch (PDOException $e) {
            throw new RepositoryException('Error bloqueando configuraciones.', previous: $e);
        }
    }

    public function createTax(
        string $code,
        string $name,
        string $rate,
        ?string $fiscalCode,
        bool $isDefault,
        bool $active,
    ): int {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO impuestos (codigo, nombre, tasa, codigo_fiscal, por_defecto, activo)
VALUES (:codigo, :nombre, :tasa, :codigo_fiscal, :por_defecto, :activo)
SQL);
            $stmt->execute([
                ':codigo' => $code,
                ':nombre' => $name,
                ':tasa' => $rate,
                ':codigo_fiscal' => $fiscalCode,
                ':por_defecto' => $isDefault ? 1 : 0,
                ':activo' => $active ? 1 : 0,
            ]);
            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            if (($e->errorInfo[1] ?? null) === 1062) {
                throw new DomainException('Ya existe un impuesto con ese codigo.', 409, 'DUPLICATE_TAX_CODE');
            }
            throw new RepositoryException('Error creando impuesto.', previous: $e);
        }
    }

    public function updateTax(
        int $id,
        string $name,
        string $rate,
        ?string $fiscalCode,
        bool $isDefault,
        bool $active,
    ): void {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE impuestos
SET nombre = :nombre,
    tasa = :tasa,
    codigo_fiscal = :codigo_fiscal,
    por_defecto = :por_defecto,
    activo = :activo
WHERE id = :id
SQL);
            $stmt->execute([
                ':nombre' => $name,
                ':tasa' => $rate,
                ':codigo_fiscal' => $fiscalCode,
                ':por_defecto' => $isDefault ? 1 : 0,
                ':activo' => $active ? 1 : 0,
                ':id' => $id,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error actualizando impuesto.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listTerminals(bool $onlyActive = false): array
    {
        try {
            $sql = 'SELECT id, codigo, nombre, almacen_por_defecto_id, modo_impresora, url_agente_impresora, activo FROM terminales';
            if ($onlyActive) {
                $sql .= ' WHERE activo = 1';
            }
            $sql .= ' ORDER BY id ASC';
            $rows = $this->pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC);

            return array_map([self::class, 'hydrateTerminal'], $rows);
        } catch (PDOException $e) {
            throw new RepositoryException('Error listando terminales.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findTerminalById(int $id, bool $forUpdate = false): ?array
    {
        $lock = $forUpdate ? ' FOR UPDATE' : '';
        try {
            $stmt = $this->pdo->prepare("SELECT id, codigo, nombre, almacen_por_defecto_id, modo_impresora, url_agente_impresora, activo FROM terminales WHERE id = :id LIMIT 1{$lock}");
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            return $row !== false ? self::hydrateTerminal($row) : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando terminal.', previous: $e);
        }
    }

    public function existsTerminalCode(string $code, ?int $excludeId = null): bool
    {
        try {
            if ($excludeId !== null) {
                $stmt = $this->pdo->prepare('SELECT 1 FROM terminales WHERE codigo = :codigo AND id <> :id LIMIT 1');
                $stmt->execute([':codigo' => $code, ':id' => $excludeId]);
            } else {
                $stmt = $this->pdo->prepare('SELECT 1 FROM terminales WHERE codigo = :codigo LIMIT 1');
                $stmt->execute([':codigo' => $code]);
            }

            return $stmt->fetchColumn() !== false;
        } catch (PDOException $e) {
            throw new RepositoryException('Error verificando codigo de terminal.', previous: $e);
        }
    }

    public function countActiveTerminals(?int $excludeId = null): int
    {
        try {
            if ($excludeId !== null) {
                $stmt = $this->pdo->prepare('SELECT COUNT(*) FROM terminales WHERE activo = 1 AND id <> :id');
                $stmt->execute([':id' => $excludeId]);
            } else {
                $stmt = $this->pdo->query('SELECT COUNT(*) FROM terminales WHERE activo = 1');
            }

            return (int) $stmt->fetchColumn();
        } catch (PDOException $e) {
            throw new RepositoryException('Error contando terminales activas.', previous: $e);
        }
    }

    public function warehouseExists(int $id): bool
    {
        try {
            $stmt = $this->pdo->prepare('SELECT 1 FROM almacenes WHERE id = :id AND activo = 1 LIMIT 1');
            $stmt->execute([':id' => $id]);

            return $stmt->fetchColumn() !== false;
        } catch (PDOException $e) {
            throw new RepositoryException('Error verificando almacen.', previous: $e);
        }
    }

    public function createTerminal(
        string $code,
        string $name,
        ?int $defaultWarehouseId,
        string $printerMode,
        ?string $printerAgentUrl,
        bool $active,
    ): int {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO terminales (
    codigo, nombre, almacen_por_defecto_id, modo_impresora, url_agente_impresora, activo
) VALUES (
    :codigo, :nombre, :almacen_por_defecto_id, :modo_impresora, :url_agente_impresora, :activo
)
SQL);
            $stmt->execute([
                ':codigo' => $code,
                ':nombre' => $name,
                ':almacen_por_defecto_id' => $defaultWarehouseId,
                ':modo_impresora' => $printerMode,
                ':url_agente_impresora' => $printerAgentUrl,
                ':activo' => $active ? 1 : 0,
            ]);

            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            if (($e->errorInfo[1] ?? null) === 1062) {
                throw new DomainException('Ya existe una caja/terminal con ese codigo.', 409, 'DUPLICATE_TERMINAL_CODE');
            }
            throw new RepositoryException('Error creando terminal.', previous: $e);
        }
    }

    public function updateTerminal(
        int $id,
        string $name,
        ?int $defaultWarehouseId,
        string $printerMode,
        ?string $printerAgentUrl,
        bool $active,
    ): void {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE terminales
SET nombre = :nombre,
    almacen_por_defecto_id = :almacen_por_defecto_id,
    modo_impresora = :modo_impresora,
    url_agente_impresora = :url_agente_impresora,
    activo = :activo
WHERE id = :id
SQL);
            $stmt->execute([
                ':nombre' => $name,
                ':almacen_por_defecto_id' => $defaultWarehouseId,
                ':modo_impresora' => $printerMode,
                ':url_agente_impresora' => $printerAgentUrl,
                ':activo' => $active ? 1 : 0,
                ':id' => $id,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error actualizando terminal.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private static function hydrateTerminal(array $row): array
    {
        return [
            'id' => (int) $row['id'],
            'codigo' => (string) $row['codigo'],
            'nombre' => (string) $row['nombre'],
            'almacen_por_defecto_id' => $row['almacen_por_defecto_id'] !== null ? (int) $row['almacen_por_defecto_id'] : null,
            'modo_impresora' => (string) $row['modo_impresora'],
            'url_agente_impresora' => $row['url_agente_impresora'] !== null ? (string) $row['url_agente_impresora'] : null,
            'activo' => (bool) $row['activo'],
        ];
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listWarehouses(): array
    {
        try {
            $rows = $this->pdo->query(<<<'SQL'
SELECT id, codigo, nombre, por_defecto, activo
FROM almacenes
ORDER BY por_defecto DESC, id ASC
SQL)->fetchAll(PDO::FETCH_ASSOC);

            return array_map(static fn(array $row): array => [
                'id' => (int) $row['id'],
                'codigo' => (string) $row['codigo'],
                'nombre' => (string) $row['nombre'],
                'por_defecto' => (bool) $row['por_defecto'],
                'activo' => (bool) $row['activo'],
            ], $rows);
        } catch (PDOException $e) {
            throw new RepositoryException('Error listando almacenes.', previous: $e);
        }
    }
}
