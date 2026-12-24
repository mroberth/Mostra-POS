<?php

declare(strict_types=1);

namespace PosCore\Modules\Catalog;

use PDO;
use PDOException;
use PosCore\Core\Exceptions\RepositoryException;

final class CatalogRepository
{
    public function __construct(private readonly PDO $pdo) {}

    /**
     * @return list<array<string, mixed>>
     */
    public function listCategories(bool $includeInactive = false): array
    {
        try {
            $sql = <<<'SQL'
SELECT
    c.id,
    c.categoria_padre_id,
    c.nombre,
    c.orden,
    c.ruta_imagen_miniatura,
    c.activo,
    c.creado_en,
    c.actualizado_en,
    COUNT(p.id) AS total_productos
FROM categorias c
LEFT JOIN productos p ON p.categoria_id = c.id AND p.activo = 1
SQL;
            if (!$includeInactive) {
                $sql .= ' WHERE c.activo = 1';
            }
            $sql .= ' GROUP BY c.id ORDER BY c.orden ASC, c.nombre ASC';

            $rows = $this->pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC);
            return array_map([self::class, 'hydrateCategory'], $rows);
        } catch (PDOException $e) {
            throw new RepositoryException('Error listando categorias.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findCategoryById(int $id): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    c.id,
    c.categoria_padre_id,
    c.nombre,
    c.orden,
    c.ruta_imagen_miniatura,
    c.activo,
    c.creado_en,
    c.actualizado_en,
    (SELECT COUNT(*) FROM productos p WHERE p.categoria_id = c.id AND p.activo = 1) AS total_productos
FROM categorias c
WHERE c.id = :id
LIMIT 1
SQL);
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            return $row !== false ? self::hydrateCategory($row) : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando categoria.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $data
     */
    public function createCategory(array $data): int
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO categorias (categoria_padre_id, nombre, orden, activo)
VALUES (:categoria_padre_id, :nombre, :orden, :activo)
SQL);
            $stmt->execute([
                ':categoria_padre_id' => $data['categoria_padre_id'],
                ':nombre' => $data['nombre'],
                ':orden' => $data['orden'],
                ':activo' => $data['activo'] ? 1 : 0,
            ]);

            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            throw new RepositoryException('Error creando categoria.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $data
     */
    public function updateCategory(int $id, array $data): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE categorias
SET categoria_padre_id = :categoria_padre_id,
    nombre = :nombre,
    orden = :orden,
    activo = :activo
WHERE id = :id
SQL);
            $stmt->execute([
                ':categoria_padre_id' => $data['categoria_padre_id'],
                ':nombre' => $data['nombre'],
                ':orden' => $data['orden'],
                ':activo' => $data['activo'] ? 1 : 0,
                ':id' => $id,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error actualizando categoria.', previous: $e);
        }
    }

