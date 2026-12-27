<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

/**
 * Fase 5 (OPE-01 y OPE-03):
 * - Control real de Pago Movil, Zelle y transferencias (banco_codigo, dato_pagador e indice de validacion de referencia).
 * - Configuracion de cierre ciego de caja (caja.cierre_ciego).
 */
final class Fase5PagosYCierreCiego extends AbstractMigration
{
    public function up(): void
    {
        $this->execute(<<<'SQL'
ALTER TABLE pagos
    ADD COLUMN banco_codigo VARCHAR(10) NULL AFTER referencia,
    ADD COLUMN dato_pagador VARCHAR(100) NULL AFTER banco_codigo,
    ADD INDEX idx_pagos_ref_validacion (metodo_pago, referencia, monto, creado_en);
SQL);

        $this->execute(<<<'SQL'
INSERT INTO configuraciones (clave, valor, tipo_valor, grupo, descripcion)
VALUES (
    'caja.cierre_ciego',
    'false',
    'booleano',
    'caja',
    'Oculta saldos esperados y diferencias al cajero durante el cierre de caja'
)
ON DUPLICATE KEY UPDATE
    tipo_valor = VALUES(tipo_valor),
    grupo = VALUES(grupo),
    descripcion = VALUES(descripcion);
SQL);
    }

    public function down(): void
    {
        $this->execute("DELETE FROM configuraciones WHERE clave = 'caja.cierre_ciego';");
        $this->execute(<<<'SQL'
ALTER TABLE pagos
    DROP INDEX idx_pagos_ref_validacion,
    DROP COLUMN dato_pagador,
    DROP COLUMN banco_codigo;
SQL);
    }
}
