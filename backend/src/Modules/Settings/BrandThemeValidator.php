<?php

declare(strict_types=1);

namespace PosCore\Modules\Settings;

use InvalidArgumentException;

/**
 * Validacion de paleta dinamica por comercio con calculo exacto de contraste WCAG 2.1 (PER-02).
 * Nota: no realiza aritmetica monetaria; solo luminancia relativa sRGB.
 */
final class BrandThemeValidator
{
    public const string DEFAULT_PRIMARY = '#0A1136';
    public const string DEFAULT_ACCENT = '#26D3B4';
    public const string DEFAULT_INTERACTIVE = '#008BA5';
    public const string LIGHT_INK = '#FFFFFF';
    public const string DARK_INK = '#0A1136';
    public const string LIGHT_SURFACE = '#FFFFFF';

    public const float MIN_CONTRAST_AA = 4.5;
    public const float MIN_CONTRAST_AA_UI = 3.0;

    public static function normalizeHex(string $raw): string
    {
        $clean = strtoupper(trim($raw));
        if (preg_match('/^#([0-9A-F]{6})$/', $clean) === 1) {
            return $clean;
        }
        if (preg_match('/^([0-9A-F]{6})$/', $clean) === 1) {
            return '#' . $clean;
        }
        if (preg_match('/^#?([0-9A-F])([0-9A-F])([0-9A-F])$/', $clean, $m) === 1) {
            return '#' . $m[1] . $m[1] . $m[2] . $m[2] . $m[3] . $m[3];
        }

        throw new InvalidArgumentException('Usa un color hexadecimal valido en formato #RRGGBB (ejemplo: #0A1136).');
    }

    /**
     * @return array{r: int, g: int, b: int}
     */
    public static function hexToRgb(string $hex): array
    {
        $normalized = self::normalizeHex($hex);
        return [
            'r' => (int) hexdec(substr($normalized, 1, 2)),
            'g' => (int) hexdec(substr($normalized, 3, 2)),
            'b' => (int) hexdec(substr($normalized, 5, 2)),
        ];
    }

    public static function relativeLuminance(string $hex): float
    {
        $rgb = self::hexToRgb($hex);
        $toLinear = static function (int $channel): float {
            $srgb = $channel / 255.0;
            return $srgb <= 0.03928 ? $srgb / 12.92 : (($srgb + 0.055) / 1.055) ** 2.4;
        };

        return (0.2126 * $toLinear($rgb['r']))
            + (0.7152 * $toLinear($rgb['g']))
            + (0.0722 * $toLinear($rgb['b']));
    }

    public static function contrastRatio(string $hexA, string $hexB): float
    {
        $lumA = self::relativeLuminance($hexA);
        $lumB = self::relativeLuminance($hexB);
        $lighter = max($lumA, $lumB);
        $darker = min($lumA, $lumB);

        return round(($lighter + 0.05) / ($darker + 0.05), 2);
    }

    /**
     * Elige la tinta (#FFFFFF o #0A1136) que ofrece mayor contraste WCAG sobre el fondo indicado.
     */
    public static function pickAccessibleForeground(string $bgHex): string
    {
        $lightRatio = self::contrastRatio($bgHex, self::LIGHT_INK);
        $darkRatio = self::contrastRatio($bgHex, self::DARK_INK);

        return $darkRatio >= $lightRatio ? self::DARK_INK : self::LIGHT_INK;
    }

    /**
     * Evalua una paleta completa y devuelve metadata de contraste WCAG AA lista para frontend/backend.
     *
     * @return array{
     *   color_primario: string,
     *   color_acento: string,
     *   color_interactivo: string,
     *   fg_primario: string,
     *   fg_acento: string,
     *   contraste_primario: float,
     *   contraste_acento: float,
     *   contraste_interactivo_superficie: float,
     *   cumple_wcag_aa: bool,
     *   errores: array<string, string>
     * }
     */
    public static function evaluatePalette(
        string $primaryRaw,
        string $accentRaw,
        string $interactiveRaw,
    ): array {
        $primary = self::normalizeHex($primaryRaw);
        $accent = self::normalizeHex($accentRaw);
        $interactive = self::normalizeHex($interactiveRaw);

        $fgPrimary = self::pickAccessibleForeground($primary);
        $fgAccent = self::pickAccessibleForeground($accent);

        $contrastPrimary = self::contrastRatio($primary, $fgPrimary);
        $contrastAccent = self::contrastRatio($accent, $fgAccent);
        $contrastInteractive = self::contrastRatio($interactive, self::LIGHT_SURFACE);

        $errors = [];
        if ($contrastPrimary < self::MIN_CONTRAST_AA) {
            $errors['marca.color_primario'] = sprintf(
                'El color primario solo logra contraste %.2f:1 (minimo WCAG AA: 4.5:1).',
                $contrastPrimary,
            );
        }
        if ($contrastAccent < self::MIN_CONTRAST_AA) {
            $errors['marca.color_acento'] = sprintf(
                'El color de acento solo logra contraste %.2f:1 con su tinta (minimo WCAG AA: 4.5:1).',
                $contrastAccent,
            );
        }
        if ($contrastInteractive < self::MIN_CONTRAST_AA_UI) {
            $errors['marca.color_interactivo'] = sprintf(
                'El color interactivo es demasiado claro sobre fondo blanco (%.2f:1; minimo 3.0:1).',
                $contrastInteractive,
            );
        }

        return [
            'color_primario' => $primary,
            'color_acento' => $accent,
            'color_interactivo' => $interactive,
            'fg_primario' => $fgPrimary,
            'fg_acento' => $fgAccent,
            'contraste_primario' => $contrastPrimary,
            'contraste_acento' => $contrastAccent,
            'contraste_interactivo_superficie' => $contrastInteractive,
            'cumple_wcag_aa' => $errors === [],
            'errores' => $errors,
        ];
    }
}
