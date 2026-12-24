<?php

declare(strict_types=1);

namespace PosCore\Modules\Reports;

use DateTimeImmutable;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Core\Money\Decimal;

final class ReportsService
{
    public const int MAX_RANGE_DAYS = 366;

    /** @var list<string> */
    private const array ALLOWED_STATES = ['completada', 'anulada', 'reembolsada'];

    public function __construct(private readonly ReportsRepository $repo) {}

    /**
     * @param array<string, mixed> $query
     * @return array<string, mixed>
     */
    public function getDetailedFlow(array $query): array
    {
        [$from, $to] = self::resolveDateRange($query);

        $status = null;
        if (isset($query['estado']) && trim((string) $query['estado']) !== '') {
            $rawStatus = trim((string) $query['estado']);
            if (!in_array($rawStatus, self::ALLOWED_STATES, true)) {
                throw new ValidationException('Estado de venta invalido.', [
                    'estado' => 'Valores permitidos: completada, reembolsada o anulada.',
                ]);
            }
            $status = $rawStatus;
        }

        $terminalId = null;
        if (isset($query['terminal_id']) && trim((string) $query['terminal_id']) !== '') {
            $rawTerminal = trim((string) $query['terminal_id']);
            if (preg_match('/^\d+$/', $rawTerminal) !== 1 || (int) $rawTerminal <= 0) {
                throw new ValidationException('Terminal invalida.', [
                    'terminal_id' => 'Debe ser un identificador numerico positivo.',
                ]);
            }
            $terminalId = (int) $rawTerminal;
        }

        $rows = $this->repo->getDetailedFlow([
            'desde' => $from,
            'hasta' => $to,
            'estado' => $status,
            'terminal_id' => $terminalId,
        ]);
        $currentRate = $this->repo->getCurrentBcvRate();

        return self::aggregateDetailedFlow($rows, $from, $to, $currentRate);
    }

    /**
     * @param array<string, mixed> $query
     * @return array<string, mixed>
     */
    public function getProfitReport(array $query): array
    {
        [$from, $to] = self::resolveDateRange($query);
        $rows = $this->repo->getProfitByProduct($from, $to);

        return self::aggregateProfitRows($rows, $from, $to);
    }

