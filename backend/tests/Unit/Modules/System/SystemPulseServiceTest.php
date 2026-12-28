<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\System;

use DateTimeImmutable;
use PDO;
use PHPUnit\Framework\TestCase;
use PosCore\Core\Exceptions\AuthException;
use PosCore\Core\Http\Request;
use PosCore\Modules\System\SystemPulseRepository;
use PosCore\Modules\System\SystemPulseService;

require_once dirname(__DIR__, 4) . '/src/Modules/System/Controller.php';

final class SystemPulseServiceTest extends TestCase
{
    private PDO $pdo;
    private SystemPulseService $service;

    protected function setUp(): void
    {
        $this->pdo = new PDO('sqlite::memory:');
        $this->pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $this->pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);

        $this->pdo->exec(<<<'SQL'
CREATE TABLE configuraciones (
    clave TEXT PRIMARY KEY,
    valor TEXT NULL,
    actualizado_en TEXT NOT NULL
);
CREATE TABLE tasas_cambio (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    codigo_moneda TEXT NOT NULL,
    tasa_ves TEXT NOT NULL,
    origen TEXT NOT NULL,
    fecha_vigencia TEXT NOT NULL,
    activo INTEGER NOT NULL DEFAULT 1,
    creado_en TEXT NOT NULL
);
CREATE TABLE impuestos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    codigo TEXT NOT NULL,
    tasa TEXT NOT NULL,
    por_defecto INTEGER NOT NULL DEFAULT 0,
    activo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE usuarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre_completo TEXT NOT NULL
);
CREATE TABLE terminales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    codigo TEXT NOT NULL,
    nombre TEXT NOT NULL
);
CREATE TABLE sesiones_caja (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    terminal_id INTEGER NOT NULL,
    abierto_por INTEGER NOT NULL,
    estado TEXT NOT NULL,
    abierto_en TEXT NOT NULL
);
CREATE TABLE ventas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sesion_caja_id INTEGER NOT NULL,
    total_usd TEXT NOT NULL,
    total_ves TEXT NOT NULL,
    estado TEXT NOT NULL,
    creado_en TEXT NOT NULL
);
CREATE TABLE movimientos_inventario (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    producto_id INTEGER NOT NULL
);
CREATE TABLE almacenes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    por_defecto INTEGER NOT NULL DEFAULT 1,
    activo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE productos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    controla_inventario INTEGER NOT NULL DEFAULT 1,
    activo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE niveles_inventario (
    producto_id INTEGER NOT NULL,
    almacen_id INTEGER NOT NULL,
    cantidad REAL NOT NULL DEFAULT 0,
    alerta_inventario_minimo REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (producto_id, almacen_id)
);
CREATE TABLE cuentas_por_cobrar (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    estado TEXT NOT NULL,
    saldo_pendiente_usd REAL NOT NULL DEFAULT 0
);

INSERT INTO configuraciones (clave, valor, actualizado_en) VALUES
    ('tasas.alerta_horas_vencimiento', '24', '2026-12-28 08:00:00'),
    ('fiscal.igtf_habilitado', 'true', '2026-12-28 08:00:00'),
    ('fiscal.tasa_igtf', '3.00', '2026-12-28 08:00:00');

INSERT INTO tasas_cambio (codigo_moneda, tasa_ves, origen, fecha_vigencia, activo, creado_en) VALUES
    ('USD', '40.0000', 'bcv_auto', '2026-12-28', 1, '2026-12-28 09:00:00'),
    ('USD', '41.5000', 'bcv_auto', '2026-12-29', 1, '2026-12-28 11:00:00');

INSERT INTO impuestos (codigo, tasa, por_defecto, activo) VALUES
    ('EXENTO', '0.0000', 0, 1),
    ('IVA_16', '16.0000', 1, 1);

INSERT INTO usuarios (id, nombre_completo) VALUES (1, 'María Rodríguez');
INSERT INTO terminales (id, codigo, nombre) VALUES (1, 'CAJA-01', 'Caja 01');
INSERT INTO sesiones_caja (id, terminal_id, abierto_por, estado, abierto_en) VALUES
    (10, 1, 1, 'abierta', '2026-12-28 08:15:00');

INSERT INTO ventas (sesion_caja_id, total_usd, total_ves, estado, creado_en) VALUES
    (10, '12.50', '500.00', 'completada', '2026-12-28 10:00:00'),
    (10, '25.00', '1000.00', 'completada', '2026-12-28 11:30:00'),
    (10, '99.00', '3960.00', 'anulada', '2026-12-28 11:45:00'),
    (10, '50.00', '2000.00', 'completada', '2026-12-27 17:00:00');

INSERT INTO movimientos_inventario (id, producto_id) VALUES (44, 1);

INSERT INTO almacenes (id, por_defecto, activo) VALUES (1, 1, 1);
INSERT INTO productos (id, controla_inventario, activo) VALUES (1, 1, 1), (2, 1, 1), (3, 1, 1), (4, 0, 1);
INSERT INTO niveles_inventario (producto_id, almacen_id, cantidad, alerta_inventario_minimo) VALUES
    (1, 1, 15.0, 5.0),
    (2, 1, 3.0, 5.0),
    (3, 1, 0.0, 5.0);

INSERT INTO cuentas_por_cobrar (estado, saldo_pendiente_usd) VALUES
    ('pendiente', 45.00),
    ('pagada', 0.00);
