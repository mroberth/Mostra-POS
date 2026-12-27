<?php

declare(strict_types=1);

namespace PosCore\Modules\ExchangeRates;

use DateTimeImmutable;
use DateTimeZone;
use InvalidArgumentException;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Money\Decimal;

/**
 * Cliente para consulta automatica de tasas oficiales (USD / EUR) en Venezuela:
 * - Fuente principal: DolarApi Venezuela (https://ve.dolarapi.com/v1, JSON abierto sobre CDN).
 * - Respaldo automatico: portal oficial del BCV (https://www.bcv.org.ve/).
 * Mantiene verificacion TLS estricta y fallo controlado para operacion offline en LAN.
 */
final class BcvRateFetcher
{
    public const string DOLARAPI_BASE_URL = 'https://ve.dolarapi.com/v1';
    public const string BCV_URL = 'https://www.bcv.org.ve/';

    /** @var array<string, string> */
    private const array DOLARAPI_PATHS = [
        'USD' => '/dolares/oficial',
        'EUR' => '/euros/oficial',
    ];

    /**
     * @param (callable(string): array{body: string|false, http_code: int, error: string})|null $httpClient
     */
    public function __construct(
        private readonly mixed $httpClient = null,
    ) {}

    /**
     * @return array{codigo_moneda: string, tasa_ves: string, fecha_vigencia: string, fuente_api: string}
     */
    public function fetchOfficialUsdRate(): array
    {
        return $this->fetchOfficialRate('USD');
    }

    /**
     * Consulta la tasa oficial (USD o EUR): DolarApi como principal, BCV directo como respaldo.
     *
     * @return array{codigo_moneda: string, tasa_ves: string, fecha_vigencia: string, fuente_api: string}
     */
    public function fetchOfficialRate(string $currencyCode = 'USD'): array
    {
        $currency = strtoupper(trim($currencyCode));
        if (!isset(self::DOLARAPI_PATHS[$currency])) {
            throw new InvalidArgumentException(sprintf('Moneda no soportada para sincronizacion: %s.', $currency));
        }

        // 1. Fuente principal: DolarApi Venezuela
        $dolarApiUrl = self::DOLARAPI_BASE_URL . self::DOLARAPI_PATHS[$currency];
        $dolarApiError = null;

        $primary = $this->httpGet($dolarApiUrl, 'application/json');
        $dolarApiHttpCode = $primary['http_code'];
        if (is_string($primary['body']) && $primary['body'] !== '' && $primary['http_code'] >= 200 && $primary['http_code'] < 400) {
            $parsed = self::parseDolarApiJson($primary['body'], $currency);
            if ($parsed !== null) {
                return [
                    'codigo_moneda' => $currency,
                    'tasa_ves' => $parsed['tasa_ves'],
                    'fecha_vigencia' => $parsed['fecha_vigencia'],
                    'fuente_api' => 'dolarapi',
                ];
            }
            $dolarApiError = 'Respuesta JSON inesperada de DolarApi.';
        } else {
            $dolarApiError = $primary['error'] !== ''
                ? $primary['error']
                : sprintf('HTTP %d desde DolarApi.', $primary['http_code']);
        }

        // 2. Respaldo automatico: portal oficial del BCV
        $fallback = $this->httpGet(self::BCV_URL, 'text/html');
        if (is_string($fallback['body']) && $fallback['body'] !== '' && $fallback['http_code'] >= 200 && $fallback['http_code'] < 400) {
            $parsedRate = $currency === 'EUR'
                ? self::parseEuroRateFromBcvHtml($fallback['body'])
                : self::parseUsdRateFromBcvHtml($fallback['body']);
            if ($parsedRate !== null) {
                $effectiveDate = self::parseFechaValorFromBcvHtml($fallback['body'])
                    ?? (new DateTimeImmutable('today'))->format('Y-m-d');
                return [
                    'codigo_moneda' => $currency,
                    'tasa_ves' => $parsedRate,
                    'fecha_vigencia' => $effectiveDate,
                    'fuente_api' => 'bcv_directo',
                ];
            }
            $bcvError = 'El HTML del BCV no pudo interpretarse.';
        } else {
            $bcvError = $fallback['error'] !== ''
                ? $fallback['error']
                : sprintf('HTTP %d desde BCV.', $fallback['http_code']);
        }

        throw new DomainException(
            message: sprintf(
                'No hay acceso a las fuentes automaticas de tasa %s en este momento. Puedes continuar operando registrando la tasa manualmente.',
                $currency,
            ),
            httpStatus: 503,
            errorCode: 'BCV_FETCH_UNAVAILABLE',
            details: [
                'moneda' => $currency,
                'dolarapi_http_code' => $dolarApiHttpCode,
                'dolarapi_error' => $dolarApiError,
                'bcv_http_code' => $fallback['http_code'],
                'bcv_error' => $bcvError,
            ],
        );
    }

