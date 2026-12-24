<?php

declare(strict_types=1);

namespace PosCore\Modules\Printing;

/**
 * Builder desacoplado de comprobantes termicos no fiscales para POS-80C (80 mm, 42 columnas).
 *
 * REGLA INNEGOCIABLE (Context.md):
 * Prohibido truncar montos largos en VES o USD. Si etiqueta + monto exceden el ancho
 * configurado, la etiqueta pasa a su propia linea y el monto completo se alinea a la derecha
 * sin perder ni un solo digito.
 */
final class Pos80cReceiptBuilder
{
    public const int DEFAULT_COLUMNS = 42;

    private const array METHOD_LABELS = [
        'efectivo_usd' => 'Efectivo USD',
        'efectivo_ves' => 'Efectivo Bs',
        'pago_movil' => 'Pago Movil',
        'debito' => 'Debito',
        'credito' => 'Credito',
        'biopago' => 'Biopago',
        'zelle' => 'Zelle',
    ];

    /**
     * @param array<string, mixed> $receiptPayload Contrato estandar `comprobante` de Sales
     */
    public static function buildPlainText(array $receiptPayload, ?int $columnsOverride = null): string
    {
        $cols = max(32, $columnsOverride ?? (int) ($receiptPayload['columnas'] ?? self::DEFAULT_COLUMNS));
        $sep = str_repeat('-', $cols);
        $lines = [];

        $merchant = is_array($receiptPayload['comercio'] ?? null) ? $receiptPayload['comercio'] : [];
        if (!empty($merchant['nombre'])) {
            foreach (self::wrapText((string) $merchant['nombre'], $cols) as $w) {
                $lines[] = self::center($w, $cols);
            }
        }
        if (!empty($merchant['rif'])) {
            $lines[] = self::center('RIF: ' . (string) $merchant['rif'], $cols);
        }
        if (!empty($merchant['direccion'])) {
            foreach (self::wrapText((string) $merchant['direccion'], $cols) as $w) {
                $lines[] = self::center($w, $cols);
            }
        }
        if (!empty($merchant['telefono'])) {
            $lines[] = self::center('Tel: ' . (string) $merchant['telefono'], $cols);
        }

        $lines[] = $sep;
        $lines[] = self::kvLine('Ticket:', (string) ($receiptPayload['numero_venta'] ?? ''), $cols);
        $lines[] = self::kvLine('Fecha:', (string) ($receiptPayload['fecha_emision'] ?? ''), $cols);
        $lines[] = self::kvLine('Tasa BCV:', 'Bs. ' . self::formatVesNumber((string) ($receiptPayload['tasa_bcv'] ?? '0'), 4), $cols);

        $client = is_array($receiptPayload['cliente'] ?? null) ? $receiptPayload['cliente'] : null;
        if ($client !== null) {
            foreach (self::wrapText('Cliente: ' . (string) ($client['nombre'] ?? ''), $cols) as $w) {
                $lines[] = $w;
            }
            if (!empty($client['documento'])) {
                $lines[] = 'CI/RIF: ' . (string) $client['documento'];
            }
        }

        $lines[] = $sep;
        $items = is_array($receiptPayload['items'] ?? null) ? $receiptPayload['items'] : [];
        foreach ($items as $item) {
            $name = (string) ($item['nombre'] ?? '');
            $exemptTag = !empty($item['exento']) ? ' (E)' : '';
            foreach (self::wrapText($name . $exemptTag, $cols) as $w) {
                $lines[] = $w;
            }
            $left = sprintf(
                '%s x %s',
                self::trimTrailingZeros((string) ($item['cantidad'] ?? '1')),
                'Bs. ' . self::formatVesNumber((string) ($item['precio_unitario_ves'] ?? '0.00'), 2),
            );
            $right = 'Bs. ' . self::formatVesNumber((string) ($item['total_linea_ves'] ?? '0.00'), 2);
            foreach (self::kvLinesWithoutTruncatingAmount($left, $right, $cols) as $line) {
                $lines[] = $line;
            }
        }

        $lines[] = $sep;
        $totals = is_array($receiptPayload['totales'] ?? null) ? $receiptPayload['totales'] : [];
        foreach (self::kvLinesWithoutTruncatingAmount('Subtotal:', 'Bs. ' . self::formatVesNumber((string) ($totals['subtotal_ves'] ?? '0.00'), 2), $cols) as $line) {
            $lines[] = $line;
        }
        $discountVes = (string) ($totals['descuento_ves'] ?? '0.00');
        if (bccomp($discountVes, '0.00', 2) === 1) {
            foreach (self::kvLinesWithoutTruncatingAmount('Descuento:', '-Bs. ' . self::formatVesNumber($discountVes, 2), $cols) as $line) {
                $lines[] = $line;
            }
        }
        foreach (self::kvLinesWithoutTruncatingAmount('IVA:', 'Bs. ' . self::formatVesNumber((string) ($totals['impuesto_iva_ves'] ?? '0.00'), 2), $cols) as $line) {
            $lines[] = $line;
        }
        $igtfVes = (string) ($totals['igtf_ves'] ?? '0.00');
        if (bccomp($igtfVes, '0.00', 2) === 1) {
            foreach (self::kvLinesWithoutTruncatingAmount('IGTF:', 'Bs. ' . self::formatVesNumber($igtfVes, 2), $cols) as $line) {
                $lines[] = $line;
            }
        }
        foreach (self::kvLinesWithoutTruncatingAmount('TOTAL Bs.:', 'Bs. ' . self::formatVesNumber((string) ($totals['total_ves'] ?? '0.00'), 2), $cols) as $line) {
            $lines[] = $line;
        }
        foreach (self::kvLinesWithoutTruncatingAmount('Ref. USD:', '$' . self::formatUsdNumber((string) ($totals['total_usd'] ?? '0.00')), $cols) as $line) {
            $lines[] = $line;
        }

        $payments = is_array($receiptPayload['pagos'] ?? null) ? $receiptPayload['pagos'] : [];
        if ($payments !== []) {
            $lines[] = $sep;
            $lines[] = 'PAGOS Y VUELTOS';
            foreach ($payments as $p) {
                $method = (string) ($p['metodo_pago'] ?? '');
                $label = self::METHOD_LABELS[$method] ?? $method;
                if (($p['tipo_operacion'] ?? 'pago') === 'vuelto') {
                    $label = 'Vuelto ' . $label;
                }
                if (!empty($p['referencia'])) {
                    $label .= ' #' . (string) $p['referencia'];
                }
                $amount = ($p['moneda'] ?? 'VES') === 'USD'
                    ? '$' . self::formatUsdNumber((string) ($p['monto'] ?? '0.00'))
                    : 'Bs. ' . self::formatVesNumber((string) ($p['monto'] ?? '0.00'), 2);
                if (($p['tipo_operacion'] ?? 'pago') === 'vuelto') {
                    $amount = '-' . $amount;
                }
                foreach (self::kvLinesWithoutTruncatingAmount($label, $amount, $cols) as $line) {
                    $lines[] = $line;
                }
            }
        }

        if (!empty($merchant['pie_ticket'])) {
            $lines[] = $sep;
            foreach (self::wrapText((string) $merchant['pie_ticket'], $cols) as $w) {
                $lines[] = self::center($w, $cols);
            }
        }

        return implode("\n", $lines) . "\n";
    }

