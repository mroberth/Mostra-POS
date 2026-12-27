<?php

declare(strict_types=1);

namespace PosCore\Modules\Diagnostics;

use PDO;
use PDOException;
use PosCore\Core\Diagnostics\ErrorSanitizer;
use PosCore\Core\Exceptions\RepositoryException;

final class DiagnosticsRepository
{
    public function __construct(private readonly PDO $pdo) {}

    /**
     * @param array<string, mixed> $filters
     * @return array{items: list<array<string, mixed>>, total: int}
     */
    public function listErrors(array $filters): array
    {
        $where = [];
        $params = [];

        if (!empty($filters['estado'])) {
            $where[] = 'e.estado = :estado';
            $params[':estado'] = (string) $filters['estado'];
        }
        if (!empty($filters['origen'])) {
            $where[] = 'e.origen = :origen';
            $params[':origen'] = (string) $filters['origen'];
        }
        if (!empty($filters['severidad'])) {
            $where[] = 'e.severidad = :severidad';
            $params[':severidad'] = (string) $filters['severidad'];
        }
        if (!empty($filters['modulo'])) {
            $where[] = 'e.modulo = :modulo';
            $params[':modulo'] = (string) $filters['modulo'];
        }
        if (!empty($filters['desde'])) {
            $where[] = 'e.ultima_vez >= :desde';
            $params[':desde'] = (string) $filters['desde'] . ' 00:00:00';
        }
        if (!empty($filters['hasta'])) {
            $where[] = 'e.ultima_vez <= :hasta';
            $params[':hasta'] = (string) $filters['hasta'] . ' 23:59:59';
        }
        if (!empty($filters['q'])) {
            $where[] = '(e.mensaje LIKE :q OR e.codigo_error LIKE :q OR e.ruta LIKE :q OR e.modulo LIKE :q)';
            $params[':q'] = '%' . (string) $filters['q'] . '%';
        }

        $whereSql = $where !== [] ? 'WHERE ' . implode(' AND ', $where) : '';
        $limit = max(1, min(100, (int) ($filters['limite'] ?? 30)));
        $offset = max(0, (int) ($filters['desplazamiento'] ?? 0));

        try {
            $countStmt = $this->pdo->prepare("SELECT COUNT(*) FROM registros_errores e {$whereSql}");
            $countStmt->execute($params);
            $total = (int) $countStmt->fetchColumn();

            $sql = <<<SQL
SELECT
    e.id,
    e.huella_hash,
    e.origen,
    e.severidad,
    e.modulo,
    e.codigo_error,
    e.mensaje,
    e.metodo_http,
    e.ruta,
    e.estado_http,
    e.archivo,
    e.linea,
    e.ocurrencias,
    e.primera_vez,
    e.ultima_vez,
    e.estado,
    e.nota_resolucion,
    e.resuelto_en,
    e.rol_codigo,
    e.terminal_codigo
FROM registros_errores e
{$whereSql}
ORDER BY e.ultima_vez DESC, e.id DESC
LIMIT :limite OFFSET :desplazamiento
SQL;
            $stmt = $this->pdo->prepare($sql);
            foreach ($params as $key => $val) {
                $stmt->bindValue($key, $val);
            }
            $stmt->bindValue(':limite', $limit, PDO::PARAM_INT);
            $stmt->bindValue(':desplazamiento', $offset, PDO::PARAM_INT);
            $stmt->execute();

            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
            return [
                'items' => array_map([$this, 'mapErrorSummary'], $rows),
                'total' => $total,
            ];
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando registros de errores.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findErrorById(int $id): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    e.id,
    e.huella_hash,
    e.origen,
    e.severidad,
    e.modulo,
    e.codigo_error,
    e.mensaje,
    e.metodo_http,
    e.ruta,
    e.estado_http,
    e.archivo,
    e.linea,
    e.traza_sanitizada,
    e.contexto_json,
    e.usuario_id,
    e.rol_codigo,
    e.terminal_codigo,
    e.ocurrencias,
    e.primera_vez,
    e.ultima_vez,
    e.estado,
    e.nota_resolucion,
    e.resuelto_por,
    e.resuelto_en
FROM registros_errores e
WHERE e.id = :id
LIMIT 1
SQL);
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($row === false) {
                return null;
            }

            $detail = $this->mapErrorSummary($row);
            $detail['traza_sanitizada'] = $row['traza_sanitizada'];
            $detail['contexto'] = null;
            if (is_string($row['contexto_json']) && $row['contexto_json'] !== '') {
                $decoded = json_decode($row['contexto_json'], true);
                if (is_array($decoded)) {
                    $detail['contexto'] = ErrorSanitizer::sanitizeContext($decoded);
                }
            }
            $detail['usuario_id'] = $row['usuario_id'] !== null ? (int) $row['usuario_id'] : null;
            $detail['resuelto_por'] = $row['resuelto_por'] !== null ? (int) $row['resuelto_por'] : null;
            return $detail;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando detalle del error.', previous: $e);
        }
    }

    public function updateErrorStatus(int $id, string $status, ?string $note, int $actorId): bool
    {
        try {
            $isClosing = $status === 'resuelto' || $status === 'ignorado';
            $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE registros_errores
SET estado = :estado,
    nota_resolucion = :nota,
    resuelto_por = :resuelto_por,
    resuelto_en = :resuelto_en
WHERE id = :id
SQL);
            $stmt->execute([
                ':estado' => $status,
                ':nota' => $note,
                ':resuelto_por' => $isClosing ? $actorId : null,
                ':resuelto_en' => $isClosing ? date('Y-m-d H:i:s') : null,
                ':id' => $id,
            ]);
            return $stmt->rowCount() > 0;
        } catch (PDOException $e) {
            throw new RepositoryException('Error actualizando estado del registro de error.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function getStabilityMetrics(int $days = 7): array
    {
        $days = max(1, min(30, $days));
        try {
            $totalsStmt = $this->pdo->query(<<<'SQL'
SELECT
    COUNT(*) AS total_grupos,
    COALESCE(SUM(ocurrencias), 0) AS total_ocurrencias,
    COALESCE(SUM(CASE WHEN estado = 'abierto' THEN 1 ELSE 0 END), 0) AS abiertos,
    COALESCE(SUM(CASE WHEN estado = 'resuelto' THEN 1 ELSE 0 END), 0) AS resueltos,
    COALESCE(SUM(CASE WHEN estado = 'ignorado' THEN 1 ELSE 0 END), 0) AS ignorados,
    COALESCE(SUM(CASE WHEN estado_http >= 500 THEN ocurrencias ELSE 0 END), 0) AS total_5xx,
    COALESCE(SUM(CASE WHEN estado_http >= 400 AND estado_http < 500 THEN ocurrencias ELSE 0 END), 0) AS total_4xx
FROM registros_errores
SQL);
            $totals = $totalsStmt->fetch(PDO::FETCH_ASSOC) ?: [];

            $last24Stmt = $this->pdo->query(<<<'SQL'
SELECT
    DATE_FORMAT(ultima_vez, '%Y-%m-%d %H:00') AS etiqueta,
    COALESCE(SUM(ocurrencias), 0) AS cantidad
FROM registros_errores
WHERE ultima_vez >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
GROUP BY etiqueta
ORDER BY etiqueta ASC
SQL);
            $byHour = array_map(static fn(array $r): array => [
                'etiqueta' => (string) $r['etiqueta'],
                'cantidad' => (int) $r['cantidad'],
            ], $last24Stmt->fetchAll(PDO::FETCH_ASSOC));

            $byDayStmt = $this->pdo->prepare(<<<'SQL'
SELECT
    DATE_FORMAT(ultima_vez, '%Y-%m-%d') AS etiqueta,
    COALESCE(SUM(ocurrencias), 0) AS cantidad
FROM registros_errores
WHERE ultima_vez >= DATE_SUB(CURDATE(), INTERVAL :dias DAY)
GROUP BY etiqueta
ORDER BY etiqueta ASC
SQL);
            $byDayStmt->bindValue(':dias', $days, PDO::PARAM_INT);
            $byDayStmt->execute();
            $byDay = array_map(static fn(array $r): array => [
                'etiqueta' => (string) $r['etiqueta'],
                'cantidad' => (int) $r['cantidad'],
            ], $byDayStmt->fetchAll(PDO::FETCH_ASSOC));

            $topModulesStmt = $this->pdo->query(<<<'SQL'
SELECT
    modulo,
    COALESCE(SUM(ocurrencias), 0) AS ocurrencias,
    COUNT(*) AS grupos
FROM registros_errores
WHERE estado = 'abierto'
GROUP BY modulo
ORDER BY ocurrencias DESC
LIMIT 5
SQL);
            $topModules = array_map(static fn(array $r): array => [
                'modulo' => (string) $r['modulo'],
                'ocurrencias' => (int) $r['ocurrencias'],
                'grupos' => (int) $r['grupos'],
            ], $topModulesStmt->fetchAll(PDO::FETCH_ASSOC));

            $topRoutesStmt = $this->pdo->query(<<<'SQL'
SELECT
    COALESCE(ruta, 'sin_ruta') AS ruta,
    COALESCE(SUM(ocurrencias), 0) AS ocurrencias,
    MAX(estado_http) AS ultimo_estado_http
FROM registros_errores
WHERE estado = 'abierto' AND ruta IS NOT NULL AND ruta <> ''
GROUP BY ruta
ORDER BY ocurrencias DESC
LIMIT 5
SQL);
            $topRoutes = array_map(static fn(array $r): array => [
                'ruta' => (string) $r['ruta'],
                'ocurrencias' => (int) $r['ocurrencias'],
                'ultimo_estado_http' => $r['ultimo_estado_http'] !== null ? (int) $r['ultimo_estado_http'] : null,
            ], $topRoutesStmt->fetchAll(PDO::FETCH_ASSOC));

            $byOriginStmt = $this->pdo->query(<<<'SQL'
SELECT origen, COUNT(*) AS grupos, COALESCE(SUM(ocurrencias), 0) AS ocurrencias
FROM registros_errores
GROUP BY origen
ORDER BY ocurrencias DESC
SQL);
            $byOrigin = array_map(static fn(array $r): array => [
                'origen' => (string) $r['origen'],
                'grupos' => (int) $r['grupos'],
                'ocurrencias' => (int) $r['ocurrencias'],
            ], $byOriginStmt->fetchAll(PDO::FETCH_ASSOC));

            $total5xx = (int) ($totals['total_5xx'] ?? 0);
            $total4xx = (int) ($totals['total_4xx'] ?? 0);
            $totalHttp = $total5xx + $total4xx;
            $rate5xxPct = $totalHttp > 0 ? round(($total5xx / $totalHttp) * 100, 1) : 0.0;

            return [
                'total_grupos' => (int) ($totals['total_grupos'] ?? 0),
                'total_ocurrencias' => (int) ($totals['total_ocurrencias'] ?? 0),
                'abiertos' => (int) ($totals['abiertos'] ?? 0),
                'resueltos' => (int) ($totals['resueltos'] ?? 0),
                'ignorados' => (int) ($totals['ignorados'] ?? 0),
                'total_5xx' => $total5xx,
                'total_4xx' => $total4xx,
                'porcentaje_5xx' => $rate5xxPct,
                'errores_por_hora' => $byHour,
                'errores_por_dia' => $byDay,
                'top_modulos' => $topModules,
                'top_rutas' => $topRoutes,
                'por_origen' => $byOrigin,
            ];
        } catch (PDOException $e) {
            throw new RepositoryException('Error calculando metricas de estabilidad.', previous: $e);
        }
    }

    /**
     * Lista de versiones de migracion ya aplicadas (solo lectura).
     *
     * @return list<string>
     */
    public function getAppliedMigrationVersions(): array
    {
        try {
            $stmt = $this->pdo->query('SELECT version FROM migraciones_esquema ORDER BY version ASC');
            return array_values(array_map('strval', $stmt->fetchAll(PDO::FETCH_COLUMN)));
        } catch (PDOException) {
            return [];
        }
    }

    /**
     * Resumen tecnico de cola de transmisiones fiscales (sin datos comerciales ni montos).
     *
     * @return array<string, mixed>
     */
    public function getFiscalQueueSummary(): array
    {
        try {
            $countsStmt = $this->pdo->query(<<<'SQL'
SELECT
    COALESCE(SUM(CASE WHEN estado_transmision = 'error' THEN 1 ELSE 0 END), 0) AS con_error,
    COALESCE(SUM(CASE WHEN estado_transmision = 'contingencia_pendiente' THEN 1 ELSE 0 END), 0) AS contingencia_pendiente,
    COALESCE(SUM(CASE WHEN estado_transmision = 'pendiente' THEN 1 ELSE 0 END), 0) AS pendientes
FROM documentos_fiscales
SQL);
            $counts = $countsStmt->fetch(PDO::FETCH_ASSOC) ?: [];

            $recentStmt = $this->pdo->query(<<<'SQL'
SELECT
    id,
    documento_fiscal_id,
    intento_numero,
    proveedor,
    estado,
    codigo_http,
    mensaje_error,
    creado_en
FROM transmisiones_fiscales
WHERE estado = 'fallido'
ORDER BY id DESC
LIMIT 10
SQL);
            $recent = array_map(static fn(array $r): array => [
                'id' => (int) $r['id'],
                'documento_fiscal_id' => (int) $r['documento_fiscal_id'],
                'intento_numero' => (int) $r['intento_numero'],
                'proveedor' => (string) $r['proveedor'],
                'estado' => (string) $r['estado'],
                'codigo_http' => $r['codigo_http'] !== null ? (int) $r['codigo_http'] : null,
                'mensaje_error' => $r['mensaje_error'] !== null
                    ? ErrorSanitizer::sanitizeString((string) $r['mensaje_error'], 240)
                    : null,
                'creado_en' => (string) $r['creado_en'],
            ], $recentStmt->fetchAll(PDO::FETCH_ASSOC));

            return [
                'disponible' => true,
                'con_error' => (int) ($counts['con_error'] ?? 0),
                'contingencia_pendiente' => (int) ($counts['contingencia_pendiente'] ?? 0),
                'pendientes' => (int) ($counts['pendientes'] ?? 0),
                'fallos_recientes' => $recent,
            ];
        } catch (PDOException) {
            return [
                'disponible' => false,
                'con_error' => 0,
                'contingencia_pendiente' => 0,
                'pendientes' => 0,
                'fallos_recientes' => [],
            ];
        }
    }

    /**
     * URLs configuradas de print-agent en terminales (solo lectura tecnica).
     *
     * @return list<string>
     */
    public function getConfiguredPrintAgentUrls(): array
    {
        try {
            $stmt = $this->pdo->query(<<<'SQL'
SELECT DISTINCT url_agente_impresora
FROM terminales
WHERE activo = 1
  AND url_agente_impresora IS NOT NULL
  AND url_agente_impresora <> ''
LIMIT 5
SQL);
            $urls = array_values(array_filter(array_map('trim', array_map('strval', $stmt->fetchAll(PDO::FETCH_COLUMN)))));
            return $urls !== [] ? $urls : ['http://127.0.0.1:9100'];
        } catch (PDOException) {
            return ['http://127.0.0.1:9100'];
        }
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private function mapErrorSummary(array $row): array
    {
        return [
            'id' => (int) $row['id'],
            'huella_hash' => (string) $row['huella_hash'],
            'origen' => (string) $row['origen'],
            'severidad' => (string) $row['severidad'],
            'modulo' => (string) $row['modulo'],
            'codigo_error' => $row['codigo_error'] !== null ? (string) $row['codigo_error'] : null,
            'mensaje' => (string) $row['mensaje'],
            'metodo_http' => $row['metodo_http'] !== null ? (string) $row['metodo_http'] : null,
            'ruta' => $row['ruta'] !== null ? (string) $row['ruta'] : null,
            'estado_http' => $row['estado_http'] !== null ? (int) $row['estado_http'] : null,
            'archivo' => $row['archivo'] !== null ? (string) $row['archivo'] : null,
            'linea' => $row['linea'] !== null ? (int) $row['linea'] : null,
            'ocurrencias' => (int) $row['ocurrencias'],
            'primera_vez' => (string) $row['primera_vez'],
            'ultima_vez' => (string) $row['ultima_vez'],
            'estado' => (string) $row['estado'],
            'nota_resolucion' => $row['nota_resolucion'] !== null ? (string) $row['nota_resolucion'] : null,
            'resuelto_en' => $row['resuelto_en'] !== null ? (string) $row['resuelto_en'] : null,
            'rol_codigo' => $row['rol_codigo'] !== null ? (string) $row['rol_codigo'] : null,
            'terminal_codigo' => $row['terminal_codigo'] !== null ? (string) $row['terminal_codigo'] : null,
        ];
    }
}
