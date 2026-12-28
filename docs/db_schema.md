# 🗄️ docs/db_schema.md — Esquema de Base de Datos (MariaDB)

Contrato de datos oficial para **Mostra**. Toda migración creada en `backend/database/migrations/` debe respetar estrictamente estos tipos, llaves y restricciones.

---

## 1. Convenciones Globales

- **Motor y cotejamiento:** `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`.
- **Nomenclatura 100% en español:**
  - Todas las tablas (en plural), columnas, índices, llaves foráneas, constraints y valores `ENUM` deben escribirse en **español, minúsculas y `snake_case`**, garantizando compatibilidad total entre Linux y Windows.
  - **Prohibido usar tildes, diéresis o la letra `ñ`** en identificadores o valores `ENUM` (ej. `codigo`, `descripcion`, `metodo_pago`, `tasa_bcv`, `clave_hash`).
  - Se conservan siglas estándar del dominio: `usd`, `ves`, `bcv`, `iva`, `igtf`, `rif`, `sku`, `legacy_id`.
- **Precisión monetaria:**
  - Totales, pagos y saldos: `DECIMAL(14,2)`
  - Precios unitarios, costos y tasas de cambio: `DECIMAL(14,4)`
  - Cantidades de inventario (soporta fraccionados como kg/litros): `DECIMAL(12,3)`
  - **Prohibido:** `FLOAT`, `DOUBLE` y almacenamiento de imágenes en `BLOB`/`MEDIUMBLOB`.
- **Migración futura (uniCenta oPOS):** Las tablas maestras incluyen `legacy_id VARCHAR(255) NULL UNIQUE` para permitir importaciones idempotentes sin duplicar registros.

---

## 2. Mapa de Dominios

```mermaid
erDiagram
    roles ||--o{ rol_permisos : "tiene"
    permisos ||--o{ rol_permisos : "otorga"
    roles ||--o{ usuarios : "asigna"
    usuarios ||--o{ sesiones_caja : "abre"
    terminales ||--o{ sesiones_caja : "opera"
    sesiones_caja ||--o{ ventas : "registra"
    sesiones_caja ||--o{ pagos : "agrupa"
    sesiones_caja ||--o{ movimientos_caja : "controla"
    clientes ||--o{ ventas : "asocia"
    ventas ||--|{ detalle_ventas : "contiene"
    ventas ||--|{ pagos : "liquida"
    categorias ||--o{ productos : "agrupa"
    impuestos ||--o{ productos : "aplica"
    productos ||--o{ detalle_ventas : "referencia"
    productos ||--o{ niveles_inventario : "mantiene"
    productos ||--o{ movimientos_inventario : "registra"
    almacenes ||--o{ niveles_inventario : "ubica"
    almacenes ||--o{ movimientos_inventario : "afecta"
```

---

## 3. Definición de Tablas (DDL MariaDB)

### 3.1. Configuración, Seguridad y Auditoría

