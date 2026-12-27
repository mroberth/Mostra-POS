<?php

declare(strict_types=1);

namespace PosCore\Modules\Fiscal;

use InvalidArgumentException;
use PosCore\Core\Money\Decimal;

/**
 * Nucleo puro fiscal (testeable sin BD, 100% bcmath):
 * - Formateo de correlativos fiscales sin saltos (FIS-01).
 * - Clasificacion exacta de bases por alicuota SENIAT (Exento, General 16%, Reducido 8%) e IGTF.
 * - Validacion de rangos de talonarios fisicos de contingencia (FIS-03).
 * - Generacion de payload canonico y huella SHA-256 de conservacion digital (SNAT/2024/000102).
 */
final class FiscalDocumentBuilder
{
    public const array ALLOWED_DOC_TYPES = [
        'factura',
        'nota_credito',
        'nota_debito',
        'guia_despacho',
    ];

    public static function formatCorrelative(string $prefix, int $sequence, int $padLength = 8): string
    {
        if ($sequence <= 0) {
            throw new InvalidArgumentException('El correlativo fiscal debe ser mayor a cero.');
        }
        $safePad = max(4, min(12, $padLength));
        return $prefix . str_pad((string) $sequence, $safePad, '0', STR_PAD_LEFT);
    }

    /**
     * Clasifica lineas con tasa historica en cubetas fiscales SENIAT expresadas en Bolivares exactos.
     *
     * @param list<array{total_linea_ves: string, impuesto_iva_ves: string, tasa_impuesto_historico: string}> $lines
     * @return array{
     *   exento_ves: string,
     *   base_imponible_general_ves: string,
     *   iva_general_ves: string,
     *   base_imponible_reducida_ves: string,
     *   iva_reducido_ves: string
     * }
     */
    public static function classifyTaxBucketsVes(array $lines): array
    {
        $exento = '0.00';
        $baseGeneral = '0.00';
        $ivaGeneral = '0.00';
        $baseReducida = '0.00';
        $ivaReducido = '0.00';

        foreach ($lines as $line) {
            $rate = Decimal::roundHalfUp((string) $line['tasa_impuesto_historico'], Decimal::RATE_SCALE);
            $taxVes = Decimal::roundHalfUp((string) $line['impuesto_iva_ves'], Decimal::MONEY_SCALE);
            $totalVes = Decimal::roundHalfUp((string) $line['total_linea_ves'], Decimal::MONEY_SCALE);
            $baseVes = Decimal::sub($totalVes, $taxVes, Decimal::MONEY_SCALE);

            if (Decimal::isZero($rate, Decimal::RATE_SCALE)) {
                $exento = Decimal::add($exento, $baseVes, Decimal::MONEY_SCALE);
            } elseif (Decimal::equals($rate, '8.0000', Decimal::RATE_SCALE)) {
                $baseReducida = Decimal::add($baseReducida, $baseVes, Decimal::MONEY_SCALE);
                $ivaReducido = Decimal::add($ivaReducido, $taxVes, Decimal::MONEY_SCALE);
            } else {
                // Alicuota general (16%) u otra gravada
                $baseGeneral = Decimal::add($baseGeneral, $baseVes, Decimal::MONEY_SCALE);
                $ivaGeneral = Decimal::add($ivaGeneral, $taxVes, Decimal::MONEY_SCALE);
            }
        }

        return [
            'exento_ves' => $exento,
            'base_imponible_general_ves' => $baseGeneral,
            'iva_general_ves' => $ivaGeneral,
            'base_imponible_reducida_ves' => $baseReducida,
            'iva_reducido_ves' => $ivaReducido,
        ];
    }

    /**
     * Valida que un numero de control manual de talonario fisico este dentro del rango autorizado (FIS-03).
     */
    public static function isControlNumberWithinRange(
        string $controlNumber,
        ?string $rangeFrom,
        ?string $rangeTo,
    ): bool {
        $digits = preg_replace('/\D/', '', $controlNumber) ?? '';
        if ($digits === '') {
            return false;
        }
        $num = ltrim($digits, '0');
        $num = $num === '' ? '0' : $num;

        if ($rangeFrom !== null && trim($rangeFrom) !== '') {
            $fromDigits = ltrim(preg_replace('/\D/', '', $rangeFrom) ?? '', '0');
            $fromDigits = $fromDigits === '' ? '0' : $fromDigits;
            if (bccomp($num, $fromDigits, 0) < 0) {
                return false;
            }
        }
        if ($rangeTo !== null && trim($rangeTo) !== '') {
            $toDigits = ltrim(preg_replace('/\D/', '', $rangeTo) ?? '', '0');
            $toDigits = $toDigits === '' ? '0' : $toDigits;
            if (bccomp($num, $toDigits, 0) > 0) {
                return false;
            }
        }

        return true;
    }

    /**
     * Genera payload JSON canonico y huella SHA-256 inmutable para conservacion digital (SNAT/2024/000102).
     *
     * @param array<string, mixed> $payload
     * @return array{json: string, hash_sha256: string}
     */
    public static function canonicalizeForPreservation(array $payload): array
    {
        $sorted = self::sortRecursive($payload);
        $json = json_encode($sorted, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        return [
            'json' => $json,
            'hash_sha256' => hash('sha256', $json),
        ];
    }

    /**
     * @param array<mixed> $data
     * @return array<mixed>
     */
    private static function sortRecursive(array $data): array
    {
        if (!array_is_list($data)) {
            ksort($data);
        }
        foreach ($data as $k => $v) {
            if (is_array($v)) {
                $data[$k] = self::sortRecursive($v);
            }
        }
        return $data;
    }
}
