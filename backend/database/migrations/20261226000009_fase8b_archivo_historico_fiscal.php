<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

/**
 * Fase 8 — Bloque B (FIS-07):
 * - Politica de retencion fiscal (10 anos) y cifrado AES-256-GCM en configuraciones.
 * - Tabla archivos_historicos_fiscales para registro inmutable y verificable de paquetes de inspeccion.
 */
final class Fase8bArchivoHistoricoFiscal extends AbstractMigration
{
    public function up(): void
    {
        $this->execute(<<<'SQL'
INSERT INTO configuraciones (clave, valor, tipo_valor, grupo, descripcion)
VALUES
    (
        'fiscal.retencion_anos',
        '10',
        'numero',
        'fiscal',
        'Anos de conservacion obligatoria del archivo historico fiscal (minimo legal SENIAT: 10)'
    ),
    (
        'fiscal.archivo_cifrado_habilitado',
        'true',
        'booleano',
        'fiscal',
        'Cifra los paquetes ZIP del archivo historico fiscal con AES-256-GCM'
    )
ON DUPLICATE KEY UPDATE
    tipo_valor = VALUES(tipo_valor),
    grupo = VALUES(grupo),
    descripcion = VALUES(descripcion);
SQL);

        $this->execute(<<<'SQL'
CREATE TABLE archivos_historicos_fiscales (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    codigo_archivo VARCHAR(40) NOT NULL UNIQUE,
    periodo_desde DATE NOT NULL,
    periodo_hasta DATE NOT NULL,
    retener_hasta DATE NOT NULL,
    total_documentos INT UNSIGNED NOT NULL DEFAULT 0,
    ruta_relativa VARCHAR(255) NOT NULL,
    tamano_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
    cifrado_aes_gcm TINYINT(1) NOT NULL DEFAULT 1,
    hash_paquete_sha256 CHAR(64) NOT NULL,
    manifiesto_json JSON NOT NULL,
    creado_por INT UNSIGNED NOT NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_archivo_fiscal_periodo (periodo_desde, periodo_hasta),
    CONSTRAINT fk_archivo_fiscal_usuario FOREIGN KEY (creado_por) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);
    }

    public function down(): void
    {
        $this->execute('DROP TABLE IF EXISTS archivos_historicos_fiscales');
        $this->execute(<<<'SQL'
DELETE FROM configuraciones
WHERE clave IN ('fiscal.retencion_anos', 'fiscal.archivo_cifrado_habilitado');
SQL);
    }
}
