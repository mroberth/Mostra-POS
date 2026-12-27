<?php

declare(strict_types=1);

namespace PosCore\Modules\Settings;

use PDO;
use PDOException;
use PosCore\Core\Exceptions\RepositoryException;

/**
 * Persistencia de preferencias por usuario y terminal (PER-04).
 */
final class UserPreferencesRepository
{
    public const array DEFAULT_PAYMENT_ORDER = [
        'efectivo_ves',
        'efectivo_usd',
        'pago_movil',
        'debito',
        'credito',
        'biopago',
        'zelle',
    ];

    public function __construct(private readonly PDO $pdo) {}

    /**
     * @return array<string, mixed>|null
     */
    public function findByUserAndTerminal(int $userId, int $terminalId): ?array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT
    id,
    usuario_id,
    terminal_id,
    productos_favoritos_json,
    mostrar_fotos,
    densidad_catalogo,
    orden_metodos_pago_json,
    moneda_protagonista,
    actualizado_en
FROM preferencias_usuario_terminal
WHERE usuario_id = :usuario_id
  AND terminal_id = :terminal_id
LIMIT 1
SQL);
            $stmt->execute([
                ':usuario_id' => $userId,
                ':terminal_id' => $terminalId,
            ]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($row === false) {
                return null;
            }

            return self::hydrate($row);
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando preferencias del usuario.', previous: $e);
        }
    }

    /**
     * @param list<int> $favoriteProductIds
     * @param list<string> $paymentOrder
     * @return array<string, mixed>
     */
    public function upsert(
        int $userId,
        int $terminalId,
        array $favoriteProductIds,
        bool $showPhotos,
        string $density,
        array $paymentOrder,
        string $primaryCurrency,
    ): array {
        $favoritesJson = json_encode(array_values($favoriteProductIds), JSON_THROW_ON_ERROR);
        $methodsJson = json_encode(array_values($paymentOrder), JSON_THROW_ON_ERROR);

        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO preferencias_usuario_terminal (
    usuario_id,
    terminal_id,
    productos_favoritos_json,
    mostrar_fotos,
    densidad_catalogo,
    orden_metodos_pago_json,
    moneda_protagonista
) VALUES (
    :usuario_id,
    :terminal_id,
    :productos_favoritos_json,
    :mostrar_fotos,
    :densidad_catalogo,
    :orden_metodos_pago_json,
    :moneda_protagonista
)
ON DUPLICATE KEY UPDATE
    productos_favoritos_json = VALUES(productos_favoritos_json),
    mostrar_fotos = VALUES(mostrar_fotos),
    densidad_catalogo = VALUES(densidad_catalogo),
    orden_metodos_pago_json = VALUES(orden_metodos_pago_json),
    moneda_protagonista = VALUES(moneda_protagonista)
SQL);
            $stmt->execute([
                ':usuario_id' => $userId,
                ':terminal_id' => $terminalId,
                ':productos_favoritos_json' => $favoritesJson,
                ':mostrar_fotos' => $showPhotos ? 1 : 0,
                ':densidad_catalogo' => $density,
                ':orden_metodos_pago_json' => $methodsJson,
                ':moneda_protagonista' => $primaryCurrency,
            ]);

            return $this->findByUserAndTerminal($userId, $terminalId) ?? [];
        } catch (PDOException $e) {
            throw new RepositoryException('Error guardando preferencias del usuario.', previous: $e);
        }
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findTerminalByCode(string $code): ?array
    {
        try {
            $stmt = $this->pdo->prepare('SELECT id, codigo, nombre, activo FROM terminales WHERE codigo = :codigo LIMIT 1');
            $stmt->execute([':codigo' => $code]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            return $row !== false ? $row : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando terminal.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private static function hydrate(array $row): array
    {
        $favorites = json_decode((string) $row['productos_favoritos_json'], true);
        $methods = json_decode((string) $row['orden_metodos_pago_json'], true);

        return [
            'usuario_id' => (int) $row['usuario_id'],
            'terminal_id' => (int) $row['terminal_id'],
            'productos_favoritos' => is_array($favorites)
                ? array_values(array_map('intval', $favorites))
                : [],
            'mostrar_fotos' => (bool) $row['mostrar_fotos'],
            'densidad_catalogo' => in_array((string) $row['densidad_catalogo'], ['tactil', 'compacta'], true)
                ? (string) $row['densidad_catalogo']
                : 'tactil',
            'orden_metodos_pago' => is_array($methods) && $methods !== []
                ? array_values(array_map('strval', $methods))
                : self::DEFAULT_PAYMENT_ORDER,
            'moneda_protagonista' => strtoupper((string) $row['moneda_protagonista']) === 'VES' ? 'VES' : 'USD',
            'actualizado_en' => (string) $row['actualizado_en'],
        ];
    }
}
