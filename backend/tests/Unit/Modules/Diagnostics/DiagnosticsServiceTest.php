<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Diagnostics;

use PHPUnit\Framework\TestCase;
use PosCore\Core\Diagnostics\ErrorLogWriter;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Modules\Diagnostics\DiagnosticsService;

final class DiagnosticsServiceTest extends TestCase
{
    private string $tempLogsDir;

    protected function setUp(): void
    {
        $this->tempLogsDir = sys_get_temp_dir() . '/mostra_diag_test_' . bin2hex(random_bytes(4));
        mkdir($this->tempLogsDir, 0775, true);
        ErrorLogWriter::setLogsDirectory($this->tempLogsDir);
    }

    protected function tearDown(): void
    {
        ErrorLogWriter::setLogsDirectory(null);
        $files = glob($this->tempLogsDir . '/*') ?: [];
        foreach ($files as $file) {
            @unlink($file);
        }
        @rmdir($this->tempLogsDir);
    }

    public function testWritesSanitizedJsonlLogEvenWithoutDatabase(): void
    {
        $recorded = ErrorLogWriter::record([
            'origen' => 'backend',
            'severidad' => 'critico',
            'modulo' => 'ventas',
            'codigo_error' => 'DATABASE_UNAVAILABLE',
            'mensaje' => 'Error conectando con clave=Secreta123',
            'contexto' => ['token' => 'tok_abc_123', 'terminal' => 'CAJA-01'],
        ], skipDatabase: true);

        self::assertFalse($recorded['guardado_bd']);
        self::assertStringNotContainsString('Secreta123', $recorded['mensaje']);

        $entries = ErrorLogWriter::readJsonlEntries(null, 10);
        self::assertCount(1, $entries);
        self::assertSame('[OCULTO]', $entries[0]['contexto']['token']);
        self::assertSame('CAJA-01', $entries[0]['contexto']['terminal']);
    }

    public function testClientErrorIngestPreventsOriginSpoofingAndValidatesMessage(): void
    {
        $service = new DiagnosticsService(null, null);

        $result = $service->ingestClientError([
            'origen' => 'backend', // intento de spoofing debe degradarse a 'frontend'
            'severidad' => 'error',
            'modulo' => 'pos',
            'mensaje' => 'Fallo con Authorization: Bearer secretToken123456',
        ], null, '127.0.0.1');

        self::assertTrue($result['registrado']);
        $entries = ErrorLogWriter::readJsonlEntries(null, 5);
        self::assertSame('frontend', $entries[0]['origen']);
        self::assertStringNotContainsString('secretToken123456', $entries[0]['mensaje']);

        $this->expectException(ValidationException::class);
        $service->ingestClientError(['mensaje' => '   '], null, '127.0.0.1');
    }

    public function testIgnoresExpectedLoginUnauthorizedEvents(): void
    {
        $service = new DiagnosticsService(null, null);

        $skippedLogin = $service->ingestClientError([
            'origen' => 'frontend',
            'severidad' => 'advertencia',
            'codigo_error' => 'UNAUTHORIZED',
            'mensaje' => 'Usuario o contraseña incorrectos.',
            'metodo_http' => 'POST',
            'ruta' => '/api/auth/login',
            'estado_http' => 401,
        ], null, '127.0.0.1');

        self::assertFalse($skippedLogin['registrado']);
        self::assertSame('evento_auth_normal', $skippedLogin['omitido']);
        self::assertCount(0, ErrorLogWriter::readJsonlEntries(null, 10));
    }

    public function testErrorReportCopiesOnlySelectedErrorWithoutSelfTestDump(): void
    {
        $pdo = new \PDO('sqlite::memory:');
        $pdo->setAttribute(\PDO::ATTR_ERRMODE, \PDO::ERRMODE_EXCEPTION);
        $pdo->setAttribute(\PDO::ATTR_DEFAULT_FETCH_MODE, \PDO::FETCH_ASSOC);
        $pdo->exec(<<<'SQL'
CREATE TABLE registros_errores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    huella_hash TEXT NOT NULL,
    origen TEXT NOT NULL,
    severidad TEXT NOT NULL,
    modulo TEXT NOT NULL,
    codigo_error TEXT NULL,
    mensaje TEXT NOT NULL,
    metodo_http TEXT NULL,
    ruta TEXT NULL,
    estado_http INTEGER NULL,
    archivo TEXT NULL,
    linea INTEGER NULL,
    traza_sanitizada TEXT NULL,
    contexto_json TEXT NULL,
    usuario_id INTEGER NULL,
    rol_codigo TEXT NULL,
    terminal_codigo TEXT NULL,
    ocurrencias INTEGER NOT NULL DEFAULT 1,
    primera_vez TEXT NOT NULL,
    ultima_vez TEXT NOT NULL,
    estado TEXT NOT NULL DEFAULT 'abierto',
    nota_resolucion TEXT NULL,
    resuelto_por INTEGER NULL,
    resuelto_en TEXT NULL
);
INSERT INTO registros_errores (
    huella_hash, origen, severidad, modulo, codigo_error, mensaje,
    metodo_http, ruta, estado_http, archivo, linea, traza_sanitizada,
    contexto_json, ocurrencias, primera_vez, ultima_vez, estado
) VALUES (
    '28a539539c11087c28a539539c11087c28a539539c11087c28a539539c11087c',
    'backend', 'error', 'tasas-cambio', 'BCV_FETCH_UNAVAILABLE',
    'No hay acceso al portal del BCV en este momento.',
    'POST', '/api/tasas-cambio/sincronizar-bcv', 503,
    'backend/src/Modules/ExchangeRates/BcvRateFetcher.php', 61,
    '#0 BcvRateFetcher->fetchOfficialUsdRate()',
    '{"http_code":0,"transport_error":"unable to get local issuer certificate"}',
    1, '2026-12-27 17:56:33', '2026-12-27 17:56:33', 'abierto'
);
SQL);

        $service = new DiagnosticsService($pdo, new \PosCore\Modules\Diagnostics\DiagnosticsRepository($pdo));
        $report = $service->buildAiReport(['error_id' => 1]);

        self::assertStringContainsString('# Reporte de error — Mostra', $report['markdown']);
        self::assertStringContainsString('BCV_FETCH_UNAVAILABLE', $report['markdown']);
        self::assertStringContainsString('unable to get local issuer certificate', $report['markdown']);
        self::assertStringNotContainsString('Auto-prueba de salud', $report['markdown']);
        self::assertStringNotContainsString('Extensiones PHP requeridas', $report['markdown']);
    }

    public function testSelfTestAndAiReportRunWithoutDatabaseOrSecrets(): void
    {
        $service = new DiagnosticsService(null, null);

        $selfTest = $service->runSelfTest();
        self::assertSame('fallo', $selfTest['estado_global']); // sin PDO debe marcar mariadb=fallo
        self::assertGreaterThanOrEqual(7, count($selfTest['checks']));

        $report = $service->buildAiReport();
        self::assertStringContainsString('# Reporte tecnico de diagnostico', $report['markdown']);
        self::assertStringContainsString('Extensiones PHP requeridas', $report['markdown']);
        self::assertStringContainsString('Auto-prueba de salud', $report['markdown']);
    }
}
