<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

/**
 * Fase 5 (OPE-04):
 * - Extiende ENUM tipo_movimiento en movimientos_inventario con 'devolucion_cliente'.
 * - Tablas dedicadas notas_credito, detalle_notas_credito, notas_debito y detalle_notas_debito.
 */
final class Ope04NotasCreditoDebito extends AbstractMigration
{
    public function up(): void
    {
        $this->execute(<<<'SQL'
ALTER TABLE movimientos_inventario
    MODIFY COLUMN tipo_movimiento ENUM(
        'venta', 'anulacion_venta', 'devolucion_cliente', 'entrada_compra', 'entrada_manual',
        'salida_manual', 'entrada_traspaso', 'salida_traspaso', 'ajuste'
    ) NOT NULL;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE notas_credito (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    numero_nota VARCHAR(40) NOT NULL UNIQUE,
    venta_id BIGINT UNSIGNED NOT NULL,
    sesion_caja_id BIGINT UNSIGNED NOT NULL,
    almacen_id SMALLINT UNSIGNED NOT NULL,
    usuario_id INT UNSIGNED NOT NULL,
    tasa_bcv DECIMAL(14,4) NOT NULL,
    subtotal_usd DECIMAL(14,2) NOT NULL,
    descuento_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    impuesto_iva_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_usd DECIMAL(14,2) NOT NULL,
    subtotal_ves DECIMAL(14,2) NOT NULL,
    descuento_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    impuesto_iva_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_ves DECIMAL(14,2) NOT NULL,
    metodo_reembolso ENUM(
        'efectivo_ves', 'efectivo_usd', 'pago_movil', 'zelle', 'debito', 'credito', 'biopago'
    ) NOT NULL,
    moneda_reembolso ENUM('VES', 'USD') NOT NULL,
    monto_reembolso DECIMAL(14,2) NOT NULL,
    motivo VARCHAR(255) NOT NULL,
    referencia_reembolso VARCHAR(100) NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_notas_credito_venta (venta_id),
    CONSTRAINT fk_nc_venta FOREIGN KEY (venta_id) REFERENCES ventas(id),
    CONSTRAINT fk_nc_sesion FOREIGN KEY (sesion_caja_id) REFERENCES sesiones_caja(id),
    CONSTRAINT fk_nc_almacen FOREIGN KEY (almacen_id) REFERENCES almacenes(id),
    CONSTRAINT fk_nc_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE detalle_notas_credito (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    nota_credito_id BIGINT UNSIGNED NOT NULL,
    detalle_venta_id BIGINT UNSIGNED NOT NULL,
    producto_id INT UNSIGNED NOT NULL,
    sku_producto_historico VARCHAR(64) NOT NULL,
    nombre_producto_historico VARCHAR(180) NOT NULL,
    cantidad DECIMAL(12,3) NOT NULL,
    subtotal_usd DECIMAL(14,2) NOT NULL,
    descuento_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    impuesto_iva_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_linea_usd DECIMAL(14,2) NOT NULL,
    subtotal_ves DECIMAL(14,2) NOT NULL,
    descuento_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    impuesto_iva_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_linea_ves DECIMAL(14,2) NOT NULL,
    INDEX idx_det_nc_nota (nota_credito_id),
    INDEX idx_det_nc_det_venta (detalle_venta_id),
    CONSTRAINT fk_det_nc_nota FOREIGN KEY (nota_credito_id) REFERENCES notas_credito(id) ON DELETE CASCADE,
    CONSTRAINT fk_det_nc_det_venta FOREIGN KEY (detalle_venta_id) REFERENCES detalle_ventas(id),
    CONSTRAINT fk_det_nc_producto FOREIGN KEY (producto_id) REFERENCES productos(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE notas_debito (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    numero_nota VARCHAR(40) NOT NULL UNIQUE,
    venta_id BIGINT UNSIGNED NOT NULL,
    usuario_id INT UNSIGNED NOT NULL,
    tasa_bcv DECIMAL(14,4) NOT NULL,
    subtotal_usd DECIMAL(14,2) NOT NULL,
    impuesto_iva_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_usd DECIMAL(14,2) NOT NULL,
    subtotal_ves DECIMAL(14,2) NOT NULL,
    impuesto_iva_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_ves DECIMAL(14,2) NOT NULL,
    motivo VARCHAR(255) NOT NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_notas_debito_venta (venta_id),
    CONSTRAINT fk_nd_venta FOREIGN KEY (venta_id) REFERENCES ventas(id),
    CONSTRAINT fk_nd_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE detalle_notas_debito (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    nota_debito_id BIGINT UNSIGNED NOT NULL,
    concepto VARCHAR(180) NOT NULL,
    cantidad DECIMAL(12,3) NOT NULL,
    monto_unitario_usd DECIMAL(14,4) NOT NULL,
    tasa_impuesto DECIMAL(6,4) NOT NULL DEFAULT 0.0000,
    impuesto_iva_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_linea_usd DECIMAL(14,2) NOT NULL,
    impuesto_iva_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_linea_ves DECIMAL(14,2) NOT NULL,
    INDEX idx_det_nd_nota (nota_debito_id),
    CONSTRAINT fk_det_nd_nota FOREIGN KEY (nota_debito_id) REFERENCES notas_debito(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);
    }

    public function down(): void
    {
        $this->execute('DROP TABLE IF EXISTS detalle_notas_debito;');
        $this->execute('DROP TABLE IF EXISTS notas_debito;');
        $this->execute('DROP TABLE IF EXISTS detalle_notas_credito;');
        $this->execute('DROP TABLE IF EXISTS notas_credito;');
        $this->execute(<<<'SQL'
ALTER TABLE movimientos_inventario
    MODIFY COLUMN tipo_movimiento ENUM(
        'venta', 'anulacion_venta', 'entrada_compra', 'entrada_manual',
        'salida_manual', 'entrada_traspaso', 'salida_traspaso', 'ajuste'
    ) NOT NULL;
SQL);
    }
}
