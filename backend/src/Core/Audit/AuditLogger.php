<?php

declare(strict_types=1);

namespace PosCore\Core\Audit;

use PDO;
use PDOException;
use PosCore\Core\Exceptions\RepositoryException;

final class AuditLogger
{
    public function __construct(private readonly PDO $pdo) {}

    /**
     * @param array<string, mixed>|null $before
     * @param array<string, mixed>|null $after
     */
    public function record(
        ?int $userId,
        string $action,
        string $entityType,
        string|int $entityId,
        ?array $before = null,
        ?array $after = null,
        ?string $ipAddress = null,
        ?int $terminalId = null,
    ): void {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO registros_auditoria (
    usuario_id,
    terminal_id,
    accion,
    tipo_entidad,
    entidad_id,
    antes_json,
    despues_json,
    direccion_ip
) VALUES (
    :usuario_id,
    :terminal_id,
    :accion,
    :tipo_entidad,
    :entidad_id,
    :antes_json,
    :despues_json,
    :direccion_ip
)
SQL);

            $stmt->execute([
                ':usuario_id' => $userId,
                ':terminal_id' => $terminalId,
                ':accion' => $action,
                ':tipo_entidad' => $entityType,
                ':entidad_id' => (string) $entityId,
                ':antes_json' => $before !== null ? json_encode($before, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null,
                ':despues_json' => $after !== null ? json_encode($after, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null,
                ':direccion_ip' => $ipAddress,
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error registrando evento de auditoria.', previous: $e);
        }
    }
}
