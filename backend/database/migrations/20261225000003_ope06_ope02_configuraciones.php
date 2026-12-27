<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

/**
 * Fase 5 (OPE-06 y OPE-02):
 * - Umbral de alerta para tasa BCV vencida (tasas.alerta_horas_vencimiento, defecto 24h).
 * - Redondeo opcional de vueltos en efectivo Bs (caja.redondeo_efectivo_ves: 0, 1, 5 o 10).
 */
final class Ope06Ope02Configuraciones extends AbstractMigration
{
    public function up(): void
    {
        $this->execute(<<<'SQL'
INSERT INTO configuraciones (clave, valor, tipo_valor, grupo, descripcion)
VALUES
    (
        'tasas.alerta_horas_vencimiento',
        '24',
        'numero',
        'tasas',
        'Horas sin actualizar la tasa BCV antes de mostrar alerta visual no bloqueante'
    ),
    (
        'caja.redondeo_efectivo_ves',
        '0',
        'numero',
        'caja',
        'Multiplo opcional para redondear sugerencias de vuelto en efectivo Bs (0, 1, 5 o 10)'
    )
ON DUPLICATE KEY UPDATE
    tipo_valor = VALUES(tipo_valor),
    grupo = VALUES(grupo),
    descripcion = VALUES(descripcion);
SQL);
    }

    public function down(): void
    {
        $this->execute(<<<'SQL'
DELETE FROM configuraciones
WHERE clave IN ('tasas.alerta_horas_vencimiento', 'caja.redondeo_efectivo_ves');
SQL);
    }
}
