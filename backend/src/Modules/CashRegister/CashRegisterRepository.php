<?php

declare(strict_types=1);

namespace PosCore\Modules\CashRegister;

use PDO;
use PDOException;
use PosCore\Core\Exceptions\RepositoryException;

final class CashRegisterRepository
{
    public function __construct(private readonly PDO $pdo) {}

    /**
     * @return array<string, mixed>|null
     */
    public function findTerminalById(int $id): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT id, codigo, nombre, almacen_por_defecto_id, modo_impresora, url_agente_impresora, activo
FROM terminales
WHERE id = :id
LIMIT 1
SQL);
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            if ($row === false) {
                return null;
            }

            return [
                'id' => (int) $row['id'],
                'codigo' => (string) $row['codigo'],
                'nombre' => (string) $row['nombre'],
                'almacen_por_defecto_id' => $row['almacen_por_defecto_id'] !== null ? (int) $row['almacen_por_defecto_id'] : null,
                'modo_impresora' => (string) $row['modo_impresora'],
                'url_agente_impresora' => $row['url_agente_impresora'],
                'activo' => (bool) $row['activo'],
            ];
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando la terminal.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findTerminalByCode(string $code): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT id, codigo, nombre, almacen_por_defecto_id, modo_impresora, url_agente_impresora, activo
FROM terminales
WHERE codigo = :codigo
LIMIT 1
SQL);
            $stmt->execute([':codigo' => $code]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            if ($row === false) {
                return null;
            }

            return [
                'id' => (int) $row['id'],
                'codigo' => (string) $row['codigo'],
                'nombre' => (string) $row['nombre'],
                'almacen_por_defecto_id' => $row['almacen_por_defecto_id'] !== null ? (int) $row['almacen_por_defecto_id'] : null,
                'modo_impresora' => (string) $row['modo_impresora'],
                'url_agente_impresora' => $row['url_agente_impresora'],
                'activo' => (bool) $row['activo'],
            ];
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando terminal por codigo.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findOpenSessionByTerminal(int $terminalId, bool $forUpdate = false): ?array
    {
        $lock = $forUpdate ? ' FOR UPDATE' : '';

        try {
            $stmt = $this->pdo->prepare(<<<SQL
SELECT
    sc.*,
    t.codigo AS terminal_codigo,
    t.nombre AS terminal_nombre,
    t.almacen_por_defecto_id,
    ua.nombre_completo AS abierto_por_nombre,
    uc.nombre_completo AS cerrado_por_nombre
FROM sesiones_caja sc
INNER JOIN terminales t ON t.id = sc.terminal_id
INNER JOIN usuarios ua ON ua.id = sc.abierto_por
LEFT JOIN usuarios uc ON uc.id = sc.cerrado_por
WHERE sc.terminal_id = :terminal_id
  AND sc.estado = 'abierta'
ORDER BY sc.id DESC
LIMIT 1{$lock}
SQL);
            $stmt->execute([':terminal_id' => $terminalId]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            return $row !== false ? self::hydrateSession($row) : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando sesion de caja abierta.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findSessionById(int $id, bool $forUpdate = false): ?array
    {
        $lock = $forUpdate ? ' FOR UPDATE' : '';

        try {
            $stmt = $this->pdo->prepare(<<<SQL
SELECT
    sc.*,
    t.codigo AS terminal_codigo,
    t.nombre AS terminal_nombre,
    t.almacen_por_defecto_id,
    ua.nombre_completo AS abierto_por_nombre,
    uc.nombre_completo AS cerrado_por_nombre
FROM sesiones_caja sc
INNER JOIN terminales t ON t.id = sc.terminal_id
INNER JOIN usuarios ua ON ua.id = sc.abierto_por
LEFT JOIN usuarios uc ON uc.id = sc.cerrado_por
WHERE sc.id = :id
LIMIT 1{$lock}
SQL);
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            return $row !== false ? self::hydrateSession($row) : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando sesion de caja.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listSessions(?int $terminalId = null, int $limit = 30): array
    {
        $safeLimit = max(1, min(100, $limit));
        $where = $terminalId !== null ? 'WHERE sc.terminal_id = :terminal_id' : '';
        $params = $terminalId !== null ? [':terminal_id' => $terminalId] : [];

        try {
            $stmt = $this->pdo->prepare(<<<SQL
SELECT
    sc.*,
    t.codigo AS terminal_codigo,
    t.nombre AS terminal_nombre,
    t.almacen_por_defecto_id,
    ua.nombre_completo AS abierto_por_nombre,
    uc.nombre_completo AS cerrado_por_nombre
FROM sesiones_caja sc
INNER JOIN terminales t ON t.id = sc.terminal_id
INNER JOIN usuarios ua ON ua.id = sc.abierto_por
LEFT JOIN usuarios uc ON uc.id = sc.cerrado_por
{$where}
ORDER BY sc.id DESC
LIMIT {$safeLimit}
SQL);
            $stmt->execute($params);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            return array_map([self::class, 'hydrateSession'], $rows);
        } catch (PDOException $e) {
            throw new RepositoryException('Error listando sesiones de caja.', previous: $e);
        }
    }

    public function createSession(
        int $terminalId,
        int $openedBy,
        string $initialVes,
        string $initialUsd,
    ): int {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO sesiones_caja (
    terminal_id, abierto_por, estado, efectivo_inicial_ves, efectivo_inicial_usd
) VALUES (
    :terminal_id, :abierto_por, 'abierta', :efectivo_inicial_ves, :efectivo_inicial_usd
)
SQL);
            $stmt->execute([
                ':terminal_id' => $terminalId,
                ':abierto_por' => $openedBy,
                ':efectivo_inicial_ves' => $initialVes,
                ':efectivo_inicial_usd' => $initialUsd,
            ]);

            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            throw new RepositoryException('Error abriendo sesion de caja.', previous: $e);
        }
    }

    public function closeSession(
        int $sessionId,
        int $closedBy,
        string $closingRateBcv,
        string $expectedVes,
        string $countedVes,
        string $expectedUsd,
        string $countedUsd,
        ?string $notes,
    ): void {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE sesiones_caja
SET estado = 'cerrada',
    cerrado_por = :cerrado_por,
    tasa_bcv_cierre = :tasa_bcv_cierre,
    efectivo_esperado_ves = :efectivo_esperado_ves,
    efectivo_contado_ves = :efectivo_contado_ves,
    efectivo_esperado_usd = :efectivo_esperado_usd,
    efectivo_contado_usd = :efectivo_contado_usd,
    notas_cierre = :notas_cierre,
    cerrado_en = NOW()
WHERE id = :id
SQL);
            $stmt->execute([
                ':cerrado_por' => $closedBy,
                ':tasa_bcv_cierre' => $closingRateBcv,
                ':efectivo_esperado_ves' => $expectedVes,
                ':efectivo_contado_ves' => $countedVes,
                ':efectivo_esperado_usd' => $expectedUsd,
                ':efectivo_contado_usd' => $countedUsd,
                ':notas_cierre' => $notes,
                ':id' => $sessionId,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error cerrando sesion de caja.', previous: $e);
        }
    }

    public function insertCashMovement(
        int $sessionId,
        string $movementType,
        string $currency,
        string $amount,
        string $reason,
        int $userId,
    ): int {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO movimientos_caja (
    sesion_caja_id, tipo_movimiento, moneda, monto, motivo, usuario_id
) VALUES (
    :sesion_caja_id, :tipo_movimiento, :moneda, :monto, :motivo, :usuario_id
)
SQL);
            $stmt->execute([
                ':sesion_caja_id' => $sessionId,
                ':tipo_movimiento' => $movementType,
                ':moneda' => $currency,
                ':monto' => $amount,
                ':motivo' => $reason,
                ':usuario_id' => $userId,
            ]);

            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            throw new RepositoryException('Error registrando movimiento de caja.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listCashMovements(int $sessionId): array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    mc.id,
    mc.sesion_caja_id,
    mc.tipo_movimiento,
    mc.moneda,
    mc.monto,
    mc.motivo,
    mc.usuario_id,
    mc.creado_en,
    u.nombre_completo AS usuario_nombre
FROM movimientos_caja mc
INNER JOIN usuarios u ON u.id = mc.usuario_id
WHERE mc.sesion_caja_id = :sesion_id
ORDER BY mc.id DESC
SQL);
            $stmt->execute([':sesion_id' => $sessionId]);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            return array_map(static fn(array $row): array => [
                'id' => (int) $row['id'],
                'sesion_caja_id' => (int) $row['sesion_caja_id'],
                'tipo_movimiento' => (string) $row['tipo_movimiento'],
                'moneda' => (string) $row['moneda'],
                'monto' => (string) $row['monto'],
                'motivo' => (string) $row['motivo'],
                'usuario_id' => (int) $row['usuario_id'],
                'usuario_nombre' => (string) $row['usuario_nombre'],
                'creado_en' => (string) $row['creado_en'],
            ], $rows);
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando movimientos de efectivo.', previous: $e);
        }
    }

    /**
     * Consulta oficial de arqueo sin mezclar monedas (docs/db_schema.md seccion 4.1).
     *
     * @return list<array{moneda: string, metodo_pago: string, total_entradas: string, total_salidas: string, monto_neto: string}>
     */
    public function getPaymentFlowBySession(int $sessionId): array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    p.moneda,
    p.metodo_pago,
    COALESCE(SUM(CASE WHEN p.tipo_operacion = 'pago' THEN p.monto ELSE 0 END), 0.00) AS total_entradas,
    COALESCE(SUM(CASE WHEN p.tipo_operacion IN ('vuelto', 'reembolso') THEN p.monto ELSE 0 END), 0.00) AS total_salidas,
    COALESCE(SUM(CASE WHEN p.tipo_operacion = 'pago' THEN p.monto ELSE -p.monto END), 0.00) AS monto_neto
FROM pagos p
INNER JOIN ventas v ON v.id = p.venta_id
WHERE p.sesion_caja_id = :sesion_id
  AND v.estado = 'completada'
GROUP BY p.moneda, p.metodo_pago
ORDER BY p.moneda ASC, p.metodo_pago ASC
SQL);
            $stmt->execute([':sesion_id' => $sessionId]);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            return array_map(static fn(array $row): array => [
                'moneda' => (string) $row['moneda'],
                'metodo_pago' => (string) $row['metodo_pago'],
                'total_entradas' => (string) $row['total_entradas'],
                'total_salidas' => (string) $row['total_salidas'],
                'monto_neto' => (string) $row['monto_neto'],
            ], $rows);
        } catch (PDOException $e) {
            throw new RepositoryException('Error calculando flujo de pagos de la sesion.', previous: $e);
        }
    }

    /**
     * @return array{ventas_completadas: int, ventas_anuladas: int, total_facturado_usd: string, total_facturado_ves: string, total_iva_usd: string, total_iva_ves: string, total_igtf_usd: string, total_igtf_ves: string}
     */
    public function getSalesSummaryBySession(int $sessionId): array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    COALESCE(SUM(CASE WHEN estado = 'completada' THEN 1 ELSE 0 END), 0) AS ventas_completadas,
    COALESCE(SUM(CASE WHEN estado = 'anulada' THEN 1 ELSE 0 END), 0) AS ventas_anuladas,
    COALESCE(SUM(CASE WHEN estado = 'completada' THEN total_usd ELSE 0 END), 0.00) AS total_facturado_usd,
    COALESCE(SUM(CASE WHEN estado = 'completada' THEN total_ves ELSE 0 END), 0.00) AS total_facturado_ves,
    COALESCE(SUM(CASE WHEN estado = 'completada' THEN impuesto_iva_usd ELSE 0 END), 0.00) AS total_iva_usd,
    COALESCE(SUM(CASE WHEN estado = 'completada' THEN impuesto_iva_ves ELSE 0 END), 0.00) AS total_iva_ves,
    COALESCE(SUM(CASE WHEN estado = 'completada' THEN igtf_usd ELSE 0 END), 0.00) AS total_igtf_usd,
    COALESCE(SUM(CASE WHEN estado = 'completada' THEN igtf_ves ELSE 0 END), 0.00) AS total_igtf_ves
