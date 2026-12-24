<?php

declare(strict_types=1);

namespace PosCore\Modules\Inventory;

use PDO;
use PDOException;
use PosCore\Core\Exceptions\RepositoryException;

final class InventoryRepository
{
    public function __construct(private readonly PDO $pdo) {}

    /**
     * @return list<array<string, mixed>>
     */
    public function listWarehouses(bool $includeInactive = false): array
    {
        try {
            $sql = 'SELECT id, legacy_id, codigo, nombre, por_defecto, activo FROM almacenes';
            if (!$includeInactive) {
                $sql .= ' WHERE activo = 1';
            }
            $sql .= ' ORDER BY por_defecto DESC, id ASC';

            $rows = $this->pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC);
            return array_map([self::class, 'hydrateWarehouse'], $rows);
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando almacenes.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findWarehouseById(int $id): ?array
    {
        try {
            $stmt = $this->pdo->prepare('SELECT id, legacy_id, codigo, nombre, por_defecto, activo FROM almacenes WHERE id = :id LIMIT 1');
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            return $row !== false ? self::hydrateWarehouse($row) : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando almacen.', previous: $e);
        }
    }

    public function existsWarehouseCode(string $code, ?int $excludeId = null): bool
    {
        try {
            if ($excludeId !== null) {
                $stmt = $this->pdo->prepare('SELECT 1 FROM almacenes WHERE codigo = :codigo AND id <> :id LIMIT 1');
                $stmt->execute([':codigo' => $code, ':id' => $excludeId]);
            } else {
                $stmt = $this->pdo->prepare('SELECT 1 FROM almacenes WHERE codigo = :codigo LIMIT 1');
                $stmt->execute([':codigo' => $code]);
            }
            return $stmt->fetchColumn() !== false;
        } catch (PDOException $e) {
            throw new RepositoryException('Error validando codigo de almacen.', previous: $e);
        }
    }

    public function existsWarehouseName(string $name, ?int $excludeId = null): bool
    {
        try {
            if ($excludeId !== null) {
                $stmt = $this->pdo->prepare('SELECT 1 FROM almacenes WHERE LOWER(nombre) = LOWER(:nombre) AND id <> :id LIMIT 1');
                $stmt->execute([':nombre' => $name, ':id' => $excludeId]);
            } else {
                $stmt = $this->pdo->prepare('SELECT 1 FROM almacenes WHERE LOWER(nombre) = LOWER(:nombre) LIMIT 1');
                $stmt->execute([':nombre' => $name]);
            }
            return $stmt->fetchColumn() !== false;
        } catch (PDOException $e) {
            throw new RepositoryException('Error validando nombre de almacen.', previous: $e);
        }
    }

    public function countNonZeroStockByWarehouse(int $warehouseId): int
    {
        try {
            $stmt = $this->pdo->prepare('SELECT COUNT(*) FROM niveles_inventario WHERE almacen_id = :id AND cantidad <> 0.000');
            $stmt->execute([':id' => $warehouseId]);
            return (int) $stmt->fetchColumn();
        } catch (PDOException $e) {
            throw new RepositoryException('Error verificando existencias del almacen.', previous: $e);
        }
    }

    public function countActiveTerminalsByWarehouse(int $warehouseId): int
    {
        try {
            $stmt = $this->pdo->prepare('SELECT COUNT(*) FROM terminales WHERE almacen_por_defecto_id = :id AND activo = 1');
            $stmt->execute([':id' => $warehouseId]);
            return (int) $stmt->fetchColumn();
        } catch (PDOException $e) {
            throw new RepositoryException('Error verificando terminales asignadas al almacen.', previous: $e);
        }
    }

    public function clearDefaultWarehouse(): void
    {
        try {
            $this->pdo->exec('UPDATE almacenes SET por_defecto = 0 WHERE por_defecto = 1');
        } catch (PDOException $e) {
            throw new RepositoryException('Error limpiando almacen por defecto.', previous: $e);
        }
    }

    public function createWarehouse(string $code, string $name, bool $isDefault, bool $active): int
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO almacenes (codigo, nombre, por_defecto, activo)
VALUES (:codigo, :nombre, :por_defecto, :activo)
SQL);
            $stmt->execute([
                ':codigo' => $code,
                ':nombre' => $name,
                ':por_defecto' => $isDefault ? 1 : 0,
                ':activo' => $active ? 1 : 0,
            ]);
            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            self::rethrowDuplicateWarehouseCode($e);
            throw new RepositoryException('Error creando almacen.', previous: $e);
        }
    }

    public function updateWarehouse(int $id, string $code, string $name, bool $isDefault, bool $active): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE almacenes