    /**
     * Genera secuencia binaria ESC/POS basica (init + texto UTF-8/ASCII + feed + corte parcial).
     *
     * @param array<string, mixed> $receiptPayload
     */
    public static function buildEscPosBinary(array $receiptPayload, bool $openDrawer = false): string
    {
        $escInit = "\x1B\x40";
        $drawerPulse = $openDrawer ? "\x1B\x70\x00\x19\xFA" : '';
        $text = self::buildPlainText($receiptPayload);
        $safeText = self::transliterateForThermal($text);
        $feedAndCut = "\n\n\n\x1D\x56\x42\x00";

        return $escInit . $drawerPulse . $safeText . $feedAndCut;
    }

    /**
     * Jamas trunca el valor de la derecha (monto). Si no cabe en una linea junto a la etiqueta,
     * envuelve la etiqueta arriba y coloca el monto completo alineado a la derecha.
     *
     * @return list<string>
     */
    public static function kvLinesWithoutTruncatingAmount(string $label, string $amount, int $cols): array
    {
        $labelLen = mb_strlen($label, 'UTF-8');
        $amountLen = mb_strlen($amount, 'UTF-8');

        if ($labelLen + 1 + $amountLen <= $cols) {
            return [$label . str_repeat(' ', $cols - $labelLen - $amountLen) . $amount];
        }

        $out = self::wrapText($label, $cols);
        $pad = max(0, $cols - $amountLen);
        $out[] = str_repeat(' ', $pad) . $amount;
        return $out;
    }

    private static function kvLine(string $label, string $value, int $cols): string
    {
        $lines = self::kvLinesWithoutTruncatingAmount($label, $value, $cols);
        return implode("\n", $lines);
    }

    private static function center(string $text, int $cols): string
    {
        $len = mb_strlen($text, 'UTF-8');
        if ($len >= $cols) {
            return $text;
        }
        $left = intdiv($cols - $len, 2);
        return str_repeat(' ', $left) . $text;
    }

    /**
     * @return list<string>
     */
    private static function wrapText(string $text, int $cols): array
    {
        $trimmed = trim($text);
        if ($trimmed === '') {
            return [];
        }
        $wrapped = wordwrap($trimmed, $cols, "\n", true);
        return explode("\n", $wrapped);
    }

    private static function formatVesNumber(string $raw, int $decimals): string
    {
        $normalized = bcadd($raw, '0', $decimals);
        $neg = str_starts_with($normalized, '-');
        $unsigned = ltrim($normalized, '-');
        [$intPart, $fracPart] = array_pad(explode('.', $unsigned, 2), 2, '');
        $grouped = (string) preg_replace('/\B(?=(\d{3})+(?!\d))/', '.', $intPart);
        $formatted = $decimals > 0 ? $grouped . ',' . str_pad($fracPart, $decimals, '0') : $grouped;
        return $neg ? '-' . $formatted : $formatted;
    }

    private static function formatUsdNumber(string $raw): string
    {
        $normalized = bcadd($raw, '0', 2);
        $neg = str_starts_with($normalized, '-');
        $unsigned = ltrim($normalized, '-');
        [$intPart, $fracPart] = array_pad(explode('.', $unsigned, 2), 2, '');
        $grouped = (string) preg_replace('/\B(?=(\d{3})+(?!\d))/', ',', $intPart);
        $formatted = $grouped . '.' . str_pad($fracPart, 2, '0');
        return $neg ? '-' . $formatted : $formatted;
    }

    private static function trimTrailingZeros(string $qty): string
    {
        if (!str_contains($qty, '.')) {
            return $qty;
        }
        return rtrim(rtrim($qty, '0'), '.');
    }

    private static function transliterateForThermal(string $text): string
    {
        $map = [
            'á' => 'a', 'é' => 'e', 'í' => 'i', 'ó' => 'o', 'ú' => 'u',
            'Á' => 'A', 'É' => 'E', 'Í' => 'I', 'Ó' => 'O', 'Ú' => 'U',
            'ñ' => 'n', 'Ñ' => 'N', 'ü' => 'u', 'Ü' => 'U',
        ];
        return strtr($text, $map);
    }
}
