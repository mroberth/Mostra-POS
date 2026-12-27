<?php

declare(strict_types=1);

namespace PosCore\Modules\Receivables;

use PosCore\Core\Money\Decimal;

/**
 * Calculos exactos con bcmath para cuentas por cobrar indexadas a USD y retenciones IVA/ISLR (COM-01, COM-03).
 */
final class ReceivableCalculator
{
    /**
     * Convierte un abono en USD o VES a su equivalente exacto en ambas monedas usando la tasa BCV del dia del pago.
     *
     * @return array{monto_usd: string, monto_ves: string}
     */
    public static function convertPaymentAmount(string $amount, string $currency, string $bcvRate): array
    {
        $normAmount = Decimal::roundHalfUp($amount, Decimal::MONEY_SCALE);
        $normRate = Decimal::roundHalfUp($bcvRate, Decimal::RATE_SCALE);

        if (strtoupper($currency) === 'USD') {
            return [
                'monto_usd' => $normAmount,
                'monto_ves' => Decimal::toVes($normAmount, $normRate, Decimal::MONEY_SCALE),
            ];
        }

        return [
            'monto_usd' => Decimal::toUsd($normAmount, $normRate, Decimal::MONEY_SCALE),
            'monto_ves' => $normAmount,
        ];
    }

    /**
     * Calcula el nuevo saldo pendiente y estado resultante tras aplicar un abono en USD.
     *
     * @return array{nuevo_saldo_usd: string, estado: string}
     */
    public static function applyPaymentToBalance(string $currentBalanceUsd, string $paymentUsd): array
    {
        $newBalance = Decimal::sub($currentBalanceUsd, $paymentUsd, Decimal::MONEY_SCALE);
        if (Decimal::isZero($newBalance, Decimal::MONEY_SCALE)) {
            return [
                'nuevo_saldo_usd' => '0.00',
                'estado' => 'pagada',
            ];
        }

        return [
            'nuevo_saldo_usd' => $newBalance,
            'estado' => 'parcial',
        ];
    }

    /**
     * Calcula monto retenido de IVA (75% / 100%) o ISLR en USD y VES usando bcmath exacto.
     *
     * @return array{monto_retenido_usd: string, monto_retenido_ves: string}
     */
    public static function calculateRetention(string $baseUsd, string $percent, string $bcvRate): array
    {
        $ratio = Decimal::div($percent, '100', 6);
        $retainedUsd = Decimal::mul($baseUsd, $ratio, Decimal::MONEY_SCALE);
        $retainedVes = Decimal::toVes($retainedUsd, $bcvRate, Decimal::MONEY_SCALE);

        return [
            'monto_retenido_usd' => $retainedUsd,
            'monto_retenido_ves' => $retainedVes,
        ];
    }
}
