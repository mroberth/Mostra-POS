<?php

declare(strict_types=1);

namespace PosCore\Modules\Settings;

use InvalidArgumentException;

/**
 * Esquema y validacion de bloques reordenables/activables del ticket termico (PER-03).
 */
final class ReceiptBlocks
{
    public const array ALLOWED_IDS = [
        'logo',
        'datos_comercio',
        'aviso_fiscal',
        'vendedor',
        'cliente',
        'items',
        'ahorro_mayor',
        'totales',
        'pagos',
        'garantias_categoria',
        'qr',
        'pie_ticket',
    ];

    /**
     * @return list<array{id: string, activo: bool}>
     */
    public static function defaults(): array
    {
        return [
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
    }

    /**
     * @return list<array{id: string, activo: bool}>
     */
    public static function normalizeList(mixed $raw): array
    {
        if (is_string($raw)) {
            $decoded = json_decode($raw, true);
            if (!is_array($decoded)) {
                throw new InvalidArgumentException('Formato invalido para bloques del ticket.');
            }
            $raw = $decoded;
        }

        if (!is_array($raw)) {
            throw new InvalidArgumentException('Los bloques del ticket deben ser una lista ordenada.');
        }

        $seen = [];
        $result = [];
        foreach ($raw as $entry) {
            if (!is_array($entry) || !isset($entry['id']) || !is_string($entry['id'])) {
                throw new InvalidArgumentException('Cada bloque debe indicar su identificador "id".');
            }
            $id = trim($entry['id']);
            if (!in_array($id, self::ALLOWED_IDS, true)) {
                throw new InvalidArgumentException(sprintf('Bloque de ticket no permitido: %s.', $id));
            }
            if (isset($seen[$id])) {
                continue;
            }
            $seen[$id] = true;
            $result[] = [
                'id' => $id,
                'activo' => array_key_exists('activo', $entry) ? (bool) $entry['activo'] : true,
            ];
        }

        // Asegurar que no falten bloques obligatorios/nuevos
        foreach (self::defaults() as $def) {
            if (!isset($seen[$def['id']])) {
                $result[] = $def;
            }
        }

        return $result;
    }

    /**
     * @return array<string, string>
     */
    public static function normalizeCategoryWarranties(mixed $raw): array
    {
        if (is_string($raw)) {
            $trimmed = trim($raw);
            if ($trimmed === '') {
                return [];
            }
            $decoded = json_decode($trimmed, true);
            if (!is_array($decoded)) {
                throw new InvalidArgumentException('Formato invalido para garantias por categoria.');
            }
            $raw = $decoded;
        }

        if (!is_array($raw)) {
            throw new InvalidArgumentException('Las garantias por categoria deben ser un objeto JSON.');
        }

        $normalized = [];
        foreach ($raw as $catId => $text) {
            $key = trim((string) $catId);
            if (preg_match('/^\d+$/', $key) !== 1) {
                throw new InvalidArgumentException('Cada garantia debe asociarse a un ID numerico de categoria.');
            }
            $cleanText = trim((string) ($text ?? ''));
            if ($cleanText === '') {
                continue;
            }
            if (mb_strlen($cleanText) > 200) {
                throw new InvalidArgumentException('Cada texto de garantia puede tener hasta 200 caracteres.');
            }
            $normalized[$key] = $cleanText;
        }

        return $normalized;
    }
}