    /**
     * Nucleo puro (testeable sin BD) que resume ventas sin mezclar VES y USD.
     * Vueltos/reembolsos electronicos (Pago Movil, Zelle) se descuentan de su propio metodo,
     * nunca del efectivo en caja.
     *
     * @param list<array<string, mixed>> $rows
     * @param array{tasa_ves: string, fecha_vigencia: string}|null $currentRate
     * @return array<string, mixed>
     */
    public static function aggregateDetailedFlow(
        array $rows,
        string $from,
        string $to,
        ?array $currentRate = null,
    ): array {
        $items = [];
        $countCompleted = 0;
        $countRefunded = 0;
        $countVoided = 0;
        $includesOpenSession = false;
        $negativeStockCount = 0;

        $sumUsd = [
            'subtotal_usd' => '0.00',
            'descuento_usd' => '0.00',
            'impuesto_iva_usd' => '0.00',
            'igtf_usd' => '0.00',
            'total_usd' => '0.00',
            'costo_total_usd' => '0.00',
            'utilidad_bruta_usd' => '0.00',
            'efectivo_usd_neto' => '0.00',
            'zelle_usd' => '0.00',
        ];
        $sumVes = [
            'subtotal_ves' => '0.00',
            'descuento_ves' => '0.00',
            'impuesto_iva_ves' => '0.00',
            'igtf_ves' => '0.00',
            'total_ves' => '0.00',
            'efectivo_ves_neto' => '0.00',
            'pago_movil_ves' => '0.00',
            'debito_ves' => '0.00',
            'credito_ves' => '0.00',
            'biopago_ves' => '0.00',
        ];

        foreach ($rows as $row) {
            $state = (string) $row['estado'];
            $isCompleted = $state === 'completada';
            $hasNegativeStock = !empty($row['tiene_sin_stock']);
            if ($isCompleted && ($row['sesion_estado'] ?? null) === 'abierta') {
                $includesOpenSession = true;
            }
            if ($isCompleted && $hasNegativeStock) {
                $negativeStockCount++;
            }

            $baseUsd = Decimal::sub((string) $row['subtotal_usd'], (string) $row['descuento_usd'], Decimal::MONEY_SCALE);
            $costUsd = Decimal::roundHalfUp((string) $row['costo_total_usd'], Decimal::MONEY_SCALE);
            // Facturas anuladas o reembolsadas no generan utilidad realizada
            $profitUsd = $isCompleted
                ? Decimal::sub($baseUsd, $costUsd, Decimal::MONEY_SCALE)
                : '0.00';

            $clientDoc = $row['cliente_tipo_documento'] !== null && $row['cliente_numero_documento'] !== null
                ? (string) $row['cliente_tipo_documento'] . '-' . (string) $row['cliente_numero_documento']
                : null;

            $vueltoEfectivoUsd = array_key_exists('vuelto_efectivo_usd', $row)
                ? (string) $row['vuelto_efectivo_usd']
                : (string) $row['vuelto_usd'];
            $vueltoZelleUsd = (string) ($row['vuelto_zelle_usd'] ?? '0.00');
            $vueltoEfectivoVes = array_key_exists('vuelto_efectivo_ves', $row)
                ? (string) $row['vuelto_efectivo_ves']
                : (string) $row['vuelto_ves'];
            $vueltoPagoMovilVes = (string) ($row['vuelto_pago_movil_ves'] ?? '0.00');

            $item = [
                'id' => (int) $row['id'],
                'numero_venta' => (string) $row['numero_venta'],
                'creado_en' => (string) $row['creado_en'],
                'estado' => $state,
                'sesion_estado' => isset($row['sesion_estado']) ? (string) $row['sesion_estado'] : null,
                'modo_tarifa' => (string) $row['modo_tarifa'],
                'terminal_codigo' => (string) $row['terminal_codigo'],
                'cajero_nombre' => (string) $row['cajero_nombre'],
                'cliente_documento' => $clientDoc,
                'cliente_nombre' => $row['cliente_nombre'] ?? 'Consumidor final',
                'tasa_bcv' => (string) $row['tasa_bcv'],
                'subtotal_usd' => (string) $row['subtotal_usd'],
                'descuento_usd' => (string) $row['descuento_usd'],
                'impuesto_iva_usd' => (string) $row['impuesto_iva_usd'],
                'igtf_usd' => (string) $row['igtf_usd'],
                'total_usd' => (string) $row['total_usd'],
                'subtotal_ves' => (string) $row['subtotal_ves'],
                'descuento_ves' => (string) $row['descuento_ves'],
                'impuesto_iva_ves' => (string) $row['impuesto_iva_ves'],
                'igtf_ves' => (string) $row['igtf_ves'],
                'total_ves' => (string) $row['total_ves'],
                'costo_total_usd' => $costUsd,
                'utilidad_bruta_usd' => $profitUsd,
                'tiene_sin_stock' => $hasNegativeStock,
                'pago_efectivo_usd' => (string) $row['pago_efectivo_usd'],
                'pago_zelle_usd' => (string) $row['pago_zelle_usd'],
                'pago_efectivo_ves' => (string) $row['pago_efectivo_ves'],
                'pago_pago_movil_ves' => (string) $row['pago_pago_movil_ves'],
                'pago_debito_ves' => (string) $row['pago_debito_ves'],
                'pago_credito_ves' => (string) $row['pago_credito_ves'],
                'pago_biopago_ves' => (string) $row['pago_biopago_ves'],
                'vuelto_efectivo_usd' => $vueltoEfectivoUsd,
                'vuelto_zelle_usd' => $vueltoZelleUsd,
                'vuelto_efectivo_ves' => $vueltoEfectivoVes,
                'vuelto_pago_movil_ves' => $vueltoPagoMovilVes,
                'vuelto_usd' => (string) $row['vuelto_usd'],
                'vuelto_ves' => (string) $row['vuelto_ves'],
            ];
            $items[] = $item;

            if ($isCompleted) {
                $countCompleted++;
                $sumUsd['subtotal_usd'] = Decimal::add($sumUsd['subtotal_usd'], $item['subtotal_usd'], Decimal::MONEY_SCALE);
                $sumUsd['descuento_usd'] = Decimal::add($sumUsd['descuento_usd'], $item['descuento_usd'], Decimal::MONEY_SCALE);
                $sumUsd['impuesto_iva_usd'] = Decimal::add($sumUsd['impuesto_iva_usd'], $item['impuesto_iva_usd'], Decimal::MONEY_SCALE);
                $sumUsd['igtf_usd'] = Decimal::add($sumUsd['igtf_usd'], $item['igtf_usd'], Decimal::MONEY_SCALE);
                $sumUsd['total_usd'] = Decimal::add($sumUsd['total_usd'], $item['total_usd'], Decimal::MONEY_SCALE);
                $sumUsd['costo_total_usd'] = Decimal::add($sumUsd['costo_total_usd'], $costUsd, Decimal::MONEY_SCALE);
                $sumUsd['utilidad_bruta_usd'] = Decimal::add($sumUsd['utilidad_bruta_usd'], $profitUsd, Decimal::MONEY_SCALE);

                $netCashUsd = Decimal::sub($item['pago_efectivo_usd'], $vueltoEfectivoUsd, Decimal::MONEY_SCALE);
                $sumUsd['efectivo_usd_neto'] = Decimal::add($sumUsd['efectivo_usd_neto'], $netCashUsd, Decimal::MONEY_SCALE);
                $netZelleUsd = Decimal::sub($item['pago_zelle_usd'], $vueltoZelleUsd, Decimal::MONEY_SCALE);
                $sumUsd['zelle_usd'] = Decimal::add($sumUsd['zelle_usd'], $netZelleUsd, Decimal::MONEY_SCALE);

                $sumVes['subtotal_ves'] = Decimal::add($sumVes['subtotal_ves'], $item['subtotal_ves'], Decimal::MONEY_SCALE);
                $sumVes['descuento_ves'] = Decimal::add($sumVes['descuento_ves'], $item['descuento_ves'], Decimal::MONEY_SCALE);
                $sumVes['impuesto_iva_ves'] = Decimal::add($sumVes['impuesto_iva_ves'], $item['impuesto_iva_ves'], Decimal::MONEY_SCALE);
                $sumVes['igtf_ves'] = Decimal::add($sumVes['igtf_ves'], $item['igtf_ves'], Decimal::MONEY_SCALE);
                $sumVes['total_ves'] = Decimal::add($sumVes['total_ves'], $item['total_ves'], Decimal::MONEY_SCALE);

                $netCashVes = Decimal::sub($item['pago_efectivo_ves'], $vueltoEfectivoVes, Decimal::MONEY_SCALE);
                $sumVes['efectivo_ves_neto'] = Decimal::add($sumVes['efectivo_ves_neto'], $netCashVes, Decimal::MONEY_SCALE);
                $netPagoMovilVes = Decimal::sub($item['pago_pago_movil_ves'], $vueltoPagoMovilVes, Decimal::MONEY_SCALE);
                $sumVes['pago_movil_ves'] = Decimal::add($sumVes['pago_movil_ves'], $netPagoMovilVes, Decimal::MONEY_SCALE);
                $sumVes['debito_ves'] = Decimal::add($sumVes['debito_ves'], $item['pago_debito_ves'], Decimal::MONEY_SCALE);
                $sumVes['credito_ves'] = Decimal::add($sumVes['credito_ves'], $item['pago_credito_ves'], Decimal::MONEY_SCALE);
                $sumVes['biopago_ves'] = Decimal::add($sumVes['biopago_ves'], $item['pago_biopago_ves'], Decimal::MONEY_SCALE);
            } elseif ($state === 'reembolsada') {
                $countRefunded++;
            } elseif ($state === 'anulada') {
                $countVoided++;
            }
        }

        // Equivalente real al dia actual usando la tasa BCV vigente (sin mezclar tasas historicas)
        $currentRateVes = $currentRate['tasa_ves'] ?? null;
        $totalVesAtCurrentRate = ($currentRateVes !== null && Decimal::isPositive($currentRateVes, Decimal::RATE_SCALE))
            ? Decimal::toVes($sumUsd['total_usd'], $currentRateVes, Decimal::MONEY_SCALE)
            : null;

        return [
            'periodo' => ['desde' => $from, 'hasta' => $to],
            'resumen' => [
                'ventas_completadas' => $countCompleted,
                'ventas_reembolsadas' => $countRefunded,
                'ventas_anuladas' => $countVoided,
                'incluye_sesion_abierta' => $includesOpenSession,
                'ventas_sin_stock' => $negativeStockCount,
                'tasa_bcv_actual' => $currentRateVes,
                'tasa_bcv_actual_fecha' => $currentRate['fecha_vigencia'] ?? null,
                'total_ves_a_tasa_actual' => $totalVesAtCurrentRate,
                'totales_usd' => $sumUsd,
                'totales_ves' => $sumVes,
            ],
            'items' => $items,
        ];
    }

