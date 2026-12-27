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

    private const array DEFAULT_BLOCKS = [
        ['id' => 'logo', 'activo' => false],
        ['id' => 'datos_comercio', 'activo' => true],
        ['id' => 'aviso_fiscal', 'activo' => true],
        ['id' => 'vendedor', 'activo' => true],
        ['id' => 'cliente', 'activo' => true],
        ['id' => 'items', 'activo' => true],
        ['id' => 'ahorro_mayor', 'activo' => true],
        ['id' => 'totales', 'activo' => true],
        ['id' => 'pagos', 'activo' => true],
        ['id' => 'garantias_categoria', 'activo' => true],
        ['id' => 'qr', 'activo' => false],
        ['id' => 'pie_ticket', 'activo' => true],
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
        $blocks = self::resolveBlocks($receiptPayload);
        $headerMetaRendered = false;

        foreach ($blocks as $block) {
            if (!$block['activo']) {
                continue;
            }
            $blockId = $block['id'];

            if ($blockId === 'logo') {
                if (!empty($merchant['ruta_logo']) && !empty($receiptPayload['logo_termico_escpos'])) {
                    $lines[] = self::center('[LOGO COMERCIO]', $cols);
                }
                continue;
            }

            if ($blockId === 'datos_comercio') {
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
                continue;
            }

            if ($blockId === 'aviso_fiscal') {
                $fiscalStatus = strtolower(trim((string) ($receiptPayload['estado_fiscal'] ?? 'ninguno')));
                if ($fiscalStatus !== 'impresa') {
                    $lines[] = self::center('DOCUMENTO NO FISCAL', $cols);
                } elseif (!empty($receiptPayload['numero_factura_fiscal'])) {
                    $lines[] = self::kvLine('Fact. Fiscal:', (string) $receiptPayload['numero_factura_fiscal'], $cols);
                }
                $lines[] = $sep;
                $lines[] = self::kvLine('Ticket:', (string) ($receiptPayload['numero_venta'] ?? ''), $cols);
                $lines[] = self::kvLine('Fecha/Hora:', (string) ($receiptPayload['fecha_emision'] ?? ''), $cols);
                $lines[] = self::kvLine('Tasa BCV:', 'Bs. ' . self::formatVesNumber((string) ($receiptPayload['tasa_bcv'] ?? '0'), 4), $cols);
                $headerMetaRendered = true;
                continue;
            }

            if ($blockId === 'vendedor') {
                if (!$headerMetaRendered) {
                    $lines[] = $sep;
                    $lines[] = self::kvLine('Ticket:', (string) ($receiptPayload['numero_venta'] ?? ''), $cols);
                    $lines[] = self::kvLine('Fecha/Hora:', (string) ($receiptPayload['fecha_emision'] ?? ''), $cols);
                    $lines[] = self::kvLine('Tasa BCV:', 'Bs. ' . self::formatVesNumber((string) ($receiptPayload['tasa_bcv'] ?? '0'), 4), $cols);
                    $headerMetaRendered = true;
                }
                if (!empty($receiptPayload['vendedor'])) {
                    foreach (self::wrapText('Vendedor: ' . (string) $receiptPayload['vendedor'], $cols) as $w) {
                        $lines[] = $w;
                    }
                }
                continue;
            }

            if ($blockId === 'cliente') {
                $client = is_array($receiptPayload['cliente'] ?? null) ? $receiptPayload['cliente'] : null;
                if ($client !== null) {
                    foreach (self::wrapText('Cliente: ' . (string) ($client['nombre'] ?? ''), $cols) as $w) {
                        $lines[] = $w;
                    }
                    if (!empty($client['documento'])) {
                        $lines[] = 'CI/RIF: ' . (string) $client['documento'];
                    }
                }
                continue;
            }

            if ($blockId === 'items') {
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
                continue;
            }

            if ($blockId === 'ahorro_mayor') {
                $savingsVes = (string) ($receiptPayload['ahorro_mayor_ves'] ?? '0.00');
                if (bccomp($savingsVes, '0.00', 2) === 1) {
                    foreach (self::kvLinesWithoutTruncatingAmount('Ahorro Mayor (ref.):', 'Bs. ' . self::formatVesNumber($savingsVes, 2), $cols) as $line) {
                        $lines[] = $line;
                    }
                }
                continue;
            }

            if ($blockId === 'totales') {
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

                $ivaBreakdown = is_array($receiptPayload['desglose_iva'] ?? null) ? $receiptPayload['desglose_iva'] : [];
                if ($ivaBreakdown !== []) {
                    foreach ($ivaBreakdown as $bucket) {
                        if (!is_array($bucket)) {
                            continue;
                        }
                        $rateStr = (string) ($bucket['tasa'] ?? '0.0000');
                        $baseVes = (string) ($bucket['base_ves'] ?? '0.00');
                        $taxVes = (string) ($bucket['impuesto_ves'] ?? '0.00');
                        $isExempt = !empty($bucket['exento']) || bccomp($rateStr, '0.0000', 4) === 0;
                        $rateLabel = self::trimTrailingZeros(bcadd($rateStr, '0', 2));

                        if ($isExempt) {
                            foreach (self::kvLinesWithoutTruncatingAmount('Exento (E):', 'Bs. ' . self::formatVesNumber($baseVes, 2), $cols) as $line) {
                                $lines[] = $line;
                            }
                        } else {
                            foreach (self::kvLinesWithoutTruncatingAmount("BI ({$rateLabel}%):", 'Bs. ' . self::formatVesNumber($baseVes, 2), $cols) as $line) {
                                $lines[] = $line;
                            }
                            foreach (self::kvLinesWithoutTruncatingAmount("IVA ({$rateLabel}%):", 'Bs. ' . self::formatVesNumber($taxVes, 2), $cols) as $line) {
                                $lines[] = $line;
                            }
                        }
                    }
                } else {
                    foreach (self::kvLinesWithoutTruncatingAmount('IVA:', 'Bs. ' . self::formatVesNumber((string) ($totals['impuesto_iva_ves'] ?? '0.00'), 2), $cols) as $line) {
                        $lines[] = $line;
                    }
                }

                $igtfVes = (string) ($totals['igtf_ves'] ?? '0.00');
                if (bccomp($igtfVes, '0.00', 2) === 1) {
                    $baseIgtfVes = (string) ($totals['base_igtf_ves'] ?? '0.00');
                    if (bccomp($baseIgtfVes, '0.00', 2) === 1) {
                        foreach (self::kvLinesWithoutTruncatingAmount('Base IGTF:', 'Bs. ' . self::formatVesNumber($baseIgtfVes, 2), $cols) as $line) {
                            $lines[] = $line;
                        }
                    }
                    $igtfRateLabel = !empty($totals['tasa_igtf'])
                        ? 'IGTF (' . self::trimTrailingZeros(bcadd((string) $totals['tasa_igtf'], '0', 2)) . '%):'
                        : 'IGTF:';
                    foreach (self::kvLinesWithoutTruncatingAmount($igtfRateLabel, 'Bs. ' . self::formatVesNumber($igtfVes, 2), $cols) as $line) {
                        $lines[] = $line;
                    }
                }
                foreach (self::kvLinesWithoutTruncatingAmount('TOTAL Bs.:', 'Bs. ' . self::formatVesNumber((string) ($totals['total_ves'] ?? '0.00'), 2), $cols) as $line) {
                    $lines[] = $line;
                }
                foreach (self::kvLinesWithoutTruncatingAmount('Ref. USD:', '$' . self::formatUsdNumber((string) ($totals['total_usd'] ?? '0.00')), $cols) as $line) {
                    $lines[] = $line;
                }
                continue;
            }

            if ($blockId === 'pagos') {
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
                        if (!empty($p['banco_codigo'])) {
                            $label .= ' [' . (string) $p['banco_codigo'] . ']';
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
                        if (!empty($p['dato_pagador'])) {
                            foreach (self::wrapText('  Pagador: ' . (string) $p['dato_pagador'], $cols) as $w) {
                                $lines[] = $w;
                            }
                        }
                    }
                }
                continue;
            }

            if ($blockId === 'garantias_categoria') {
                $warranties = is_array($receiptPayload['garantias_categoria'] ?? null) ? $receiptPayload['garantias_categoria'] : [];
                if ($warranties !== []) {
                    $lines[] = $sep;
                    $lines[] = 'GARANTIA';
                    foreach ($warranties as $wText) {
                        foreach (self::wrapText((string) $wText, $cols) as $w) {
                            $lines[] = $w;
                        }
                    }
                }
                continue;
            }

            if ($blockId === 'qr') {
                $qr = is_array($receiptPayload['qr'] ?? null) ? $receiptPayload['qr'] : null;
                if ($qr !== null && !empty($qr['url'])) {
                    $lines[] = $sep;
                    if (!empty($qr['etiqueta'])) {
                        foreach (self::wrapText((string) $qr['etiqueta'], $cols) as $w) {
                            $lines[] = self::center($w, $cols);
                        }
                    }
                    foreach (self::wrapText('[QR] ' . (string) $qr['url'], $cols) as $w) {
                        $lines[] = self::center($w, $cols);
                    }
                }
                continue;
            }

            if ($blockId === 'pie_ticket' && !empty($merchant['pie_ticket'])) {
                $lines[] = $sep;
                foreach (self::wrapText((string) $merchant['pie_ticket'], $cols) as $w) {
                    $lines[] = self::center($w, $cols);
                }
            }
        }

        return implode("\n", $lines) . "\n";
    }

    /**
     * @param array<string, mixed> $receiptPayload
     * @return list<array{id: string, activo: bool}>
     */
    private static function resolveBlocks(array $receiptPayload): array
    {
        $raw = $receiptPayload['bloques_ticket'] ?? null;
        if (!is_array($raw) || $raw === []) {
            return self::DEFAULT_BLOCKS;
        }
        $out = [];
        foreach ($raw as $entry) {
            if (is_array($entry) && isset($entry['id']) && is_string($entry['id'])) {
                $out[] = [
                    'id' => $entry['id'],
                    'activo' => array_key_exists('activo', $entry) ? (bool) $entry['activo'] : true,
                ];
            }
        }
        return $out !== [] ? $out : self::DEFAULT_BLOCKS;
    }

    /**
     * Genera secuencia binaria ESC/POS basica (init + logo raster opcional + texto + QR nativo opcional + corte parcial).
     *
     * @param array<string, mixed> $receiptPayload
     * @param string|null $logoRasterBinary Bytes ESC/POS GS v 0 opcionales precalculados en cliente
     */
    public static function buildEscPosBinary(
        array $receiptPayload,
        bool $openDrawer = false,
        ?string $logoRasterBinary = null,
    ): string {
        $escInit = "\x1B\x40";
        $drawerPulse = $openDrawer ? "\x1B\x70\x00\x19\xFA" : '';
        $logoChunk = '';
        if ($logoRasterBinary !== null && $logoRasterBinary !== '') {
            $logoChunk = "\x1B\x61\x01" . $logoRasterBinary . "\n\x1B\x61\x00";
        }

        $text = self::buildPlainText($receiptPayload);
        $safeText = self::transliterateForThermal($text);

        $qrChunk = '';
        $blocks = self::resolveBlocks($receiptPayload);
        $qrActive = false;
        foreach ($blocks as $b) {
            if ($b['id'] === 'qr' && $b['activo']) {
                $qrActive = true;
                break;
            }
        }
        $qr = is_array($receiptPayload['qr'] ?? null) ? $receiptPayload['qr'] : null;
        if ($qrActive && $qr !== null && !empty($qr['url'])) {
            $qrChunk = "\x1B\x61\x01" . self::buildEscPosQrCode((string) $qr['url']) . "\n\x1B\x61\x00";
        }

        $feedAndCut = "\n\n\n\x1D\x56\x42\x00";

        return $escInit . $drawerPulse . $logoChunk . $safeText . $qrChunk . $feedAndCut;
    }

    /**
     * Construye comando ESC/POS GS v 0 para imagen raster monocromatica (1 bit/pixel, sin ext-gd).
     *
     * @param list<string> $bitmapRows Cada fila contiene '0' (blanco) y '1' (negro)
     */
    public static function buildEscPosRasterBitmap(array $bitmapRows): string
    {
        if ($bitmapRows === []) {
            return '';
        }

        $height = count($bitmapRows);
        $width = strlen($bitmapRows[0]);
        $widthBytes = intdiv($width + 7, 8);
        $bytes = '';

        foreach ($bitmapRows as $row) {
            $padded = str_pad($row, $widthBytes * 8, '0');
            for ($bx = 0; $bx < $widthBytes; $bx++) {
                $byte = 0;
                for ($bit = 0; $bit < 8; $bit++) {
                    if ($padded[($bx * 8) + $bit] === '1') {
                        $byte |= (1 << (7 - $bit));
                    }
                }
                $bytes .= chr($byte);
            }
        }

        $xL = $widthBytes & 0xFF;
        $xH = ($widthBytes >> 8) & 0xFF;
        $yL = $height & 0xFF;
        $yH = ($height >> 8) & 0xFF;

        return "\x1D\x76\x30\x00" . chr($xL) . chr($xH) . chr($yL) . chr($yH) . $bytes;
    }

    /**
     * Construye secuencia nativa ESC/POS GS ( k para codigo QR modelo 2 (sin librerias externas).
     */
    public static function buildEscPosQrCode(string $data, int $moduleSize = 5): string
    {
        $clean = trim($data);
        if ($clean === '') {
            return '';
        }
        $size = max(1, min(16, $moduleSize));
        $len = strlen($clean) + 3;
        $pL = $len & 0xFF;
        $pH = ($len >> 8) & 0xFF;

        return
            "\x1D\x28\x6B\x04\x00\x31\x41\x32\x00" // Modelo 2
            . "\x1D\x28\x6B\x03\x00\x31\x43" . chr($size) // Tamano de modulo
            . "\x1D\x28\x6B\x03\x00\x31\x45\x30" // Nivel correccion L
            . "\x1D\x28\x6B" . chr($pL) . chr($pH) . "\x31\x50\x30" . $clean // Datos
            . "\x1D\x28\x6B\x03\x00\x31\x51\x30"; // Imprimir QR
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
