<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

/**
 * Fase 8 — Cumplimiento fiscal SENIAT · Bloque A (FIS-01, FIS-02, FIS-03, FIS-06):
 * - Claves de configuracion para Imprenta Digital (SNAT/2024/000102 + SNAT/2026/00093) y modo contingencia.
 * - Tabla series_fiscales: correlativos independientes y sin saltos por tipo de documento.
 * - Tabla documentos_fiscales: facturas, NC, ND y guias de despacho con numero_control, vinculo origen y hash SHA-256.
 * - Tabla transmisiones_fiscales: bitacora inmutable de envios y reintentos.
 * - Permisos RBAC dedicados (fiscal.consultar, fiscal.emitir, fiscal.configurar).
 */
final class Fase8aCumplimientoFiscalSeniat extends AbstractMigration
{
    public function up(): void
    {
        $stmt = $this->getAdapter()->getConnection()->prepare(<<<'SQL'
INSERT INTO configuraciones (clave, valor, tipo_valor, grupo, descripcion)
VALUES (:clave, :valor, :tipo_valor, :grupo, :descripcion)
ON DUPLICATE KEY UPDATE
    tipo_valor = VALUES(tipo_valor),
    grupo = VALUES(grupo),
    descripcion = VALUES(descripcion)
SQL);

        $settingsRows = [
            ['fiscal.modalidad_emision', 'no_fiscal', 'texto', 'fiscal', 'Modalidad fiscal activa: no_fiscal, imprenta_digital o maquina_fiscal'],
            ['fiscal.imprenta_proveedor', 'sandbox_local', 'texto', 'fiscal', 'Adaptador de Imprenta Digital: sandbox_local o http_generico'],
            ['fiscal.imprenta_url', '', 'texto', 'fiscal', 'URL base de la API de Imprenta Digital autorizada por SENIAT'],
            ['fiscal.imprenta_rif', 'J-00000000-0', 'texto', 'fiscal', 'RIF de la Imprenta Digital autorizada'],
            ['fiscal.imprenta_providencia', 'SNAT/2024/000102', 'texto', 'fiscal', 'Referencia de providencia o autorizacion de la Imprenta Digital'],
            ['fiscal.imprenta_prefijo_control', '00', 'texto', 'fiscal', 'Prefijo numerico para formato de numero de control (ej. 00-00000001)'],
            ['fiscal.contingencia_activa', 'false', 'booleano', 'fiscal', 'Activa registro manual en talonarios fisicos de contingencia (SNAT/2026/00093)'],
            ['fiscal.contingencia_motivo', '', 'texto', 'fiscal', 'Motivo de contingencia fiscal (corte_electrico, falla_internet, falla_imprenta)'],
        ];

        foreach ($settingsRows as [$k, $v, $t, $g, $d]) {
            $stmt->execute([
                ':clave' => $k,
                ':valor' => $v,
                ':tipo_valor' => $t,
                ':grupo' => $g,
                ':descripcion' => $d,
            ]);
        }

        // FIS-01: Series fiscales independientes y sin saltos
        $this->execute(<<<'SQL'
CREATE TABLE series_fiscales (
    id SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tipo_documento ENUM('factura', 'nota_credito', 'nota_debito', 'guia_despacho') NOT NULL,
    codigo_serie VARCHAR(20) NOT NULL,
    prefijo VARCHAR(20) NOT NULL,
    ultimo_correlativo BIGINT UNSIGNED NOT NULL DEFAULT 0,
    longitud_relleno TINYINT UNSIGNED NOT NULL DEFAULT 8,
    es_contingencia TINYINT(1) NOT NULL DEFAULT 0,
    rango_control_desde VARCHAR(40) NULL,
    rango_control_hasta VARCHAR(40) NULL,
    activo TINYINT(1) NOT NULL DEFAULT 1,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_series_fiscales_tipo_codigo (tipo_documento, codigo_serie)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        $this->execute(<<<'SQL'
INSERT INTO series_fiscales (tipo_documento, codigo_serie, prefijo, ultimo_correlativo, longitud_relleno, es_contingencia, activo)
VALUES
    ('factura', 'A', 'FAC-', 0, 8, 0, 1),
    ('nota_credito', 'A', 'NCF-', 0, 8, 0, 1),
    ('nota_debito', 'A', 'NDF-', 0, 8, 0, 1),
    ('guia_despacho', 'A', 'GD-', 0, 8, 0, 1),
    ('factura', 'CONT-A', 'CFAC-', 0, 8, 1, 1)
ON DUPLICATE KEY UPDATE activo = VALUES(activo);
SQL);

        // FIS-01, FIS-02, FIS-03, FIS-06: Documentos fiscales inmutables
        $this->execute(<<<'SQL'
CREATE TABLE documentos_fiscales (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    serie_fiscal_id SMALLINT UNSIGNED NOT NULL,
    tipo_documento ENUM('factura', 'nota_credito', 'nota_debito', 'guia_despacho') NOT NULL,
    numero_documento VARCHAR(40) NOT NULL,
    numero_control VARCHAR(50) NULL,
    modalidad ENUM('imprenta_digital', 'maquina_fiscal', 'contingencia_manual') NOT NULL DEFAULT 'imprenta_digital',
    estado_transmision ENUM('pendiente', 'emitido', 'error', 'contingencia_pendiente', 'contingencia_transmitida') NOT NULL DEFAULT 'pendiente',
    venta_id BIGINT UNSIGNED NULL,
    nota_credito_id BIGINT UNSIGNED NULL,
    nota_debito_id BIGINT UNSIGNED NULL,
    documento_origen_id BIGINT UNSIGNED NULL,
    numero_documento_origen VARCHAR(40) NULL,
    numero_control_origen VARCHAR(50) NULL,
    cliente_id INT UNSIGNED NULL,
    cliente_documento VARCHAR(30) NULL,
    cliente_nombre VARCHAR(160) NULL,
    tasa_bcv DECIMAL(14,4) NOT NULL,
    subtotal_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    exento_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    base_imponible_general_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    iva_general_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    base_imponible_reducida_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    iva_reducido_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    base_igtf_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    igtf_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_ves DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    total_usd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    motivo_emision VARCHAR(255) NULL,
    datos_despacho_json JSON NULL,
    codigo_validacion VARCHAR(128) NULL,
    url_qr_validacion VARCHAR(255) NULL,
    proveedor_imprenta VARCHAR(60) NULL,
    payload_conservacion_json JSON NOT NULL,
    hash_sha256 CHAR(64) NOT NULL,
    intentos_transmision SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    ultimo_error TEXT NULL,
    fecha_emision DATETIME NOT NULL,
    transmitido_en DATETIME NULL,
    usuario_id INT UNSIGNED NOT NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_doc_fiscal_serie_num (serie_fiscal_id, numero_documento),
    UNIQUE KEY uq_doc_fiscal_control (proveedor_imprenta, numero_control),
    INDEX idx_doc_fiscal_tipo_fecha (tipo_documento, fecha_emision),
    INDEX idx_doc_fiscal_estado (estado_transmision),
    INDEX idx_doc_fiscal_venta (venta_id),
    INDEX idx_doc_fiscal_origen (documento_origen_id),
    CONSTRAINT fk_doc_fiscal_serie FOREIGN KEY (serie_fiscal_id) REFERENCES series_fiscales(id),
    CONSTRAINT fk_doc_fiscal_venta FOREIGN KEY (venta_id) REFERENCES ventas(id),
    CONSTRAINT fk_doc_fiscal_nc FOREIGN KEY (nota_credito_id) REFERENCES notas_credito(id),
    CONSTRAINT fk_doc_fiscal_nd FOREIGN KEY (nota_debito_id) REFERENCES notas_debito(id),
    CONSTRAINT fk_doc_fiscal_origen FOREIGN KEY (documento_origen_id) REFERENCES documentos_fiscales(id),
    CONSTRAINT fk_doc_fiscal_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id),
    CONSTRAINT fk_doc_fiscal_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        // FIS-02: Bitacora inmutable de transmisiones y reintentos
        $this->execute(<<<'SQL'
CREATE TABLE transmisiones_fiscales (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    documento_fiscal_id BIGINT UNSIGNED NOT NULL,
    proveedor VARCHAR(60) NOT NULL,
    intento_numero SMALLINT UNSIGNED NOT NULL,
    estado ENUM('exitoso', 'fallido') NOT NULL,
    codigo_http SMALLINT UNSIGNED NULL,
    respuesta_json JSON NULL,
    mensaje_error VARCHAR(255) NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_transmisiones_doc (documento_fiscal_id, intento_numero),
    CONSTRAINT fk_transmisiones_doc FOREIGN KEY (documento_fiscal_id) REFERENCES documentos_fiscales(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);

        // Permisos RBAC fiscales
        $this->execute(<<<'SQL'
INSERT INTO permisos (codigo, modulo, descripcion)
VALUES
    ('fiscal.consultar', 'fiscal', 'Consultar series, documentos fiscales y bitacora de transmision'),
    ('fiscal.emitir', 'fiscal', 'Emitir facturas, notas fiscales, guias de despacho y contingencia'),
    ('fiscal.configurar', 'fiscal', 'Configurar modalidad fiscal, series y adaptador de Imprenta Digital')
ON DUPLICATE KEY UPDATE
    modulo = VALUES(modulo),
    descripcion = VALUES(descripcion);
SQL);

        $this->execute(<<<'SQL'
INSERT IGNORE INTO rol_permisos (rol_id, permiso_id)
SELECT r.id, p.id
FROM roles r
INNER JOIN permisos p
WHERE (r.codigo = 'admin' AND p.codigo IN ('fiscal.consultar', 'fiscal.emitir', 'fiscal.configurar'))
   OR (r.codigo = 'supervisor' AND p.codigo IN ('fiscal.consultar', 'fiscal.emitir'))
   OR (r.codigo = 'cajero' AND p.codigo IN ('fiscal.emitir'));
SQL);
    }

    public function down(): void
    {
        $this->execute(<<<'SQL'
DELETE rp FROM rol_permisos rp
INNER JOIN permisos p ON p.id = rp.permiso_id
WHERE p.codigo IN ('fiscal.consultar', 'fiscal.emitir', 'fiscal.configurar');
SQL);
        $this->execute(<<<'SQL'
DELETE FROM permisos
WHERE codigo IN ('fiscal.consultar', 'fiscal.emitir', 'fiscal.configurar');
SQL);
        $this->execute('DROP TABLE IF EXISTS transmisiones_fiscales');
        $this->execute('DROP TABLE IF EXISTS documentos_fiscales');
        $this->execute('DROP TABLE IF EXISTS series_fiscales');
        $this->execute(<<<'SQL'
DELETE FROM configuraciones
WHERE clave IN (
    'fiscal.modalidad_emision',
    'fiscal.imprenta_proveedor',
    'fiscal.imprenta_url',
    'fiscal.imprenta_rif',
    'fiscal.imprenta_providencia',
    'fiscal.imprenta_prefijo_control',
    'fiscal.contingencia_activa',
    'fiscal.contingencia_motivo'
);
SQL);
    }
}
