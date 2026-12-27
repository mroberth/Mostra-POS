<?php

declare(strict_types=1);

namespace PosCore\Modules\Fiscal;

use PDO;
use PDOException;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\RepositoryException;

final class FiscalRepository
{
    public function __construct(private readonly PDO $pdo) {}

    /**
     * @return list<array<string, mixed>>
     */
    public function listSeries(bool $onlyActive = false): array
    {
        try {
            $sql = 'SELECT * FROM series_fiscales';
            if ($onlyActive) {
                $sql .= ' WHERE activo = 1';
            }
            $sql .= ' ORDER BY es_contingencia ASC, tipo_documento ASC, codigo_serie ASC';
            $rows = $this->pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC);
            return array_map([self::class, 'hydrateSeries'], $rows);
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando series fiscales.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findSeriesById(int $id, bool $forUpdate = false): ?array
    {
        $lock = $forUpdate ? ' FOR UPDATE' : '';
        try {
            $stmt = $this->pdo->prepare("SELECT * FROM series_fiscales WHERE id = :id LIMIT 1{$lock}");
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            return $row !== false ? self::hydrateSeries($row) : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando serie fiscal.', previous: $e);
        }
    }

    /**
     * Selecciona y bloquea (FOR UPDATE) la serie activa por tipo y bandera de contingencia para emitir sin saltos.
     *
     * @return array<string, mixed>|null
     */
    public function lockActiveSeriesForType(string $docType, bool $isContingency, ?int $seriesId = null): ?array
    {
        try {
            if ($seriesId !== null && $seriesId > 0) {
                $stmt = $this->pdo->prepare(<<<'SQL'
SELECT *
FROM series_fiscales
WHERE id = :id
  AND tipo_documento = :tipo
  AND es_contingencia = :cont
  AND activo = 1
LIMIT 1
FOR UPDATE
SQL);
                $stmt->execute([
                    ':id' => $seriesId,
                    ':tipo' => $docType,
                    ':cont' => $isContingency ? 1 : 0,
                ]);
            } else {
                $stmt = $this->pdo->prepare(<<<'SQL'
SELECT *
FROM series_fiscales
WHERE tipo_documento = :tipo
  AND es_contingencia = :cont
  AND activo = 1
ORDER BY id ASC
LIMIT 1
FOR UPDATE
SQL);
                $stmt->execute([
                    ':tipo' => $docType,
                    ':cont' => $isContingency ? 1 : 0,
                ]);
            }

            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            return $row !== false ? self::hydrateSeries($row) : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error bloqueando serie fiscal.', previous: $e);
        }
    }

    public function incrementSeriesCorrelative(int $seriesId, int $nextCorrelative): void
    {
        try {
            $stmt = $this->pdo->prepare(
                'UPDATE series_fiscales SET ultimo_correlativo = :next WHERE id = :id',
            );
            $stmt->execute([
                ':next' => $nextCorrelative,
                ':id' => $seriesId,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error actualizando correlativo fiscal.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $data
     */
    public function createSeries(array $data): int
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO series_fiscales (
    tipo_documento, codigo_serie, prefijo, ultimo_correlativo, longitud_relleno,
    es_contingencia, rango_control_desde, rango_control_hasta, activo
) VALUES (
    :tipo_documento, :codigo_serie, :prefijo, 0, :longitud_relleno,
    :es_contingencia, :rango_control_desde, :rango_control_hasta, :activo
)
SQL);
            $stmt->execute([
                ':tipo_documento' => $data['tipo_documento'],
                ':codigo_serie' => $data['codigo_serie'],
                ':prefijo' => $data['prefijo'],
                ':longitud_relleno' => $data['longitud_relleno'],
                ':es_contingencia' => $data['es_contingencia'] ? 1 : 0,
                ':rango_control_desde' => $data['rango_control_desde'],
                ':rango_control_hasta' => $data['rango_control_hasta'],
                ':activo' => $data['activo'] ? 1 : 0,
            ]);
            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            if (($e->errorInfo[1] ?? null) === 1062) {
                throw new DomainException('Ya existe una serie fiscal con ese codigo para ese tipo de documento.', 409, 'DUPLICATE_FISCAL_SERIES');
            }
            throw new RepositoryException('Error creando serie fiscal.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $filters
     * @return list<array<string, mixed>>
     */
    public function listDocuments(array $filters): array
    {
        $conditions = [];
        $params = [];

        if (!empty($filters['tipo_documento'])) {
            $conditions[] = 'df.tipo_documento = :tipo';
            $params[':tipo'] = (string) $filters['tipo_documento'];
        }
        if (!empty($filters['estado_transmision'])) {
            $conditions[] = 'df.estado_transmision = :estado';
            $params[':estado'] = (string) $filters['estado_transmision'];
        }
        if (!empty($filters['desde'])) {
            $conditions[] = 'df.fecha_emision >= :desde';
            $params[':desde'] = (string) $filters['desde'] . ' 00:00:00';
        }
        if (!empty($filters['hasta'])) {
            $conditions[] = 'df.fecha_emision <= :hasta';
            $params[':hasta'] = (string) $filters['hasta'] . ' 23:59:59';
        }

        $where = $conditions !== [] ? 'WHERE ' . implode(' AND ', $conditions) : '';
        $limit = max(1, min(200, (int) ($filters['limite'] ?? 80)));

        try {
            $stmt = $this->pdo->prepare(<<<SQL
SELECT
    df.*,
    sf.codigo_serie,
    u.nombre_completo AS usuario_nombre,
    v.numero_venta
FROM documentos_fiscales df
INNER JOIN series_fiscales sf ON sf.id = df.serie_fiscal_id
INNER JOIN usuarios u ON u.id = df.usuario_id
LEFT JOIN ventas v ON v.id = df.venta_id
{$where}
ORDER BY df.id DESC
LIMIT {$limit}
SQL);
            $stmt->execute($params);
            return array_map([self::class, 'hydrateDocument'], $stmt->fetchAll(PDO::FETCH_ASSOC));
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando documentos fiscales.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findDocumentById(int $id, bool $forUpdate = false): ?array
    {
        $lock = $forUpdate ? ' FOR UPDATE' : '';
        try {
            $stmt = $this->pdo->prepare(<<<SQL
SELECT
    df.*,
    sf.codigo_serie,
    u.nombre_completo AS usuario_nombre,
    v.numero_venta
FROM documentos_fiscales df
INNER JOIN series_fiscales sf ON sf.id = df.serie_fiscal_id
INNER JOIN usuarios u ON u.id = df.usuario_id
LEFT JOIN ventas v ON v.id = df.venta_id
WHERE df.id = :id
LIMIT 1{$lock}
SQL);
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            return $row !== false ? self::hydrateDocument($row) : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando documento fiscal.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findInvoiceBySaleId(int $saleId): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT *
FROM documentos_fiscales
WHERE venta_id = :venta_id
  AND tipo_documento = 'factura'
LIMIT 1
SQL);
            $stmt->execute([':venta_id' => $saleId]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            return $row !== false ? $row : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error verificando factura fiscal de la venta.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $data
     */
    public function insertDocument(array $data): int
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO documentos_fiscales (
    serie_fiscal_id, tipo_documento, numero_documento, numero_control, modalidad,
    estado_transmision, venta_id, nota_credito_id, nota_debito_id,
    documento_origen_id, numero_documento_origen, numero_control_origen,
    cliente_id, cliente_documento, cliente_nombre, tasa_bcv,
    subtotal_ves, exento_ves, base_imponible_general_ves, iva_general_ves,
    base_imponible_reducida_ves, iva_reducido_ves, base_igtf_ves, igtf_ves,
    total_ves, total_usd, motivo_emision, datos_despacho_json,
    proveedor_imprenta, payload_conservacion_json, hash_sha256, fecha_emision, usuario_id
) VALUES (
    :serie_fiscal_id, :tipo_documento, :numero_documento, :numero_control, :modalidad,
    :estado_transmision, :venta_id, :nota_credito_id, :nota_debito_id,
    :documento_origen_id, :numero_documento_origen, :numero_control_origen,
    :cliente_id, :cliente_documento, :cliente_nombre, :tasa_bcv,
    :subtotal_ves, :exento_ves, :base_imponible_general_ves, :iva_general_ves,
    :base_imponible_reducida_ves, :iva_reducido_ves, :base_igtf_ves, :igtf_ves,
    :total_ves, :total_usd, :motivo_emision, :datos_despacho_json,
    :proveedor_imprenta, :payload_conservacion_json, :hash_sha256, :fecha_emision, :usuario_id
)
SQL);
            $stmt->execute([
                ':serie_fiscal_id' => $data['serie_fiscal_id'],
                ':tipo_documento' => $data['tipo_documento'],
                ':numero_documento' => $data['numero_documento'],
                ':numero_control' => $data['numero_control'],
                ':modalidad' => $data['modalidad'],
                ':estado_transmision' => $data['estado_transmision'],
                ':venta_id' => $data['venta_id'],
                ':nota_credito_id' => $data['nota_credito_id'],
                ':nota_debito_id' => $data['nota_debito_id'],
                ':documento_origen_id' => $data['documento_origen_id'],
                ':numero_documento_origen' => $data['numero_documento_origen'],
                ':numero_control_origen' => $data['numero_control_origen'],
                ':cliente_id' => $data['cliente_id'],
                ':cliente_documento' => $data['cliente_documento'],
                ':cliente_nombre' => $data['cliente_nombre'],
                ':tasa_bcv' => $data['tasa_bcv'],
                ':subtotal_ves' => $data['subtotal_ves'],
                ':exento_ves' => $data['exento_ves'],
                ':base_imponible_general_ves' => $data['base_imponible_general_ves'],
                ':iva_general_ves' => $data['iva_general_ves'],
                ':base_imponible_reducida_ves' => $data['base_imponible_reducida_ves'],
                ':iva_reducido_ves' => $data['iva_reducido_ves'],
                ':base_igtf_ves' => $data['base_igtf_ves'],
                ':igtf_ves' => $data['igtf_ves'],
                ':total_ves' => $data['total_ves'],
                ':total_usd' => $data['total_usd'],
                ':motivo_emision' => $data['motivo_emision'],
                ':datos_despacho_json' => $data['datos_despacho_json'],
                ':proveedor_imprenta' => $data['proveedor_imprenta'],
                ':payload_conservacion_json' => $data['payload_conservacion_json'],
                ':hash_sha256' => $data['hash_sha256'],
                ':fecha_emision' => $data['fecha_emision'],
                ':usuario_id' => $data['usuario_id'],
            ]);
            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            if (($e->errorInfo[1] ?? null) === 1062) {
                throw new DomainException('Numero de documento o numero de control fiscal duplicado.', 409, 'DUPLICATE_FISCAL_DOCUMENT');
            }
            throw new RepositoryException('Error registrando documento fiscal.', previous: $e);
        }
    }

    public function updateTransmissionOutcome(
        int $documentId,
        string $status,
        ?string $controlNumber,
        ?string $validationCode,
        ?string $qrUrl,
        ?string $provider,
        int $attempts,
        ?string $lastError,
        ?string $transmittedAt,
    ): void {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE documentos_fiscales
SET estado_transmision = :estado,
    numero_control = COALESCE(:numero_control, numero_control),
    codigo_validacion = :codigo_validacion,
    url_qr_validacion = :url_qr,
    proveedor_imprenta = :proveedor,
    intentos_transmision = :intentos,
    ultimo_error = :ultimo_error,
    transmitido_en = :transmitido_en
WHERE id = :id
SQL);
            $stmt->execute([
                ':estado' => $status,
                ':numero_control' => $controlNumber,
                ':codigo_validacion' => $validationCode,
                ':url_qr' => $qrUrl,
                ':proveedor' => $provider,
                ':intentos' => $attempts,
                ':ultimo_error' => $lastError,
                ':transmitido_en' => $transmittedAt,
                ':id' => $documentId,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error actualizando estado de transmision fiscal.', previous: $e);
        }
    }

    public function insertTransmissionLog(
        int $documentId,
        string $provider,
        int $attemptNumber,
        bool $success,
        ?int $httpStatus,
        ?array $responsePayload,
        ?string $errorMessage,
    ): void {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO transmisiones_fiscales (
    documento_fiscal_id, proveedor, intento_numero, estado, codigo_http, respuesta_json, mensaje_error
) VALUES (
    :doc_id, :proveedor, :intento, :estado, :http, :respuesta, :error
)
SQL);
            $stmt->execute([
                ':doc_id' => $documentId,
                ':proveedor' => $provider,
                ':intento' => $attemptNumber,
                ':estado' => $success ? 'exitoso' : 'fallido',
                ':http' => $httpStatus,
                ':respuesta' => $responsePayload !== null
                    ? json_encode($responsePayload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
                    : null,
                ':error' => $errorMessage !== null ? mb_substr($errorMessage, 0, 255) : null,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error registrando bitacora de transmision fiscal.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listTransmissionsByDocument(int $documentId): array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT id, documento_fiscal_id, proveedor, intento_numero, estado, codigo_http, respuesta_json, mensaje_error, creado_en
FROM transmisiones_fiscales
WHERE documento_fiscal_id = :doc_id
ORDER BY intento_numero DESC, id DESC
SQL);
            $stmt->execute([':doc_id' => $documentId]);
            return array_map(static function (array $row): array {
                $row['id'] = (int) $row['id'];
                $row['documento_fiscal_id'] = (int) $row['documento_fiscal_id'];
                $row['intento_numero'] = (int) $row['intento_numero'];
                $row['codigo_http'] = $row['codigo_http'] !== null ? (int) $row['codigo_http'] : null;
                $row['respuesta'] = $row['respuesta_json'] !== null ? json_decode((string) $row['respuesta_json'], true) : null;
                unset($row['respuesta_json']);
                return $row;
            }, $stmt->fetchAll(PDO::FETCH_ASSOC));
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando bitacora de transmision.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listPendingTransmissionIds(int $limit = 50): array
    {
        $safe = max(1, min(100, $limit));
        try {
            $stmt = $this->pdo->query(<<<SQL
SELECT id
FROM documentos_fiscales
WHERE estado_transmision IN ('error', 'contingencia_pendiente', 'pendiente')
ORDER BY id ASC
LIMIT {$safe}
SQL);
            return $stmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            throw new RepositoryException('Error listando cola de transmision fiscal.', previous: $e);
        }
    }

    /**
     * Consulta documentos fiscales + estado de venta asociada para el Libro de Ventas SENIAT (FIS-04).
     *
     * @return list<array<string, mixed>>
     */
    public function listDocumentsForSalesBook(string $from, string $to): array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    df.*,
    v.estado AS venta_estado
FROM documentos_fiscales df
LEFT JOIN ventas v ON v.id = df.venta_id
WHERE df.fecha_emision >= :desde
  AND df.fecha_emision <= :hasta
ORDER BY df.fecha_emision ASC, df.id ASC
SQL);
            $stmt->execute([
                ':desde' => $from . ' 00:00:00',
                ':hasta' => $to . ' 23:59:59',
            ]);
            return $stmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando Libro de Ventas.', previous: $e);
        }
    }

    /**
     * Consulta retenciones IVA/ISLR recibidas en el periodo para el Libro de Ventas (FIS-04).
     *
     * @return list<array<string, mixed>>
     */
    public function listRetentionsForPeriod(string $from, string $to): array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    r.*,
    CONCAT(c.tipo_documento, '-', c.numero_documento) AS cliente_documento,
    c.nombre AS cliente_nombre
FROM retenciones_recibidas r
INNER JOIN clientes c ON c.id = r.cliente_id
WHERE r.fecha_comprobante >= :desde
  AND r.fecha_comprobante <= :hasta
ORDER BY r.fecha_comprobante ASC, r.id ASC
SQL);
            $stmt->execute([':desde' => $from, ':hasta' => $to]);
            return $stmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando retenciones del periodo.', previous: $e);
        }
    }

    /**
     * Consulta compras registradas en el periodo para el Libro de Compras SENIAT (FIS-04).
     *
     * @return list<array<string, mixed>>
     */
    public function listPurchasesForBook(string $from, string $to): array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    co.*,
    pr.tipo_documento AS proveedor_tipo_documento,
    pr.numero_documento AS proveedor_numero_documento,
    pr.nombre AS proveedor_nombre
FROM compras co
INNER JOIN proveedores pr ON pr.id = co.proveedor_id
WHERE co.fecha_factura >= :desde
  AND co.fecha_factura <= :hasta
ORDER BY co.fecha_factura ASC, co.id ASC
SQL);
            $stmt->execute([':desde' => $from, ':hasta' => $to]);
            return $stmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando Libro de Compras.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listHistoricalArchives(): array
    {
        try {
            $stmt = $this->pdo->query(<<<'SQL'
SELECT
    a.*,
    u.nombre_completo AS creado_por_nombre
FROM archivos_historicos_fiscales a
INNER JOIN usuarios u ON u.id = a.creado_por
ORDER BY a.id DESC
LIMIT 100
SQL);
            return array_map(static function (array $row): array {
                $row['id'] = (int) $row['id'];
                $row['total_documentos'] = (int) $row['total_documentos'];
                $row['tamano_bytes'] = (int) $row['tamano_bytes'];
                $row['cifrado_aes_gcm'] = (bool) $row['cifrado_aes_gcm'];
                $row['manifiesto'] = json_decode((string) $row['manifiesto_json'], true);
                unset($row['manifiesto_json']);
                return $row;
            }, $stmt->fetchAll(PDO::FETCH_ASSOC));
        } catch (PDOException $e) {
            throw new RepositoryException('Error listando archivos historicos fiscales.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findHistoricalArchiveById(int $id): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT a.*, u.nombre_completo AS creado_por_nombre
FROM archivos_historicos_fiscales a
INNER JOIN usuarios u ON u.id = a.creado_por
WHERE a.id = :id
LIMIT 1
SQL);
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($row === false) {
                return null;
            }
            $row['id'] = (int) $row['id'];
            $row['total_documentos'] = (int) $row['total_documentos'];
            $row['tamano_bytes'] = (int) $row['tamano_bytes'];
            $row['cifrado_aes_gcm'] = (bool) $row['cifrado_aes_gcm'];
            $row['manifiesto'] = json_decode((string) $row['manifiesto_json'], true);
            unset($row['manifiesto_json']);
            return $row;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando archivo historico fiscal.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $data
     */
    public function insertHistoricalArchive(array $data): int
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO archivos_historicos_fiscales (
    codigo_archivo, periodo_desde, periodo_hasta, retener_hasta,
    total_documentos, ruta_relativa, tamano_bytes, cifrado_aes_gcm,
    hash_paquete_sha256, manifiesto_json, creado_por
) VALUES (
    :codigo, :desde, :hasta, :retener_hasta,
    :total_docs, :ruta, :tamano, :cifrado,
    :hash_sha256, :manifiesto, :creado_por
)
SQL);
            $stmt->execute([
                ':codigo' => $data['codigo_archivo'],
                ':desde' => $data['periodo_desde'],
                ':hasta' => $data['periodo_hasta'],
                ':retener_hasta' => $data['retener_hasta'],
                ':total_docs' => $data['total_documentos'],
                ':ruta' => $data['ruta_relativa'],
                ':tamano' => $data['tamano_bytes'],
                ':cifrado' => $data['cifrado_aes_gcm'] ? 1 : 0,
                ':hash_sha256' => $data['hash_paquete_sha256'],
                ':manifiesto' => $data['manifiesto_json'],
                ':creado_por' => $data['creado_por'],
            ]);
            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            throw new RepositoryException('Error registrando archivo historico fiscal.', previous: $e);
        }
    }