SET codigo = :codigo,
    nombre = :nombre,
    por_defecto = :por_defecto,
    activo = :activo
WHERE id = :id
SQL);
            $stmt->execute([
                ':codigo' => $code,
                ':nombre' => $name,
                ':por_defecto' => $isDefault ? 1 : 0,
                ':activo' => $active ? 1 : 0,
                ':id' => $id,
            ]);
        } catch (PDOException $e) {
            self::rethrowDuplicateWarehouseCode($e);
            throw new RepositoryException('Error actualizando almacen.', previous: $e);
        }
    }

    private static function rethrowDuplicateWarehouseCode(PDOException $e): void
    {
        $driverCode = isset($e->errorInfo[1]) ? (int) $e->errorInfo[1] : 0;
        if ($e->getCode() === '23000' || $driverCode === 1062) {
            throw new \PosCore\Core\Exceptions\DomainException(
                'Ya existe un almacen con ese codigo.',
                409,
                'DUPLICATE_WAREHOUSE_CODE',
            );
        }
    }

    /**
     * @param array{q?: string, almacen_id?: int|null, solo_bajo_minimo?: bool, solo_negativos?: bool, limite?: int, desplazamiento?: int} $filters
     * @return array{items: list<array<string, mixed>>, total: int}
     */
    public function listStockLevels(array $filters): array
    {
        $warehouseId = $filters['almacen_id'] ?? null;
        if ($warehouseId === null || $warehouseId <= 0) {
            $warehouseId = (int) ($this->pdo->query('SELECT id FROM almacenes WHERE activo = 1 ORDER BY por_defecto DESC, id ASC LIMIT 1')->fetchColumn() ?: 0);
        }

        $conditions = ['p.controla_inventario = 1', 'p.activo = 1'];
        $params = [':almacen_id' => $warehouseId];

        $q = trim((string) ($filters['q'] ?? ''));
        if ($q !== '') {
            $conditions[] = 'p.texto_busqueda LIKE :q';
            $params[':q'] = '%' . $q . '%';
        }
        if (!empty($filters['solo_negativos'])) {
            $conditions[] = 'COALESCE(ni.cantidad, 0.000) < 0';
        } elseif (!empty($filters['solo_bajo_minimo'])) {
            $conditions[] = 'COALESCE(ni.cantidad, 0.000) <= COALESCE(ni.alerta_inventario_minimo, 0.000)';
        }

        $where = implode(' AND ', $conditions);
        $limit = max(1, min(200, (int) ($filters['limite'] ?? 60)));
        $offset = max(0, (int) ($filters['desplazamiento'] ?? 0));

        try {
            $countSql = <<<SQL
SELECT COUNT(*)
FROM productos p
INNER JOIN almacenes a ON a.id = :almacen_id_join
LEFT JOIN niveles_inventario ni ON ni.producto_id = p.id AND ni.almacen_id = :almacen_id
WHERE {$where}
SQL;
            $countStmt = $this->pdo->prepare($countSql);
            $countStmt->execute(array_merge($params, [':almacen_id_join' => $warehouseId]));
            $total = (int) $countStmt->fetchColumn();

            $sql = <<<SQL
SELECT
    p.id AS producto_id,
    p.sku,
    p.codigo_barras,
    p.nombre,
    p.unidad_medida,
    p.permite_cantidad_decimal,
    p.costo_usd,
    p.precio_detal_usd,
    c.nombre AS categoria_nombre,
    COALESCE(ni.almacen_id, :almacen_id_col) AS almacen_id,
    a.codigo AS almacen_codigo,
    a.nombre AS almacen_nombre,
    COALESCE(ni.cantidad, 0.000) AS cantidad,
    COALESCE(ni.alerta_inventario_minimo, 0.000) AS alerta_inventario_minimo,
    ni.actualizado_en
FROM productos p
INNER JOIN almacenes a ON a.id = :almacen_id_join
LEFT JOIN categorias c ON c.id = p.categoria_id
LEFT JOIN niveles_inventario ni ON ni.producto_id = p.id AND ni.almacen_id = :almacen_id
WHERE {$where}
ORDER BY COALESCE(ni.cantidad, 0.000) ASC, p.nombre ASC
LIMIT {$limit} OFFSET {$offset}
SQL;
            $stmt = $this->pdo->prepare($sql);
            $stmt->execute(array_merge($params, [
                ':almacen_id_col' => $warehouseId,
                ':almacen_id_join' => $warehouseId,
            ]));
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            return ['items' => $rows, 'total' => $total];
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando existencias de inventario.', previous: $e);
        }
    }

    /**
     * @param array{producto_id?: int|null, almacen_id?: int|null, tipo_movimiento?: string|null, desde?: string|null, hasta?: string|null, limite?: int, desplazamiento?: int} $filters
     * @return array{items: list<array<string, mixed>>, total: int}
     */
    public function listKardex(array $filters): array
    {
        $conditions = [];
        $params = [];

        if (!empty($filters['producto_id'])) {
            $conditions[] = 'mi.producto_id = :producto_id';
            $params[':producto_id'] = (int) $filters['producto_id'];
        }
        if (!empty($filters['almacen_id'])) {
            $conditions[] = 'mi.almacen_id = :almacen_id';
            $params[':almacen_id'] = (int) $filters['almacen_id'];
        }
        if (!empty($filters['tipo_movimiento'])) {
            $conditions[] = 'mi.tipo_movimiento = :tipo_movimiento';
            $params[':tipo_movimiento'] = (string) $filters['tipo_movimiento'];
        }
        if (!empty($filters['desde'])) {
            $conditions[] = 'DATE(mi.creado_en) >= :desde';
            $params[':desde'] = (string) $filters['desde'];
        }
        if (!empty($filters['hasta'])) {
            $conditions[] = 'DATE(mi.creado_en) <= :hasta';
            $params[':hasta'] = (string) $filters['hasta'];
        }

        $where = $conditions !== [] ? 'WHERE ' . implode(' AND ', $conditions) : '';
        $limit = max(1, min(200, (int) ($filters['limite'] ?? 60)));
        $offset = max(0, (int) ($filters['desplazamiento'] ?? 0));

        try {
            $countStmt = $this->pdo->prepare("SELECT COUNT(*) FROM movimientos_inventario mi {$where}");
            $countStmt->execute($params);
            $total = (int) $countStmt->fetchColumn();

            $sql = <<<SQL
SELECT
    mi.id,
    mi.producto_id,
    p.sku,
    p.nombre AS producto_nombre,
    p.unidad_medida,
    mi.almacen_id,
    a.codigo AS almacen_codigo,
    a.nombre AS almacen_nombre,
    mi.tipo_movimiento,
    mi.variacion_cantidad,
    mi.saldo_posterior,
    mi.costo_unitario_usd,
    mi.tipo_referencia,
    mi.referencia_id,
    mi.nota,
    mi.usuario_id,
    u.nombre_completo AS usuario_nombre,
    mi.creado_en
FROM movimientos_inventario mi
INNER JOIN productos p ON p.id = mi.producto_id
INNER JOIN almacenes a ON a.id = mi.almacen_id
INNER JOIN usuarios u ON u.id = mi.usuario_id
{$where}
ORDER BY mi.id DESC
LIMIT {$limit} OFFSET {$offset}
SQL;
            $stmt = $this->pdo->prepare($sql);
            $stmt->execute($params);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            return ['items' => $rows, 'total' => $total];
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando movimientos de kardex.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findProductBasic(int $productId): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT id, sku, nombre, unidad_medida, permite_cantidad_decimal, costo_usd, controla_inventario, activo
FROM productos
WHERE id = :id
LIMIT 1
SQL);
            $stmt->execute([':id' => $productId]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            return $row !== false ? $row : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando producto.', previous: $e);
        }
    }

    public function lockAndGetStock(int $productId, int $warehouseId): string
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT cantidad
FROM niveles_inventario
WHERE producto_id = :producto_id
  AND almacen_id = :almacen_id
