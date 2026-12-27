<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

/**
 * Fase 5 (OPE-05): Tablas de presupuestos y detalle_presupuestos (cotizaciones bimonetarias).
 */
final class Ope05Presupuestos extends AbstractMigration
{
    public function up(): void
    {
        $this->execute(<<<'SQL'
CREATE TABLE presupuestos (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    numero_presupuesto VARCHAR(40) NOT NULL UNIQUE,
    usuario_id INT UNSIGNED NOT NULL,
    cliente_id INT UNSIGNED NULL,
    tasa_bcv DECIMAL(14,4) NOT NULL,
    modo_tarifa ENUM('detal', 'mayor', 'mixto') NOT NULL DEFAULT 'detal',
    subtotal_usd DECIMAL(14,2) NOT NULL,
    descuento_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    impuesto_iva_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_usd DECIMAL(14,2) NOT NULL,
    subtotal_ves DECIMAL(14,2) NOT NULL,
    descuento_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    impuesto_iva_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_ves DECIMAL(14,2) NOT NULL,
    valido_hasta DATE NOT NULL,
    notas VARCHAR(500) NULL,
    estado ENUM('vigente', 'convertido', 'vencido', 'anulado') NOT NULL DEFAULT 'vigente',
    venta_id BIGINT UNSIGNED NULL,
    convertido_en DATETIME NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_presupuestos_estado (estado, valido_hasta),
    INDEX idx_presupuestos_creado (creado_en),
    CONSTRAINT fk_presupuestos_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id),
    CONSTRAINT fk_presupuestos_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id),
    CONSTRAINT fk_presupuestos_venta FOREIGN KEY (venta_id) REFERENCES ventas(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE detalle_presupuestos (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    presupuesto_id BIGINT UNSIGNED NOT NULL,
    producto_id INT UNSIGNED NOT NULL,
    sku_producto_historico VARCHAR(64) NOT NULL,
    nombre_producto_historico VARCHAR(180) NOT NULL,
    cantidad DECIMAL(12,3) NOT NULL,
    tarifa_precio ENUM('detal', 'mayor') NOT NULL DEFAULT 'detal',
    precio_unitario_usd DECIMAL(14,4) NOT NULL,
    precio_unitario_ves DECIMAL(14,4) NOT NULL,
    descuento_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    descuento_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    tasa_impuesto_historico DECIMAL(6,4) NOT NULL DEFAULT 0.0000,
    impuesto_iva_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    impuesto_iva_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_linea_usd DECIMAL(14,2) NOT NULL,
    total_linea_ves DECIMAL(14,2) NOT NULL,
    INDEX idx_detalle_presupuestos_presupuesto (presupuesto_id),
    CONSTRAINT fk_detalle_presupuestos_presupuesto FOREIGN KEY (presupuesto_id) REFERENCES presupuestos(id) ON DELETE CASCADE,
    CONSTRAINT fk_detalle_presupuestos_producto FOREIGN KEY (producto_id) REFERENCES productos(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);
    }

    public function down(): void
    {
        $this->execute('DROP TABLE IF EXISTS detalle_presupuestos;');
        $this->execute('DROP TABLE IF EXISTS presupuestos;');
    }
}