    /**
     * Busqueda rapida de productos usando indice texto_busqueda y coincidencia exacta por codigo de barras/SKU.
     *
     * @param array{
     *   q?: string,
     *   categoria_id?: int|null,
     *   activo?: bool|null,
     *   limite?: int,
     *   desplazamiento?: int
     * } $filters
     * @return array{items: list<array<string, mixed>>, total: int}
     */
    public function searchProducts(array $filters): array
    {
        $conditions = [];
        $params = [];

        $query = trim((string) ($filters['q'] ?? ''));
        if ($query !== '') {
            $conditions[] = '(p.codigo_barras = :q_exact OR p.sku = :q_exact_sku OR p.texto_busqueda LIKE :q_like)';
            $params[':q_exact'] = $query;
            $params[':q_exact_sku'] = $query;
            $params[':q_like'] = '%' . $query . '%';
        }

        if (isset($filters['categoria_id']) && $filters['categoria_id'] !== null) {
            $conditions[] = 'p.categoria_id = :categoria_id';
            $params[':categoria_id'] = $filters['categoria_id'];
        }

        if (array_key_exists('activo', $filters) && $filters['activo'] !== null) {
            $conditions[] = 'p.activo = :activo';
            $params[':activo'] = $filters['activo'] ? 1 : 0;
        }

        $whereClause = $conditions !== [] ? 'WHERE ' . implode(' AND ', $conditions) : '';
        $limit = max(1, min(200, (int) ($filters['limite'] ?? 50)));
        $offset = max(0, (int) ($filters['desplazamiento'] ?? 0));

        try {
            $countStmt = $this->pdo->prepare("SELECT COUNT(*) FROM productos p {$whereClause}");
            $countStmt->execute($params);
            $total = (int) $countStmt->fetchColumn();

            $orderSql = $query !== ''
                ? 'ORDER BY (p.codigo_barras = :ord_bar OR p.sku = :ord_sku) DESC, p.nombre ASC'
                : 'ORDER BY p.nombre ASC, p.id DESC';

            $sql = <<<SQL
SELECT
    p.id,
    p.categoria_id,
    p.impuesto_id,
    p.sku,
    p.codigo_barras,
    p.nombre,
    p.texto_busqueda,
    p.unidad_medida,
    p.permite_cantidad_decimal,
    p.costo_usd,
    p.precio_detal_usd,
    p.precio_mayor_usd,
    p.cantidad_minima_mayor,
    p.es_precio_fijo_ves,
    p.precio_fijo_ves,
    p.ruta_imagen_miniatura,
    p.ruta_imagen_grande,
    p.controla_inventario,
    p.activo,
    p.creado_en,
    p.actualizado_en,
    c.nombre AS categoria_nombre,
    i.codigo AS impuesto_codigo,
    i.nombre AS impuesto_nombre,
    i.tasa AS impuesto_tasa,
    COALESCE(ni.cantidad, '0.000') AS stock_actual,
    COALESCE(ni.alerta_inventario_minimo, '0.000') AS alerta_inventario_minimo
FROM productos p
LEFT JOIN categorias c ON c.id = p.categoria_id
INNER JOIN impuestos i ON i.id = p.impuesto_id
LEFT JOIN almacenes a ON a.por_defecto = 1
LEFT JOIN niveles_inventario ni ON ni.producto_id = p.id AND ni.almacen_id = a.id
{$whereClause}
{$orderSql}
LIMIT {$limit} OFFSET {$offset}
SQL;
            $execParams = $params;
            if ($query !== '') {
                $execParams[':ord_bar'] = $query;
                $execParams[':ord_sku'] = $query;
            }

            $stmt = $this->pdo->prepare($sql);
            $stmt->execute($execParams);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            return [
                'items' => array_map([self::class, 'hydrateProduct'], $rows),
                'total' => $total,
            ];
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando catalogo de productos.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findProductById(int $id): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    p.id,
    p.categoria_id,
    p.impuesto_id,
    p.sku,
    p.codigo_barras,
    p.nombre,
    p.texto_busqueda,
    p.unidad_medida,
    p.permite_cantidad_decimal,
    p.costo_usd,
    p.precio_detal_usd,
    p.precio_mayor_usd,
    p.cantidad_minima_mayor,
    p.es_precio_fijo_ves,
    p.precio_fijo_ves,
    p.ruta_imagen_miniatura,
    p.ruta_imagen_grande,
    p.controla_inventario,
    p.activo,
    p.creado_en,
    p.actualizado_en,
    c.nombre AS categoria_nombre,
    i.codigo AS impuesto_codigo,
    i.nombre AS impuesto_nombre,
    i.tasa AS impuesto_tasa,
    COALESCE(ni.cantidad, '0.000') AS stock_actual,
    COALESCE(ni.alerta_inventario_minimo, '0.000') AS alerta_inventario_minimo
FROM productos p
LEFT JOIN categorias c ON c.id = p.categoria_id
INNER JOIN impuestos i ON i.id = p.impuesto_id
LEFT JOIN almacenes a ON a.por_defecto = 1
LEFT JOIN niveles_inventario ni ON ni.producto_id = p.id AND ni.almacen_id = a.id
WHERE p.id = :id
LIMIT 1
SQL);
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            return $row !== false ? self::hydrateProduct($row) : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando producto.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findProductByCode(string $code): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    p.id,
    p.categoria_id,
    p.impuesto_id,
    p.sku,
    p.codigo_barras,
    p.nombre,
    p.texto_busqueda,
    p.unidad_medida,
    p.permite_cantidad_decimal,
    p.costo_usd,
    p.precio_detal_usd,
    p.precio_mayor_usd,
    p.cantidad_minima_mayor,
    p.es_precio_fijo_ves,
    p.precio_fijo_ves,
    p.ruta_imagen_miniatura,
    p.ruta_imagen_grande,
    p.controla_inventario,
    p.activo,
    p.creado_en,
    p.actualizado_en,
    c.nombre AS categoria_nombre,
    i.codigo AS impuesto_codigo,
    i.nombre AS impuesto_nombre,
    i.tasa AS impuesto_tasa,
    COALESCE(ni.cantidad, '0.000') AS stock_actual,
    COALESCE(ni.alerta_inventario_minimo, '0.000') AS alerta_inventario_minimo
FROM productos p
LEFT JOIN categorias c ON c.id = p.categoria_id
INNER JOIN impuestos i ON i.id = p.impuesto_id
LEFT JOIN almacenes a ON a.por_defecto = 1
LEFT JOIN niveles_inventario ni ON ni.producto_id = p.id AND ni.almacen_id = a.id
WHERE (p.codigo_barras = :codigo_barras OR p.sku = :sku)
  AND p.activo = 1
LIMIT 1
SQL);
            $stmt->execute([':codigo_barras' => $code, ':sku' => $code]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            return $row !== false ? self::hydrateProduct($row) : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error buscando producto por codigo.', previous: $e);
        }
    }

    public function existsSku(string $sku, ?int $excludeId = null): bool
    {
        try {
            if ($excludeId !== null) {
                $stmt = $this->pdo->prepare('SELECT 1 FROM productos WHERE sku = :sku AND id <> :id LIMIT 1');
                $stmt->execute([':sku' => $sku, ':id' => $excludeId]);
            } else {
                $stmt = $this->pdo->prepare('SELECT 1 FROM productos WHERE sku = :sku LIMIT 1');
                $stmt->execute([':sku' => $sku]);
            }

            return $stmt->fetchColumn() !== false;
        } catch (PDOException $e) {
            throw new RepositoryException('Error verificando unicidad de SKU.', previous: $e);
        }
    }

    public function existsBarcode(string $barcode, ?int $excludeId = null): bool
    {
        try {
            if ($excludeId !== null) {
                $stmt = $this->pdo->prepare('SELECT 1 FROM productos WHERE codigo_barras = :cb AND id <> :id LIMIT 1');
                $stmt->execute([':cb' => $barcode, ':id' => $excludeId]);
            } else {
                $stmt = $this->pdo->prepare('SELECT 1 FROM productos WHERE codigo_barras = :cb LIMIT 1');
                $stmt->execute([':cb' => $barcode]);
            }

            return $stmt->fetchColumn() !== false;
        } catch (PDOException $e) {
            throw new RepositoryException('Error verificando unicidad de codigo de barras.', previous: $e);
        }
    }

    public function existsCategoryByName(string $name, ?int $excludeId = null): bool
    {
        try {
            if ($excludeId !== null) {
                $stmt = $this->pdo->prepare(
                    'SELECT 1 FROM categorias WHERE LOWER(nombre) = LOWER(:nombre) AND id <> :id LIMIT 1',
                );
                $stmt->execute([':nombre' => $name, ':id' => $excludeId]);
            } else {
                $stmt = $this->pdo->prepare(
                    'SELECT 1 FROM categorias WHERE LOWER(nombre) = LOWER(:nombre) LIMIT 1',
                );
                $stmt->execute([':nombre' => $name]);
            }

            return $stmt->fetchColumn() !== false;
        } catch (PDOException $e) {
            throw new RepositoryException('Error verificando nombre de categoria.', previous: $e);
        }
    }

    public function existsBarcodeAsOtherSku(string $barcode, ?int $excludeId = null): bool
    {
        try {
            if ($excludeId !== null) {
                $stmt = $this->pdo->prepare('SELECT 1 FROM productos WHERE sku = :code AND id <> :id LIMIT 1');
                $stmt->execute([':code' => $barcode, ':id' => $excludeId]);
            } else {
                $stmt = $this->pdo->prepare('SELECT 1 FROM productos WHERE sku = :code LIMIT 1');
                $stmt->execute([':code' => $barcode]);
            }
            return $stmt->fetchColumn() !== false;
        } catch (PDOException $e) {
            throw new RepositoryException('Error verificando colision entre codigo de barras y SKU.', previous: $e);
        }
    }

    public function existsSkuAsOtherBarcode(string $sku, ?int $excludeId = null): bool
    {
        try {
            if ($excludeId !== null) {
                $stmt = $this->pdo->prepare('SELECT 1 FROM productos WHERE codigo_barras = :code AND id <> :id LIMIT 1');
                $stmt->execute([':code' => $sku, ':id' => $excludeId]);
            } else {
                $stmt = $this->pdo->prepare('SELECT 1 FROM productos WHERE codigo_barras = :code LIMIT 1');
                $stmt->execute([':code' => $sku]);
            }
            return $stmt->fetchColumn() !== false;
        } catch (PDOException $e) {
            throw new RepositoryException('Error verificando colision entre SKU y codigo de barras.', previous: $e);
        }
    }

    public function taxExists(int $taxId, bool $activeOnly = false): bool
    {
        try {
            $sql = $activeOnly
                ? 'SELECT 1 FROM impuestos WHERE id = :id AND activo = 1 LIMIT 1'
                : 'SELECT 1 FROM impuestos WHERE id = :id LIMIT 1';
            $stmt = $this->pdo->prepare($sql);
            $stmt->execute([':id' => $taxId]);
            return $stmt->fetchColumn() !== false;
        } catch (PDOException $e) {
            throw new RepositoryException('Error verificando impuesto del producto.', previous: $e);
        }
    }

    public function findDefaultWarehouseId(): ?int
    {
        try {
            $id = $this->pdo->query('SELECT id FROM almacenes WHERE por_defecto = 1 LIMIT 1')->fetchColumn();
            return $id !== false ? (int) $id : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando almacen por defecto.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $data
     */
    public function createProduct(array $data): int
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO productos (
    categoria_id,
    impuesto_id,
    sku,
    codigo_barras,
    nombre,
    texto_busqueda,
    unidad_medida,
    permite_cantidad_decimal,
    costo_usd,
    precio_detal_usd,
    precio_mayor_usd,
    cantidad_minima_mayor,
    es_precio_fijo_ves,
    precio_fijo_ves,
    controla_inventario,
    activo
) VALUES (
    :categoria_id,
    :impuesto_id,
    :sku,
    :codigo_barras,
    :nombre,
    :texto_busqueda,
    :unidad_medida,
    :permite_cantidad_decimal,
    :costo_usd,
    :precio_detal_usd,
    :precio_mayor_usd,
    :cantidad_minima_mayor,
    :es_precio_fijo_ves,
    :precio_fijo_ves,
    :controla_inventario,
    :activo
)
SQL);
            $stmt->execute([
                ':categoria_id' => $data['categoria_id'],
                ':impuesto_id' => $data['impuesto_id'],
                ':sku' => $data['sku'],
                ':codigo_barras' => $data['codigo_barras'],
                ':nombre' => $data['nombre'],
                ':texto_busqueda' => $data['texto_busqueda'],
                ':unidad_medida' => $data['unidad_medida'],
                ':permite_cantidad_decimal' => $data['permite_cantidad_decimal'] ? 1 : 0,
                ':costo_usd' => $data['costo_usd'],
                ':precio_detal_usd' => $data['precio_detal_usd'],
                ':precio_mayor_usd' => $data['precio_mayor_usd'],
                ':cantidad_minima_mayor' => $data['cantidad_minima_mayor'],
                ':es_precio_fijo_ves' => $data['es_precio_fijo_ves'] ? 1 : 0,
                ':precio_fijo_ves' => $data['precio_fijo_ves'],
                ':controla_inventario' => $data['controla_inventario'] ? 1 : 0,
                ':activo' => $data['activo'] ? 1 : 0,
            ]);

            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            self::rethrowDuplicateKey($e);
            throw new RepositoryException('Error creando producto.', previous: $e);
        }
    }

    public function initializeStockLevel(int $productId, int $warehouseId, string $minAlert = '0.000'): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT IGNORE INTO niveles_inventario (producto_id, almacen_id, cantidad, alerta_inventario_minimo)