```sql
-- Configuración multi-comercio (marca blanca): RIF, nombre, logo, parámetros fiscales y POS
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

CREATE TABLE roles (
    id SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    codigo VARCHAR(40) NOT NULL UNIQUE,     -- 'admin', 'supervisor', 'cajero'
    nombre VARCHAR(80) NOT NULL,
    descripcion VARCHAR(255) NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE permisos (
    id SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    codigo VARCHAR(80) NOT NULL UNIQUE,     -- ej. 'productos.ver_costo', 'ventas.anular', 'reportes.flujo_detallado'
    modulo VARCHAR(40) NOT NULL,            -- ej. 'catalogo', 'ventas', 'reportes', 'configuraciones'
    descripcion VARCHAR(255) NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_permisos_modulo (modulo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE rol_permisos (
    rol_id SMALLINT UNSIGNED NOT NULL,
    permiso_id SMALLINT UNSIGNED NOT NULL,
    PRIMARY KEY (rol_id, permiso_id),
    CONSTRAINT fk_rol_permisos_rol FOREIGN KEY (rol_id) REFERENCES roles(id) ON DELETE CASCADE,
    CONSTRAINT fk_rol_permisos_permiso FOREIGN KEY (permiso_id) REFERENCES permisos(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE usuarios (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    rol_id SMALLINT UNSIGNED NOT NULL,
    nombre_usuario VARCHAR(60) NOT NULL UNIQUE,
    nombre_completo VARCHAR(120) NOT NULL,
    clave_hash VARCHAR(255) NOT NULL,       -- Argon2id / Bcrypt
    pin_hash VARCHAR(255) NULL,             -- PIN rápido opcional para autorizaciones en caja
    activo TINYINT(1) NOT NULL DEFAULT 1,
    ultimo_acceso_en DATETIME NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_usuarios_rol FOREIGN KEY (rol_id) REFERENCES roles(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE terminales (
    id SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    codigo VARCHAR(30) NOT NULL UNIQUE,     -- ej. 'CAJA-01'
    nombre VARCHAR(80) NOT NULL,
    almacen_por_defecto_id SMALLINT UNSIGNED NULL,
    modo_impresora ENUM('ninguno', 'agente_escpos', 'agente_fiscal') NOT NULL DEFAULT 'agente_escpos',
    url_agente_impresora VARCHAR(255) NULL, -- ej. 'http://127.0.0.1:9100'
    activo TINYINT(1) NOT NULL DEFAULT 1,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE registros_auditoria (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    usuario_id INT UNSIGNED NULL,
    terminal_id SMALLINT UNSIGNED NULL,
    accion VARCHAR(80) NOT NULL,            -- ej. 'venta.anular', 'tasa.actualizar', 'inventario.ajustar', 'descuento.manual'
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
```

---

### 3.2. Tasas de Cambio (BCV) e Impuestos (SENIAT)

```sql
-- Historial inmutable de tasas BCV (la fila más reciente con activo = 1 es la vigente)
CREATE TABLE tasas_cambio (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    codigo_moneda CHAR(3) NOT NULL DEFAULT 'USD',
    tasa_ves DECIMAL(14,4) NOT NULL,        -- Bs por 1 USD
    origen ENUM('bcv_auto', 'manual') NOT NULL DEFAULT 'manual',
    fecha_vigencia DATE NOT NULL,
    activo TINYINT(1) NOT NULL DEFAULT 1,
    creado_por INT UNSIGNED NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_tasas_activas (codigo_moneda, activo, creado_en),
    CONSTRAINT chk_tasa_positiva CHECK (tasa_ves > 0),
    CONSTRAINT fk_tasas_usuario FOREIGN KEY (creado_por) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Alícuotas de IVA venezolano (Exento 0%, Reducido 8%, General 16%, etc.)
CREATE TABLE impuestos (
    id SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    codigo VARCHAR(30) NOT NULL UNIQUE,     -- 'EXENTO', 'IVA_16', 'IVA_8'
    nombre VARCHAR(80) NOT NULL,
    tasa DECIMAL(6,4) NOT NULL,             -- ej. 0.0000, 16.0000, 8.0000
    codigo_fiscal VARCHAR(10) NULL,         -- Mapeo para impresora fiscal TFHKA ('0','1','2')
    por_defecto TINYINT(1) NOT NULL DEFAULT 0,
    activo TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

### 3.3. Catálogo, Precios y Clientes

```sql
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

