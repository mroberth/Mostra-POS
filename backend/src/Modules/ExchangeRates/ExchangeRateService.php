<?php

declare(strict_types=1);

namespace PosCore\Modules\ExchangeRates;

use DateTimeImmutable;
use InvalidArgumentException;
use PDO;
use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Core\Money\Decimal;
use PosCore\Modules\Settings\SettingsRepository;
use Throwable;

final class ExchangeRateService
{
    public const string MAX_RATE_VES = '9999999999.9999';
    public const int DEFAULT_STALE_HOURS = 24;

    /** @var list<string> */
    public const array ALLOWED_CURRENCIES = ['USD', 'EUR'];

    public static function normalizeCurrencyCode(mixed $raw): string
    {
        $code = strtoupper(trim((string) ($raw ?? 'USD')));
        if ($code === '') {
            return 'USD';
        }
        if (!in_array($code, self::ALLOWED_CURRENCIES, true)) {
            throw new ValidationException('Moneda no soportada.', [
                'codigo_moneda' => 'Usa "USD" o "EUR".',
            ]);
        }
        return $code;
    }

    public function __construct(
        private readonly PDO $pdo,
        private readonly ExchangeRateRepository $rateRepo,
        private readonly AuditLogger $auditLogger,
        private readonly BcvRateFetcher $bcvFetcher,
        private readonly ?SettingsRepository $settingsRepo = null,
    ) {}

    /**
     * @return array<string, mixed>|null
     */
    public function getActive(string $currencyCode = 'USD'): ?array
    {
        $currency = self::normalizeCurrencyCode($currencyCode);
        $active = $this->rateRepo->getActiveRate($currency);
        if ($active === null) {
            return null;
        }

        $thresholdHours = self::DEFAULT_STALE_HOURS;
        if ($this->settingsRepo !== null) {
            $settings = $this->settingsRepo->getByKeys(['tasas.alerta_horas_vencimiento']);
            $raw = trim((string) ($settings['tasas.alerta_horas_vencimiento'] ?? '24'));
            if (preg_match('/^\d+$/', $raw) === 1) {
                $parsed = (int) $raw;
                if ($parsed >= 1 && $parsed <= 168) {
                    $thresholdHours = $parsed;
                }
            }
        }

        return self::evaluateRateFreshness($active, $thresholdHours);
    }