    /**
     * @param list<array<string, mixed>> $rows
     * @return array<string, mixed>
     */
    public static function aggregateProfitRows(array $rows, string $from, string $to): array
    {
        $items = [];
        $totalRevenueUsd = '0.00';
        $totalCostUsd = '0.00';
        $totalProfitUsd = '0.00';
        $totalIvaUsd = '0.00';

        foreach ($rows as $row) {
            $revenueUsd = Decimal::roundHalfUp((string) $row['ingreso_neto_usd'], Decimal::MONEY_SCALE);
            $costUsd = Decimal::roundHalfUp((string) $row['costo_total_usd'], Decimal::MONEY_SCALE);
            $ivaUsd = Decimal::roundHalfUp((string) $row['iva_usd'], Decimal::MONEY_SCALE);
            $profitUsd = Decimal::sub($revenueUsd, $costUsd, Decimal::MONEY_SCALE);
            $margin = Decimal::isPositive($revenueUsd, Decimal::MONEY_SCALE)
                ? Decimal::mul(Decimal::div($profitUsd, $revenueUsd, 6), '100', Decimal::MONEY_SCALE)
                : '0.00';
            $missingCost = !empty($row['tiene_sin_costo']) || Decimal::isZero($costUsd, Decimal::MONEY_SCALE);
            $hasNegativeStock = !empty($row['tiene_sin_stock']);

            $items[] = [
                'producto_id' => (int) $row['producto_id'],
                'sku' => (string) $row['sku'],
                'nombre' => (string) $row['nombre'],
                'unidades_vendidas' => Decimal::roundHalfUp((string) $row['unidades_vendidas'], Decimal::QTY_SCALE),
                'ingreso_neto_usd' => $revenueUsd,
                'iva_usd' => $ivaUsd,
                'total_facturado_usd' => Decimal::roundHalfUp((string) $row['total_facturado_usd'], Decimal::MONEY_SCALE),
                'costo_total_usd' => $costUsd,
                'utilidad_bruta_usd' => $profitUsd,
                'margen_porcentaje' => $margin,
                'sin_costo' => $missingCost,
                'tiene_sin_stock' => $hasNegativeStock,
            ];

            $totalRevenueUsd = Decimal::add($totalRevenueUsd, $revenueUsd, Decimal::MONEY_SCALE);
            $totalCostUsd = Decimal::add($totalCostUsd, $costUsd, Decimal::MONEY_SCALE);
            $totalProfitUsd = Decimal::add($totalProfitUsd, $profitUsd, Decimal::MONEY_SCALE);
            $totalIvaUsd = Decimal::add($totalIvaUsd, $ivaUsd, Decimal::MONEY_SCALE);
        }

        $globalMargin = Decimal::isPositive($totalRevenueUsd, Decimal::MONEY_SCALE)
            ? Decimal::mul(Decimal::div($totalProfitUsd, $totalRevenueUsd, 6), '100', Decimal::MONEY_SCALE)
            : '0.00';

        return [
            'periodo' => ['desde' => $from, 'hasta' => $to],
            'resumen' => [
                'ingreso_neto_usd' => $totalRevenueUsd,
                'iva_usd' => $totalIvaUsd,
                'costo_total_usd' => $totalCostUsd,
                'utilidad_bruta_usd' => $totalProfitUsd,
                'margen_porcentaje' => $globalMargin,
            ],
            'items' => $items,
        ];
    }

