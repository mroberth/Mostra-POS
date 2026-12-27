<?php

declare(strict_types=1);

namespace PosCore\Modules\Fiscal;

use PosCore\Core\Money\Decimal;

/**
 * Nucleo puro para Libros Fiscales SENIAT (Ventas y Compras) en Bolivares exactos con bcmath (FIS-04).
 * Incluye columna opcional de referencia USD, manejo de signo para Notas de Credito,
 * integracion de retenciones IVA/ISLR y exportacion segura CSV (anti-formulas) y TXT.
 */
final class FiscalLedgerBuilder
{
    /**
     * Construye el Libro de Ventas en Bolivares (snapshot BCV historico) + totales consolidados.
     *
     * @param list<array<string, mixed>> $fiscalDocs
     * @param list<array<string, mixed>> $retentions
     * @return array{filas: list<array<string, mixed>>, retenciones: list<array<string, mixed>>, totales: array<string, string>}
     */
    public static function buildSalesBook(
        array $fiscalDocs,
        array $retentions,
        bool $includeUsdRef = true,
    ): array {
        $totals = [
            'exento_ves' => '0.00',
            'base_general_ves' => '0.00',
            'iva_general_ves' => '0.00',
            'base_reducida_ves' => '0.00',
            'iva_reducido_ves' => '0.00',
            'base_igtf_ves' => '0.00',
            'igtf_ves' => '0.00',
            'total_ves' => '0.00',
            'retenciones_iva_ves' => '0.00',
            'retenciones_islr_ves' => '0.00',
            'total_usd_ref' => '0.00',
        ];

        $rows = [];
        foreach ($fiscalDocs as $doc) {
            $type = (string) ($doc['tipo_documento'] ?? 'factura');
            if ($type === 'guia_despacho') {
                continue; // Las guias de despacho no afectan base imponible del Libro de Ventas
            }

            $isCreditNote = $type === 'nota_credito';
            $isVoided = ((string) ($doc['venta_estado'] ?? '')) === 'anulada';
            $sign = static function (string $val) use ($isCreditNote, $isVoided): string {
                if ($isVoided) {
                    return '0.00';
                }
                $norm = Decimal::roundHalfUp($val, Decimal::MONEY_SCALE);
                return $isCreditNote && Decimal::isPositive($norm, Decimal::MONEY_SCALE)
                    ? '-' . $norm
                    : $norm;
            };

            $exento = $sign((string) ($doc['exento_ves'] ?? '0.00'));
            $baseGen = $sign((string) ($doc['base_imponible_general_ves'] ?? '0.00'));
            $ivaGen = $sign((string) ($doc['iva_general_ves'] ?? '0.00'));
            $baseRed = $sign((string) ($doc['base_imponible_reducida_ves'] ?? '0.00'));
            $ivaRed = $sign((string) ($doc['iva_reducido_ves'] ?? '0.00'));
            $baseIgtf = $sign((string) ($doc['base_igtf_ves'] ?? '0.00'));
            $igtf = $sign((string) ($doc['igtf_ves'] ?? '0.00'));
            $totalVes = $sign((string) ($doc['total_ves'] ?? '0.00'));
            $totalUsd = $sign((string) ($doc['total_usd'] ?? '0.00'));

            $totals['exento_ves'] = Decimal::add($totals['exento_ves'], $exento, Decimal::MONEY_SCALE);
            $totals['base_general_ves'] = Decimal::add($totals['base_general_ves'], $baseGen, Decimal::MONEY_SCALE);
            $totals['iva_general_ves'] = Decimal::add($totals['iva_general_ves'], $ivaGen, Decimal::MONEY_SCALE);
            $totals['base_reducida_ves'] = Decimal::add($totals['base_reducida_ves'], $baseRed, Decimal::MONEY_SCALE);
            $totals['iva_reducido_ves'] = Decimal::add($totals['iva_reducido_ves'], $ivaRed, Decimal::MONEY_SCALE);
            $totals['base_igtf_ves'] = Decimal::add($totals['base_igtf_ves'], $baseIgtf, Decimal::MONEY_SCALE);
            $totals['igtf_ves'] = Decimal::add($totals['igtf_ves'], $igtf, Decimal::MONEY_SCALE);
            $totals['total_ves'] = Decimal::add($totals['total_ves'], $totalVes, Decimal::MONEY_SCALE);
            $totals['total_usd_ref'] = Decimal::add($totals['total_usd_ref'], $totalUsd, Decimal::MONEY_SCALE);

            $row = [
                'fecha' => substr((string) ($doc['fecha_emision'] ?? ''), 0, 10),
                'tipo_documento' => $type,
                'numero_documento' => (string) ($doc['numero_documento'] ?? ''),
                'numero_control' => (string) ($doc['numero_control'] ?? ''),
                'documento_afectado' => (string) ($doc['numero_documento_origen'] ?? ''),
                'cliente_documento' => (string) ($doc['cliente_documento'] ?? 'V-00000000'),
                'cliente_nombre' => $isVoided ? 'ANULADA' : (string) ($doc['cliente_nombre'] ?? 'CONSUMIDOR FINAL'),
                'estado' => $isVoided ? 'anulada' : (string) ($doc['estado_transmision'] ?? 'emitido'),
                'tasa_bcv' => (string) ($doc['tasa_bcv'] ?? '0.0000'),
                'exento_ves' => $exento,
                'base_general_ves' => $baseGen,
                'iva_general_ves' => $ivaGen,
                'base_reducida_ves' => $baseRed,
                'iva_reducido_ves' => $ivaRed,
                'base_igtf_ves' => $baseIgtf,
                'igtf_ves' => $igtf,
                'total_ves' => $totalVes,
            ];
            if ($includeUsdRef) {
                $row['total_usd_ref'] = $totalUsd;
            }
            $rows[] = $row;
        }

        $retRows = [];
        foreach ($retentions as $ret) {
            $retVes = Decimal::roundHalfUp((string) ($ret['monto_retenido_ves'] ?? '0.00'), Decimal::MONEY_SCALE);
            $tipo = strtolower((string) ($ret['tipo'] ?? 'iva'));
            if ($tipo === 'iva') {
                $totals['retenciones_iva_ves'] = Decimal::add($totals['retenciones_iva_ves'], $retVes, Decimal::MONEY_SCALE);
            } else {
                $totals['retenciones_islr_ves'] = Decimal::add($totals['retenciones_islr_ves'], $retVes, Decimal::MONEY_SCALE);
            }
            $retRows[] = [
                'fecha' => (string) ($ret['fecha_comprobante'] ?? ''),
                'tipo' => strtoupper($tipo),
                'numero_comprobante' => (string) ($ret['numero_comprobante'] ?? ''),
                'porcentaje' => (string) ($ret['porcentaje'] ?? '0.00'),
                'cliente_documento' => (string) ($ret['cliente_documento'] ?? ''),
                'cliente_nombre' => (string) ($ret['cliente_nombre'] ?? ''),
                'factura_afectada' => (string) ($ret['numero_factura_afectada'] ?? ''),
                'monto_retenido_ves' => $retVes,
                'monto_retenido_usd' => (string) ($ret['monto_retenido_usd'] ?? '0.00'),
            ];
        }

        if (!$includeUsdRef) {
            unset($totals['total_usd_ref']);
        }

        return [
            'filas' => $rows,
            'retenciones' => $retRows,
            'totales' => $totals,
        ];
    }

