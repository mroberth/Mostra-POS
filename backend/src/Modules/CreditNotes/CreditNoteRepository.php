<?php

declare(strict_types=1);

namespace PosCore\Modules\CreditNotes;

use PDO;
use PDOException;
use PosCore\Core\Exceptions\RepositoryException;

final class CreditNoteRepository
{
    public function __construct(private readonly PDO $pdo) {}

    /**
     * @return array<int, string> detalle_venta_id => cantidad ya devuelta
     */
    public function getReturnedQuantitiesBySale(int $saleId): array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT dnc.detalle_venta_id, SUM(dnc.cantidad) AS total_devuelto
FROM detalle_notas_credito dnc
INNER JOIN notas_credito nc ON nc.id = dnc.nota_credito_id
WHERE nc.venta_id = :venta_id
GROUP BY dnc.detalle_venta_id
SQL);
            $stmt->execute([':venta_id' => $saleId]);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

            $map = [];
            foreach ($rows as $row) {
                $map[(int) $row['detalle_venta_id']] = (string) $row['total_devuelto'];
            }
            return $map;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando cantidades ya devueltas.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $data
     */
    public function insertCreditNote(array $data): int
    {
        try {
            $tempNumber = 'TMP-' . bin2hex(random_bytes(8));
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO notas_credito (
    numero_nota, venta_id, sesion_caja_id, almacen_id, usuario_id, tasa_bcv,
    subtotal_usd, descuento_usd, impuesto_iva_usd, total_usd,
    subtotal_ves, descuento_ves, impuesto_iva_ves, total_ves,
    metodo_reembolso, moneda_reembolso, monto_reembolso, motivo, referencia_reembolso
) VALUES (
    :numero_nota, :venta_id, :sesion_caja_id, :almacen_id, :usuario_id, :tasa_bcv,
    :subtotal_usd, :descuento_usd, :impuesto_iva_usd, :total_usd,
    :subtotal_ves, :descuento_ves, :impuesto_iva_ves, :total_ves,
    :metodo_reembolso, :moneda_reembolso, :monto_reembolso, :motivo, :referencia_reembolso
)
SQL);
            $stmt->execute([
                ':numero_nota' => $tempNumber,
                ':venta_id' => $data['venta_id'],
                ':sesion_caja_id' => $data['sesion_caja_id'],
                ':almacen_id' => $data['almacen_id'],
                ':usuario_id' => $data['usuario_id'],
                ':tasa_bcv' => $data['tasa_bcv'],
                ':subtotal_usd' => $data['subtotal_usd'],
                ':descuento_usd' => $data['descuento_usd'],
                ':impuesto_iva_usd' => $data['impuesto_iva_usd'],
                ':total_usd' => $data['total_usd'],
                ':subtotal_ves' => $data['subtotal_ves'],
                ':descuento_ves' => $data['descuento_ves'],
                ':impuesto_iva_ves' => $data['impuesto_iva_ves'],
                ':total_ves' => $data['total_ves'],
                ':metodo_reembolso' => $data['metodo_reembolso'],
                ':moneda_reembolso' => $data['moneda_reembolso'],
                ':monto_reembolso' => $data['monto_reembolso'],
                ':motivo' => $data['motivo'],
                ':referencia_reembolso' => $data['referencia_reembolso'],
            ]);

            $id = (int) $this->pdo->lastInsertId();
            $upd = $this->pdo->prepare('UPDATE notas_credito SET numero_nota = :num WHERE id = :id');
            $upd->execute([':num' => sprintf('NC-%08d', $id), ':id' => $id]);

            return $id;
        } catch (PDOException $e) {
            throw new RepositoryException('Error guardando la nota de credito.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $line
     */
    public function insertCreditNoteLine(int $creditNoteId, array $line): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO detalle_notas_credito (
    nota_credito_id, detalle_venta_id, producto_id, sku_producto_historico, nombre_producto_historico,
    cantidad, subtotal_usd, descuento_usd, impuesto_iva_usd, total_linea_usd,
    subtotal_ves, descuento_ves, impuesto_iva_ves, total_linea_ves
) VALUES (
    :nota_credito_id, :detalle_venta_id, :producto_id, :sku_producto_historico, :nombre_producto_historico,
    :cantidad, :subtotal_usd, :descuento_usd, :impuesto_iva_usd, :total_linea_usd,
    :subtotal_ves, :descuento_ves, :impuesto_iva_ves, :total_linea_ves
)
SQL);
            $stmt->execute([
                ':nota_credito_id' => $creditNoteId,
                ':detalle_venta_id' => $line['detalle_venta_id'],
                ':producto_id' => $line['producto_id'],
                ':sku_producto_historico' => $line['sku_producto_historico'],
                ':nombre_producto_historico' => $line['nombre_producto_historico'],
                ':cantidad' => $line['cantidad'],
                ':subtotal_usd' => $line['subtotal_usd'],
                ':descuento_usd' => $line['descuento_usd'],
                ':impuesto_iva_usd' => $line['impuesto_iva_usd'],
                ':total_linea_usd' => $line['total_linea_usd'],
                ':subtotal_ves' => $line['subtotal_ves'],
                ':descuento_ves' => $line['descuento_ves'],
                ':impuesto_iva_ves' => $line['impuesto_iva_ves'],
                ':total_linea_ves' => $line['total_linea_ves'],
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error guardando linea de nota de credito.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $data
     */
    public function insertDebitNote(array $data): int
    {
        try {
            $tempNumber = 'TMP-' . bin2hex(random_bytes(8));
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO notas_debito (
    numero_nota, venta_id, usuario_id, tasa_bcv,
    subtotal_usd, impuesto_iva_usd, total_usd,
    subtotal_ves, impuesto_iva_ves, total_ves, motivo
) VALUES (
    :numero_nota, :venta_id, :usuario_id, :tasa_bcv,
    :subtotal_usd, :impuesto_iva_usd, :total_usd,
    :subtotal_ves, :impuesto_iva_ves, :total_ves, :motivo
)
SQL);
            $stmt->execute([
                ':numero_nota' => $tempNumber,
                ':venta_id' => $data['venta_id'],
                ':usuario_id' => $data['usuario_id'],
                ':tasa_bcv' => $data['tasa_bcv'],
                ':subtotal_usd' => $data['subtotal_usd'],
                ':impuesto_iva_usd' => $data['impuesto_iva_usd'],
                ':total_usd' => $data['total_usd'],
                ':subtotal_ves' => $data['subtotal_ves'],
                ':impuesto_iva_ves' => $data['impuesto_iva_ves'],
                ':total_ves' => $data['total_ves'],
                ':motivo' => $data['motivo'],
            ]);

            $id = (int) $this->pdo->lastInsertId();
            $upd = $this->pdo->prepare('UPDATE notas_debito SET numero_nota = :num WHERE id = :id');
            $upd->execute([':num' => sprintf('ND-%08d', $id), ':id' => $id]);

            return $id;
        } catch (PDOException $e) {
            throw new RepositoryException('Error guardando la nota de debito.', previous: $e);
        }
    }

    /**
     * @param array<string, mixed> $line
     */
    public function insertDebitNoteLine(int $debitNoteId, array $line): void
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
INSERT INTO detalle_notas_debito (
    nota_debito_id, concepto, cantidad, monto_unitario_usd,
    tasa_impuesto, impuesto_iva_usd, total_linea_usd, impuesto_iva_ves, total_linea_ves
) VALUES (
    :nota_debito_id, :concepto, :cantidad, :monto_unitario_usd,
    :tasa_impuesto, :impuesto_iva_usd, :total_linea_usd, :impuesto_iva_ves, :total_linea_ves
)
SQL);
            $stmt->execute([
                ':nota_debito_id' => $debitNoteId,
                ':concepto' => $line['concepto'],
                ':cantidad' => $line['cantidad'],
                ':monto_unitario_usd' => $line['monto_unitario_usd'],
                ':tasa_impuesto' => $line['tasa_impuesto'],
                ':impuesto_iva_usd' => $line['impuesto_iva_usd'],
                ':total_linea_usd' => $line['total_linea_usd'],
                ':impuesto_iva_ves' => $line['impuesto_iva_ves'],
                ':total_linea_ves' => $line['total_linea_ves'],
            ]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error guardando linea de nota de debito.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listCreditNotesBySale(int $saleId): array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT nc.*, u.nombre_completo AS usuario_nombre
FROM notas_credito nc
INNER JOIN usuarios u ON u.id = nc.usuario_id
WHERE nc.venta_id = :venta_id
ORDER BY nc.id DESC
SQL);
            $stmt->execute([':venta_id' => $saleId]);
            return $stmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            throw new RepositoryException('Error listando notas de credito.', previous: $e);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listDebitNotesBySale(int $saleId): array
    {
        try {
            $stmt = $this->pdo->prepare(<<<'SQL'
SELECT nd.*, u.nombre_completo AS usuario_nombre
FROM notas_debito nd
INNER JOIN usuarios u ON u.id = nd.usuario_id
WHERE nd.venta_id = :venta_id
ORDER BY nd.id DESC
SQL);
            $stmt->execute([':venta_id' => $saleId]);
            return $stmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (PDOException $e) {
            throw new RepositoryException('Error listando notas de debito.', previous: $e);
        }
    }

    public function markSaleRefunded(int $saleId): void
    {
        try {
            $stmt = $this->pdo->prepare("UPDATE ventas SET estado = 'reembolsada' WHERE id = :id");
            $stmt->execute([':id' => $saleId]);
        } catch (PDOException $e) {
            throw new RepositoryException('Error actualizando estado reembolsado de la venta.', previous: $e);
        }
    }
}
