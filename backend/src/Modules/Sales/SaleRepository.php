<?php

declare(strict_types=1);

namespace PosCore\Modules\Sales;

use PDO;
use PDOException;
use PosCore\Core\Exceptions\RepositoryException;

final class SaleRepository
{
    public function __construct(private readonly PDO $pdo) {}

    /**
     * @param list<int> $productIds
     * @return array<int, array<string, mixed>>
     */
    public function findProductsForSale(array $productIds): array
    {
        if ($productIds === []) {
            return [];
        }

        $unique = array_values(array_unique($productIds));
        $placeholders = implode(', ', array_fill(0, count($unique), '?'));

        try {
            $stmt = $this->pdo->prepare(<<<SQL
SELECT
    p.id,
    p.sku,
    p.codigo_barras,
    p.nombre,
    p.unidad_medida,
    p.permite_cantidad_decimal,
    p.costo_usd,
    p.precio_detal_usd,
    p.precio_mayor_usd,
    p.cantidad_minima_mayor,
    p.es_precio_fijo_ves,
    p.precio_fijo_ves,
    p.controla_inventario,
    p.activo,
    i.tasa AS impuesto_tasa,
    i.codigo AS impuesto_codigo
FROM productos p
INNER JOIN impuestos i ON i.id = p.impuesto_id
WHERE p.id IN ({$placeholders})
SQL);
            $stmt->execute($unique);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            $map = [];
            foreach ($rows as $row) {
                $map[(int) $row['id']] = $row;
            }
            return $map;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando productos para la venta.', previous: $e);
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
            $value = $stmt->fetchColumn();

            if ($value === false) {
                $init = $this->pdo->prepare(<<<'SQL'
INSERT INTO niveles_inventario (producto_id, almacen_id, cantidad, alerta_inventario_minimo)
VALUES (:producto_id, :almacen_id, 0.000, 0.000)
ON DUPLICATE KEY UPDATE cantidad = cantidad
SQL);
                $init->execute([
                    ':producto_id' => $productId,
                    ':almacen_id' => $warehouseId,
                ]);
                return '0.000';
            }

            return (string) $value;
        } catch (PDOException $e) {
            throw new RepositoryException('Error bloqueando stock del producto.', previous: $e);
        }
    }