    /**
     * Nucleo puro (testeable sin BD): evalua si la tasa BCV supero el umbral de horas sin actualizar.
     *
     * @param array<string, mixed> $rate
     * @return array<string, mixed>
     */
    public static function evaluateRateFreshness(
        array $rate,
        int $thresholdHours = self::DEFAULT_STALE_HOURS,
        ?DateTimeImmutable $now = null,
    ): array {
        $safeThreshold = max(1, min(168, $thresholdHours));
        $clock = $now ?? new DateTimeImmutable('now');
        $createdRaw = trim((string) ($rate['creado_en'] ?? ''));

        $hoursElapsed = 0;
        if ($createdRaw !== '') {
            try {
                $createdAt = new DateTimeImmutable($createdRaw);
                $diffSeconds = max(0, $clock->getTimestamp() - $createdAt->getTimestamp());
                $hoursElapsed = intdiv($diffSeconds, 3600);
            } catch (Throwable) {
                $hoursElapsed = 0;
            }
        }

        $rate['horas_sin_actualizar'] = $hoursElapsed;
        $rate['umbral_alerta_horas'] = $safeThreshold;
        $rate['esta_vencida'] = $hoursElapsed >= $safeThreshold;

        return $rate;
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function getHistory(int $limit = 30, string $currencyCode = 'USD', int $offset = 0): array
    {
        return $this->rateRepo->getHistory($limit, self::normalizeCurrencyCode($currencyCode), $offset);
    }

    /**
     * @return array{items: list<array<string, mixed>>, total: int, limite: int, desplazamiento: int}
     */
    public function getHistoryPaged(int $limit = 30, int $offset = 0, string $currencyCode = 'USD'): array
    {
        $currency = self::normalizeCurrencyCode($currencyCode);
        $safeLimit = max(1, min(200, $limit));
        $safeOffset = max(0, $offset);
        return [
            'items' => $this->rateRepo->getHistory($safeLimit, $currency, $safeOffset),
            'total' => $this->rateRepo->countHistory($currency),
            'limite' => $safeLimit,
            'desplazamiento' => $safeOffset,
        ];
    }

    /**
     * Parsea tasa en formato venezolano (1.250,45 / 52,1893) o punto decimal (52.1893).
     * Rechaza multiples puntos sin coma, > 4 decimales, <= 0 y overflow DECIMAL(14,4).
     */
    public static function parseStrictRate(string $raw): string
    {
        $clean = trim($raw);
        if ($clean === '') {
            throw new InvalidArgumentException('Ingresa la tasa oficial en bolivares por 1 USD.');
        }

        if (str_contains($clean, ',')) {
            if (preg_match('/^\d{1,3}(\.\d{3})*(,\d+)?$|^\d+(,\d+)?$/', $clean) !== 1) {
                throw new InvalidArgumentException('Usa un formato valido (ej. 52,1893 o 1.250,45).');
            }
            $clean = str_replace('.', '', $clean);
            $clean = str_replace(',', '.', $clean);
        } elseif (substr_count($clean, '.') > 1) {
            throw new InvalidArgumentException('Usa coma para decimales cuando incluyas miles (ej. 1.250,45).');
        }

        Decimal::validateDecimal($clean);
        Decimal::assertMaxScale($clean, Decimal::RATE_SCALE);
        $normalized = Decimal::roundHalfUp($clean, Decimal::RATE_SCALE);

        if (!Decimal::isPositive($normalized, Decimal::RATE_SCALE)) {
            throw new InvalidArgumentException('La tasa BCV debe ser estrictamente mayor a cero.');
        }
        if (Decimal::greaterThan($normalized, self::MAX_RATE_VES, Decimal::RATE_SCALE)) {
            throw new InvalidArgumentException('La tasa BCV excede el maximo permitido.');
        }

        return $normalized;
    }

    public static function isValidEffectiveDate(string $date): bool
    {
        $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $date);
        return $parsed !== false && $parsed->format('Y-m-d') === $date;
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function registerManualRate(array $payload, array $actor, string $ip): array
    {
        $currency = self::normalizeCurrencyCode($payload['codigo_moneda'] ?? 'USD');
        $rawRate = (string) ($payload['tasa_ves'] ?? '');
        $effectiveDate = trim((string) ($payload['fecha_vigencia'] ?? (new DateTimeImmutable('today'))->format('Y-m-d')));

        $errors = [];
        $normalizedRate = '';
        try {
            $normalizedRate = self::parseStrictRate($rawRate);
        } catch (InvalidArgumentException $e) {
            $errors['tasa_ves'] = $e->getMessage();
        }

        if (!self::isValidEffectiveDate($effectiveDate)) {
            $errors['fecha_vigencia'] = 'La fecha de vigencia no es una fecha valida (AAAA-MM-DD).';
        }

        if ($errors !== []) {
            throw new ValidationException('Revisa los datos de la tasa de cambio.', $errors);
        }

        return $this->persistNewRate(
            currencyCode: $currency,
            rateVes: $normalizedRate,
            origin: 'manual',
            effectiveDate: $effectiveDate,
            actor: $actor,
            ip: $ip,
            skipIfUnchanged: true,
        );
    }

    /**
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function syncFromBcv(array $actor, string $ip, string $currencyCode = 'USD'): array
    {
        $currency = self::normalizeCurrencyCode($currencyCode);
        $fetched = $this->bcvFetcher->fetchOfficialRate($currency);

        $saved = $this->persistNewRate(
            currencyCode: $currency,
            rateVes: $fetched['tasa_ves'],
            origin: 'bcv_auto',
            effectiveDate: $fetched['fecha_vigencia'],
            actor: $actor,
            ip: $ip,
            apiSource: $fetched['fuente_api'],
            skipIfUnchanged: true,
        );
        $saved['fuente_api'] = $fetched['fuente_api'];
        return $saved;
    }

    /**
     * Historial inmutable con regla viernes-domingo:
     * - Si fecha_vigencia > hoy (ej. viernes tarde publicando tasa del lunes), se guarda programada
     *   sin desactivar la tasa vigente de hoy.
     * - Si fecha_vigencia < hoy, se guarda como historica (activo = 0) sin pisar la vigente.
     * - Si fecha_vigencia === hoy, reemplaza las tasas activas <= hoy conservando futuras programadas.
     *
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    private function persistNewRate(
        string $currencyCode,
        string $rateVes,
        string $origin,
        string $effectiveDate,
        array $actor,
        string $ip,
        ?string $apiSource = null,
        bool $skipIfUnchanged = false,
    ): array {
        $today = (new DateTimeImmutable('today'))->format('Y-m-d');
        $isFuture = $effectiveDate > $today;
        $isPast = $effectiveDate < $today;

        $this->pdo->beginTransaction();
        try {
            $previous = $this->rateRepo->lockActiveRateForUpdate($currencyCode, $today);

            // Evitar filas duplicadas al sincronizar varias veces la misma moneda + fecha + monto
            if ($skipIfUnchanged && !$isPast) {
                $sameDate = $this->rateRepo->findActiveByCurrencyAndDate($currencyCode, $effectiveDate);
                if (
                    $sameDate !== null
                    && Decimal::compare((string) $sameDate['tasa_ves'], $rateVes, Decimal::RATE_SCALE) === 0
                ) {
                    $this->pdo->commit();
                    $sameDate['programada'] = $isFuture;
                    $sameDate['activo'] = !$isFuture;
                    $sameDate['sin_cambios'] = true;
                    return $sameDate;
                }
            }

            $insertAsActive = !$isPast;
            if ($isFuture) {
                $this->rateRepo->deactivateRatesUpToDate($currencyCode, $effectiveDate, true);
            } elseif (!$isPast) {
                $this->rateRepo->deactivateRatesUpToDate($currencyCode, $today, false);
            }

            $newId = $this->rateRepo->insertRate(
                currencyCode: $currencyCode,
                rateVes: $rateVes,
                origin: $origin,
                effectiveDate: $effectiveDate,
                createdBy: (int) $actor['id'],
                active: $insertAsActive,
            );
            $created = $this->rateRepo->findById($newId);
            if ($created !== null) {
                $created['programada'] = $isFuture;
                $created['activo'] = !$isPast && !$isFuture;
            }

            $auditAfter = $created;
            if ($auditAfter !== null && $apiSource !== null) {
                $auditAfter['fuente_api'] = $apiSource;
            }

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: $isFuture ? 'tasa.programar' : ($isPast ? 'tasa.historica' : 'tasa.actualizar'),
                entityType: 'tasas_cambio',
                entityId: $newId,
                before: $previous,
                after: $auditAfter,
                ipAddress: $ip,
            );
            $this->pdo->commit();

            return $created ?? [];
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }
}
