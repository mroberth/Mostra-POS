<?php

declare(strict_types=1);

namespace PosCore\Modules\Quotes;

use PDO;
use PDOException;
use PosCore\Core\Exceptions\RepositoryException;

final class QuoteRepository
{
    public function __construct(private readonly PDO $pdo) {}

    /**
     * @param array<string, mixed> $data
     */
    public function insertQuote(array $data): int
    {
        try {
            $tempNumber = 'TMP-' . bin2hex(random_bytes(8));
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO presupuestos (
    numero_presupuesto,
    usuario_id,
    cliente_id,
    tasa_bcv,
    modo_tarifa,
    subtotal_usd,
    descuento_usd,
    impuesto_iva_usd,
    total_usd,
    subtotal_ves,
    descuento_ves,
    impuesto_iva_ves,
    total_ves,
    valido_hasta,
    notas,
    estado
) VALUES (
    :numero_presupuesto,
    :usuario_id,
    :cliente_id,
    :tasa_bcv,
    :modo_tarifa,
    :subtotal_usd,
    :descuento_usd,
    :impuesto_iva_usd,
    :total_usd,
    :subtotal_ves,
    :descuento_ves,
    :impuesto_iva_ves,
    :total_ves,
    :valido_hasta,
    :notas,
    'vigente'
)
SQL);
            $stmt->execute([
                ':numero_presupuesto' => $tempNumber,
                ':usuario_id' => $data['usuario_id'],
                ':cliente_id' => $data['cliente_id'],
                ':tasa_bcv' => $data['tasa_bcv'],
                ':modo_tarifa' => $data['modo_tarifa'],
                ':subtotal_usd' => $data['subtotal_usd'],
                ':descuento_usd' => $data['descuento_usd'],
                ':impuesto_iva_usd' => $data['impuesto_iva_usd'],
                ':total_usd' => $data['total_usd'],
                ':subtotal_ves' => $data['subtotal_ves'],
                ':descuento_ves' => $data['descuento_ves'],
                ':impuesto_iva_ves' => $data['impuesto_iva_ves'],
                ':total_ves' => $data['total_ves'],
                ':valido_hasta' => $data['valido_hasta'],
                ':notas' => $data['notas'],
            ]);

            $id = (int) $this->pdo->lastInsertId();
            $number = sprintf('P-%08d', $id);
            $upd = $this->pdo->prepare('UPDATE presupuestos SET numero_presupuesto = :num WHERE id = :id');
            $upd->execute([':num' => $number, ':id' => $id]);

            return $id;
        } catch (PDOException $e) {
            throw new RepositoryException('Error guardando el presupuesto.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $line
     */
    public function insertQuoteLine(int $quoteId, array $line): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO detalle_presupuestos (
    presupuesto_id,
    producto_id,
    sku_producto_historico,
    nombre_producto_historico,
    cantidad,
    tarifa_precio,
    precio_unitario_usd,
    precio_unitario_ves,
    descuento_usd,
    descuento_ves,
    tasa_impuesto_historico,
    impuesto_iva_usd,
    impuesto_iva_ves,
    total_linea_usd,
    total_linea_ves
) VALUES (
    :presupuesto_id,
    :producto_id,
    :sku_producto_historico,
    :nombre_producto_historico,
    :cantidad,
    :tarifa_precio,
    :precio_unitario_usd,
    :precio_unitario_ves,
    :descuento_usd,
    :descuento_ves,
    :tasa_impuesto_historico,
    :impuesto_iva_usd,
    :impuesto_iva_ves,
    :total_linea_usd,
    :total_linea_ves
)
SQL);
            $stmt->execute([
                ':presupuesto_id' => $quoteId,
                ':producto_id' => $line['producto_id'],
                ':sku_producto_historico' => $line['sku_producto_historico'],
                ':nombre_producto_historico' => $line['nombre_producto_historico'],
                ':cantidad' => $line['cantidad'],
                ':tarifa_precio' => $line['tarifa_precio'],
                ':precio_unitario_usd' => $line['precio_unitario_usd'],
                ':precio_unitario_ves' => $line['precio_unitario_ves'],
                ':descuento_usd' => $line['descuento_usd'],
                ':descuento_ves' => $line['descuento_ves'],
                ':tasa_impuesto_historico' => $line['tasa_impuesto_historico'],
                ':impuesto_iva_usd' => $line['impuesto_iva_usd'],
                ':impuesto_iva_ves' => $line['impuesto_iva_ves'],
                ':total_linea_usd' => $line['total_linea_usd'],
                ':total_linea_ves' => $line['total_linea_ves'],
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error guardando linea del presupuesto.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listQuotes(?string $search = null, ?string $status = null, int $limit = 50): array
    {
        $conditions = [];
        $params = [];

        if ($search !== null && trim($search) !== '') {
            $term = '%' . trim($search) . '%';
            $conditions[] = '(pr.numero_presupuesto LIKE :q1 OR c.nombre LIKE :q2 OR c.numero_documento LIKE :q3)';
            $params[':q1'] = $term;
            $params[':q2'] = $term;
            $params[':q3'] = $term;
        }

        if ($status !== null && in_array($status, ['vigente', 'convertido', 'vencido', 'anulado'], true)) {
            if ($status === 'vencido') {
                $conditions[] = "pr.estado = 'vigente' AND pr.valido_hasta < CURDATE()";
            } elseif ($status === 'vigente') {
                $conditions[] = "pr.estado = 'vigente' AND pr.valido_hasta >= CURDATE()";
            } else {
                $conditions[] = 'pr.estado = :estado';
                $params[':estado'] = $status;
            }
        }

        $where = $conditions !== [] ? 'WHERE ' . implode(' AND ', $conditions) : '';
        $safeLimit = max(1, min(100, $limit));

        try {
            $stmt = $this->pdo->prepare(<<<SQL
SELECT
    pr.*,
    u.nombre_completo AS usuario_nombre,
    c.tipo_documento AS cliente_tipo_documento,
    c.numero_documento AS cliente_numero_documento,
    c.nombre AS cliente_nombre,
    v.numero_venta AS venta_numero
FROM presupuestos pr
INNER JOIN usuarios u ON u.id = pr.usuario_id
LEFT JOIN clientes c ON c.id = pr.cliente_id
LEFT JOIN ventas v ON v.id = pr.venta_id
{$where}
ORDER BY pr.id DESC
LIMIT {$safeLimit}
SQL);
            $stmt->execute($params);
            return $stmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            throw new RepositoryException('Error listando presupuestos.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findById(int $id, bool $forUpdate = false): ?array
    {
        $lock = $forUpdate ? ' FOR UPDATE' : '';
        try {
            $stmt = $this->pdo->prepare(<<<SQL
SELECT
    pr.*,
    u.nombre_completo AS usuario_nombre,
    c.tipo_documento AS cliente_tipo_documento,
    c.numero_documento AS cliente_numero_documento,
    c.nombre AS cliente_nombre,
    c.telefono AS cliente_telefono,
    c.direccion AS cliente_direccion,
    v.numero_venta AS venta_numero
FROM presupuestos pr
INNER JOIN usuarios u ON u.id = pr.usuario_id
LEFT JOIN clientes c ON c.id = pr.cliente_id
LEFT JOIN ventas v ON v.id = pr.venta_id
WHERE pr.id = :id
LIMIT 1{$lock}
SQL);
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            return $row !== false ? $row : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando presupuesto.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function findLines(int $quoteId): array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT *
FROM detalle_presupuestos
WHERE presupuesto_id = :presupuesto_id
ORDER BY id ASC
SQL);
            $stmt->execute([':presupuesto_id' => $quoteId]);
            return $stmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando detalle del presupuesto.', previous: $e);
        }
    }

    public function markVoided(int $id): void
    {
        try {
            $stmt = $this->pdo->prepare("UPDATE presupuestos SET estado = 'anulado' WHERE id = :id");
            $stmt->execute([':id' => $id]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error anulando presupuesto.', previous: $e);
        }
    }

    public function markConverted(int $quoteId, int $saleId): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE presupuestos
SET estado = 'convertido',
    venta_id = :venta_id,
    convertido_en = NOW()
WHERE id = :id
SQL);
            $stmt->execute([
                ':venta_id' => $saleId,
                ':id' => $quoteId,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error marcando presupuesto como convertido.', previous: $e);
        }
    }
}
