<?php

declare(strict_types=1);

namespace PosCore\Modules\Receivables;

use PDO;
use PDOException;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\RepositoryException;

final class ReceivableRepository
{
    public function __construct(private readonly PDO $pdo) {}

    /**
     * @return list<array<string, mixed>>
     */
    public function listReceivables(?int $customerId = null, ?string $status = null, int $limit = 60): array
    {
        $conditions = [];
        $params = [];

        if ($customerId !== null && $customerId > 0) {
            $conditions[] = 'cxc.cliente_id = :cliente_id';
            $params[':cliente_id'] = $customerId;
        }
        if ($status !== null && in_array($status, ['pendiente', 'parcial', 'pagada', 'anulada'], true)) {
            $conditions[] = 'cxc.estado = :estado';
            $params[':estado'] = $status;
        }

        $where = $conditions !== [] ? 'WHERE ' . implode(' AND ', $conditions) : '';
        $safeLimit = max(1, min(200, $limit));

        try {
            $stmt = $this->pdo->prepare(<<<SQL
SELECT
    cxc.*,
    c.nombre AS cliente_nombre,
    c.tipo_documento AS cliente_tipo_documento,
    c.numero_documento AS cliente_numero_documento,
    c.limite_credito_usd AS cliente_limite_credito_usd,
    u.nombre_completo AS usuario_nombre
FROM cuentas_por_cobrar cxc
INNER JOIN clientes c ON c.id = cxc.cliente_id
INNER JOIN usuarios u ON u.id = cxc.usuario_id
{$where}
ORDER BY (cxc.estado IN ('pendiente', 'parcial')) DESC, cxc.fecha_vencimiento ASC, cxc.id DESC
LIMIT {$safeLimit}
SQL);
            $stmt->execute($params);
            return array_map([self::class, 'hydrateReceivable'], $stmt->fetchAll(PDO::FETCH_ASSOC));
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando cuentas por cobrar.', previous: $e);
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
    cxc.*,
    c.nombre AS cliente_nombre,
    c.tipo_documento AS cliente_tipo_documento,
    c.numero_documento AS cliente_numero_documento,
    c.telefono AS cliente_telefono,
    c.limite_credito_usd AS cliente_limite_credito_usd,
    u.nombre_completo AS usuario_nombre
FROM cuentas_por_cobrar cxc
INNER JOIN clientes c ON c.id = cxc.cliente_id
INNER JOIN usuarios u ON u.id = cxc.usuario_id
WHERE cxc.id = :id
LIMIT 1{$lock}
SQL);
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            return $row !== false ? self::hydrateReceivable($row) : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando cuenta por cobrar.', previous: $e);
        }
    }

    public function getCustomerOpenBalanceUsd(int $customerId): string
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT COALESCE(SUM(saldo_pendiente_usd), 0.00)
FROM cuentas_por_cobrar
WHERE cliente_id = :cliente_id
  AND estado IN ('pendiente', 'parcial')
SQL);
            $stmt->execute([':cliente_id' => $customerId]);
            return (string) $stmt->fetchColumn();
        } catch (PDOException $e) {
            throw new RepositoryException('Error calculando saldo abierto del cliente.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findCustomerCreditInfo(int $customerId): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT id, tipo_documento, numero_documento, nombre, telefono, limite_credito_usd, dias_credito, activo
FROM clientes
WHERE id = :id
LIMIT 1
SQL);
            $stmt->execute([':id' => $customerId]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            return $row !== false ? $row : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando limite de credito del cliente.', previous: $e);
        }
    }

    public function nextNumber(string $table, string $column, string $prefix): string
    {
        try {
            $stmt = $this->pdo->query("SELECT COALESCE(MAX(id), 0) + 1 FROM {$table}");
            $seq = (int) $stmt->fetchColumn();
            return sprintf('%s-%08d', $prefix, $seq);
        } catch (PDOException $e) {
            throw new RepositoryException('Error generando correlativo.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $data
     */
    public function insertReceivable(array $data): int
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO cuentas_por_cobrar (
    numero_cuenta, cliente_id, venta_id, usuario_id, tasa_bcv_origen,
    monto_usd, saldo_pendiente_usd, fecha_emision, fecha_vencimiento, estado, concepto
) VALUES (
    :numero_cuenta, :cliente_id, :venta_id, :usuario_id, :tasa_bcv_origen,
    :monto_usd, :saldo_pendiente_usd, :fecha_emision, :fecha_vencimiento, 'pendiente', :concepto
)
SQL);
            $stmt->execute([
                ':numero_cuenta' => $data['numero_cuenta'],
                ':cliente_id' => $data['cliente_id'],
                ':venta_id' => $data['venta_id'],
                ':usuario_id' => $data['usuario_id'],
                ':tasa_bcv_origen' => $data['tasa_bcv_origen'],
                ':monto_usd' => $data['monto_usd'],
                ':saldo_pendiente_usd' => $data['monto_usd'],
                ':fecha_emision' => $data['fecha_emision'],
                ':fecha_vencimiento' => $data['fecha_vencimiento'],
                ':concepto' => $data['concepto'],
            ]);
            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            throw new RepositoryException('Error creando cuenta por cobrar.', previous: $e);
        }
    }

    public function updateReceivableBalance(int $id, string $newBalanceUsd, string $status): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE cuentas_por_cobrar
SET saldo_pendiente_usd = :saldo,
    estado = :estado
