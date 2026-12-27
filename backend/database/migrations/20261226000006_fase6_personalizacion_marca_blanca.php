<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

/**
 * Fase 6 — Personalizacion marca blanca y diferenciacion (PER-01 a PER-04):
 * - Claves de perfil por rubro (PER-01), paleta dinamica (PER-02) y constructor de tickets (PER-03).
 * - Tabla preferencias_usuario_terminal (PER-04) para favoritos, fotos, densidad, metodos y moneda protagonista.
 */
final class Fase6PersonalizacionMarcaBlanca extends AbstractMigration
{
    public function up(): void
    {
        $defaultBlocks = json_encode([
            ['id' => 'logo', 'activo' => false],
            ['id' => 'datos_comercio', 'activo' => true],
            ['id' => 'aviso_fiscal', 'activo' => true],
            ['id' => 'vendedor', 'activo' => true],
            ['id' => 'cliente', 'activo' => true],
            ['id' => 'items', 'activo' => true],
            ['id' => 'ahorro_mayor', 'activo' => true],
            ['id' => 'totales', 'activo' => true],
            ['id' => 'pagos', 'activo' => true],
            ['id' => 'garantias_categoria', 'activo' => true],
            ['id' => 'qr', 'activo' => false],
            ['id' => 'pie_ticket', 'activo' => true],
        ], JSON_UNESCAPED_UNICODE);

        $defaultShortcuts = json_encode(['F2', 'F4', 'F6', 'F8', 'F10'], JSON_UNESCAPED_UNICODE);

        $stmt = $this->getAdapter()->getConnection()->prepare(<<<'SQL'
INSERT INTO configuraciones (clave, valor, tipo_valor, grupo, descripcion)
VALUES (:clave, :valor, :tipo_valor, :grupo, :descripcion)
ON DUPLICATE KEY UPDATE
    tipo_valor = VALUES(tipo_valor),
    grupo = VALUES(grupo),
    descripcion = VALUES(descripcion)
SQL);

        $rows = [
            // PER-01: Perfiles / presets por rubro
            ['perfil.rubro', 'general', 'texto', 'perfil', 'Rubro comercial activo (general, bodegon, ferreteria, repuestos, licoreria, distribuidora)'],
            ['perfil.moneda_protagonista', 'USD', 'texto', 'perfil', 'Moneda destacada por defecto en caja y habladores (USD o VES)'],
            ['perfil.permitir_fraccionados', 'false', 'booleano', 'perfil', 'Sugiere activar cantidades decimales (kg, litros, metros) por defecto'],
            ['perfil.manejar_garantia_seriales', 'false', 'booleano', 'perfil', 'Habilita campos y leyendas de garantia o serial en productos y tickets'],
            ['perfil.atajos_sugeridos', $defaultShortcuts, 'json', 'perfil', 'Lista de atajos sugeridos segun el rubro comercial'],

            // PER-02: Identidad visual dinamica por comercio
            ['marca.usar_paleta_personalizada', 'false', 'booleano', 'marca', 'Activa la paleta de colores personalizada del comercio en la interfaz'],
            ['marca.color_primario', '#0A1136', 'texto', 'marca', 'Color primario de acciones del comercio en formato #RRGGBB'],
            ['marca.color_acento', '#26D3B4', 'texto', 'marca', 'Color de acento puntual del comercio en formato #RRGGBB'],
            ['marca.color_interactivo', '#008BA5', 'texto', 'marca', 'Color para enlaces, pestanas activas e indicadores en formato #RRGGBB'],

            // PER-03: Constructor visual de comprobantes y logo termico
            ['impresion.logo_termico_escpos', 'false', 'booleano', 'impresion', 'Incluye el logotipo monocromatico ESC/POS en la cabecera del ticket termico'],
            ['impresion.bloques_ticket', $defaultBlocks, 'json', 'impresion', 'Orden y activacion de bloques del comprobante termico'],
            ['impresion.qr_url', '', 'texto', 'impresion', 'URL de WhatsApp, Instagram o sitio web para el codigo QR del ticket'],
            ['impresion.qr_etiqueta', 'Siguenos en WhatsApp', 'texto', 'impresion', 'Texto corto que acompana el codigo QR al pie del ticket'],
            ['impresion.garantias_categoria', '{}', 'json', 'impresion', 'Mapa JSON de categoria_id a texto de garantia impreso en el ticket'],
        ];

        foreach ($rows as [$key, $value, $type, $group, $desc]) {
            $stmt->execute([
                ':clave' => $key,
                ':valor' => $value,
                ':tipo_valor' => $type,
                ':grupo' => $group,
                ':descripcion' => $desc,
            ]);
        }

        // PER-04: Preferencias por usuario y terminal
        $this->execute(<<<'SQL'
CREATE TABLE preferencias_usuario_terminal (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    usuario_id INT UNSIGNED NOT NULL,
    terminal_id SMALLINT UNSIGNED NOT NULL,
    productos_favoritos_json JSON NOT NULL,
    mostrar_fotos TINYINT(1) NOT NULL DEFAULT 1,
    densidad_catalogo ENUM('tactil', 'compacta') NOT NULL DEFAULT 'tactil',
    orden_metodos_pago_json JSON NOT NULL,
    moneda_protagonista ENUM('USD', 'VES') NOT NULL DEFAULT 'USD',
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_pref_usuario_terminal (usuario_id, terminal_id),
    CONSTRAINT fk_pref_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE,
    CONSTRAINT fk_pref_terminal FOREIGN KEY (terminal_id) REFERENCES terminales(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL);
    }

    public function down(): void
    {
        $this->execute('DROP TABLE IF EXISTS preferencias_usuario_terminal');
        $this->execute(<<<'SQL'
DELETE FROM configuraciones
WHERE clave IN (
    'perfil.rubro',
    'perfil.moneda_protagonista',
    'perfil.permitir_fraccionados',
    'perfil.manejar_garantia_seriales',
    'perfil.atajos_sugeridos',
    'marca.usar_paleta_personalizada',
    'marca.color_primario',
    'marca.color_acento',
    'marca.color_interactivo',
    'impresion.logo_termico_escpos',
    'impresion.bloques_ticket',
    'impresion.qr_url',
    'impresion.qr_etiqueta',
    'impresion.garantias_categoria'
);
SQL);
    }
}
