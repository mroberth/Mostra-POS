<?php

declare(strict_types=1);

namespace PosCore\Modules\Reports;

use DateTimeImmutable;
use PDO;
use PDOException;
use PosCore\Core\Exceptions\RepositoryException;

final class ReportsRepository
{
    public function __construct(private readonly PDO $pdo) {}

    /**
     * Flujo Detallado: exactamente 1 fila por factura (ventas).
     * Separa pagos recibidos y vueltos/reembolsos por metodo y moneda sin mezclar VES con USD.
     * Usa rango semiabierto [desde 00:00:00, hasta+1dia 00:00:00) para aprovechar idx_ventas_creado.
     *
     * @param array{desde: string, hasta: string, estado?: string|null, terminal_id?: int|null} $filters
     * @return list<array<string, mixed>>
     */
    public function getDetailedFlow(array $filters): array
    {
        $fromBound = $filters['desde'] . ' 00:00:00';
        $toExclusive = (new DateTimeImmutable($filters['hasta']))->modify('+1 day')->format('Y-m-d') . ' 00:00:00';

        $conditions = [
            'v.creado_en >= :desde_inicio',
            'v.creado_en < :hasta_exclusivo',
        ];
        $params = [
            ':desde_inicio' => $fromBound,
            ':hasta_exclusivo' => $toExclusive,
            ':dc_desde' => $fromBound,
            ':dc_hasta' => $toExclusive,
            ':pa_desde' => $fromBound,
            ':pa_hasta' => $toExclusive,
        ];

        if (!empty($filters['estado']) && in_array($filters['estado'], ['completada', 'anulada', 'reembolsada'], true)) {
            $conditions[] = 'v.estado = :estado';
            $params[':estado'] = $filters['estado'];
        }
        if (!empty($filters['terminal_id'])) {
            $conditions[] = 'sc.terminal_id = :terminal_id';
            $params[':terminal_id'] = (int) $filters['terminal_id'];
        }

        $where = implode(' AND ', $conditions);

        try {
            $stmt = $this->pdo->prepare(<<<SQL
SELECT
    v.id,
    v.numero_venta,
    v.creado_en,
    v.estado,
    v.modo_tarifa,
    sc.estado AS sesion_estado,
    t.codigo AS terminal_codigo,
    u.nombre_completo AS cajero_nombre,
    c.tipo_documento AS cliente_tipo_documento,
    c.numero_documento AS cliente_numero_documento,
    c.nombre AS cliente_nombre,
    v.tasa_bcv,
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
    COALESCE(dc.costo_total_usd, 0.0000) AS costo_total_usd,
    COALESCE(dc.tiene_sin_stock, 0) AS tiene_sin_stock,
    COALESCE(pa.pago_efectivo_usd, 0.00) AS pago_efectivo_usd,
    COALESCE(pa.pago_zelle_usd, 0.00) AS pago_zelle_usd,
    COALESCE(pa.pago_efectivo_ves, 0.00) AS pago_efectivo_ves,
    COALESCE(pa.pago_pago_movil_ves, 0.00) AS pago_pago_movil_ves,
    COALESCE(pa.pago_debito_ves, 0.00) AS pago_debito_ves,
    COALESCE(pa.pago_credito_ves, 0.00) AS pago_credito_ves,
    COALESCE(pa.pago_biopago_ves, 0.00) AS pago_biopago_ves,
    COALESCE(pa.vuelto_efectivo_usd, 0.00) AS vuelto_efectivo_usd,
    COALESCE(pa.vuelto_zelle_usd, 0.00) AS vuelto_zelle_usd,
    COALESCE(pa.vuelto_efectivo_ves, 0.00) AS vuelto_efectivo_ves,
    COALESCE(pa.vuelto_pago_movil_ves, 0.00) AS vuelto_pago_movil_ves,
    COALESCE(pa.vuelto_usd, 0.00) AS vuelto_usd,
    COALESCE(pa.vuelto_ves, 0.00) AS vuelto_ves
FROM ventas v
INNER JOIN sesiones_caja sc ON sc.id = v.sesion_caja_id
INNER JOIN terminales t ON t.id = sc.terminal_id
INNER JOIN usuarios u ON u.id = v.usuario_id
LEFT JOIN clientes c ON c.id = v.cliente_id
LEFT JOIN (
    SELECT
        dv.venta_id,
        SUM(dv.costo_usd_historico * dv.cantidad) AS costo_total_usd,
        MAX(dv.vendido_con_inventario_negativo) AS tiene_sin_stock
    FROM detalle_ventas dv
    INNER JOIN ventas vf ON vf.id = dv.venta_id
    WHERE vf.creado_en >= :dc_desde AND vf.creado_en < :dc_hasta
    GROUP BY dv.venta_id
) dc ON dc.venta_id = v.id
LEFT JOIN (
    SELECT
        p.venta_id,
        SUM(CASE WHEN p.tipo_operacion = 'pago' AND p.metodo_pago = 'efectivo_usd' THEN p.monto ELSE 0 END) AS pago_efectivo_usd,
        SUM(CASE WHEN p.tipo_operacion = 'pago' AND p.metodo_pago = 'zelle' THEN p.monto ELSE 0 END) AS pago_zelle_usd,
        SUM(CASE WHEN p.tipo_operacion = 'pago' AND p.metodo_pago = 'efectivo_ves' THEN p.monto ELSE 0 END) AS pago_efectivo_ves,
        SUM(CASE WHEN p.tipo_operacion = 'pago' AND p.metodo_pago = 'pago_movil' THEN p.monto ELSE 0 END) AS pago_pago_movil_ves,
        SUM(CASE WHEN p.tipo_operacion = 'pago' AND p.metodo_pago = 'debito' THEN p.monto ELSE 0 END) AS pago_debito_ves,
        SUM(CASE WHEN p.tipo_operacion = 'pago' AND p.metodo_pago = 'credito' THEN p.monto ELSE 0 END) AS pago_credito_ves,
        SUM(CASE WHEN p.tipo_operacion = 'pago' AND p.metodo_pago = 'biopago' THEN p.monto ELSE 0 END) AS pago_biopago_ves,
        SUM(CASE WHEN p.tipo_operacion IN ('vuelto', 'reembolso') AND p.metodo_pago = 'efectivo_usd' THEN p.monto ELSE 0 END) AS vuelto_efectivo_usd,
        SUM(CASE WHEN p.tipo_operacion IN ('vuelto', 'reembolso') AND p.metodo_pago = 'zelle' THEN p.monto ELSE 0 END) AS vuelto_zelle_usd,
        SUM(CASE WHEN p.tipo_operacion IN ('vuelto', 'reembolso') AND p.metodo_pago = 'efectivo_ves' THEN p.monto ELSE 0 END) AS vuelto_efectivo_ves,
        SUM(CASE WHEN p.tipo_operacion IN ('vuelto', 'reembolso') AND p.metodo_pago = 'pago_movil' THEN p.monto ELSE 0 END) AS vuelto_pago_movil_ves,
        SUM(CASE WHEN p.tipo_operacion IN ('vuelto', 'reembolso') AND p.moneda = 'USD' THEN p.monto ELSE 0 END) AS vuelto_usd,
        SUM(CASE WHEN p.tipo_operacion IN ('vuelto', 'reembolso') AND p.moneda = 'VES' THEN p.monto ELSE 0 END) AS vuelto_ves
    FROM pagos p
    INNER JOIN ventas vf ON vf.id = p.venta_id
    WHERE vf.creado_en >= :pa_desde AND vf.creado_en < :pa_hasta
    GROUP BY p.venta_id
) pa ON pa.venta_id = v.id
WHERE {$where}
ORDER BY v.id DESC
SQL);
            $stmt->execute($params);
            return $stmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            throw new RepositoryException('Error generando reporte de flujo detallado.', previous: $e);
        }
    }