VALUES (:producto_id, :almacen_id, '0.000', :alerta)
SQL);
            $stmt->execute([
                ':producto_id' => $productId,
                ':almacen_id' => $warehouseId,
                ':alerta' => $minAlert,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error inicializando nivel de inventario.', previous: $e);
        }
    }

    public function upsertStockAlert(int $productId, int $warehouseId, string $minAlert): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO niveles_inventario (producto_id, almacen_id, cantidad, alerta_inventario_minimo)
VALUES (:producto_id, :almacen_id, '0.000', :alerta)
ON DUPLICATE KEY UPDATE alerta_inventario_minimo = VALUES(alerta_inventario_minimo)
SQL);
            $stmt->execute([
                ':producto_id' => $productId,
                ':almacen_id' => $warehouseId,
                ':alerta' => $minAlert,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error actualizando alerta de inventario minimo.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $data
     */
    public function updateProduct(int $id, array $data): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE productos
SET categoria_id = :categoria_id,
    impuesto_id = :impuesto_id,
    sku = :sku,
    codigo_barras = :codigo_barras,
    nombre = :nombre,
    texto_busqueda = :texto_busqueda,
    unidad_medida = :unidad_medida,
    permite_cantidad_decimal = :permite_cantidad_decimal,
    costo_usd = :costo_usd,
    precio_detal_usd = :precio_detal_usd,
    precio_mayor_usd = :precio_mayor_usd,
    cantidad_minima_mayor = :cantidad_minima_mayor,
    es_precio_fijo_ves = :es_precio_fijo_ves,
    precio_fijo_ves = :precio_fijo_ves,
    controla_inventario = :controla_inventario,
    activo = :activo
WHERE id = :id
SQL);
            $stmt->execute([
                ':categoria_id' => $data['categoria_id'],
                ':impuesto_id' => $data['impuesto_id'],
                ':sku' => $data['sku'],
                ':codigo_barras' => $data['codigo_barras'],
                ':nombre' => $data['nombre'],
                ':texto_busqueda' => $data['texto_busqueda'],
                ':unidad_medida' => $data['unidad_medida'],
                ':permite_cantidad_decimal' => $data['permite_cantidad_decimal'] ? 1 : 0,
                ':costo_usd' => $data['costo_usd'],
                ':precio_detal_usd' => $data['precio_detal_usd'],
                ':precio_mayor_usd' => $data['precio_mayor_usd'],
                ':cantidad_minima_mayor' => $data['cantidad_minima_mayor'],
                ':es_precio_fijo_ves' => $data['es_precio_fijo_ves'] ? 1 : 0,
                ':precio_fijo_ves' => $data['precio_fijo_ves'],
                ':controla_inventario' => $data['controla_inventario'] ? 1 : 0,
                ':activo' => $data['activo'] ? 1 : 0,
                ':id' => $id,
            ]);
        } catch (PDOException $e) {
            self::rethrowDuplicateKey($e);
            throw new RepositoryException('Error actualizando producto.', previous: $e);
        }
    }

    private static function rethrowDuplicateKey(PDOException $e): void
    {
        $driverCode = isset($e->errorInfo[1]) ? (int) $e->errorInfo[1] : 0;
        if ($e->getCode() !== '23000' && $driverCode !== 1062) {
            return;
        }
        $msg = strtolower($e->getMessage());
        if (str_contains($msg, 'codigo_barras')) {
            throw new \PosCore\Core\Exceptions\DomainException(
                'Ya existe un producto con ese codigo de barras.',
                409,
                'DUPLICATE_BARCODE',
            );
        }
        if (str_contains($msg, 'sku')) {
            throw new \PosCore\Core\Exceptions\DomainException(
                'Ya existe un producto registrado con ese SKU.',
                409,
                'DUPLICATE_SKU',
            );
        }
    }

    public function updateProductImages(int $id, ?string $thumbPath, ?string $largePath): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE productos
