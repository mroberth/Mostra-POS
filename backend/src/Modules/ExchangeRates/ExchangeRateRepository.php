<?php

declare(strict_types=1);

namespace PosCore\Modules\ExchangeRates;

use DateTimeImmutable;
use PDO;
use PDOException;
use PosCore\Core\Exceptions\RepositoryException;

final class ExchangeRateRepository
{
    public function __construct(private readonly PDO $pdo) {}

    /**
     * Devuelve la tasa vigente efectiva para la fecha indicada (por defecto hoy).
     * Respeta la regla viernes-domingo: tasas futuras programadas (ej. Fecha Valor del lunes)
     * no reemplazan la tasa vigente hasta que llegue su fecha.
     *
     * @return array<string, mixed>|null
     */
    public function getActiveRate(string $currencyCode = 'USD', ?string $asOfDate = null): ?array
    {
        $targetDate = $asOfDate ?? (new DateTimeImmutable('today'))->format('Y-m-d');

        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    tc.id,
    tc.codigo_moneda,
    tc.tasa_ves,
    tc.origen,
    tc.fecha_vigencia,
    tc.activo,
    tc.creado_por,
    tc.creado_en,
    u.nombre_completo AS creado_por_nombre
FROM tasas_cambio tc
LEFT JOIN usuarios u ON u.id = tc.creado_por
WHERE tc.codigo_moneda = :codigo_moneda
  AND tc.activo = 1
  AND tc.fecha_vigencia <= :as_of_date
ORDER BY tc.fecha_vigencia DESC, tc.creado_en DESC, tc.id DESC
LIMIT 1
SQL);
            $stmt->execute([
                ':codigo_moneda' => $currencyCode,
                ':as_of_date' => $targetDate,
            ]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            return $row !== false ? self::hydrate($row, $targetDate) : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando la tasa de cambio vigente.', previous: $e);
        }
    }

    /**
     * Bloquea filas activas de la moneda dentro de una transaccion para evitar carreras concurrentes.
     *
     * @return array<string, mixed>|null
     */
    public function lockActiveRateForUpdate(string $currencyCode = 'USD', ?string $asOfDate = null): ?array
    {
        $targetDate = $asOfDate ?? (new DateTimeImmutable('today'))->format('Y-m-d');

        try {
            $lockStmt = $this->pdo->prepare(
                'SELECT id FROM tasas_cambio WHERE codigo_moneda = :codigo_moneda AND activo = 1 FOR UPDATE',
            );
            $lockStmt->execute([':codigo_moneda' => $currencyCode]);
            $lockStmt->fetchAll();

            return $this->getActiveRate($currencyCode, $targetDate);
        } catch (PDOException $e) {
            throw new RepositoryException('Error bloqueando tasas activas.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function getHistory(int $limit = 30, string $currencyCode = 'USD', int $offset = 0): array
    {
        $safeLimit = max(1, min(200, $limit));
        $safeOffset = max(0, $offset);
        $today = (new DateTimeImmutable('today'))->format('Y-m-d');

        try {
            $stmt = $this->pdo->prepare(<<<SQL
SELECT
    tc.id,
    tc.codigo_moneda,
    tc.tasa_ves,
    tc.origen,
    tc.fecha_vigencia,
    tc.activo,
    tc.creado_por,
    tc.creado_en,
    u.nombre_completo AS creado_por_nombre
FROM tasas_cambio tc
LEFT JOIN usuarios u ON u.id = tc.creado_por
WHERE tc.codigo_moneda = :codigo_moneda
ORDER BY tc.fecha_vigencia DESC, tc.creado_en DESC, tc.id DESC
LIMIT {$safeLimit} OFFSET {$safeOffset}
SQL);
            $stmt->execute([':codigo_moneda' => $currencyCode]);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            $active = $this->getActiveRate($currencyCode, $today);
            $activeId = $active !== null ? (int) $active['id'] : null;

            return array_map(
                static fn(array $row): array => self::hydrate($row, $today, $activeId),
                $rows,
            );
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando el historial de tasas de cambio.', previous: $e);
        }
    }

    public function countHistory(string $currencyCode = 'USD'): int
    {
        try {
            $stmt = $this->pdo->prepare('SELECT COUNT(*) FROM tasas_cambio WHERE codigo_moneda = :codigo_moneda');
            $stmt->execute([':codigo_moneda' => $currencyCode]);
            return (int) $stmt->fetchColumn();
        } catch (PDOException $e) {
            throw new RepositoryException('Error contando historial de tasas de cambio.', previous: $e);
        }
    }

    /**
     * Busca la tasa activa exacta para una moneda y fecha de vigencia (util para evitar duplicados al sincronizar).
     *
     * @return array<string, mixed>|null
     */
    public function findActiveByCurrencyAndDate(string $currencyCode, string $effectiveDate): ?array
    {
        $today = (new DateTimeImmutable('today'))->format('Y-m-d');
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    tc.id,
    tc.codigo_moneda,
    tc.tasa_ves,
    tc.origen,
    tc.fecha_vigencia,
    tc.activo,
    tc.creado_por,
    tc.creado_en,
    u.nombre_completo AS creado_por_nombre
FROM tasas_cambio tc
LEFT JOIN usuarios u ON u.id = tc.creado_por
WHERE tc.codigo_moneda = :codigo_moneda
  AND tc.fecha_vigencia = :fecha_vigencia
  AND tc.activo = 1
ORDER BY tc.id DESC
LIMIT 1
SQL);
            $stmt->execute([
                ':codigo_moneda' => $currencyCode,
                ':fecha_vigencia' => $effectiveDate,
            ]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            return $row !== false ? self::hydrate($row, $today) : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando tasa activa por fecha.', previous: $e);
        }
    }

    /**
     * Desactiva solo tasas activas con fecha_vigencia <= $effectiveDate (o exacta si es futura),
     * preservando intactas las tasas programadas futuras.
     */
    public function deactivateRatesUpToDate(string $currencyCode, string $effectiveDate, bool $onlyExactDate = false): void
    {
        try {
            $sql = $onlyExactDate
                ? 'UPDATE tasas_cambio SET activo = 0 WHERE codigo_moneda = :codigo_moneda AND activo = 1 AND fecha_vigencia = :effective_date'
                : 'UPDATE tasas_cambio SET activo = 0 WHERE codigo_moneda = :codigo_moneda AND activo = 1 AND fecha_vigencia <= :effective_date';
            $stmt = $this->pdo->prepare($sql);
            $stmt->execute([
                ':codigo_moneda' => $currencyCode,
                ':effective_date' => $effectiveDate,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error desactivando tasa de cambio previa.', previous: $e);
        }
    }

    public function insertRate(
        string $currencyCode,
        string $rateVes,
        string $origin,
        string $effectiveDate,
        ?int $createdBy,
        bool $active = true,
    ): int {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO tasas_cambio (codigo_moneda, tasa_ves, origen, fecha_vigencia, activo, creado_por)
VALUES (:codigo_moneda, :tasa_ves, :origen, :fecha_vigencia, :activo, :creado_por)
SQL);
            $stmt->execute([
                ':codigo_moneda' => $currencyCode,
                ':tasa_ves' => $rateVes,
                ':origen' => $origin,
                ':fecha_vigencia' => $effectiveDate,
                ':activo' => $active ? 1 : 0,
                ':creado_por' => $createdBy,
            ]);

            return (int) $this->pdo->lastInsertId();
        } catch (PDOException $e) {
            throw new RepositoryException('Error guardando la nueva tasa de cambio.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findById(int $id): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    tc.id,
    tc.codigo_moneda,
    tc.tasa_ves,
    tc.origen,
    tc.fecha_vigencia,
    tc.activo,
    tc.creado_por,
    tc.creado_en,
    u.nombre_completo AS creado_por_nombre
FROM tasas_cambio tc
LEFT JOIN usuarios u ON u.id = tc.creado_por
WHERE tc.id = :id
LIMIT 1
SQL);
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            return $row !== false ? self::hydrate($row) : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando tasa de cambio por identificador.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private static function hydrate(array $row, ?string $today = null, ?int $activeId = null): array
    {
        $refDate = $today ?? (new DateTimeImmutable('today'))->format('Y-m-d');
        $effectiveDate = (string) $row['fecha_vigencia'];
        $rawActive = (bool) $row['activo'];
        $isScheduled = $rawActive && $effectiveDate > $refDate;
        $isCurrentEffective = $rawActive && !$isScheduled && ($activeId === null || (int) $row['id'] === $activeId);

        return [
            'id' => (int) $row['id'],
            'codigo_moneda' => (string) $row['codigo_moneda'],
            'tasa_ves' => (string) $row['tasa_ves'],
            'origen' => (string) $row['origen'],
            'fecha_vigencia' => $effectiveDate,
            'activo' => $isCurrentEffective,
            'programada' => $isScheduled,
            'creado_por' => $row['creado_por'] !== null ? (int) $row['creado_por'] : null,
            'creado_por_nombre' => $row['creado_por_nombre'],
            'creado_en' => (string) $row['creado_en'],
        ];
    }
}
