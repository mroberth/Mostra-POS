<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

/**
 * Fase 11 — Diagnostico y observabilidad del desarrollador (DIA-01, DIA-02):
 * - Permiso exclusivo 'sistema.diagnosticar' y rol 'soporte' aislado de permisos comerciales.
 * - NO crea ni activa ningun usuario 'soporte'; debe crearse/activarse solo via CLI
 *   (backend/bin/support_user.php).
 * - Tabla 'registros_errores' agrupada por huella_hash para deduplicacion y seguimiento.
 */
final class Fase11DiagnosticoSoporte extends AbstractMigration
{
    public function up(): void
    {
        $this->execute(<<<'SQL'
INSERT INTO permisos (codigo, modulo, descripcion)
VALUES (
    'sistema.diagnosticar',
    'sistema',
    'Acceso exclusivo a consola de diagnostico, logs sanitizados y auto-pruebas de solo lectura'
)
ON DUPLICATE KEY UPDATE
    modulo = VALUES(modulo),
    descripcion = VALUES(descripcion);
SQL);

        $this->execute(<<<'SQL'
INSERT INTO roles (codigo, nombre, descripcion)
VALUES (
    'soporte',
    'Soporte tecnico',
    'Rol tecnico aislado para diagnostico del sistema. Desactivado por defecto y gestionado solo por CLI.'
)
ON DUPLICATE KEY UPDATE
    nombre = VALUES(nombre),
    descripcion = VALUES(descripcion);
SQL);

        // Garantizar aislamiento estricto: soporte solo tiene sistema.diagnosticar
        $this->execute(<<<'SQL'
DELETE rp
FROM rol_permisos rp
INNER JOIN roles r ON r.id = rp.rol_id
WHERE r.codigo = 'soporte';
SQL);

        // Garantizar que ningun rol comercial reciba sistema.diagnosticar
        $this->execute(<<<'SQL'
DELETE rp
FROM rol_permisos rp
INNER JOIN permisos p ON p.id = rp.permiso_id
WHERE p.codigo = 'sistema.diagnosticar';
SQL);

        $this->execute(<<<'SQL'
INSERT INTO rol_permisos (rol_id, permiso_id)
SELECT r.id, p.id
FROM roles r
INNER JOIN permisos p ON p.codigo = 'sistema.diagnosticar'
WHERE r.codigo = 'soporte';
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE IF NOT EXISTS registros_errores (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    huella_hash CHAR(64) NOT NULL UNIQUE,
    origen ENUM('backend', 'frontend', 'periferico', 'fiscal', 'sistema') NOT NULL,
    severidad ENUM('info', 'advertencia', 'error', 'critico') NOT NULL DEFAULT 'error',
    modulo VARCHAR(60) NOT NULL,
    codigo_error VARCHAR(80) NULL,
    mensaje VARCHAR(500) NOT NULL,
    metodo_http VARCHAR(10) NULL,
    ruta VARCHAR(255) NULL,
    estado_http SMALLINT UNSIGNED NULL,
    archivo VARCHAR(255) NULL,
    linea INT UNSIGNED NULL,
    traza_sanitizada TEXT NULL,
    contexto_json JSON NULL,
    usuario_id INT UNSIGNED NULL,
    rol_codigo VARCHAR(40) NULL,
    terminal_codigo VARCHAR(30) NULL,
    ocurrencias INT UNSIGNED NOT NULL DEFAULT 1,
    primera_vez DATETIME NOT NULL,
    ultima_vez DATETIME NOT NULL,
    estado ENUM('abierto', 'resuelto', 'ignorado') NOT NULL DEFAULT 'abierto',
    nota_resolucion VARCHAR(500) NULL,
    resuelto_por INT UNSIGNED NULL,
    resuelto_en DATETIME NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_errores_estado_ultima (estado, ultima_vez),
    INDEX idx_errores_origen_severidad (origen, severidad, ultima_vez),
    INDEX idx_errores_modulo (modulo, ultima_vez),
    INDEX idx_errores_http (estado_http, ultima_vez),
    CONSTRAINT fk_errores_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE SET NULL,
    CONSTRAINT fk_errores_resuelto_por FOREIGN KEY (resuelto_por) REFERENCES usuarios(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);
    }

    public function down(): void
    {
        $this->execute('DROP TABLE IF EXISTS registros_errores');
        $this->execute(<<<'SQL'
DELETE rp
FROM rol_permisos rp
INNER JOIN roles r ON r.id = rp.rol_id
WHERE r.codigo = 'soporte';
SQL);
        $this->execute(<<<'SQL'
DELETE rp
FROM rol_permisos rp
INNER JOIN permisos p ON p.id = rp.permiso_id
WHERE p.codigo = 'sistema.diagnosticar';
SQL);
        $this->execute("DELETE FROM permisos WHERE codigo = 'sistema.diagnosticar'");
        $this->execute("DELETE FROM roles WHERE codigo = 'soporte'");
    }
}
