<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

/**
 * Fase 7 — Gestion comercial extendida (COM-01, COM-02, COM-03):
 * - Limite y dias de credito en clientes + tablas cuentas_por_cobrar y abonos_cuentas_por_cobrar.
 * - Tablas proveedores, compras y detalle_compras (vinculadas a entrada_compra en Kardex).
 * - Tabla retenciones_recibidas (IVA 75%/100% e ISLR de contribuyentes especiales).
 * - Permisos RBAC dedicados.
 */
final class Fase7GestionComercialExtendida extends AbstractMigration
{
    public function up(): void
    {
        // COM-01: Limite de credito en clientes
        $this->execute(<<<'SQL'
ALTER TABLE clientes
    ADD COLUMN limite_credito_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00 AFTER direccion,
    ADD COLUMN dias_credito SMALLINT UNSIGNED NOT NULL DEFAULT 0 AFTER limite_credito_usd;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE cuentas_por_cobrar (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    numero_cuenta VARCHAR(40) NOT NULL UNIQUE,
    cliente_id INT UNSIGNED NOT NULL,
    venta_id BIGINT UNSIGNED NULL,
    usuario_id INT UNSIGNED NOT NULL,
    tasa_bcv_origen DECIMAL(14,4) NOT NULL,
    monto_usd DECIMAL(14,2) NOT NULL,
    saldo_pendiente_usd DECIMAL(14,2) NOT NULL,
    fecha_emision DATE NOT NULL,
    fecha_vencimiento DATE NOT NULL,
    estado ENUM('pendiente', 'parcial', 'pagada', 'anulada') NOT NULL DEFAULT 'pendiente',
    concepto VARCHAR(255) NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_cxc_cliente_estado (cliente_id, estado),
    INDEX idx_cxc_vencimiento (fecha_vencimiento, estado),
    CONSTRAINT chk_cxc_monto_positivo CHECK (monto_usd > 0),
    CONSTRAINT chk_cxc_saldo_valido CHECK (saldo_pendiente_usd >= 0),
    CONSTRAINT fk_cxc_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id),
    CONSTRAINT fk_cxc_venta FOREIGN KEY (venta_id) REFERENCES ventas(id),
    CONSTRAINT fk_cxc_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE abonos_cuentas_por_cobrar (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    numero_recibo VARCHAR(40) NOT NULL UNIQUE,
    cuenta_por_cobrar_id BIGINT UNSIGNED NOT NULL,
    sesion_caja_id BIGINT UNSIGNED NULL,
    usuario_id INT UNSIGNED NOT NULL,
    metodo_pago ENUM(
        'efectivo_ves', 'efectivo_usd', 'debito', 'credito',
        'pago_movil', 'biopago', 'zelle'
    ) NOT NULL,
    moneda ENUM('VES', 'USD') NOT NULL,
    monto DECIMAL(14,2) NOT NULL,
    tasa_bcv DECIMAL(14,4) NOT NULL,
    monto_equivalente_usd DECIMAL(14,2) NOT NULL,
    monto_equivalente_ves DECIMAL(14,2) NOT NULL,
    referencia VARCHAR(100) NULL,
    banco_codigo VARCHAR(10) NULL,
    notas VARCHAR(255) NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_abonos_cxc (cuenta_por_cobrar_id),
    CONSTRAINT chk_abono_positivo CHECK (monto > 0),
    CONSTRAINT fk_abonos_cxc FOREIGN KEY (cuenta_por_cobrar_id) REFERENCES cuentas_por_cobrar(id),
    CONSTRAINT fk_abonos_sesion FOREIGN KEY (sesion_caja_id) REFERENCES sesiones_caja(id),
    CONSTRAINT fk_abonos_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        // COM-02: Proveedores y compras
        $this->execute(<<<'SQL'
CREATE TABLE proveedores (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    legacy_id VARCHAR(255) NULL UNIQUE,
    tipo_documento ENUM('J', 'G', 'V', 'E', 'P') NOT NULL DEFAULT 'J',
    numero_documento VARCHAR(20) NOT NULL,
    nombre VARCHAR(160) NOT NULL,
    telefono VARCHAR(30) NULL,
    correo VARCHAR(120) NULL,
    direccion VARCHAR(255) NULL,
    notas VARCHAR(255) NULL,
    activo TINYINT(1) NOT NULL DEFAULT 1,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_proveedores_documento (tipo_documento, numero_documento),
    INDEX idx_proveedores_nombre (nombre)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE compras (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    numero_compra VARCHAR(40) NOT NULL UNIQUE,
    numero_factura_proveedor VARCHAR(60) NOT NULL,
    numero_control_proveedor VARCHAR(60) NULL,
    proveedor_id INT UNSIGNED NOT NULL,
    almacen_id SMALLINT UNSIGNED NOT NULL,
    usuario_id INT UNSIGNED NOT NULL,
    tasa_bcv DECIMAL(14,4) NOT NULL,
    fecha_factura DATE NOT NULL,
    subtotal_usd DECIMAL(14,2) NOT NULL,
    impuesto_iva_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_usd DECIMAL(14,2) NOT NULL,
    subtotal_ves DECIMAL(14,2) NOT NULL,
    impuesto_iva_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_ves DECIMAL(14,2) NOT NULL,
    estado ENUM('registrada', 'anulada') NOT NULL DEFAULT 'registrada',
    notas VARCHAR(255) NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_compras_proveedor_fecha (proveedor_id, fecha_factura),
    CONSTRAINT fk_compras_proveedor FOREIGN KEY (proveedor_id) REFERENCES proveedores(id),
    CONSTRAINT fk_compras_almacen FOREIGN KEY (almacen_id) REFERENCES almacenes(id),
    CONSTRAINT fk_compras_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE detalle_compras (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    compra_id BIGINT UNSIGNED NOT NULL,
    producto_id INT UNSIGNED NOT NULL,
    cantidad DECIMAL(12,3) NOT NULL,
    costo_unitario_usd DECIMAL(14,4) NOT NULL,
    tasa_impuesto DECIMAL(6,4) NOT NULL DEFAULT 0.0000,
    impuesto_iva_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_linea_usd DECIMAL(14,2) NOT NULL,
    actualizo_costo TINYINT(1) NOT NULL DEFAULT 1,
    nuevo_precio_detal_usd DECIMAL(14,4) NULL,
    nuevo_precio_mayor_usd DECIMAL(14,4) NULL,
    INDEX idx_detalle_compras_compra (compra_id),
    CONSTRAINT fk_detalle_compras_compra FOREIGN KEY (compra_id) REFERENCES compras(id),
    CONSTRAINT fk_detalle_compras_producto FOREIGN KEY (producto_id) REFERENCES productos(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        // COM-03: Retenciones IVA / ISLR recibidas
        $this->execute(<<<'SQL'
CREATE TABLE retenciones_recibidas (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    numero_comprobante VARCHAR(40) NOT NULL,
    tipo ENUM('iva', 'islr') NOT NULL,
    porcentaje DECIMAL(5,2) NOT NULL,
    venta_id BIGINT UNSIGNED NULL,
    cliente_id INT UNSIGNED NOT NULL,
    usuario_id INT UNSIGNED NOT NULL,
    tasa_bcv DECIMAL(14,4) NOT NULL,
    base_imponible_usd DECIMAL(14,2) NOT NULL,
    monto_retenido_usd DECIMAL(14,2) NOT NULL,
    monto_retenido_ves DECIMAL(14,2) NOT NULL,
    fecha_comprobante DATE NOT NULL,
    numero_factura_afectada VARCHAR(60) NULL,
    notas VARCHAR(255) NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_retencion_cliente_comprobante (cliente_id, tipo, numero_comprobante),
    INDEX idx_retenciones_fecha (fecha_comprobante, tipo),
    CONSTRAINT chk_retencion_positiva CHECK (monto_retenido_usd > 0),
    CONSTRAINT fk_retenciones_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id),
    CONSTRAINT fk_retenciones_venta FOREIGN KEY (venta_id) REFERENCES ventas(id),
    CONSTRAINT fk_retenciones_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        // Permisos RBAC nuevos
        $this->execute(<<<'SQL'
INSERT INTO permisos (codigo, modulo, descripcion)
VALUES
    ('cxc.gestionar', 'cxc', 'Crear cuentas por cobrar y registrar abonos de clientes'),
    ('proveedores.gestionar', 'compras', 'Crear y editar proveedores'),
    ('compras.gestionar', 'compras', 'Registrar facturas de compra con entrada a Kardex y costos'),
    ('retenciones.gestionar', 'retenciones', 'Registrar comprobantes de retencion IVA e ISLR')
ON DUPLICATE KEY UPDATE
    modulo = VALUES(modulo),
    descripcion = VALUES(descripcion);
SQL);

        $this->execute(<<<'SQL'
INSERT IGNORE INTO rol_permisos (rol_id, permiso_id)
SELECT r.id, p.id
FROM roles r
INNER JOIN permisos p
WHERE (r.codigo = 'admin' AND p.codigo IN ('cxc.gestionar', 'proveedores.gestionar', 'compras.gestionar', 'retenciones.gestionar'))
   OR (r.codigo = 'supervisor' AND p.codigo IN ('cxc.gestionar', 'proveedores.gestionar', 'retenciones.gestionar'))
   OR (r.codigo = 'cajero' AND p.codigo IN ('cxc.gestionar'));
SQL);
    }

    public function down(): void
    {
        $this->execute(<<<'SQL'
DELETE rp FROM rol_permisos rp
INNER JOIN permisos p ON p.id = rp.permiso_id
WHERE p.codigo IN ('cxc.gestionar', 'proveedores.gestionar', 'compras.gestionar', 'retenciones.gestionar');
SQL);
        $this->execute(<<<'SQL'
DELETE FROM permisos
WHERE codigo IN ('cxc.gestionar', 'proveedores.gestionar', 'compras.gestionar', 'retenciones.gestionar');
SQL);
        $this->execute('DROP TABLE IF EXISTS retenciones_recibidas');
        $this->execute('DROP TABLE IF EXISTS detalle_compras');
        $this->execute('DROP TABLE IF EXISTS compras');
        $this->execute('DROP TABLE IF EXISTS proveedores');
        $this->execute('DROP TABLE IF EXISTS abonos_cuentas_por_cobrar');
        $this->execute('DROP TABLE IF EXISTS cuentas_por_cobrar');
        $this->execute('ALTER TABLE clientes DROP COLUMN dias_credito, DROP COLUMN limite_credito_usd');
    }
}