WHERE id = :id
SQL);
            $stmt->execute([
                ':saldo' => $newBalanceUsd,
                ':estado' => $status,
                ':id' => $id,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error actualizando saldo de cuenta por cobrar.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $data
     */
    public function insertPayment(array $data): int
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO abonos_cuentas_por_cobrar (
    numero_recibo, cuenta_por_cobrar_id, sesion_caja_id, usuario_id,
    metodo_pago, moneda, monto, tasa_bcv, monto_equivalente_usd,
    monto_equivalente_ves, referencia, banco_codigo, notas
) VALUES (
    :numero_recibo, :cuenta_por_cobrar_id, :sesion_caja_id, :usuario_id,
    :metodo_pago, :moneda, :monto, :tasa_bcv, :monto_equivalente_usd,
    :monto_equivalente_ves, :referencia, :banco_codigo, :notas
)
SQL);
            $stmt->execute([
                ':numero_recibo' => $data['numero_recibo'],
                ':cuenta_por_cobrar_id' => $data['cuenta_por_cobrar_id'],
                ':sesion_caja_id' => $data['sesion_caja_id'],
                ':usuario_id' => $data['usuario_id'],
                ':metodo_pago' => $data['metodo_pago'],
                ':moneda' => $data['moneda'],
                ':monto' => $data['monto'],
                ':tasa_bcv' => $data['tasa_bcv'],
                ':monto_equivalente_usd' => $data['monto_equivalente_usd'],
                ':monto_equivalente_ves' => $data['monto_equivalente_ves'],
                ':referencia' => $data['referencia'],
                ':banco_codigo' => $data['banco_codigo'],
                ':notas' => $data['notas'],
            ]);
            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            throw new RepositoryException('Error registrando abono.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listPaymentsByCustomer(int $customerId): array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    a.*,
    cxc.numero_cuenta,
    u.nombre_completo AS usuario_nombre
FROM abonos_cuentas_por_cobrar a
INNER JOIN cuentas_por_cobrar cxc ON cxc.id = a.cuenta_por_cobrar_id
INNER JOIN usuarios u ON u.id = a.usuario_id
WHERE cxc.cliente_id = :cliente_id
ORDER BY a.id DESC
LIMIT 100
SQL);
            $stmt->execute([':cliente_id' => $customerId]);
            return $stmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando abonos del cliente.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listRetentions(?string $type = null, int $limit = 80): array
    {
        $where = '';
        $params = [];
        if ($type !== null && in_array($type, ['iva', 'islr'], true)) {
            $where = 'WHERE r.tipo = :tipo';
            $params[':tipo'] = $type;
        }
        $safeLimit = max(1, min(200, $limit));

        try {
            $stmt = $this->pdo->prepare(<<<SQL
SELECT
    r.*,
    c.nombre AS cliente_nombre,
    c.tipo_documento AS cliente_tipo_documento,
    c.numero_documento AS cliente_numero_documento,
    u.nombre_completo AS usuario_nombre,
    v.numero_venta
FROM retenciones_recibidas r
INNER JOIN clientes c ON c.id = r.cliente_id
INNER JOIN usuarios u ON u.id = r.usuario_id
LEFT JOIN ventas v ON v.id = r.venta_id
{$where}
ORDER BY r.fecha_comprobante DESC, r.id DESC
LIMIT {$safeLimit}
SQL);
            $stmt->execute($params);
            return $stmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando retenciones.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $data
     */
    public function insertRetention(array $data): int
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO retenciones_recibidas (
    numero_comprobante, tipo, porcentaje, venta_id, cliente_id, usuario_id,
    tasa_bcv, base_imponible_usd, monto_retenido_usd, monto_retenido_ves,
    fecha_comprobante, numero_factura_afectada, notas
) VALUES (
    :numero_comprobante, :tipo, :porcentaje, :venta_id, :cliente_id, :usuario_id,
    :tasa_bcv, :base_imponible_usd, :monto_retenido_usd, :monto_retenido_ves,
    :fecha_comprobante, :numero_factura_afectada, :notas
)
SQL);
            $stmt->execute([
                ':numero_comprobante' => $data['numero_comprobante'],
                ':tipo' => $data['tipo'],
                ':porcentaje' => $data['porcentaje'],
                ':venta_id' => $data['venta_id'],
                ':cliente_id' => $data['cliente_id'],
                ':usuario_id' => $data['usuario_id'],
                ':tasa_bcv' => $data['tasa_bcv'],
                ':base_imponible_usd' => $data['base_imponible_usd'],
                ':monto_retenido_usd' => $data['monto_retenido_usd'],
                ':monto_retenido_ves' => $data['monto_retenido_ves'],
                ':fecha_comprobante' => $data['fecha_comprobante'],
                ':numero_factura_afectada' => $data['numero_factura_afectada'],
                ':notas' => $data['notas'],
            ]);
            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            if (($e->errorInfo[1] ?? null) === 1062) {
                throw new DomainException(
                    'Ya existe un comprobante de retencion con ese numero para este cliente y tipo.',
                    409,
                    'DUPLICATE_RETENTION',
                );
            }
            throw new RepositoryException('Error registrando retencion.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private static function hydrateReceivable(array $row): array
    {
        $row['id'] = (int) $row['id'];
        $row['cliente_id'] = (int) $row['cliente_id'];
        $row['venta_id'] = $row['venta_id'] !== null ? (int) $row['venta_id'] : null;
        $row['usuario_id'] = (int) $row['usuario_id'];
        $row['cliente_documento'] = (string) $row['cliente_tipo_documento'] . '-' . (string) $row['cliente_numero_documento'];
        return $row;
    }
}