    /**
     * Convierte una cadena numerica canonica ("1200.50") a decimal venezolano para Excel ("1200,50").
     */
    public static function formatCsvDecimalVe(string $value): string
    {
        $trimmed = trim($value);
        if (preg_match('/^-?\d+\.\d+$/', $trimmed) === 1) {
            return str_replace('.', ',', $trimmed);
        }
        return $value;
    }

    /**
     * Genera CSV UTF-8 con BOM, separador ';' (estandar Excel en espanol)
     * y proteccion contra formula injection.
     *
     * @param list<string> $headers
     * @param list<list<string>> $rows
     */
    public static function buildCsv(array $headers, array $rows, string $delimiter = ';'): string
    {
        $handle = fopen('php://temp', 'r+');
        if ($handle === false) {
            return '';
        }

        fwrite($handle, "\xEF\xBB\xBF");
        fputcsv($handle, array_map([self::class, 'sanitizeCsvCell'], $headers), $delimiter, '"', '');
        foreach ($rows as $row) {
            fputcsv($handle, array_map([self::class, 'sanitizeCsvCell'], $row), $delimiter, '"', '');
        }

        rewind($handle);
        $csv = stream_get_contents($handle);
        fclose($handle);

        return is_string($csv) ? $csv : '';
    }

    private static function sanitizeCsvCell(string $value): string
    {
        if ($value === '') {
            return $value;
        }

        $firstChar = $value[0];
        $trimmed = ltrim($value, " \t\r\n");
        $triggers = ['=', '+', '-', '@', "\t", "\r", "\n"];

        if (in_array($firstChar, $triggers, true) || ($trimmed !== '' && in_array($trimmed[0], ['=', '+', '-', '@'], true))) {
            // Preserva numeros negativos validos (ej. "-12.50" o "-12,50")
            if (preg_match('/^-\d+([.,]\d+)?$/', $value) === 1) {
                return $value;
            }
            return "'" . $value;
        }
        return $value;
    }

