<?php

declare(strict_types=1);

namespace PosCore\Modules\Migration;

use PosCore\Core\Money\Decimal;

/**
 * Comparador puro para pruebas en paralelo (Shadow Run) entre uniCenta oPOS y Mostra (MIG-02).
 * Separa estrictamente USD y VES y usa aritmetica exacta bcmath.
 */
final class ShadowRunComparator
{
    /**
     * Compara existencias de inventario / Kardex por clave (legacy_id o SKU).
     *
     * @param array<string, string> $legacyStock Mapa clave => cantidad decimal
     * @param array<string, string> $mostraStock Mapa clave => cantidad decimal
     * @return array{
     *   coincide: bool,
     *   total_comparados: int,
     *   discrepancias: list<array{clave: string, unicenta: string, mostra: string, diferencia: string}>,
     *   solo_en_unicenta: list<string>,
     *   solo_en_mostra: list<string>
     * }
     */
    public static function compareStock(
        array $legacyStock,
        array $mostraStock,
        string $tolerance = '0.000',
    ): array {
        $allKeys = array_unique(array_merge(array_keys($legacyStock), array_keys($mostraStock)));
        sort($allKeys);

        $onlyLegacy = [];
        $onlyMostra = [];
        $diffs = [];
        $compared = 0;

        foreach ($allKeys as $key) {
            $hasLegacy = array_key_exists($key, $legacyStock);
            $hasMostra = array_key_exists($key, $mostraStock);

            if ($hasLegacy && !$hasMostra) {
                $onlyLegacy[] = (string) $key;
                continue;
            }
            if (!$hasLegacy && $hasMostra) {
                $onlyMostra[] = (string) $key;
                continue;
            }

            $compared++;
            $lVal = Decimal::roundHalfUp((string) $legacyStock[$key], Decimal::QTY_SCALE);
            $mVal = Decimal::roundHalfUp((string) $mostraStock[$key], Decimal::QTY_SCALE);
            $delta = Decimal::sub($mVal, $lVal, Decimal::QTY_SCALE);
            $absDelta = ltrim($delta, '-');

            if (Decimal::greaterThan($absDelta, $tolerance, Decimal::QTY_SCALE)) {
                $diffs[] = [
                    'clave' => (string) $key,
                    'unicenta' => $lVal,
                    'mostra' => $mVal,
                    'diferencia' => $delta,
                ];
            }
        }

        return [
            'coincide' => $diffs === [] && $onlyLegacy === [] && $onlyMostra === [],
            'total_comparados' => $compared,
            'discrepancias' => $diffs,
            'solo_en_unicenta' => $onlyLegacy,
            'solo_en_mostra' => $onlyMostra,
        ];
    }

    /**
     * Compara cierres de caja / totales monetarios manteniendo USD y VES estrictamente separados.
     *
     * @param array<string, string> $legacyTotals Ej. ['total_usd' => '100.00', 'total_ves' => '5000.00', ...]
     * @param array<string, string> $mostraTotals
     * @return array{
     *   coincide: bool,
     *   tolerancia: string,
     *   detalle: list<array{metrica: string, unicenta: string, mostra: string, diferencia: string, ok: bool}>
     * }
     */
    public static function compareCurrencyTotals(
        array $legacyTotals,
        array $mostraTotals,
        string $tolerance = '0.01',
    ): array {
        $keys = array_unique(array_merge(array_keys($legacyTotals), array_keys($mostraTotals)));
        sort($keys);

        $details = [];
        $allOk = true;

        foreach ($keys as $metric) {
            $lVal = Decimal::roundHalfUp((string) ($legacyTotals[$metric] ?? '0.00'), Decimal::MONEY_SCALE);
            $mVal = Decimal::roundHalfUp((string) ($mostraTotals[$metric] ?? '0.00'), Decimal::MONEY_SCALE);
            $delta = Decimal::sub($mVal, $lVal, Decimal::MONEY_SCALE);
            $absDelta = ltrim($delta, '-');
            $ok = !Decimal::greaterThan($absDelta, $tolerance, Decimal::MONEY_SCALE);
            if (!$ok) {
                $allOk = false;
            }

            $details[] = [
                'metrica' => (string) $metric,
                'unicenta' => $lVal,
                'mostra' => $mVal,
                'diferencia' => $delta,
                'ok' => $ok,
            ];
        }

        return [
            'coincide' => $allOk,
            'tolerancia' => $tolerance,
            'detalle' => $details,
        ];
    }
}