FOR UPDATE
SQL);
            $stmt->execute([
                ':producto_id' => $productId,
                ':almacen_id' => $warehouseId,
            ]);
            $val = $stmt->fetchColumn();

            if ($val === false) {
                $init = $this->pdo->prepare(<<<'SQL'
INSERT INTO niveles_inventario (producto_id, almacen_id, cantidad, alerta_inventario_minimo)
VALUES (:producto_id, :almacen_id, 0.000, 0.000)
ON DUPLICATE KEY UPDATE cantidad = cantidad
SQL);
                $init->execute([
                    ':producto_id' => $productId,
                    ':almacen_id' => $warehouseId,
                ]);
                // Re-seleccionar FOR UPDATE para evitar carrera entre dos movimientos concurrentes iniciales
                $stmt->execute([
                    ':producto_id' => $productId,
                    ':almacen_id' => $warehouseId,
                ]);
                $reloaded = $stmt->fetchColumn();
                return $reloaded !== false ? (string) $reloaded : '0.000';
            }

            return (string) $val;
        } catch (PDOException $e) {
            throw new RepositoryException('Error bloqueando existencia.', previous: $e);
        }
    }

    public function updateStockLevel(int $productId, int $warehouseId, string $newQty, ?string $minAlert = null): void
    {
        try {
            if ($minAlert !== null) {
                $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE niveles_inventario
SET cantidad = :cantidad,
    alerta_inventario_minimo = :alerta
WHERE producto_id = :producto_id
  AND almacen_id = :almacen_id
SQL);
                $stmt->execute([
                    ':cantidad' => $newQty,
                    ':alerta' => $minAlert,
                    ':producto_id' => $productId,
                    ':almacen_id' => $warehouseId,
                ]);
            } else {
                $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE niveles_inventario
SET cantidad = :cantidad
WHERE producto_id = :producto_id
  AND almacen_id = :almacen_id
SQL);
                $stmt->execute([
                    ':cantidad' => $newQty,
                    ':producto_id' => $productId,
                    ':almacen_id' => $warehouseId,
                ]);
            }
        } catch (PDOException $e) {
            throw new RepositoryException('Error actualizando existencia.', previous: $e);
        }
    }

    public function updateProductCost(int $productId, string $costUsd): void
    {
        try {
            $stmt = $this->pdo->prepare('UPDATE productos SET costo_usd = :costo_usd WHERE id = :id');
            $stmt->execute([
                ':costo_usd' => $costUsd,
                ':id' => $productId,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error actualizando costo del producto.', previous: $e);
        }
    }

    public function insertMovement(
        int $productId,
        int $warehouseId,
        string $movementType,
        string $quantityDelta,
        string $balanceAfter,
        string $unitCostUsd,
        string $refType,
        ?int $refId,
        ?string $note,
        int $userId,
    ): int {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO movimientos_inventario (
    producto_id,
    almacen_id,
    tipo_movimiento,
    variacion_cantidad,
    saldo_posterior,
    costo_unitario_usd,
    tipo_referencia,
    referencia_id,
    nota,
    usuario_id
) VALUES (
    :producto_id,
    :almacen_id,
    :tipo_movimiento,
    :variacion_cantidad,
    :saldo_posterior,
    :costo_unitario_usd,
    :tipo_referencia,
    :referencia_id,
    :nota,
    :usuario_id
)
SQL);
            $stmt->execute([
                ':producto_id' => $productId,
                ':almacen_id' => $warehouseId,
                ':tipo_movimiento' => $movementType,
                ':variacion_cantidad' => $quantityDelta,
                ':saldo_posterior' => $balanceAfter,
                ':costo_unitario_usd' => $unitCostUsd,
                ':tipo_referencia' => $refType,
                ':referencia_id' => $refId,
                ':nota' => $note,
                ':usuario_id' => $userId,
            ]);
            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            throw new RepositoryException('Error insertando movimiento en kardex.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private static function hydrateWarehouse(array $row): array
    {
        return [
            'id' => (int) $row['id'],
            'legacy_id' => $row['legacy_id'],
            'codigo' => (string) $row['codigo'],
            'nombre' => (string) $row['nombre'],
            'por_defecto' => (bool) $row['por_defecto'],
            'activo' => (bool) $row['activo'],
        ];
    }
}
