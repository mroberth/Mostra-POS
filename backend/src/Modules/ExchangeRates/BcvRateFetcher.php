<?php

declare(strict_types=1);

namespace PosCore\Modules\ExchangeRates;

use DateTimeImmutable;
use InvalidArgumentException;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Money\Decimal;

/**
 * Cliente liviano para consulta automatica de tasa oficial USD/VES del BCV.
 * Disenado con timeout corto y fallo controlado para no afectar operacion offline en LAN.
 */
final class BcvRateFetcher
{
    private const string BCV_URL = 'https://www.bcv.org.ve/';

    /**
     * @return array{tasa_ves: string, fecha_vigencia: string}
     */
    public function fetchOfficialUsdRate(): array
    {
        if (!function_exists('curl_init')) {
            throw new DomainException(
                message: 'La extension cURL no esta disponible para consultar el BCV. Registra la tasa manualmente.',
                httpStatus: 503,
                errorCode: 'BCV_FETCH_UNAVAILABLE',
            );
        }

        $ch = curl_init(self::BCV_URL);
        if ($ch === false) {
            throw new DomainException(
                message: 'No fue posible inicializar la consulta al BCV. Registra la tasa manualmente.',
                httpStatus: 503,
                errorCode: 'BCV_FETCH_UNAVAILABLE',
            );
        }

        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 3,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_CONNECTTIMEOUT => 4,
            CURLOPT_TIMEOUT => 6,
            CURLOPT_USERAGENT => 'Mostra/1.0 (LAN BCV Sync)',
            // Mantener verificacion TLS estricta; si el host Linux no incluye la cadena intermedia del BCV, instalarla en el trust store del sistema.
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
        ]);

        $html = curl_exec($ch);
        $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlErr = curl_error($ch);

        if (!is_string($html) || $html === '' || $httpCode >= 400) {
            throw new DomainException(
                message: 'No hay acceso al portal del BCV en este momento. Puedes continuar operando registrando la tasa manualmente.',
                httpStatus: 503,
                errorCode: 'BCV_FETCH_UNAVAILABLE',
                details: ['http_code' => $httpCode, 'transport_error' => $curlErr !== '' ? $curlErr : null],
            );
        }

        $parsedRate = self::parseUsdRateFromBcvHtml($html);
        if ($parsedRate === null) {
            throw new DomainException(
                message: 'El formato publicado por el BCV no pudo interpretarse automaticamente. Registra la tasa manualmente.',
                httpStatus: 502,
                errorCode: 'BCV_PARSE_FAILED',
            );
        }

        $effectiveDate = self::parseFechaValorFromBcvHtml($html) ?? (new DateTimeImmutable('today'))->format('Y-m-d');

        return [
            'tasa_ves' => $parsedRate,
            'fecha_vigencia' => $effectiveDate,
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
