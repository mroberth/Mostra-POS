<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

/**
 * Migracion inicial de Mostra (MariaDB, InnoDB, utf8mb4_unicode_ci).
 * Implementa fielmente el contrato aprobado en docs/db_schema.md (100% en espanol).
 */
final class EsquemaInicialPosCore extends AbstractMigration
{
    public function up(): void
    {
        // 3.1. Configuracion, Seguridad y Auditoria
        $this->execute(<<<'SQL'
CREATE TABLE configuraciones (
    clave VARCHAR(100) NOT NULL,
    valor TEXT NULL,
    tipo_valor ENUM('texto', 'numero', 'booleano', 'json') NOT NULL DEFAULT 'texto',
    grupo VARCHAR(50) NOT NULL DEFAULT 'general',
    descripcion VARCHAR(255) NULL,
    actualizado_por INT UNSIGNED NULL,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (clave),
    INDEX idx_configuraciones_grupo (grupo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE roles (
    id SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    codigo VARCHAR(40) NOT NULL UNIQUE,
    nombre VARCHAR(80) NOT NULL,
    descripcion VARCHAR(255) NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE permisos (
    id SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    codigo VARCHAR(80) NOT NULL UNIQUE,
    modulo VARCHAR(40) NOT NULL,
    descripcion VARCHAR(255) NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_permisos_modulo (modulo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE rol_permisos (
    rol_id SMALLINT UNSIGNED NOT NULL,
    permiso_id SMALLINT UNSIGNED NOT NULL,
    PRIMARY KEY (rol_id, permiso_id),
    CONSTRAINT fk_rol_permisos_rol FOREIGN KEY (rol_id) REFERENCES roles(id) ON DELETE CASCADE,
    CONSTRAINT fk_rol_permisos_permiso FOREIGN KEY (permiso_id) REFERENCES permisos(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE usuarios (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    rol_id SMALLINT UNSIGNED NOT NULL,
    nombre_usuario VARCHAR(60) NOT NULL UNIQUE,
    nombre_completo VARCHAR(120) NOT NULL,
    clave_hash VARCHAR(255) NOT NULL,
    pin_hash VARCHAR(255) NULL,
    activo TINYINT(1) NOT NULL DEFAULT 1,
    ultimo_acceso_en DATETIME NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_usuarios_rol FOREIGN KEY (rol_id) REFERENCES roles(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE terminales (
    id SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    codigo VARCHAR(30) NOT NULL UNIQUE,
    nombre VARCHAR(80) NOT NULL,
    almacen_por_defecto_id SMALLINT UNSIGNED NULL,
    modo_impresora ENUM('ninguno', 'agente_escpos', 'agente_fiscal') NOT NULL DEFAULT 'agente_escpos',
    url_agente_impresora VARCHAR(255) NULL,
    activo TINYINT(1) NOT NULL DEFAULT 1,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE registros_auditoria (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    usuario_id INT UNSIGNED NULL,
    terminal_id SMALLINT UNSIGNED NULL,
    accion VARCHAR(80) NOT NULL,
    tipo_entidad VARCHAR(60) NOT NULL,
    entidad_id VARCHAR(64) NOT NULL,
    antes_json JSON NULL,
    despues_json JSON NULL,
    direccion_ip VARCHAR(45) NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_auditoria_entidad (tipo_entidad, entidad_id),
    INDEX idx_auditoria_creado (creado_en),
    CONSTRAINT fk_auditoria_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        // 3.2. Tasas de Cambio (BCV) e Impuestos (SENIAT)
        $this->execute(<<<'SQL'
CREATE TABLE tasas_cambio (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    codigo_moneda CHAR(3) NOT NULL DEFAULT 'USD',
    tasa_ves DECIMAL(14,4) NOT NULL,
    origen ENUM('bcv_auto', 'manual') NOT NULL DEFAULT 'manual',
    fecha_vigencia DATE NOT NULL,
    activo TINYINT(1) NOT NULL DEFAULT 1,
    creado_por INT UNSIGNED NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_tasas_activas (codigo_moneda, activo, creado_en),
    CONSTRAINT chk_tasa_positiva CHECK (tasa_ves > 0),
    CONSTRAINT fk_tasas_usuario FOREIGN KEY (creado_por) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE impuestos (
    id SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    codigo VARCHAR(30) NOT NULL UNIQUE,
    nombre VARCHAR(80) NOT NULL,
    tasa DECIMAL(6,4) NOT NULL,
    codigo_fiscal VARCHAR(10) NULL,
    por_defecto TINYINT(1) NOT NULL DEFAULT 0,
    activo TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        // 3.3. Catalogo, Precios y Clientes
        $this->execute(<<<'SQL'
CREATE TABLE categorias (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    legacy_id VARCHAR(255) NULL UNIQUE,
    categoria_padre_id INT UNSIGNED NULL,
    nombre VARCHAR(120) NOT NULL,
    orden INT NOT NULL DEFAULT 0,
    ruta_imagen_miniatura VARCHAR(255) NULL,
    activo TINYINT(1) NOT NULL DEFAULT 1,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_categorias_padre FOREIGN KEY (categoria_padre_id) REFERENCES categorias(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE productos (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    legacy_id VARCHAR(255) NULL UNIQUE,
    categoria_id INT UNSIGNED NULL,
    impuesto_id SMALLINT UNSIGNED NOT NULL,
    sku VARCHAR(64) NOT NULL UNIQUE,
    codigo_barras VARCHAR(64) NULL UNIQUE,
    nombre VARCHAR(180) NOT NULL,
    texto_busqueda VARCHAR(400) NOT NULL,
    unidad_medida VARCHAR(16) NOT NULL DEFAULT 'UND',
    permite_cantidad_decimal TINYINT(1) NOT NULL DEFAULT 0,
    costo_usd DECIMAL(14,4) NOT NULL DEFAULT 0.0000,
    precio_detal_usd DECIMAL(14,4) NOT NULL DEFAULT 0.0000,
    precio_mayor_usd DECIMAL(14,4) NULL,
    cantidad_minima_mayor DECIMAL(12,3) NULL,
    es_precio_fijo_ves TINYINT(1) NOT NULL DEFAULT 0,
    precio_fijo_ves DECIMAL(14,2) NULL,
    ruta_imagen_miniatura VARCHAR(255) NULL,
    ruta_imagen_grande VARCHAR(255) NULL,
    controla_inventario TINYINT(1) NOT NULL DEFAULT 1,
    activo TINYINT(1) NOT NULL DEFAULT 1,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_productos_busqueda (texto_busqueda(191)),
    INDEX idx_productos_categoria (categoria_id, activo),
    CONSTRAINT fk_productos_categoria FOREIGN KEY (categoria_id) REFERENCES categorias(id),
    CONSTRAINT fk_productos_impuesto FOREIGN KEY (impuesto_id) REFERENCES impuestos(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE clientes (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    legacy_id VARCHAR(255) NULL UNIQUE,
    tipo_documento ENUM('V', 'E', 'J', 'G', 'P') NOT NULL DEFAULT 'V',
    numero_documento VARCHAR(20) NOT NULL,
    nombre VARCHAR(160) NOT NULL,
    telefono VARCHAR(30) NULL,
    correo VARCHAR(120) NULL,
    direccion VARCHAR(255) NULL,
    activo TINYINT(1) NOT NULL DEFAULT 1,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_clientes_documento (tipo_documento, numero_documento),
    INDEX idx_clientes_nombre (nombre)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        // 3.4. Inventario y Kardex Inmutable
        $this->execute(<<<'SQL'
CREATE TABLE almacenes (
    id SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    legacy_id VARCHAR(255) NULL UNIQUE,
    codigo VARCHAR(30) NOT NULL UNIQUE,
    nombre VARCHAR(100) NOT NULL,
    por_defecto TINYINT(1) NOT NULL DEFAULT 0,
    activo TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE niveles_inventario (
    producto_id INT UNSIGNED NOT NULL,
    almacen_id SMALLINT UNSIGNED NOT NULL,
    cantidad DECIMAL(12,3) NOT NULL DEFAULT 0.000,
    alerta_inventario_minimo DECIMAL(12,3) NOT NULL DEFAULT 0.000,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (producto_id, almacen_id),
    CONSTRAINT fk_niveles_inv_producto FOREIGN KEY (producto_id) REFERENCES productos(id),
    CONSTRAINT fk_niveles_inv_almacen FOREIGN KEY (almacen_id) REFERENCES almacenes(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE movimientos_inventario (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    producto_id INT UNSIGNED NOT NULL,
    almacen_id SMALLINT UNSIGNED NOT NULL,
    tipo_movimiento ENUM(
        'venta', 'anulacion_venta', 'entrada_compra', 'entrada_manual',
        'salida_manual', 'entrada_traspaso', 'salida_traspaso', 'ajuste'
    ) NOT NULL,
    variacion_cantidad DECIMAL(12,3) NOT NULL,
    saldo_posterior DECIMAL(12,3) NOT NULL,
    costo_unitario_usd DECIMAL(14,4) NOT NULL DEFAULT 0.0000,
    tipo_referencia VARCHAR(40) NULL,
    referencia_id BIGINT UNSIGNED NULL,
    nota VARCHAR(255) NULL,
    usuario_id INT UNSIGNED NOT NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_kardex_producto_fecha (producto_id, almacen_id, creado_en),
    INDEX idx_kardex_referencia (tipo_referencia, referencia_id),
    CONSTRAINT fk_kardex_producto FOREIGN KEY (producto_id) REFERENCES productos(id),
    CONSTRAINT fk_kardex_almacen FOREIGN KEY (almacen_id) REFERENCES almacenes(id),
    CONSTRAINT fk_kardex_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        // 3.5. Sesiones de Caja, Ventas, Pagos Mixtos y Tickets en Espera
        $this->execute(<<<'SQL'
CREATE TABLE sesiones_caja (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    terminal_id SMALLINT UNSIGNED NOT NULL,
    abierto_por INT UNSIGNED NOT NULL,
    cerrado_por INT UNSIGNED NULL,
    estado ENUM('abierta', 'cerrada') NOT NULL DEFAULT 'abierta',
    efectivo_inicial_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    efectivo_inicial_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    tasa_bcv_cierre DECIMAL(14,4) NULL,
    efectivo_esperado_ves DECIMAL(14,2) NULL,
    efectivo_contado_ves DECIMAL(14,2) NULL,
    efectivo_esperado_usd DECIMAL(14,2) NULL,
    efectivo_contado_usd DECIMAL(14,2) NULL,
    notas_cierre TEXT NULL,
    abierto_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    cerrado_en DATETIME NULL,
    INDEX idx_sesiones_terminal_estado (terminal_id, estado),
    CONSTRAINT fk_sesiones_terminal FOREIGN KEY (terminal_id) REFERENCES terminales(id),
    CONSTRAINT fk_sesiones_abierto_por FOREIGN KEY (abierto_por) REFERENCES usuarios(id),
    CONSTRAINT fk_sesiones_cerrado_por FOREIGN KEY (cerrado_por) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE movimientos_caja (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    sesion_caja_id BIGINT UNSIGNED NOT NULL,
    tipo_movimiento ENUM('ingreso_efectivo', 'egreso_efectivo') NOT NULL,
    moneda ENUM('VES', 'USD') NOT NULL,
    monto DECIMAL(14,2) NOT NULL,
    motivo VARCHAR(200) NOT NULL,
    usuario_id INT UNSIGNED NOT NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_mov_caja_positivo CHECK (monto > 0),
    CONSTRAINT fk_mov_caja_sesion FOREIGN KEY (sesion_caja_id) REFERENCES sesiones_caja(id),
    CONSTRAINT fk_mov_caja_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE ventas (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    numero_venta VARCHAR(40) NOT NULL UNIQUE,
    sesion_caja_id BIGINT UNSIGNED NOT NULL,
    almacen_id SMALLINT UNSIGNED NOT NULL,
    usuario_id INT UNSIGNED NOT NULL,
    cliente_id INT UNSIGNED NULL,
    tasa_bcv DECIMAL(14,4) NOT NULL,
    modo_tarifa ENUM('detal', 'mayor', 'mixto') NOT NULL DEFAULT 'detal',
    subtotal_usd DECIMAL(14,2) NOT NULL,
    descuento_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    impuesto_iva_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    base_igtf_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    igtf_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_usd DECIMAL(14,2) NOT NULL,
    subtotal_ves DECIMAL(14,2) NOT NULL,
    descuento_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    impuesto_iva_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    igtf_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_ves DECIMAL(14,2) NOT NULL,
    estado ENUM('completada', 'anulada', 'reembolsada') NOT NULL DEFAULT 'completada',
    motivo_anulacion VARCHAR(255) NULL,
    anulado_por INT UNSIGNED NULL,
    anulado_en DATETIME NULL,
    estado_fiscal ENUM('ninguno', 'pendiente', 'impresa', 'error') NOT NULL DEFAULT 'ninguno',
    numero_factura_fiscal VARCHAR(50) NULL,
    serial_impresora_fiscal VARCHAR(50) NULL,
    impreso_fiscal_en DATETIME NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_ventas_sesion (sesion_caja_id, estado),
    INDEX idx_ventas_creado (creado_en),
    CONSTRAINT fk_ventas_sesion FOREIGN KEY (sesion_caja_id) REFERENCES sesiones_caja(id),
    CONSTRAINT fk_ventas_almacen FOREIGN KEY (almacen_id) REFERENCES almacenes(id),
    CONSTRAINT fk_ventas_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id),
    CONSTRAINT fk_ventas_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id),
    CONSTRAINT fk_ventas_anulado_por FOREIGN KEY (anulado_por) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE detalle_ventas (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    venta_id BIGINT UNSIGNED NOT NULL,
    producto_id INT UNSIGNED NOT NULL,
    sku_producto_historico VARCHAR(64) NOT NULL,
    nombre_producto_historico VARCHAR(180) NOT NULL,
    cantidad DECIMAL(12,3) NOT NULL,
    tarifa_precio ENUM('detal', 'mayor') NOT NULL DEFAULT 'detal',
    costo_usd_historico DECIMAL(14,4) NOT NULL,
    precio_unitario_usd DECIMAL(14,4) NOT NULL,
    precio_unitario_ves DECIMAL(14,4) NOT NULL,
    descuento_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    descuento_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    tasa_impuesto_historico DECIMAL(6,4) NOT NULL DEFAULT 0.0000,
    impuesto_iva_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    impuesto_iva_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_linea_usd DECIMAL(14,2) NOT NULL,
    total_linea_ves DECIMAL(14,2) NOT NULL,
    vendido_con_inventario_negativo TINYINT(1) NOT NULL DEFAULT 0,
    INDEX idx_detalle_ventas_venta (venta_id),
    CONSTRAINT fk_detalle_ventas_venta FOREIGN KEY (venta_id) REFERENCES ventas(id),
    CONSTRAINT fk_detalle_ventas_producto FOREIGN KEY (producto_id) REFERENCES productos(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE pagos (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    venta_id BIGINT UNSIGNED NOT NULL,
    sesion_caja_id BIGINT UNSIGNED NOT NULL,
    tipo_operacion ENUM('pago', 'vuelto', 'reembolso') NOT NULL DEFAULT 'pago',
    metodo_pago ENUM(
        'efectivo_ves', 'efectivo_usd', 'debito', 'credito',
        'pago_movil', 'biopago', 'zelle'
    ) NOT NULL,
    moneda ENUM('VES', 'USD') NOT NULL,
    monto DECIMAL(14,2) NOT NULL,
    tasa_bcv DECIMAL(14,4) NOT NULL,
    monto_equivalente_ves DECIMAL(14,2) NOT NULL,
    aplica_igtf TINYINT(1) NOT NULL DEFAULT 0,
    referencia VARCHAR(100) NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_pagos_sesion_moneda (sesion_caja_id, moneda, metodo_pago),
    INDEX idx_pagos_venta (venta_id),
    CONSTRAINT chk_pago_positivo CHECK (monto > 0),
    CONSTRAINT fk_pagos_venta FOREIGN KEY (venta_id) REFERENCES ventas(id),
    CONSTRAINT fk_pagos_sesion FOREIGN KEY (sesion_caja_id) REFERENCES sesiones_caja(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE tickets_en_espera (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    terminal_id SMALLINT UNSIGNED NOT NULL,
    usuario_id INT UNSIGNED NOT NULL,
    etiqueta VARCHAR(100) NULL,
    datos_carrito_json JSON NOT NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_tickets_espera_terminal FOREIGN KEY (terminal_id) REFERENCES terminales(id),
    CONSTRAINT fk_tickets_espera_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);
    }

    public function down(): void
    {
        $tablesInReverseOrder = [
            'tickets_en_espera',
            'pagos',
            'detalle_ventas',
            'ventas',
            'movimientos_caja',
            'sesiones_caja',
            'movimientos_inventario',
            'niveles_inventario',
            'almacenes',
            'clientes',
            'productos',
            'categorias',
            'impuestos',
            'tasas_cambio',
            'registros_auditoria',
            'terminales',
            'usuarios',
            'rol_permisos',
            'permisos',
            'roles',
            'configuraciones',
        ];

        foreach ($tablesInReverseOrder as $table) {
            $this->execute("DROP TABLE IF EXISTS {$table};");
        }
    }
}