    /**
     * Parsea el JSON oficial de DolarApi Venezuela preservando precision decimal exacta (sin float).
     *
     * @return array{tasa_ves: string, fecha_vigencia: string}|null
     */
    public static function parseDolarApiJson(string $json, string $expectedCurrency = 'USD'): ?array
    {
        $decoded = json_decode($json, true);
        if (!is_array($decoded)) {
            return null;
        }

        $expected = strtoupper(trim($expectedCurrency));
        if (isset($decoded['moneda']) && is_string($decoded['moneda'])) {
            $actual = strtoupper(trim($decoded['moneda']));
            if ($actual !== '' && $actual !== $expected) {
                return null;
            }
        }

        // Extraer el token numerico crudo de "promedio" para evitar imprecision de punto flotante
        $rawPromedio = null;
        if (preg_match('/"promedio"\s*:\s*"?([0-9]+(?:\.[0-9]+)?)"?/', $json, $m) === 1) {
            $rawPromedio = $m[1];
        } elseif (isset($decoded['promedio']) && is_string($decoded['promedio'])) {
            $rawPromedio = trim($decoded['promedio']);
        } elseif (isset($decoded['promedio']) && (is_int($decoded['promedio']) || is_float($decoded['promedio']))) {
            $rawPromedio = sprintf('%.8F', (float) $decoded['promedio']);
        }

        if ($rawPromedio === null) {
            return null;
        }

        $normalized = self::normalizeVenezuelanRateString($rawPromedio);
        if ($normalized === null) {
            return null;
        }

        $effectiveDate = self::parseDolarApiDate(
            isset($decoded['fechaActualizacion']) && is_string($decoded['fechaActualizacion'])
                ? $decoded['fechaActualizacion']
                : null,
        );

        return [
            'tasa_ves' => $normalized,
            'fecha_vigencia' => $effectiveDate,
        ];
    }

    private static function parseDolarApiDate(?string $rawDate): string
    {
        $tz = new DateTimeZone('America/Caracas');
        $today = (new DateTimeImmutable('today', $tz))->format('Y-m-d');
        if ($rawDate === null || trim($rawDate) === '') {
            return $today;
        }

        try {
            $dt = new DateTimeImmutable(trim($rawDate));
            return $dt->setTimezone($tz)->format('Y-m-d');
        } catch (\Throwable) {
            return $today;
        }
    }