    /**
     * Reporte de ganancias por producto usando snapshots inmutables de costo_usd_historico.
     *
     * @return list<array<string, mixed>>
     */
    public function getProfitByProduct(string $from, string $to): array
    {
        $fromBound = $from . ' 00:00:00';
        $toExclusive = (new DateTimeImmutable($to))->modify('+1 day')->format('Y-m-d') . ' 00:00:00';

        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    dv.producto_id,
    dv.sku_producto_historico AS sku,
    dv.nombre_producto_historico AS nombre,
    SUM(dv.cantidad) AS unidades_vendidas,
    SUM(dv.total_linea_usd - dv.impuesto_iva_usd) AS ingreso_neto_usd,
    SUM(dv.impuesto_iva_usd) AS iva_usd,
    SUM(dv.total_linea_usd) AS total_facturado_usd,
    SUM(dv.costo_usd_historico * dv.cantidad) AS costo_total_usd,
    MAX(CASE WHEN dv.costo_usd_historico = 0 THEN 1 ELSE 0 END) AS tiene_sin_costo,
    MAX(dv.vendido_con_inventario_negativo) AS tiene_sin_stock
FROM detalle_ventas dv
INNER JOIN ventas v ON v.id = dv.venta_id
WHERE v.estado = 'completada'
  AND v.creado_en >= :desde_inicio
  AND v.creado_en < :hasta_exclusivo
GROUP BY dv.producto_id, dv.sku_producto_historico, dv.nombre_producto_historico
ORDER BY ingreso_neto_usd DESC, dv.nombre_producto_historico ASC
SQL);
            $stmt->execute([
                ':desde_inicio' => $fromBound,
                ':hasta_exclusivo' => $toExclusive,
            ]);
            return $stmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            throw new RepositoryException('Error generando reporte de ganancias.', previous: $e);
        }
    }

    /**
     * Consulta la tasa BCV vigente efectiva para mostrar el equivalente real al dia actual.
     *
     * @return array{tasa_ves: string, fecha_vigencia: string}|null
     */
    public function getCurrentBcvRate(): ?array
    {
        $today = (new DateTimeImmutable('today'))->format('Y-m-d');
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT tasa_ves, fecha_vigencia
FROM tasas_cambio
WHERE codigo_moneda = 'USD'
  AND activo = 1
  AND fecha_vigencia <= :today
ORDER BY fecha_vigencia DESC, creado_en DESC, id DESC
LIMIT 1
SQL);
            $stmt->execute([':today' => $today]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($row === false) {
                return null;
            }
            return [
                'tasa_ves' => (string) $row['tasa_ves'],
                'fecha_vigencia' => (string) $row['fecha_vigencia'],
            ];
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando tasa BCV actual.', previous: $e);
        }
    }
}
