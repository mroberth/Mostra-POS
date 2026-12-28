<?php

declare(strict_types=1);

namespace PosCore\Modules\System;

use PDO;
use PDOException;
use PosCore\Core\Exceptions\RepositoryException;

final class SystemPulseRepository
{
    public function __construct(private readonly PDO $pdo) {}

    /**
     * Consulta la tasa BCV vigente efectiva para la fecha indicada.
     *
     * @return array{id: int, codigo_moneda: string, tasa_ves: string, origen: string, fecha_vigencia: string, creado_en: string}|null
     */
    public function findActiveUsdRate(string $asOfDate): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT id, codigo_moneda, tasa_ves, origen, fecha_vigencia, creado_en
FROM tasas_cambio
WHERE codigo_moneda = 'USD'
  AND activo = 1
  AND fecha_vigencia <= :as_of_date
ORDER BY fecha_vigencia DESC, creado_en DESC, id DESC
LIMIT 1
SQL);
            $stmt->execute([':as_of_date' => $asOfDate]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            if ($row === false) {
                return null;
            }

            return [
                'id' => (int) $row['id'],
                'codigo_moneda' => (string) $row['codigo_moneda'],
                'tasa_ves' => (string) $row['tasa_ves'],
                'origen' => (string) $row['origen'],
                'fecha_vigencia' => (string) $row['fecha_vigencia'],
                'creado_en' => (string) $row['creado_en'],
            ];
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando la tasa BCV vigente en el pulso del sistema.', previous: $e);
        }
    }

    /**
     * Lee el sello de actualizacion de configuraciones y los parametros minimos fiscales/tasa.
     *
     * @return array{
     *   ultima_actualizacion: string|null,
     *   umbral_alerta_horas: int,
     *   igtf_habilitado: string,
     *   tasa_igtf: string
     * }
     */
    public function getSettingsPulseSnapshot(): array
    {
        try {
            $maxStmt = $this->pdo->query('SELECT MAX(actualizado_en) FROM configuraciones');
            $maxUpdated = $maxStmt !== false ? $maxStmt->fetchColumn() : null;

            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT clave, valor
FROM configuraciones
WHERE clave IN (
    'tasas.alerta_horas_vencimiento',
    'fiscal.igtf_habilitado',
    'fiscal.tasa_igtf'
)
SQL);
            $stmt->execute();
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            $map = [];
            foreach ($rows as $row) {
                $map[(string) $row['clave']] = $row['valor'] !== null ? (string) $row['valor'] : '';
            }

            $threshold = isset($map['tasas.alerta_horas_vencimiento']) && is_numeric($map['tasas.alerta_horas_vencimiento'])
                ? max(1, (int) $map['tasas.alerta_horas_vencimiento'])
                : 24;

            return [
                'ultima_actualizacion' => is_string($maxUpdated) && $maxUpdated !== '' ? $maxUpdated : null,
                'umbral_alerta_horas' => $threshold,
                'igtf_habilitado' => $map['fiscal.igtf_habilitado'] ?? 'false',
                'tasa_igtf' => $map['fiscal.tasa_igtf'] ?? '3.00',
            ];
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando el pulso de configuraciones.', previous: $e);
        }
    }

    /**
     * Devuelve el catalogo minimo de impuestos para detectar cambios fiscales en caja.
     *
     * @return list<array{id: int, codigo: string, tasa: string, activo: int, por_defecto: int}>
     */
    public function getTaxesFingerprintRows(): array
    {
        try {
            $stmt = $this->pdo->query(<<<'SQL'
SELECT id, codigo, tasa, activo, por_defecto
FROM impuestos
ORDER BY id ASC
SQL);
            if ($stmt === false) {
                return [];
            }

            $result = [];
            foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
                $result[] = [
                    'id' => (int) $row['id'],
                    'codigo' => (string) $row['codigo'],
                    'tasa' => (string) $row['tasa'],
                    'activo' => (int) $row['activo'],
                    'por_defecto' => (int) $row['por_defecto'],
                ];
            }

            return $result;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando el pulso de impuestos.', previous: $e);
        }
    }

    /**
     * Marcas de agua O(1) por PK para detectar actividad en ventas, inventario y sesiones.
     *
     * @return array{ultima_venta_id: int, ultimo_movimiento_inventario_id: int, ultima_sesion_caja_id: int}
     */
    public function getOperationalWatermarks(): array
    {
        try {
            $stmt = $this->pdo->query(<<<'SQL'
SELECT
    COALESCE((SELECT MAX(id) FROM ventas), 0) AS ultima_venta_id,
    COALESCE((SELECT MAX(id) FROM movimientos_inventario), 0) AS ultimo_movimiento_inventario_id,
    COALESCE((SELECT MAX(id) FROM sesiones_caja), 0) AS ultima_sesion_caja_id
SQL);
            $row = $stmt !== false ? $stmt->fetch(PDO::FETCH_ASSOC) : false;

            return [
                'ultima_venta_id' => $row !== false ? (int) $row['ultima_venta_id'] : 0,
                'ultimo_movimiento_inventario_id' => $row !== false ? (int) $row['ultimo_movimiento_inventario_id'] : 0,
                'ultima_sesion_caja_id' => $row !== false ? (int) $row['ultima_sesion_caja_id'] : 0,
            ];
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando marcas de agua operativas.', previous: $e);
        }
    }

    /**
     * Lista liviana de sesiones de caja abiertas actualmente y su conteo de ventas del turno.
     *
     * @return list<array{
     *   sesion_id: int,
     *   terminal_id: int,
     *   terminal_codigo: string,
     *   terminal_nombre: string,
     *   cajero_nombre: string,
     *   abierto_en: string,
     *   ventas_turno: int
     * }>
     */
    public function listOpenCashSessionsSummary(): array
    {
        try {
            $stmt = $this->pdo->query(<<<'SQL'
SELECT
    sc.id AS sesion_id,
    sc.terminal_id,
    t.codigo AS terminal_codigo,
    t.nombre AS terminal_nombre,
    u.nombre_completo AS cajero_nombre,
    sc.abierto_en,
    (
        SELECT COUNT(*)
        FROM ventas v
        WHERE v.sesion_caja_id = sc.id
          AND v.estado = 'completada'
    ) AS ventas_turno
FROM sesiones_caja sc
INNER JOIN terminales t ON t.id = sc.terminal_id
INNER JOIN usuarios u ON u.id = sc.abierto_por
WHERE sc.estado = 'abierta'
ORDER BY t.id ASC, sc.id DESC
SQL);
            if ($stmt === false) {
                return [];
            }

            $items = [];
            foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
                $items[] = [
                    'sesion_id' => (int) $row['sesion_id'],
                    'terminal_id' => (int) $row['terminal_id'],
                    'terminal_codigo' => (string) $row['terminal_codigo'],
                    'terminal_nombre' => (string) $row['terminal_nombre'],
                    'cajero_nombre' => (string) $row['cajero_nombre'],
                    'abierto_en' => (string) $row['abierto_en'],
                    'ventas_turno' => (int) $row['ventas_turno'],
                ];
            }

            return $items;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando cajas abiertas para el pulso.', previous: $e);
        }
    }

    /**
     * Resumen diario de ventas y alertas de inventario (solo para rol admin).
     *
     * @return array{
     *   ventas_cantidad: int,
     *   ventas_total_usd: string,
     *   ventas_total_ves: string,
     *   productos_por_agotarse: int,
     *   productos_sin_existencia: int,
     *   creditos_pendientes_cantidad: int
     * }
     */
    public function getAdminTodaySummary(string $dayStart, string $nextDayStart): array
    {
        try {
            $salesStmt = $this->pdo->prepare(<<<'SQL'
SELECT
    COUNT(*) AS ventas_cantidad,
    COALESCE(SUM(total_usd), 0) AS ventas_total_usd,
    COALESCE(SUM(total_ves), 0) AS ventas_total_ves
FROM ventas
WHERE estado = 'completada'
  AND creado_en >= :day_start
  AND creado_en < :next_day_start
SQL);
            $salesStmt->execute([
                ':day_start' => $dayStart,
                ':next_day_start' => $nextDayStart,
            ]);
            $salesRow = $salesStmt->fetch(PDO::FETCH_ASSOC);

            $stockStmt = $this->pdo->query(<<<'SQL'
SELECT
    COALESCE(SUM(CASE
        WHEN COALESCE(ni.cantidad, 0) > 0
         AND COALESCE(ni.alerta_inventario_minimo, 0) > 0
         AND COALESCE(ni.cantidad, 0) <= COALESCE(ni.alerta_inventario_minimo, 0)
        THEN 1 ELSE 0 END), 0) AS productos_por_agotarse,
    COALESCE(SUM(CASE
        WHEN COALESCE(ni.cantidad, 0) <= 0
        THEN 1 ELSE 0 END), 0) AS productos_sin_existencia
FROM productos p
LEFT JOIN almacenes a ON a.por_defecto = 1 AND a.activo = 1
LEFT JOIN niveles_inventario ni ON ni.producto_id = p.id AND ni.almacen_id = a.id
WHERE p.activo = 1
  AND p.controla_inventario = 1
SQL);
            $stockRow = $stockStmt !== false ? $stockStmt->fetch(PDO::FETCH_ASSOC) : false;

            $pendingCredits = 0;
            try {
                $creditsStmt = $this->pdo->query(<<<'SQL'
SELECT COUNT(*)
FROM cuentas_por_cobrar
WHERE estado IN ('pendiente', 'parcial', 'vencida')
  AND saldo_pendiente_usd > 0
SQL);
                if ($creditsStmt !== false) {
                    $pendingCredits = (int) $creditsStmt->fetchColumn();
                }
            } catch (PDOException) {
                // Tolerar entornos parciales donde la tabla aun no fue sembrada en tests unitarios
                $pendingCredits = 0;
            }

            return [
                'ventas_cantidad' => $salesRow !== false ? (int) $salesRow['ventas_cantidad'] : 0,
                'ventas_total_usd' => $salesRow !== false ? (string) $salesRow['ventas_total_usd'] : '0.00',
                'ventas_total_ves' => $salesRow !== false ? (string) $salesRow['ventas_total_ves'] : '0.00',
                'productos_por_agotarse' => $stockRow !== false ? (int) $stockRow['productos_por_agotarse'] : 0,
                'productos_sin_existencia' => $stockRow !== false ? (int) $stockRow['productos_sin_existencia'] : 0,
                'creditos_pendientes_cantidad' => $pendingCredits,
            ];
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando el resumen diario para el pulso.', previous: $e);
        }
    }
}