    /**
     * @param array<string, mixed> $query
     * @return array{0: string, 1: string}
     */
    public static function resolveDateRange(array $query): array
    {
        $today = (new DateTimeImmutable('today'))->format('Y-m-d');
        $defaultFrom = (new DateTimeImmutable('first day of this month'))->format('Y-m-d');

        $from = trim((string) ($query['desde'] ?? $defaultFrom));
        $to = trim((string) ($query['hasta'] ?? $today));

        if (!self::isValidIsoDate($from)) {
            throw new ValidationException('Fecha "desde" invalida. Usa formato AAAA-MM-DD.', [
                'desde' => 'Fecha de inicio invalida.',
            ]);
        }
        if (!self::isValidIsoDate($to)) {
            throw new ValidationException('Fecha "hasta" invalida. Usa formato AAAA-MM-DD.', [
                'hasta' => 'Fecha de fin invalida.',
            ]);
        }
        if ($from > $to) {
            throw new ValidationException('La fecha "desde" no puede ser mayor que la fecha "hasta".', [
                'desde' => 'Debe ser menor o igual a la fecha final.',
            ]);
        }

        $d1 = new DateTimeImmutable($from);
        $d2 = new DateTimeImmutable($to);
        $days = (int) $d1->diff($d2)->days;
        if ($days > self::MAX_RANGE_DAYS) {
            throw new ValidationException(
                sprintf('El rango maximo permitido es de %d dias.', self::MAX_RANGE_DAYS),
                ['hasta' => 'Reduce el rango de fechas para generar el reporte.'],
            );
        }

        return [$from, $to];
    }

    private static function isValidIsoDate(string $date): bool
    {
        $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $date);
        return $parsed !== false && $parsed->format('Y-m-d') === $date;
    }
}
