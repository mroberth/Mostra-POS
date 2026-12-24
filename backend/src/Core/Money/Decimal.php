<?php

declare(strict_types=1);

namespace PosCore\Core\Money;

use DivisionByZeroError;
use InvalidArgumentException;

/**
 * Operaciones monetarias y fiscales exactas basadas exclusivamente en bcmath.
 * Prohibido el uso de float/double o aritmetica nativa de PHP para dinero.
 */
final class Decimal
{
    public const int MONEY_SCALE = 2;
    public const int RATE_SCALE = 4;
    public const int QTY_SCALE = 3;
    public const int MAX_ALLOWED_SCALE = 12;

    private const int INTERNAL_GUARD_DIGITS = 10;

    private function __construct() {}

    public static function add(string $a, string $b, int $scale = self::MONEY_SCALE): string
    {
        self::validateDecimal($a);
        self::validateDecimal($b);
        self::validateScale($scale);

        $workScale = max($scale, self::extractScale($a), self::extractScale($b));
        $raw = bcadd($a, $b, $workScale);

        return self::roundHalfUp($raw, $scale);
    }

    public static function sub(string $a, string $b, int $scale = self::MONEY_SCALE): string
    {
        self::validateDecimal($a);
        self::validateDecimal($b);
        self::validateScale($scale);

        $workScale = max($scale, self::extractScale($a), self::extractScale($b));
        $raw = bcsub($a, $b, $workScale);

        return self::roundHalfUp($raw, $scale);
    }

    public static function mul(string $a, string $b, int $scale = self::RATE_SCALE): string
    {
        self::validateDecimal($a);
        self::validateDecimal($b);
        self::validateScale($scale);

        $exactProductScale = max($scale + self::INTERNAL_GUARD_DIGITS, self::extractScale($a) + self::extractScale($b));
        $raw = bcmul($a, $b, $exactProductScale);

        return self::roundHalfUp($raw, $scale);
    }

    public static function div(string $a, string $b, int $scale = self::RATE_SCALE): string
    {
        self::validateDecimal($a);
        self::validateDecimal($b);
        self::validateScale($scale);

        if (self::isZero($b, max(self::extractScale($b), self::INTERNAL_GUARD_DIGITS))) {
            throw new DivisionByZeroError('Division por cero no permitida en calculo monetario.');
        }

        $workScale = $scale + self::INTERNAL_GUARD_DIGITS;
        $raw = bcdiv($a, $b, $workScale);

        return self::roundHalfUp($raw, $scale);
    }

    /**
     * Redondeo comercial/contable simetrico Half-Up (away from zero) usando solo bcmath.
     * Garantiza round(-x) === -round(x) sin artefactos de "-0.00".
     */
    public static function roundHalfUp(string $value, int $scale = self::MONEY_SCALE): string
    {
        self::validateDecimal($value);
        self::validateScale($scale);

        $isNegative = str_starts_with($value, '-');
        $unsigned = ltrim($value, '-');
        $parts = explode('.', $unsigned, 2);
        $fracPart = $parts[1] ?? '';

        $truncated = bcadd($unsigned, '0', $scale);

        if (strlen($fracPart) > $scale && $fracPart[$scale] >= '5') {
            $increment = $scale === 0
                ? '1'
                : '0.' . str_repeat('0', $scale - 1) . '1';
            $rounded = bcadd($truncated, $increment, $scale);
        } else {
            $rounded = $truncated;
        }

        if ($isNegative && bccomp($rounded, '0', $scale) !== 0) {
            return '-' . $rounded;
        }

        return $rounded;
    }

    /**
     * Convierte un monto en USD a Bolivares (VES) aplicando la tasa BCV y redondeo half-up.
     */
    public static function toVes(string $usd, string $bcvRate, int $scale = self::MONEY_SCALE): string
    {
        self::validateDecimal($usd);
        self::validateDecimal($bcvRate);
        self::validateScale($scale);
        self::assertPositiveRate($bcvRate);

        return self::mul($usd, $bcvRate, $scale);
    }

    /**
     * Convierte un monto en Bolivares (VES) a USD dividiendo por la tasa BCV y aplicando redondeo half-up.
     */
    public static function toUsd(string $ves, string $bcvRate, int $scale = self::MONEY_SCALE): string
    {
        self::validateDecimal($ves);
        self::validateDecimal($bcvRate);
        self::validateScale($scale);
        self::assertPositiveRate($bcvRate);

        return self::div($ves, $bcvRate, $scale);
    }

    public static function compare(string $a, string $b, int $scale = self::RATE_SCALE): int
    {
        self::validateDecimal($a);
        self::validateDecimal($b);
        self::validateScale($scale);

        $workScale = max($scale, self::extractScale($a), self::extractScale($b));
        return bccomp($a, $b, $workScale);
    }

    public static function equals(string $a, string $b, int $scale = self::RATE_SCALE): bool
    {
        return self::compare($a, $b, $scale) === 0;
    }

    public static function greaterThan(string $a, string $b, int $scale = self::RATE_SCALE): bool
    {
        return self::compare($a, $b, $scale) === 1;
    }

    public static function greaterThanOrEqual(string $a, string $b, int $scale = self::RATE_SCALE): bool
    {
        return self::compare($a, $b, $scale) >= 0;
    }

    public static function lessThan(string $a, string $b, int $scale = self::RATE_SCALE): bool
    {
        return self::compare($a, $b, $scale) === -1;
    }

    public static function lessThanOrEqual(string $a, string $b, int $scale = self::RATE_SCALE): bool
    {
        return self::compare($a, $b, $scale) <= 0;
    }

    public static function isZero(string $value, int $scale = self::RATE_SCALE): bool
    {
        return self::compare($value, '0', $scale) === 0;
    }

    public static function isPositive(string $value, int $scale = self::RATE_SCALE): bool
    {
        return self::compare($value, '0', $scale) === 1;
    }

    public static function isNegative(string $value, int $scale = self::RATE_SCALE): bool
    {
        return self::compare($value, '0', $scale) === -1;
    }

    public static function validateDecimal(string $value): void
    {
        if (preg_match('/^-?\d+(\.\d+)?$/', $value) !== 1) {
            throw new InvalidArgumentException(
                sprintf('Valor decimal invalido "%s". Debe ser una cadena numerica exacta sin notacion cientifica.', $value),
            );
        }
    }

    public static function validateScale(int $scale): void
    {
        if ($scale < 0 || $scale > self::MAX_ALLOWED_SCALE) {
            throw new InvalidArgumentException(
                sprintf('Escala decimal invalida (%d). Debe estar entre 0 y %d.', $scale, self::MAX_ALLOWED_SCALE),
            );
        }
    }

    public static function assertMaxScale(string $value, int $maxScale): void
    {
        self::validateDecimal($value);
        self::validateScale($maxScale);

        $actualScale = self::extractScale($value);
        if ($actualScale > $maxScale) {
            throw new InvalidArgumentException(
                sprintf('El valor "%s" tiene %d decimales, excediendo el maximo permitido de %d.', $value, $actualScale, $maxScale),
            );
        }
    }

    private static function assertPositiveRate(string $rate): void
    {
        if (!self::isPositive($rate, max(self::RATE_SCALE, self::extractScale($rate)))) {
            throw new InvalidArgumentException(
                sprintf('La tasa de cambio BCV debe ser estrictamente mayor a cero; recibido "%s".', $rate),
            );
        }
    }

    private static function extractScale(string $value): int
    {
        $dotPos = strpos($value, '.');
        if ($dotPos === false) {
            return 0;
        }

        return strlen($value) - $dotPos - 1;
    }
}
