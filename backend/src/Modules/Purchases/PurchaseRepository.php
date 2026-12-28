<?php

declare(strict_types=1);

namespace PosCore\Modules\Purchases;

use PDO;
use PDOException;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\RepositoryException;

final class PurchaseRepository
{
    public function __construct(private readonly PDO $pdo) {}

    /**
     * @return list<array<string, mixed>>
     */
    public function listSuppliers(string $query = '', bool $onlyActive = false): array
    {
        $conditions = [];
        $params = [];

        if ($query !== '') {
            $conditions[] = '(nombre LIKE :q OR numero_documento LIKE :q_doc)';
            $params[':q'] = '%' . $query . '%';
            $params[':q_doc'] = '%' . preg_replace('/[^A-Za-z0-9]/', '', $query) . '%';
        }
        if ($onlyActive) {
            $conditions[] = 'activo = 1';
        }

        $where = $conditions !== [] ? 'WHERE ' . implode(' AND ', $conditions) : '';
        try {
            $stmt = $this->pdo->prepare("SELECT * FROM proveedores {$where} ORDER BY nombre ASC, id ASC LIMIT 200");
            $stmt->execute($params);
            return array_map([self::class, 'hydrateSupplier'], $stmt->fetchAll(PDO::FETCH_ASSOC));
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando proveedores.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findSupplierById(int $id): ?array
    {
        try {
            $stmt = $this->pdo->prepare('SELECT * FROM proveedores WHERE id = :id LIMIT 1');
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            return $row !== false ? self::hydrateSupplier($row) : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando proveedor.', previous: $e);
        }
    }

    /**
     * Verifica si un teléfono ya está registrado en proveedores o clientes.
     *
     * @return 'proveedor'|'cliente'|null
     */
    public function findPhoneOwner(string $packedPhone, ?int $excludeSupplierId = null): ?string
    {
        try {
            if ($excludeSupplierId !== null) {
                $stmt = $this->pdo->prepare(
                    'SELECT 1 FROM proveedores WHERE telefono = :tel AND id <> :exclude_id LIMIT 1',
                );
                $stmt->execute([
                    ':tel' => $packedPhone,
                    ':exclude_id' => $excludeSupplierId,
                ]);
            } else {
                $stmt = $this->pdo->prepare(
                    'SELECT 1 FROM proveedores WHERE telefono = :tel LIMIT 1',
                );
                $stmt->execute([':tel' => $packedPhone]);
            }
            if ($stmt->fetchColumn() !== false) {
                return 'proveedor';
            }

            $custStmt = $this->pdo->prepare(
                'SELECT 1 FROM clientes WHERE telefono = :tel LIMIT 1',
            );
            $custStmt->execute([':tel' => $packedPhone]);
            if ($custStmt->fetchColumn() !== false) {
                return 'cliente';
            }

            return null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error verificando teléfono del proveedor.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $data
     */
    public function createSupplier(array $data): int
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO proveedores (tipo_documento, numero_documento, nombre, telefono, correo, direccion, notas, activo)
VALUES (:tipo_documento, :numero_documento, :nombre, :telefono, :correo, :direccion, :notas, :activo)
SQL);
            $stmt->execute([
                ':tipo_documento' => $data['tipo_documento'],
                ':numero_documento' => $data['numero_documento'],
                ':nombre' => $data['nombre'],
                ':telefono' => $data['telefono'],
                ':correo' => $data['correo'],
                ':direccion' => $data['direccion'],
                ':notas' => $data['notas'],
                ':activo' => $data['activo'] ? 1 : 0,
            ]);
            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            if (($e->errorInfo[1] ?? null) === 1062) {
                if (str_contains($e->getMessage(), 'telefono')) {
                    throw new DomainException(
                        'Ese número de teléfono ya está registrado en otro proveedor.',
                        409,
                        'DUPLICATE_PHONE',
                    );
                }
                throw new DomainException('Ya existe un proveedor con ese RIF/documento.', 409, 'DUPLICATE_SUPPLIER');
            }
            throw new RepositoryException('Error creando proveedor.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $data
     */
    public function updateSupplier(int $id, array $data): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE proveedores
SET tipo_documento = :tipo_documento,
    numero_documento = :numero_documento,
    nombre = :nombre,
    telefono = :telefono,
    correo = :correo,
    direccion = :direccion,
    notas = :notas,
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
                ':notas' => $data['notas'],
                ':activo' => $data['activo'] ? 1 : 0,
                ':id' => $id,
            ]);
        } catch (PDOException $e) {
            if (($e->errorInfo[1] ?? null) === 1062) {
                if (str_contains($e->getMessage(), 'telefono')) {
                    throw new DomainException(
                        'Ese número de teléfono ya está registrado en otro proveedor.',
                        409,
                        'DUPLICATE_PHONE',
                    );
                }
                throw new DomainException('Ya existe otro proveedor con ese RIF/documento.', 409, 'DUPLICATE_SUPPLIER');
            }
            throw new RepositoryException('Error actualizando proveedor.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listPurchases(int $limit = 60): array
    {
        $safeLimit = max(1, min(200, $limit));
        try {
            $stmt = $this->pdo->query(<<<SQL
SELECT
    co.*,
    pr.nombre AS proveedor_nombre,
    pr.tipo_documento AS proveedor_tipo_documento,
    pr.numero_documento AS proveedor_numero_documento,
    a.nombre AS almacen_nombre,
    u.nombre_completo AS usuario_nombre
FROM compras co
INNER JOIN proveedores pr ON pr.id = co.proveedor_id
INNER JOIN almacenes a ON a.id = co.almacen_id
INNER JOIN usuarios u ON u.id = co.usuario_id
ORDER BY co.id DESC
LIMIT {$safeLimit}
SQL);
            return $stmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando compras.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findPurchaseById(int $id): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    co.*,
    pr.nombre AS proveedor_nombre,
    pr.tipo_documento AS proveedor_tipo_documento,
    pr.numero_documento AS proveedor_numero_documento,
    a.nombre AS almacen_nombre,
    u.nombre_completo AS usuario_nombre
FROM compras co
INNER JOIN proveedores pr ON pr.id = co.proveedor_id
INNER JOIN almacenes a ON a.id = co.almacen_id
INNER JOIN usuarios u ON u.id = co.usuario_id
WHERE co.id = :id
LIMIT 1
SQL);
            $stmt->execute([':id' => $id]);
            $header = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($header === false) {
                return null;
            }

            $linesStmt = $this->pdo->prepare(<<<'SQL'
SELECT
    dc.*,
    p.sku,
    p.nombre AS producto_nombre
FROM detalle_compras dc
INNER JOIN productos p ON p.id = dc.producto_id
WHERE dc.compra_id = :compra_id
ORDER BY dc.id ASC
SQL);
            $linesStmt->execute([':compra_id' => $id]);
            $header['detalle'] = $linesStmt->fetchAll(PDO::FETCH_ASSOC);
            return $header;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando detalle de compra.', previous: $e);
        }
    }

    public function nextPurchaseNumber(): string
    {
        try {
            $stmt = $this->pdo->query('SELECT COALESCE(MAX(id), 0) + 1 FROM compras');
            return sprintf('CMP-%08d', (int) $stmt->fetchColumn());
        } catch (PDOException $e) {
            throw new RepositoryException('Error generando correlativo de compra.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $data
     */
    public function insertPurchase(array $data): int
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO compras (
    numero_compra, numero_factura_proveedor, numero_control_proveedor,
    proveedor_id, almacen_id, usuario_id, tasa_bcv, fecha_factura,
    subtotal_usd, impuesto_iva_usd, total_usd,
    subtotal_ves, impuesto_iva_ves, total_ves, estado, notas
) VALUES (
    :numero_compra, :numero_factura_proveedor, :numero_control_proveedor,
    :proveedor_id, :almacen_id, :usuario_id, :tasa_bcv, :fecha_factura,
    :subtotal_usd, :impuesto_iva_usd, :total_usd,
    :subtotal_ves, :impuesto_iva_ves, :total_ves, 'registrada', :notas
)
SQL);
            $stmt->execute([
                ':numero_compra' => $data['numero_compra'],
                ':numero_factura_proveedor' => $data['numero_factura_proveedor'],
                ':numero_control_proveedor' => $data['numero_control_proveedor'],
                ':proveedor_id' => $data['proveedor_id'],
                ':almacen_id' => $data['almacen_id'],
                ':usuario_id' => $data['usuario_id'],
                ':tasa_bcv' => $data['tasa_bcv'],
                ':fecha_factura' => $data['fecha_factura'],
                ':subtotal_usd' => $data['subtotal_usd'],
                ':impuesto_iva_usd' => $data['impuesto_iva_usd'],
                ':total_usd' => $data['total_usd'],
                ':subtotal_ves' => $data['subtotal_ves'],
                ':impuesto_iva_ves' => $data['impuesto_iva_ves'],
                ':total_ves' => $data['total_ves'],
                ':notas' => $data['notas'],
            ]);
            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            throw new RepositoryException('Error guardando factura de compra.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $line
     */
    public function insertPurchaseLine(array $line): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO detalle_compras (
    compra_id, producto_id, cantidad, costo_unitario_usd, tasa_impuesto,
    impuesto_iva_usd, total_linea_usd, actualizo_costo, nuevo_precio_detal_usd, nuevo_precio_mayor_usd
) VALUES (
    :compra_id, :producto_id, :cantidad, :costo_unitario_usd, :tasa_impuesto,
    :impuesto_iva_usd, :total_linea_usd, :actualizo_costo, :nuevo_precio_detal_usd, :nuevo_precio_mayor_usd
)
SQL);
            $stmt->execute([
                ':compra_id' => $line['compra_id'],
                ':producto_id' => $line['producto_id'],
                ':cantidad' => $line['cantidad'],
                ':costo_unitario_usd' => $line['costo_unitario_usd'],
                ':tasa_impuesto' => $line['tasa_impuesto'],
                ':impuesto_iva_usd' => $line['impuesto_iva_usd'],
                ':total_linea_usd' => $line['total_linea_usd'],
                ':actualizo_costo' => $line['actualizo_costo'] ? 1 : 0,
                ':nuevo_precio_detal_usd' => $line['nuevo_precio_detal_usd'],
                ':nuevo_precio_mayor_usd' => $line['nuevo_precio_mayor_usd'],
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error guardando linea de compra.', previous: $e);
        }
    }

    public function updateProductPricesAfterPurchase(
        int $productId,
        ?string $costUsd,
        ?string $detalUsd,
        ?string $mayorUsd,
    ): void {
        $sets = [];
        $params = [':id' => $productId];

        if ($costUsd !== null) {
            $sets[] = 'costo_usd = :costo_usd';
            $params[':costo_usd'] = $costUsd;
        }
        if ($detalUsd !== null) {
            $sets[] = 'precio_detal_usd = :detal_usd';
            $params[':detal_usd'] = $detalUsd;
        }
        if ($mayorUsd !== null) {
            $sets[] = 'precio_mayor_usd = :mayor_usd';
            $params[':mayor_usd'] = $mayorUsd;
        }
        if ($sets === []) {
            return;
        }

        try {
            $sql = 'UPDATE productos SET ' . implode(', ', $sets) . ' WHERE id = :id';
            $stmt = $this->pdo->prepare($sql);
            $stmt->execute($params);
        } catch (PDOException $e) {
            throw new RepositoryException('Error actualizando costo o precios del producto.', previous: $e);
        }
    }

    /**
     * @param list<int> $productIds
     * @return array<int, array<string, mixed>>
     */
    public function findProductsWithTax(array $productIds): array
    {
        if ($productIds === []) {
            return [];
        }
        $unique = array_values(array_unique($productIds));
        $placeholders = implode(', ', array_fill(0, count($unique), '?'));

        try {
            $stmt = $this->pdo->prepare(<<<SQL
SELECT p.id, p.sku, p.nombre, p.costo_usd, i.tasa AS impuesto_tasa
FROM productos p
INNER JOIN impuestos i ON i.id = p.impuesto_id
WHERE p.id IN ({$placeholders})
SQL);
            $stmt->execute($unique);
            $map = [];
            foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
                $map[(int) $row['id']] = $row;
            }
            return $map;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando productos de la compra.', previous: $e);
        }
    }

    public function findDefaultWarehouseId(): ?int
    {
        try {
            $stmt = $this->pdo->query('SELECT id FROM almacenes WHERE activo = 1 ORDER BY por_defecto DESC, id ASC LIMIT 1');
            $val = $stmt->fetchColumn();
            return $val !== false ? (int) $val : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando almacen principal.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private static function hydrateSupplier(array $row): array
    {
        return [
            'id' => (int) $row['id'],
            'tipo_documento' => (string) $row['tipo_documento'],
            'numero_documento' => (string) $row['numero_documento'],
            'documento_completo' => (string) $row['tipo_documento'] . '-' . (string) $row['numero_documento'],
            'nombre' => (string) $row['nombre'],
            'telefono' => $row['telefono'],
            'correo' => $row['correo'],
            'direccion' => $row['direccion'],
            'notas' => $row['notas'],
            'activo' => (bool) $row['activo'],
            'creado_en' => (string) $row['creado_en'],
        ];
    }
}