SQL);

        $this->service = new SystemPulseService(new SystemPulseRepository($this->pdo));
    }

    public function testPublicPulseExposesOnlyRateAndOnlineStatusWithoutCommercialData(): void
    {
        $now = new DateTimeImmutable('2026-12-28 14:00:00');
        $pulse = $this->service->getPulse(null, $now);

        self::assertTrue($pulse['servidor_en_linea']);
        self::assertFalse($pulse['autenticado']);
        self::assertSame('40.0000', $pulse['tasa_bcv']['tasa_ves']);
        self::assertFalse($pulse['tasa_bcv']['esta_vencida']);
        self::assertNull($pulse['versiones']);
        self::assertSame([], $pulse['cajas_abiertas']);
        self::assertNull($pulse['resumen_hoy']);
    }

    public function testCashierPulseReturnsWatermarksAndOpenSessionsWithoutAdminRevenueSummary(): void
    {
        $now = new DateTimeImmutable('2026-12-28 14:00:00');
        $pulse = $this->service->getPulse([
            'id' => 2,
            'rol_codigo' => 'cajero',
        ], $now);

        self::assertTrue($pulse['autenticado']);
        self::assertSame(4, $pulse['versiones']['ultima_venta_id']);
        self::assertSame(44, $pulse['versiones']['ultimo_movimiento_inventario_id']);
        self::assertSame(10, $pulse['versiones']['ultima_sesion_caja_id']);
        self::assertSame(1, $pulse['versiones']['sesiones_abiertas']);
        self::assertCount(1, $pulse['cajas_abiertas']);
        self::assertSame('Caja 01', $pulse['cajas_abiertas'][0]['terminal_nombre']);
        self::assertSame(2, $pulse['cajas_abiertas'][0]['ventas_turno'] - 1); // 3 completadas en la sesion 10
        self::assertNull($pulse['resumen_hoy']);
    }

    public function testAdminPulseIncludesExactTodaySummaryAndStockAlerts(): void
    {
        $now = new DateTimeImmutable('2026-12-28 14:00:00');
        $pulse = $this->service->getPulse([
            'id' => 1,
            'rol_codigo' => 'admin',
        ], $now);

        self::assertIsArray($pulse['resumen_hoy']);
        self::assertSame(2, $pulse['resumen_hoy']['ventas_cantidad']);
        self::assertSame('37.50', $pulse['resumen_hoy']['ventas_total_usd']);
        self::assertSame('1500.00', $pulse['resumen_hoy']['ventas_total_ves']);
        self::assertSame(1, $pulse['resumen_hoy']['productos_por_agotarse']);
        self::assertSame(1, $pulse['resumen_hoy']['productos_sin_existencia']);
        self::assertSame(1, $pulse['resumen_hoy']['creditos_pendientes_cantidad']);
    }

    public function testSupportRoleIsRejectedFromCommercialPulse(): void
    {
        $this->expectException(AuthException::class);
        $this->service->getPulse([
            'id' => 99,
            'rol_codigo' => 'soporte',
        ], new DateTimeImmutable('2026-12-28 14:00:00'));
    }

    public function testPulseHashChangesWhenSalesOrTaxesChangeAndDetectsStaleBcvRate(): void
    {
        $now = new DateTimeImmutable('2026-12-28 14:00:00');
        $admin = ['id' => 1, 'rol_codigo' => 'admin'];

        $before = $this->service->getPulse($admin, $now);

        $this->pdo->exec(
            "INSERT INTO ventas (sesion_caja_id, total_usd, total_ves, estado, creado_en) VALUES (10, '10.00', '400.00', 'completada', '2026-12-28 14:05:00')",
        );
        $afterSale = $this->service->getPulse($admin, $now);
        self::assertNotSame($before['hash_pulso'], $afterSale['hash_pulso']);
        self::assertSame('47.50', $afterSale['resumen_hoy']['ventas_total_usd']);

        $this->pdo->exec("UPDATE configuraciones SET valor = 'false' WHERE clave = 'fiscal.igtf_habilitado'");
        $afterTax = $this->service->getPulse($admin, $now);
        self::assertNotSame($afterSale['versiones']['impuestos_hash'], $afterTax['versiones']['impuestos_hash']);

        // 30 horas despues de las 09:00 del 28/12 -> supera umbral de 24h
        $later = new DateTimeImmutable('2026-12-29 15:00:00');
        $stalePulse = $this->service->getPulse($admin, $later);
        // Al ser 2026-12-29, la tasa programada 41.5000 creada el 28/12 11:00 entra en vigencia (28h -> vencida)
        self::assertSame('41.5000', $stalePulse['tasa_bcv']['tasa_ves']);
        self::assertTrue($stalePulse['tasa_bcv']['esta_vencida']);
    }

    public function testResolvePulseActorAllowsAnonymousAndRejectsInvalidBearerHeader(): void
    {
        $anonRequest = new Request(method: 'GET', path: '/api/sistema/pulso');
        self::assertNull(\PosCore\Modules\System\resolvePulseActor($anonRequest));

        $badRequest = new Request(
            method: 'GET',
            path: '/api/sistema/pulso',
            headers: ['authorization' => 'Bearer token-invalido'],
        );
        $this->expectException(AuthException::class);
        \PosCore\Modules\System\resolvePulseActor($badRequest);
    }
}