    /**
     * Construye el Libro de Compras SENIAT en Bolivares exactos.
     *
     * @param list<array<string, mixed>> $purchases
     * @return array{filas: list<array<string, mixed>>, totales: array<string, string>}
     */
    public static function buildPurchasesBook(array $purchases, bool $includeUsdRef = true): array
    {
        $totals = [
            'subtotal_ves' => '0.00',
            'impuesto_iva_ves' => '0.00',
            'total_ves' => '0.00',
            'total_usd_ref' => '0.00',
        ];

        $rows = [];
        foreach ($purchases as $co) {
            $isVoided = ((string) ($co['estado'] ?? 'registrada')) === 'anulada';
            $subVes = $isVoided ? '0.00' : Decimal::roundHalfUp((string) ($co['subtotal_ves'] ?? '0.00'), Decimal::MONEY_SCALE);
            $ivaVes = $isVoided ? '0.00' : Decimal::roundHalfUp((string) ($co['impuesto_iva_ves'] ?? '0.00'), Decimal::MONEY_SCALE);
            $totVes = $isVoided ? '0.00' : Decimal::roundHalfUp((string) ($co['total_ves'] ?? '0.00'), Decimal::MONEY_SCALE);
            $totUsd = $isVoided ? '0.00' : Decimal::roundHalfUp((string) ($co['total_usd'] ?? '0.00'), Decimal::MONEY_SCALE);

            $totals['subtotal_ves'] = Decimal::add($totals['subtotal_ves'], $subVes, Decimal::MONEY_SCALE);
            $totals['impuesto_iva_ves'] = Decimal::add($totals['impuesto_iva_ves'], $ivaVes, Decimal::MONEY_SCALE);
            $totals['total_ves'] = Decimal::add($totals['total_ves'], $totVes, Decimal::MONEY_SCALE);
            $totals['total_usd_ref'] = Decimal::add($totals['total_usd_ref'], $totUsd, Decimal::MONEY_SCALE);

            $row = [
                'fecha_factura' => (string) ($co['fecha_factura'] ?? ''),
                'numero_compra' => (string) ($co['numero_compra'] ?? ''),
                'numero_factura_proveedor' => (string) ($co['numero_factura_proveedor'] ?? ''),
                'numero_control_proveedor' => (string) ($co['numero_control_proveedor'] ?? ''),
                'proveedor_documento' => (string) ($co['proveedor_tipo_documento'] ?? '') . '-' . (string) ($co['proveedor_numero_documento'] ?? ''),
                'proveedor_nombre' => (string) ($co['proveedor_nombre'] ?? ''),
                'estado' => (string) ($co['estado'] ?? 'registrada'),
                'tasa_bcv' => (string) ($co['tasa_bcv'] ?? '0.0000'),
                'subtotal_ves' => $subVes,
                'impuesto_iva_ves' => $ivaVes,
                'total_ves' => $totVes,
            ];
            if ($includeUsdRef) {
                $row['total_usd_ref'] = $totUsd;
            }
            $rows[] = $row;
        }

        if (!$includeUsdRef) {
            unset($totals['total_usd_ref']);
        }

        return [
            'filas' => $rows,
            'totales' => $totals,
        ];
    }

