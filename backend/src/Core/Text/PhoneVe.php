<?php

declare(strict_types=1);

namespace PosCore\Core\Text;

use InvalidArgumentException;

/**
 * Normalización y validación estricta de números móviles venezolanos.
 *
 * Prefijos permitidos:
 * - Digitel:  0412, 0422
 * - Movistar: 0414, 0424
 * - Movilnet: 0416, 0426
 *
 * Formato empaquetado en base de datos: 11 dígitos sin espacios ni guiones (ej. 04129298008).
 */
final class PhoneVe
{
    /** @var list<string> */
    public const array ALLOWED_PREFIXES = ['0412', '0422', '0414', '0424', '0416', '0426'];

    public const string PACKED_PATTERN = '/^(0412|0422|0414|0424|0416|0426)\d{7}$/';

    private function __construct() {}

    /**
     * Empaqueta y valida un teléfono móvil venezolano opcional.
     * Devuelve `null` si está vacío o 11 dígitos (`04XXXXXXXXX`) si es válido.
     *
     * @throws InvalidArgumentException si el prefijo o longitud son inválidos.
     */
    public static function normalizeOptional(?string $raw): ?string
    {
        if ($raw === null) {
            return null;
        }

        $trimmed = trim($raw);
        if ($trimmed === '') {
            return null;
        }

        // Quitar separadores visuales comunes antes de validar dígitos
        $compact = preg_replace('/[\s\-().]+/', '', $trimmed) ?? '';
        if ($compact === '') {
            return null;
        }

        // Permitir pegado con código de país (+58 o 58) si los 10 dígitos restantes son móviles VE
        if (str_starts_with($compact, '+58')) {
            $compact = '0' . substr($compact, 3);
        } elseif (strlen($compact) === 12 && str_starts_with($compact, '58')) {
            $compact = '0' . substr($compact, 2);
        }

        if (preg_match('/^\d+$/', $compact) !== 1) {
            throw new InvalidArgumentException(
                'El teléfono solo debe contener dígitos con prefijo venezolano válido (0412, 0422, 0414, 0424, 0416 o 0426).',
            );
        }

        if (preg_match(self::PACKED_PATTERN, $compact) !== 1) {
            throw new InvalidArgumentException(
                'Ingresa un número móvil venezolano válido (0412, 0422, 0414, 0424, 0416 o 0426 seguido de 7 dígitos, ej. 04129298008).',
            );
        }

        return $compact;
    }

    public static function isValidPacked(string $value): bool
    {
        return preg_match(self::PACKED_PATTERN, $value) === 1;
    }

    /**
     * Formato legible opcional para mostrar en UI/tickets (`0412-9298008`).
     */
    public static function formatDisplay(?string $packed): ?string
    {
        if ($packed === null || $packed === '') {
            return null;
        }
        if (self::isValidPacked($packed)) {
            return substr($packed, 0, 4) . '-' . substr($packed, 4);
        }
        return $packed;
    }
}