    /**
     * @return array{body: string|false, http_code: int, error: string}
     */
    private function httpGet(string $url, string $accept): array
    {
        if (is_callable($this->httpClient)) {
            /** @var array{body: string|false, http_code: int, error: string} */
            return ($this->httpClient)($url);
        }

        if (!function_exists('curl_init')) {
            return [
                'body' => false,
                'http_code' => 0,
                'error' => 'La extension cURL no esta disponible.',
            ];
        }

        $ch = curl_init($url);
        if ($ch === false) {
            return [
                'body' => false,
                'http_code' => 0,
                'error' => 'No fue posible inicializar cURL.',
            ];
        }

        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 3,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_CONNECTTIMEOUT => 4,
            CURLOPT_TIMEOUT => 6,
            CURLOPT_HTTPHEADER => ["Accept: {$accept}"],
            CURLOPT_USERAGENT => 'Mostra/1.0 (LAN Exchange Sync)',
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
        ]);

        $body = curl_exec($ch);
        $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $error = curl_error($ch);

        return [
            'body' => is_string($body) ? $body : false,
            'http_code' => $httpCode,
            'error' => $error,
        ];
    }

    /**
     * Extrae la Fecha Valor oficial publicada por el BCV (ej. "Fecha Valor: Lunes, 28 Diciembre 2026" o DD/MM/AAAA).
     */
    public static function parseFechaValorFromBcvHtml(string $html): ?string
    {
        if (preg_match('/Fecha\s+Valor[\s\S]{0,200}?content=["\'](\d{4}-\d{2}-\d{2})/i', $html, $isoMatch) === 1) {
            return self::isValidIsoDate($isoMatch[1]) ? $isoMatch[1] : null;
        }

        if (preg_match('/Fecha\s+Valor[\s\S]{0,250}?(\d{1,2})\s+([A-Za-zÁÉÍÓÚáéíóú]+)\s+(\d{4})/iu', $html, $esMatch) === 1) {
            $months = [
                'enero' => 1, 'febrero' => 2, 'marzo' => 3, 'abril' => 4,
                'mayo' => 5, 'junio' => 6, 'julio' => 7, 'agosto' => 8,
                'septiembre' => 9, 'setiembre' => 9, 'octubre' => 10, 'noviembre' => 11, 'diciembre' => 12,
            ];
            $monthName = mb_strtolower(trim($esMatch[2]));
            if (isset($months[$monthName])) {
                $day = (int) $esMatch[1];
                $month = $months[$monthName];
                $year = (int) $esMatch[3];
                if (checkdate($month, $day, $year)) {
                    return sprintf('%04d-%02d-%02d', $year, $month, $day);
                }
            }
        }

        if (preg_match('/Fecha\s+Valor[\s\S]{0,200}?(\d{2})\/(\d{2})\/(\d{4})/i', $html, $slashMatch) === 1) {
            $day = (int) $slashMatch[1];
            $month = (int) $slashMatch[2];
            $year = (int) $slashMatch[3];
            if (checkdate($month, $day, $year)) {
                return sprintf('%04d-%02d-%02d', $year, $month, $day);
            }
        }

        return null;
    }

    private static function isValidIsoDate(string $date): bool
    {
        $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $date);
        return $parsed !== false && $parsed->format('Y-m-d') === $date;
    }

    /**
     * Extrae y normaliza la tasa USD desde el bloque id="dolar" del HTML oficial del BCV.
     */
    public static function parseUsdRateFromBcvHtml(string $html): ?string
    {
        if (preg_match('/id=["\']dolar["\'][\s\S]{0,1200}?<strong>\s*([0-9.,]+)\s*<\/strong>/i', $html, $matches) !== 1) {
            return null;
        }

        return self::normalizeVenezuelanRateString($matches[1]);
    }

    /**
     * Extrae y normaliza la tasa EUR desde el bloque id="euro" del HTML oficial del BCV.
     */
    public static function parseEuroRateFromBcvHtml(string $html): ?string
    {
        if (preg_match('/id=["\']euro["\'][\s\S]{0,1200}?<strong>\s*([0-9.,]+)\s*<\/strong>/i', $html, $matches) !== 1) {
            return null;
        }

        return self::normalizeVenezuelanRateString($matches[1]);
    }

    public static function normalizeVenezuelanRateString(string $raw): ?string
    {
        $clean = trim($raw);
        if ($clean === '') {
            return null;
        }

        // En formato venezolano (ej. "52,18930000" o "1.250,4500"): coma es decimal y punto es miles
        if (str_contains($clean, ',')) {
            if (preg_match('/^\d{1,3}(\.\d{3})*(,\d+)?$|^\d+(,\d+)?$/', $clean) !== 1) {
                return null;
            }
            $clean = str_replace('.', '', $clean);
            $clean = str_replace(',', '.', $clean);
        } elseif (substr_count($clean, '.') > 1) {
            return null;
        }

        try {
            Decimal::validateDecimal($clean);
            if (!Decimal::isPositive($clean, 6)) {
                return null;
            }
            return Decimal::roundHalfUp($clean, Decimal::RATE_SCALE);
        } catch (InvalidArgumentException) {
            return null;
        }
    }
}