    public function syncSaleFiscalStatus(int $saleId, string $fiscalStatus, ?string $fiscalNumber): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
UPDATE ventas
SET estado_fiscal = :estado_fiscal,
    numero_factura_fiscal = :numero_factura,
    impreso_fiscal_en = CASE WHEN :estado_fiscal2 = 'impresa' THEN NOW() ELSE impreso_fiscal_en END
WHERE id = :id
SQL);
            $stmt->execute([
                ':estado_fiscal' => $fiscalStatus,
                ':estado_fiscal2' => $fiscalStatus,
                ':numero_factura' => $fiscalNumber,
                ':id' => $saleId,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error actualizando estado fiscal en la venta.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private static function hydrateSeries(array $row): array
    {
        return [
            'id' => (int) $row['id'],
            'tipo_documento' => (string) $row['tipo_documento'],
            'codigo_serie' => (string) $row['codigo_serie'],
            'prefijo' => (string) $row['prefijo'],
            'ultimo_correlativo' => (int) $row['ultimo_correlativo'],
            'longitud_relleno' => (int) $row['longitud_relleno'],
            'es_contingencia' => (bool) $row['es_contingencia'],
            'rango_control_desde' => $row['rango_control_desde'],
            'rango_control_hasta' => $row['rango_control_hasta'],
            'activo' => (bool) $row['activo'],
        ];
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private static function hydrateDocument(array $row): array
    {
        $row['id'] = (int) $row['id'];
        $row['serie_fiscal_id'] = (int) $row['serie_fiscal_id'];
        $row['venta_id'] = $row['venta_id'] !== null ? (int) $row['venta_id'] : null;
        $row['nota_credito_id'] = $row['nota_credito_id'] !== null ? (int) $row['nota_credito_id'] : null;
        $row['nota_debito_id'] = $row['nota_debito_id'] !== null ? (int) $row['nota_debito_id'] : null;
        $row['documento_origen_id'] = $row['documento_origen_id'] !== null ? (int) $row['documento_origen_id'] : null;
        $row['cliente_id'] = $row['cliente_id'] !== null ? (int) $row['cliente_id'] : null;
        $row['usuario_id'] = (int) $row['usuario_id'];
        $row['intentos_transmision'] = (int) $row['intentos_transmision'];
        $row['datos_despacho'] = $row['datos_despacho_json'] !== null
            ? json_decode((string) $row['datos_despacho_json'], true)
            : null;
        $row['payload_conservacion'] = json_decode((string) $row['payload_conservacion_json'], true);
        unset($row['datos_despacho_json'], $row['payload_conservacion_json']);
        return $row;
    }
}
