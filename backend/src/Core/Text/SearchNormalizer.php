<?php

declare(strict_types=1);

namespace PosCore\Core\Text;

final class SearchNormalizer
{
    private const array ACCENT_MAP = [
        'á' => 'a', 'à' => 'a', 'ä' => 'a', 'â' => 'a', 'ã' => 'a',
        'é' => 'e', 'è' => 'e', 'ë' => 'e', 'ê' => 'e',
        'í' => 'i', 'ì' => 'i', 'ï' => 'i', 'î' => 'i',
        'ó' => 'o', 'ò' => 'o', 'ö' => 'o', 'ô' => 'o', 'õ' => 'o',
        'ú' => 'u', 'ù' => 'u', 'ü' => 'u', 'û' => 'u',
        'ñ' => 'n', 'ç' => 'c',
    ];

    private function __construct() {}

    public static function normalize(string $text): string
    {
        $lower = mb_strtolower(trim($text), 'UTF-8');
        $withoutAccents = strtr($lower, self::ACCENT_MAP);
        $collapsed = preg_replace('/\s+/u', ' ', $withoutAccents) ?? $withoutAccents;

        return trim($collapsed);
    }

    public static function buildProductSearchText(
        string $sku,
        ?string $barcode,
        string $name,
    ): string {
        $parts = array_filter(
            [$sku, $barcode ?? '', $name],
            static fn(string $part): bool => trim($part) !== '',
        );

        $combined = self::normalize(implode(' ', $parts));
        return mb_substr($combined, 0, 400, 'UTF-8');
    }
}