    public function updateStockLevel(int $productId, int $warehouseId, string $newQuantity): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE niveles_inventario
SET cantidad = :cantidad
WHERE producto_id = :producto_id
  AND almacen_id = :almacen_id
SQL);
            $stmt->execute([
                ':cantidad' => $newQuantity,
                ':producto_id' => $productId,
                ':almacen_id' => $warehouseId,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error actualizando nivel de inventario.', previous: $e);
        }
    }

    public function insertInventoryMovement(
        int $productId,
        int $warehouseId,
        string $movementType,
        string $quantityDelta,
        string $balanceAfter,
        string $unitCostUsd,
        string $refType,
        int $refId,
        ?string $note,
        int $userId,
    ): void {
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
        } catch (PDOException $e) {
            throw new RepositoryException('Error insertando movimiento en kardex.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $data
     */
    public function insertSale(array $data): int
    {
        try {
            $tempNumber = 'TMP-' . bin2hex(random_bytes(8));
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO ventas (
    numero_venta,
    sesion_caja_id,
    almacen_id,
    usuario_id,
    cliente_id,
    tasa_bcv,
    modo_tarifa,
    subtotal_usd,
    descuento_usd,
    impuesto_iva_usd,
    base_igtf_usd,
    igtf_usd,
    total_usd,
    subtotal_ves,
    descuento_ves,
    impuesto_iva_ves,
    igtf_ves,
    total_ves,
    estado
) VALUES (
    :numero_venta,
    :sesion_caja_id,
    :almacen_id,
    :usuario_id,
    :cliente_id,
    :tasa_bcv,
    :modo_tarifa,
    :subtotal_usd,
    :descuento_usd,
    :impuesto_iva_usd,
    :base_igtf_usd,
    :igtf_usd,
    :total_usd,
    :subtotal_ves,
    :descuento_ves,
    :impuesto_iva_ves,
    :igtf_ves,
    :total_ves,
    'completada'
)
SQL);
            $stmt->execute([
                ':numero_venta' => $tempNumber,
                ':sesion_caja_id' => $data['sesion_caja_id'],
                ':almacen_id' => $data['almacen_id'],
                ':usuario_id' => $data['usuario_id'],
                ':cliente_id' => $data['cliente_id'],
                ':tasa_bcv' => $data['tasa_bcv'],
                ':modo_tarifa' => $data['modo_tarifa'],
                ':subtotal_usd' => $data['subtotal_usd'],
                ':descuento_usd' => $data['descuento_usd'],
                ':impuesto_iva_usd' => $data['impuesto_iva_usd'],
                ':base_igtf_usd' => $data['base_igtf_usd'],
                ':igtf_usd' => $data['igtf_usd'],
                ':total_usd' => $data['total_usd'],
                ':subtotal_ves' => $data['subtotal_ves'],
                ':descuento_ves' => $data['descuento_ves'],
                ':impuesto_iva_ves' => $data['impuesto_iva_ves'],
                ':igtf_ves' => $data['igtf_ves'],
                ':total_ves' => $data['total_ves'],
            ]);

            $saleId = (int) $this->pdo->lastInsertId();
            $saleNumber = sprintf('V-%08d', $saleId);

            $update = $this->pdo->prepare('UPDATE ventas SET numero_venta = :numero_venta WHERE id = :id');
            $update->execute([
                ':numero_venta' => $saleNumber,
                ':id' => $saleId,
            ]);

            return $saleId;
        } catch (PDOException $e) {
            throw new RepositoryException('Error guardando la venta.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $line
     */
    public function insertSaleLine(int $saleId, array $line, bool $soldWithNegativeStock): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO detalle_ventas (
    venta_id,
    producto_id,
    sku_producto_historico,
    nombre_producto_historico,
    cantidad,
    tarifa_precio,
    costo_usd_historico,
    precio_unitario_usd,
    precio_unitario_ves,
    descuento_usd,
    descuento_ves,
    tasa_impuesto_historico,
    impuesto_iva_usd,
    impuesto_iva_ves,
    total_linea_usd,
    total_linea_ves,
    vendido_con_inventario_negativo
) VALUES (
    :venta_id,
    :producto_id,
    :sku_producto_historico,
    :nombre_producto_historico,
    :cantidad,
    :tarifa_precio,
    :costo_usd_historico,
    :precio_unitario_usd,
    :precio_unitario_ves,
    :descuento_usd,
    :descuento_ves,
    :tasa_impuesto_historico,
    :impuesto_iva_usd,
    :impuesto_iva_ves,
    :total_linea_usd,
    :total_linea_ves,
    :vendido_con_inventario_negativo
)
SQL);
            $stmt->execute([
                ':venta_id' => $saleId,
                ':producto_id' => $line['producto_id'],
                ':sku_producto_historico' => $line['sku_producto_historico'],
                ':nombre_producto_historico' => $line['nombre_producto_historico'],
                ':cantidad' => $line['cantidad'],
                ':tarifa_precio' => $line['tarifa_precio'],
                ':costo_usd_historico' => $line['costo_usd_historico'],
                ':precio_unitario_usd' => $line['precio_unitario_usd'],
                ':precio_unitario_ves' => $line['precio_unitario_ves'],
                ':descuento_usd' => $line['descuento_usd'],
                ':descuento_ves' => $line['descuento_ves'],
                ':tasa_impuesto_historico' => $line['tasa_impuesto_historico'],
                ':impuesto_iva_usd' => $line['impuesto_iva_usd'],
                ':impuesto_iva_ves' => $line['impuesto_iva_ves'],
                ':total_linea_usd' => $line['total_linea_usd'],
                ':total_linea_ves' => $line['total_linea_ves'],
                ':vendido_con_inventario_negativo' => $soldWithNegativeStock ? 1 : 0,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error guardando linea de venta.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $payment
     */
    public function insertPayment(int $saleId, int $sessionId, array $payment): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO pagos (
    venta_id,
    sesion_caja_id,
    tipo_operacion,
    metodo_pago,
    moneda,
    monto,
    tasa_bcv,
    monto_equivalente_ves,
    aplica_igtf,
    referencia,
    banco_codigo,
    dato_pagador
) VALUES (
    :venta_id,
    :sesion_caja_id,
    :tipo_operacion,
    :metodo_pago,
    :moneda,
    :monto,
    :tasa_bcv,
    :monto_equivalente_ves,
    :aplica_igtf,
    :referencia,
    :banco_codigo,
    :dato_pagador
)
SQL);
            $stmt->execute([
                ':venta_id' => $saleId,
                ':sesion_caja_id' => $sessionId,
                ':tipo_operacion' => $payment['tipo_operacion'],
                ':metodo_pago' => $payment['metodo_pago'],
                ':moneda' => $payment['moneda'],
                ':monto' => $payment['monto'],
                ':tasa_bcv' => $payment['tasa_bcv'],
                ':monto_equivalente_ves' => $payment['monto_equivalente_ves'],
                ':aplica_igtf' => $payment['aplica_igtf'],
                ':referencia' => $payment['referencia'],
                ':banco_codigo' => $payment['banco_codigo'] ?? null,
                ':dato_pagador' => $payment['dato_pagador'] ?? null,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error registrando pago o vuelto de la venta.', previous: $e);
        }
    }

    /**
     * Detecta si ya existe un pago completado con la misma referencia, metodo y monto en la misma fecha.
     * Previene reutilizacion accidental o fraudulenta de capturas de Pago Movil / Zelle / transferencias.
     */
    public function existsDuplicatePaymentReference(
        string $method,
        string $reference,
        string $amount,
        string $dayStart,
        string $nextDayStart,
    ): bool {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT 1
FROM pagos p
INNER JOIN ventas v ON v.id = p.venta_id
WHERE v.estado = 'completada'
  AND p.tipo_operacion = 'pago'
  AND p.metodo_pago = :metodo_pago
  AND LOWER(TRIM(p.referencia)) = LOWER(:referencia)
  AND p.monto = :monto
  AND p.creado_en >= :dia_inicio
  AND p.creado_en < :dia_siguiente
LIMIT 1
SQL);
            $stmt->execute([
                ':metodo_pago' => $method,
                ':referencia' => trim($reference),
                ':monto' => $amount,
                ':dia_inicio' => $dayStart,
                ':dia_siguiente' => $nextDayStart,
            ]);

            return $stmt->fetchColumn() !== false;
        } catch (PDOException $e) {
            throw new RepositoryException('Error validando referencia duplicada de pago.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findSaleHeaderById(int $saleId, bool $forUpdate = false): ?array
    {
        $lock = $forUpdate ? ' FOR UPDATE' : '';

        try {
            $stmt = $this->pdo->prepare(<<<SQL
SELECT
    v.*,
    sc.terminal_id,
    t.codigo AS terminal_codigo,
    t.nombre AS terminal_nombre,
    u.nombre_completo AS cajero_nombre,
    ua.nombre_completo AS anulado_por_nombre,
    c.tipo_documento AS cliente_tipo_documento,
    c.numero_documento AS cliente_numero_documento,
    c.nombre AS cliente_nombre,
    c.telefono AS cliente_telefono,
    c.direccion AS cliente_direccion
FROM ventas v
INNER JOIN sesiones_caja sc ON sc.id = v.sesion_caja_id
INNER JOIN terminales t ON t.id = sc.terminal_id
INNER JOIN usuarios u ON u.id = v.usuario_id
LEFT JOIN usuarios ua ON ua.id = v.anulado_por
LEFT JOIN clientes c ON c.id = v.cliente_id
WHERE v.id = :id
LIMIT 1{$lock}
SQL);
            $stmt->execute([':id' => $saleId]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            return $row !== false ? $row : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando cabecera de venta.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function findSaleLines(int $saleId): array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    dv.*,
    p.controla_inventario,
    p.categoria_id,
    p.precio_detal_usd AS precio_detal_actual_usd
FROM detalle_ventas dv
INNER JOIN productos p ON p.id = dv.producto_id
WHERE dv.venta_id = :venta_id
ORDER BY dv.id ASC
SQL);
            $stmt->execute([':venta_id' => $saleId]);
            return $stmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando detalle de venta.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function findSalePayments(int $saleId): array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    id, venta_id, sesion_caja_id, tipo_operacion, metodo_pago,
    moneda, monto, tasa_bcv, monto_equivalente_ves, aplica_igtf,
    referencia, banco_codigo, dato_pagador, creado_en
FROM pagos
WHERE venta_id = :venta_id
ORDER BY id ASC
SQL);
            $stmt->execute([':venta_id' => $saleId]);
            return $stmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando pagos de la venta.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listSales(?int $sessionId = null, ?string $status = null, int $limit = 40): array
    {
        $conditions = [];
        $params = [];

        if ($sessionId !== null) {
            $conditions[] = 'v.sesion_caja_id = :sesion_caja_id';
            $params[':sesion_caja_id'] = $sessionId;
        }
        if ($status !== null && in_array($status, ['completada', 'anulada', 'reembolsada'], true)) {
            $conditions[] = 'v.estado = :estado';
            $params[':estado'] = $status;
        }

        $where = $conditions !== [] ? 'WHERE ' . implode(' AND ', $conditions) : '';
        $safeLimit = max(1, min(100, $limit));

        try {
            $stmt = $this->pdo->prepare(<<<SQL
SELECT
    v.id,
    v.numero_venta,
    v.sesion_caja_id,
    t.codigo AS terminal_codigo,
    v.tasa_bcv,
    v.modo_tarifa,
    v.subtotal_usd,
    v.descuento_usd,
    v.impuesto_iva_usd,
    v.base_igtf_usd,
    v.igtf_usd,
    v.total_usd,
    v.subtotal_ves,
    v.descuento_ves,
    v.impuesto_iva_ves,
    v.igtf_ves,
    v.total_ves,
    v.estado,
    v.motivo_anulacion,
    v.anulado_en,
    v.creado_en,
    u.nombre_completo AS cajero_nombre,
    c.nombre AS cliente_nombre,
    c.tipo_documento AS cliente_tipo_documento,
    c.numero_documento AS cliente_numero_documento
FROM ventas v
INNER JOIN sesiones_caja sc ON sc.id = v.sesion_caja_id
INNER JOIN terminales t ON t.id = sc.terminal_id
INNER JOIN usuarios u ON u.id = v.usuario_id
LEFT JOIN clientes c ON c.id = v.cliente_id
{$where}
ORDER BY v.id DESC
LIMIT {$safeLimit}
SQL);
            $stmt->execute($params);
            return $stmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            throw new RepositoryException('Error listando ventas.', previous: $e);
        }
    }

    public function markSaleVoided(int $saleId, int $voidedBy, string $reason): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE ventas
SET estado = 'anulada',
    motivo_anulacion = :motivo,
    anulado_por = :anulado_por,
    anulado_en = NOW()
WHERE id = :id
SQL);
            $stmt->execute([
                ':motivo' => $reason,
                ':anulado_por' => $voidedBy,
                ':id' => $saleId,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error anulando la venta.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listHeldTickets(int $terminalId): array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    te.id,
    te.terminal_id,
    te.usuario_id,
    te.etiqueta,
    te.datos_carrito_json,
    te.creado_en,
    u.nombre_completo AS usuario_nombre
FROM tickets_en_espera te
INNER JOIN usuarios u ON u.id = te.usuario_id
WHERE te.terminal_id = :terminal_id
ORDER BY te.id DESC
SQL);
            $stmt->execute([':terminal_id' => $terminalId]);
            return $stmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            throw new RepositoryException('Error listando tickets en espera.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findHeldTicketById(int $id): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    te.id,
    te.terminal_id,
    te.usuario_id,
    te.etiqueta,
    te.datos_carrito_json,
    te.creado_en,
    u.nombre_completo AS usuario_nombre
FROM tickets_en_espera te
INNER JOIN usuarios u ON u.id = te.usuario_id
WHERE te.id = :id
LIMIT 1
SQL);
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            return $row !== false ? $row : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando ticket en espera.', previous: $e);
        }
    }

    public function insertHeldTicket(int $terminalId, int $userId, ?string $label, string $cartJson): int
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO tickets_en_espera (terminal_id, usuario_id, etiqueta, datos_carrito_json)
VALUES (:terminal_id, :usuario_id, :etiqueta, :datos_carrito_json)
SQL);
            $stmt->execute([
                ':terminal_id' => $terminalId,
                ':usuario_id' => $userId,
                ':etiqueta' => $label,
                ':datos_carrito_json' => $cartJson,
            ]);
            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            throw new RepositoryException('Error guardando ticket en espera.', previous: $e);
        }
    }

    public function deleteHeldTicket(int $id): void
    {
        try {
            $stmt = $this->pdo->prepare('DELETE FROM tickets_en_espera WHERE id = :id');
            $stmt->execute([':id' => $id]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error eliminando ticket en espera.', previous: $e);
        }
    }

    public function findDefaultWarehouseId(): ?int
    {
        try {
            $stmt = $this->pdo->query('SELECT id FROM almacenes ORDER BY por_defecto DESC, id ASC LIMIT 1');
            $val = $stmt->fetchColumn();
            return $val !== false ? (int) $val : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando almacen por defecto.', previous: $e);
        }
    }
}