SET ruta_imagen_miniatura = :thumb,
    ruta_imagen_grande = :large
WHERE id = :id
SQL);
            $stmt->execute([
                ':thumb' => $thumbPath,
                ':large' => $largePath,
                ':id' => $id,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error actualizando rutas de imagen del producto.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private static function hydrateCategory(array $row): array
    {
        return [
            'id' => (int) $row['id'],
            'categoria_padre_id' => $row['categoria_padre_id'] !== null ? (int) $row['categoria_padre_id'] : null,
            'nombre' => (string) $row['nombre'],
            'orden' => (int) $row['orden'],
            'ruta_imagen_miniatura' => $row['ruta_imagen_miniatura'],
            'activo' => (bool) $row['activo'],
            'total_productos' => isset($row['total_productos']) ? (int) $row['total_productos'] : 0,
            'creado_en' => (string) $row['creado_en'],
            'actualizado_en' => (string) $row['actualizado_en'],
        ];
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private static function hydrateProduct(array $row): array
    {
        return [
            'id' => (int) $row['id'],
            'categoria_id' => $row['categoria_id'] !== null ? (int) $row['categoria_id'] : null,
            'categoria_nombre' => $row['categoria_nombre'],
            'impuesto_id' => (int) $row['impuesto_id'],
            'impuesto_codigo' => (string) $row['impuesto_codigo'],
            'impuesto_nombre' => (string) $row['impuesto_nombre'],
            'impuesto_tasa' => (string) $row['impuesto_tasa'],
            'sku' => (string) $row['sku'],
            'codigo_barras' => $row['codigo_barras'],
            'nombre' => (string) $row['nombre'],
            'unidad_medida' => (string) $row['unidad_medida'],
            'permite_cantidad_decimal' => (bool) $row['permite_cantidad_decimal'],
            'costo_usd' => (string) $row['costo_usd'],
            'precio_detal_usd' => (string) $row['precio_detal_usd'],
            'precio_mayor_usd' => $row['precio_mayor_usd'] !== null ? (string) $row['precio_mayor_usd'] : null,
            'cantidad_minima_mayor' => $row['cantidad_minima_mayor'] !== null ? (string) $row['cantidad_minima_mayor'] : null,
            'es_precio_fijo_ves' => (bool) $row['es_precio_fijo_ves'],
            'precio_fijo_ves' => $row['precio_fijo_ves'] !== null ? (string) $row['precio_fijo_ves'] : null,
            'ruta_imagen_miniatura' => $row['ruta_imagen_miniatura'],
            'ruta_imagen_grande' => $row['ruta_imagen_grande'],
            'controla_inventario' => (bool) $row['controla_inventario'],
            'stock_actual' => (string) $row['stock_actual'],
            'alerta_inventario_minimo' => (string) $row['alerta_inventario_minimo'],
            'activo' => (bool) $row['activo'],
            'creado_en' => (string) $row['creado_en'],
            'actualizado_en' => (string) $row['actualizado_en'],
        ];
    }
}