CREATE TABLE productos (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    legacy_id VARCHAR(255) NULL UNIQUE,     -- ID original en uniCenta para migración idempotente
    categoria_id INT UNSIGNED NULL,
    impuesto_id SMALLINT UNSIGNED NOT NULL,
    sku VARCHAR(64) NOT NULL UNIQUE,        -- Referencia interna
    codigo_barras VARCHAR(64) NULL UNIQUE,  -- Código de barras principal (EAN/UPC)
    nombre VARCHAR(180) NOT NULL,
    texto_busqueda VARCHAR(400) NOT NULL,   -- Normalizado (minúsculas sin tildes: sku + codigo_barras + nombre)
    unidad_medida VARCHAR(16) NOT NULL DEFAULT 'UND',
    permite_cantidad_decimal TINYINT(1) NOT NULL DEFAULT 0,

    -- Precios y costos (USD como fuente comercial; opción fija en VES para rubros regulados)
    costo_usd DECIMAL(14,4) NOT NULL DEFAULT 0.0000,         -- NUNCA exponer a rol cajero
    precio_detal_usd DECIMAL(14,4) NOT NULL DEFAULT 0.0000,  -- Precio Detal USD (base imponible)
    precio_mayor_usd DECIMAL(14,4) NULL,                     -- Precio Mayor USD
    cantidad_minima_mayor DECIMAL(12,3) NULL,                -- Cantidad mínima para activar Mayor
    es_precio_fijo_ves TINYINT(1) NOT NULL DEFAULT 0,        -- 1 = ignora conversión BCV automática
    precio_fijo_ves DECIMAL(14,2) NULL,

    -- Imágenes WebP servidas desde disco por Nginx/Apache
    ruta_imagen_miniatura VARCHAR(255) NULL, -- 160px WebP
    ruta_imagen_grande VARCHAR(255) NULL,    -- 600px WebP

    controla_inventario TINYINT(1) NOT NULL DEFAULT 1,
    activo TINYINT(1) NOT NULL DEFAULT 1,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_productos_busqueda (texto_busqueda(191)),
    INDEX idx_productos_categoria (categoria_id, activo),
    CONSTRAINT fk_productos_categoria FOREIGN KEY (categoria_id) REFERENCES categorias(id),
    CONSTRAINT fk_productos_impuesto FOREIGN KEY (impuesto_id) REFERENCES impuestos(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE clientes (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    legacy_id VARCHAR(255) NULL UNIQUE,
    tipo_documento ENUM('V', 'E', 'J', 'G', 'P') NOT NULL DEFAULT 'V',
    numero_documento VARCHAR(20) NOT NULL,  -- Cédula o RIF sin guiones
    nombre VARCHAR(160) NOT NULL,
    telefono VARCHAR(30) NULL,
    correo VARCHAR(120) NULL,
    direccion VARCHAR(255) NULL,
    activo TINYINT(1) NOT NULL DEFAULT 1,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_clientes_documento (tipo_documento, numero_documento),
    UNIQUE KEY uq_clientes_telefono (telefono),
    INDEX idx_clientes_nombre (nombre)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

### 3.4. Inventario y Kardex Inmutable

```sql
CREATE TABLE almacenes (
    id SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    legacy_id VARCHAR(255) NULL UNIQUE,
    codigo VARCHAR(30) NOT NULL UNIQUE,     -- ej. 'PRINCIPAL', 'DEPOSITO-01'
    nombre VARCHAR(100) NOT NULL,
    por_defecto TINYINT(1) NOT NULL DEFAULT 0,
    activo TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Balance materializado de inventario (actualizado atómicamente junto a movimientos_inventario)
CREATE TABLE niveles_inventario (
    producto_id INT UNSIGNED NOT NULL,
    almacen_id SMALLINT UNSIGNED NOT NULL,
    cantidad DECIMAL(12,3) NOT NULL DEFAULT 0.000,   -- Puede ser <= 0 (inventario negativo permitido)
    alerta_inventario_minimo DECIMAL(12,3) NOT NULL DEFAULT 0.000,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (producto_id, almacen_id),
    CONSTRAINT fk_niveles_inv_producto FOREIGN KEY (producto_id) REFERENCES productos(id),
    CONSTRAINT fk_niveles_inv_almacen FOREIGN KEY (almacen_id) REFERENCES almacenes(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Kardex inmutable (APPEND-ONLY: nunca hacer UPDATE ni DELETE)
CREATE TABLE movimientos_inventario (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    producto_id INT UNSIGNED NOT NULL,
    almacen_id SMALLINT UNSIGNED NOT NULL,
    tipo_movimiento ENUM(
        'venta', 'anulacion_venta', 'entrada_compra', 'entrada_manual',
        'salida_manual', 'entrada_traspaso', 'salida_traspaso', 'ajuste'
    ) NOT NULL,
    variacion_cantidad DECIMAL(12,3) NOT NULL, -- Positivo = entrada, Negativo = salida
    saldo_posterior DECIMAL(12,3) NOT NULL,    -- Saldo exacto resultante tras este movimiento
    costo_unitario_usd DECIMAL(14,4) NOT NULL DEFAULT 0.0000,
    tipo_referencia VARCHAR(40) NULL,          -- 'venta', 'traspaso', 'manual'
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
```

---

### 3.5. Sesiones de Caja, Ventas, Pagos Mixtos y Tickets en Espera

```sql
CREATE TABLE sesiones_caja (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    terminal_id SMALLINT UNSIGNED NOT NULL,
    abierto_por INT UNSIGNED NOT NULL,
    cerrado_por INT UNSIGNED NULL,
    estado ENUM('abierta', 'cerrada') NOT NULL DEFAULT 'abierta',

    -- Saldos iniciales declarados al abrir turno (estrictamente separados)
    efectivo_inicial_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    efectivo_inicial_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,

    -- Snapshot calculado y declarado al cerrar turno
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

-- Movimientos de efectivo no ligados a ventas (inyecciones de sencillo, sangrías, gastos menores)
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

CREATE TABLE ventas (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    numero_venta VARCHAR(40) NOT NULL UNIQUE, -- Correlativo interno (ej. 'V-00000001')
    -- terminal_id eliminado (3FN): se obtiene siempre vía sesiones_caja.terminal_id
    sesion_caja_id BIGINT UNSIGNED NOT NULL,
    almacen_id SMALLINT UNSIGNED NOT NULL,
    usuario_id INT UNSIGNED NOT NULL,
    cliente_id INT UNSIGNED NULL,

    -- Snapshot bimonetario e impuestos
    tasa_bcv DECIMAL(14,4) NOT NULL,
    modo_tarifa ENUM('detal', 'mayor', 'mixto') NOT NULL DEFAULT 'detal',

    subtotal_usd DECIMAL(14,2) NOT NULL,
    descuento_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    impuesto_iva_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    base_igtf_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,  -- Porción pagada en divisas sujeta a IGTF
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

    -- Preparación para impresora fiscal SENIAT (v2)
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

CREATE TABLE detalle_ventas (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    venta_id BIGINT UNSIGNED NOT NULL,
    producto_id INT UNSIGNED NOT NULL,
    sku_producto_historico VARCHAR(64) NOT NULL,
    nombre_producto_historico VARCHAR(180) NOT NULL,

    cantidad DECIMAL(12,3) NOT NULL,
    tarifa_precio ENUM('detal', 'mayor') NOT NULL DEFAULT 'detal',

    costo_usd_historico DECIMAL(14,4) NOT NULL,          -- Para reporte histórico de ganancias
    precio_unitario_usd DECIMAL(14,4) NOT NULL,
    precio_unitario_ves DECIMAL(14,4) NOT NULL,
    descuento_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    descuento_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    tasa_impuesto_historico DECIMAL(6,4) NOT NULL DEFAULT 0.0000,
    impuesto_iva_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    impuesto_iva_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_linea_usd DECIMAL(14,2) NOT NULL,
    total_linea_ves DECIMAL(14,2) NOT NULL,

    vendido_con_inventario_negativo TINYINT(1) NOT NULL DEFAULT 0, -- Bandera de auditoría
    INDEX idx_detalle_ventas_venta (venta_id),
    CONSTRAINT fk_detalle_ventas_venta FOREIGN KEY (venta_id) REFERENCES ventas(id),
    CONSTRAINT fk_detalle_ventas_producto FOREIGN KEY (producto_id) REFERENCES productos(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Registra TANTO pagos recibidos ('pago') COMO vueltos entregados ('vuelto') y devoluciones ('reembolso')
-- Esto garantiza cuadre exacto de efectivo en VES y USD incluso con vueltos mixtos en dos monedas.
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
    monto DECIMAL(14,2) NOT NULL,                       -- Siempre positivo; el signo lo define tipo_operacion
    tasa_bcv DECIMAL(14,4) NOT NULL,
    monto_equivalente_ves DECIMAL(14,2) NOT NULL,
    aplica_igtf TINYINT(1) NOT NULL DEFAULT 0,
    referencia VARCHAR(100) NULL,                       -- Referencia Pago Móvil / Zelle / Lote POS
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    INDEX idx_pagos_sesion_moneda (sesion_caja_id, moneda, metodo_pago),
    INDEX idx_pagos_venta (venta_id),
    CONSTRAINT chk_pago_positivo CHECK (monto > 0),
    CONSTRAINT fk_pagos_venta FOREIGN KEY (venta_id) REFERENCES ventas(id),
    CONSTRAINT fk_pagos_sesion FOREIGN KEY (sesion_caja_id) REFERENCES sesiones_caja(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Tickets en espera (F8) persistidos para no perderlos al recargar navegador
CREATE TABLE tickets_en_espera (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    terminal_id SMALLINT UNSIGNED NOT NULL,
    usuario_id INT UNSIGNED NOT NULL,
    etiqueta VARCHAR(100) NULL,             -- ej. 'Cliente camisa azul'
    datos_carrito_json JSON NOT NULL,       -- Estado completo del carrito
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_tickets_espera_terminal FOREIGN KEY (terminal_id) REFERENCES terminales(id),
    CONSTRAINT fk_tickets_espera_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

## 4. Reglas de Consulta Críticas (Arqueo, Vueltos Mixtos y Seguridad)

### 4.1. Cómo se cuadra _Ver Flujo_ y _Cierre de Caja_ sin mezclar monedas

Gracias a `tipo_operacion` (`pago` vs `vuelto`/`reembolso`) en `pagos`, si un cliente paga `$20` por una compra de `$12.50` y recibe `$5.00` en efectivo USD + `Bs. 125,00` en efectivo Bs de vuelto, se insertan tres filas limpias:

1. `tipo_operacion='pago'`, `metodo_pago='efectivo_usd'`, `moneda='USD'`, `monto=20.00`
2. `tipo_operacion='vuelto'`, `metodo_pago='efectivo_usd'`, `moneda='USD'`, `monto=5.00`
3. `tipo_operacion='vuelto'`, `metodo_pago='efectivo_ves'`, `moneda='VES'`, `monto=125.00`

El flujo neto exacto por moneda y método de pago en una sesión de caja siempre se calcula así:

```sql
SELECT
    p.moneda,
    p.metodo_pago,
    SUM(CASE WHEN p.tipo_operacion = 'pago' THEN p.monto ELSE 0 END) AS total_entradas,
    SUM(CASE WHEN p.tipo_operacion IN ('vuelto', 'reembolso') THEN p.monto ELSE 0 END) AS total_salidas,
    SUM(CASE WHEN p.tipo_operacion = 'pago' THEN p.monto ELSE -p.monto END) AS monto_neto
FROM pagos p
INNER JOIN ventas v ON v.id = p.venta_id
WHERE p.sesion_caja_id = :sesion_id
  AND v.estado = 'completada'
GROUP BY p.moneda, p.metodo_pago
ORDER BY p.moneda, p.metodo_pago;
```

### 4.2. Claves iniciales obligatorias en `configuraciones` (Seeder Base)

| `clave`                            | `grupo`     | `tipo_valor` | Ejemplo por defecto         |
| ---------------------------------- | ----------- | ------------ | --------------------------- |
| `comercio.nombre`                  | `comercio`  | `texto`      | `"Mi Comercio C.A."`        |
| `comercio.rif`                     | `comercio`  | `texto`      | `"J-00000000-0"`            |
| `comercio.direccion`               | `comercio`  | `texto`      | `"Barquisimeto, Edo. Lara"` |
| `comercio.telefono`                | `comercio`  | `texto`      | `"+58 412-0000000"`         |
| `comercio.ruta_logo`               | `comercio`  | `texto`      | `null`                      |
| `fiscal.igtf_habilitado`           | `fiscal`    | `booleano`   | `"false"`                   |
| `fiscal.tasa_igtf`                 | `fiscal`    | `numero`     | `"3.00"`                    |
| `pos.permitir_inventario_negativo` | `pos`       | `booleano`   | `"true"`                    |
| `caja.cierre_ciego`                | `caja`      | `booleano`   | `"false"`                   |
| `caja.redondeo_efectivo_ves`       | `caja`      | `numero`     | `"0"`                       |
| `tasas.alerta_horas_vencimiento`   | `tasas`     | `numero`     | `"24"`                      |
| `impresion.pie_ticket`             | `impresion` | `texto`      | `"Gracias por su compra"`   |
| `impresion.columnas_ticket`        | `impresion` | `numero`     | `"42"`                      |

### 4.3. Migraciones adicionales aplicadas (Fases 5, 6, 7 y 8)

- `20261225000002_fase5_pagos_y_cierre_ciego.php`: agrega `banco_codigo`, `dato_pagador` e índice `idx_pagos_ref_validacion` en `pagos`, y clave `caja.cierre_ciego`.
- `20261225000003_ope06_ope02_configuraciones.php`: agrega claves `tasas.alerta_horas_vencimiento` (`24`) y `caja.redondeo_efectivo_ves` (`0`).
- `20261226000004_ope05_presupuestos.php`: crea `presupuestos` y `detalle_presupuestos`.
- `20261226000005_ope04_notas_credito_debito.php`: extiende `movimientos_inventario.tipo_movimiento` con `'devolucion_cliente'` y crea `notas_credito`, `detalle_notas_credito`, `notas_debito` y `detalle_notas_debito`.
- `20261226000006_fase6_personalizacion_marca_blanca.php`: agrega claves `perfil.*`, `marca.*` e `impresion.*`, y crea la tabla `preferencias_usuario_terminal`.
- `20261226000007_fase7_gestion_comercial_extendida.php`: agrega `limite_credito_usd` y `dias_credito` en `clientes`; crea `cuentas_por_cobrar`, `abonos_cuentas_por_cobrar`, `proveedores`, `compras`, `detalle_compras` y `retenciones_recibidas`; y añade permisos `cxc.gestionar`, `proveedores.gestionar`, `compras.gestionar` y `retenciones.gestionar`.
- `20261226000008_fase8a_cumplimiento_fiscal_seniat.php`: agrega claves `fiscal.modalidad_emision`, `fiscal.imprenta_*` y `fiscal.contingencia_*`; crea `series_fiscales`, `documentos_fiscales` y `transmisiones_fiscales`; añade permisos `fiscal.consultar`, `fiscal.emitir` y `fiscal.configurar`.
- `20261226000009_fase8b_archivo_historico_fiscal.php`: agrega claves `fiscal.retencion_anos` (`10`) y `fiscal.archivo_cifrado_habilitado` (`true`), y crea `archivos_historicos_fiscales` para conservación verificable por 10 años (`AES-256-GCM` + `SHA-256`).
- `20261226000010_fase11_diagnostico_soporte.php`: agrega el permiso exclusivo `sistema.diagnosticar`, el rol aislado `soporte` (sin permisos comerciales y **sin** crear usuario activo por defecto; se gestiona únicamente vía `backend/bin/support_user.php`) y la tabla `registros_errores` agrupada por `huella_hash` (`abierto`/`resuelto`/`ignorado`).

## 5. Desnormalizaciones Intencionales (NO eliminar)

Las siguientes columnas rompen la 3FN académica de forma deliberada por integridad contable, cumplimiento fiscal y latencia en caja:

- **Totales y conversiones persistidas** (`ventas.*`, `detalle_ventas.total_linea_*`, `pagos.monto_equivalente_ves`): inmutables para evitar que futuros cambios de redondeo alteren facturas ya emitidas.
- **Balance materializado de inventario** (`niveles_inventario.cantidad` y `movimientos_inventario.saldo_posterior`): garantiza consultas de inventario en `< 5 ms` sin sumar el kardex completo en cada escaneo.
- **Columna `productos.texto_busqueda`:** índice normalizado en minúsculas sin tildes para búsqueda instantánea en caja.
- **`pagos.sesion_caja_id`:** permite registrar reembolsos o egresos en la sesión de caja activa del día en que sale el dinero, aunque la venta original pertenezca a una sesión cerrada anterior.
- **Campos JSON en `registros_auditoria` y `tickets_en_espera`:** payloads semi-estructurados (`antes_json`, `despues_json`) y borradores temporales de carrito (`datos_carrito_json`).