FROM ventas
WHERE sesion_caja_id = :sesion_id
SQL);
            $stmt->execute([':sesion_id' => $sessionId]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC) ?: [];

            return [
                'ventas_completadas' => (int) ($row['ventas_completadas'] ?? 0),
                'ventas_anuladas' => (int) ($row['ventas_anuladas'] ?? 0),
                'total_facturado_usd' => (string) ($row['total_facturado_usd'] ?? '0.00'),
                'total_facturado_ves' => (string) ($row['total_facturado_ves'] ?? '0.00'),
                'total_iva_usd' => (string) ($row['total_iva_usd'] ?? '0.00'),
                'total_iva_ves' => (string) ($row['total_iva_ves'] ?? '0.00'),
                'total_igtf_usd' => (string) ($row['total_igtf_usd'] ?? '0.00'),
                'total_igtf_ves' => (string) ($row['total_igtf_ves'] ?? '0.00'),
            ];
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando resumen de ventas de la sesion.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private static function hydrateSession(array $row): array
    {
        return [
            'id' => (int) $row['id'],
            'terminal_id' => (int) $row['terminal_id'],
            'terminal_codigo' => (string) $row['terminal_codigo'],
            'terminal_nombre' => (string) $row['terminal_nombre'],
            'almacen_por_defecto_id' => $row['almacen_por_defecto_id'] !== null ? (int) $row['almacen_por_defecto_id'] : null,
            'abierto_por' => (int) $row['abierto_por'],
            'abierto_por_nombre' => (string) $row['abierto_por_nombre'],
            'cerrado_por' => $row['cerrado_por'] !== null ? (int) $row['cerrado_por'] : null,
            'cerrado_por_nombre' => $row['cerrado_por_nombre'],
            'estado' => (string) $row['estado'],
            'efectivo_inicial_ves' => (string) $row['efectivo_inicial_ves'],
            'efectivo_inicial_usd' => (string) $row['efectivo_inicial_usd'],
            'tasa_bcv_cierre' => $row['tasa_bcv_cierre'] !== null ? (string) $row['tasa_bcv_cierre'] : null,
            'efectivo_esperado_ves' => $row['efectivo_esperado_ves'] !== null ? (string) $row['efectivo_esperado_ves'] : null,
            'efectivo_contado_ves' => $row['efectivo_contado_ves'] !== null ? (string) $row['efectivo_contado_ves'] : null,
            'efectivo_esperado_usd' => $row['efectivo_esperado_usd'] !== null ? (string) $row['efectivo_esperado_usd'] : null,
            'efectivo_contado_usd' => $row['efectivo_contado_usd'] !== null ? (string) $row['efectivo_contado_usd'] : null,
            'notas_cierre' => $row['notas_cierre'],
            'abierto_en' => (string) $row['abierto_en'],
            'cerrado_en' => $row['cerrado_en'] !== null ? (string) $row['cerrado_en'] : null,
        ];
    }
}