    /**
     * Exporta filas tabulares a CSV UTF-8 con BOM y proteccion contra inyeccion de formulas.
     *
     * @param list<string> $headers
     * @param list<list<string>> $rows
     */
    public static function toSafeCsv(array $headers, array $rows): string
    {
        $fp = fopen('php://temp', 'r+');
        if ($fp === false) {
            return '';
        }
        fwrite($fp, "\xEF\xBB\xBF");
        fputcsv($fp, $headers, ',', '"', '\\');
        foreach ($rows as $r) {
            $safe = array_map([self::class, 'escapeFormulaCell'], $r);
            fputcsv($fp, $safe, ',', '"', '\\');
        }
        rewind($fp);
        $csv = stream_get_contents($fp);
        fclose($fp);
        return is_string($csv) ? $csv : '';
    }

    /**
     * Exporta filas tabulares a formato TXT delimitado por tabuladores (SENIAT / auditoria).
     *
     * @param list<string> $headers
     * @param list<list<string>> $rows
     */
    public static function toStructuredTxt(
        string $title,
        string $merchantName,
        string $merchantRif,
        string $from,
        string $to,
        array $headers,
        array $rows,
        array $totals,
    ): string {
        $lines = [
            strtoupper($title),
            "EMISOR: {$merchantName} | RIF: {$merchantRif}",
            "PERIODO: {$from} AL {$to}",
            str_repeat('=', 80),
            implode("\t", $headers),
        ];

        foreach ($rows as $r) {
            $clean = array_map(static fn(string $v): string => str_replace(["\t", "\r", "\n"], ' ', $v), $r);
            $lines[] = implode("\t", $clean);
        }

        $lines[] = str_repeat('-', 80);
        foreach ($totals as $k => $v) {
            $lines[] = strtoupper($k) . "\t" . $v;
        }

        return implode("\n", $lines) . "\n";
    }

    private static function escapeFormulaCell(string $value): string
    {
        if ($value !== '' && in_array($value[0], ['=', '+', '-', '@', "\t", "\r"], true)) {
            return "'" . $value;
        }
        return $value;
    }
}
