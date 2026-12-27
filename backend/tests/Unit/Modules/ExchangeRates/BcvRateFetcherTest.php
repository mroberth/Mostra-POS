<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\ExchangeRates;

use PHPUnit\Framework\TestCase;
use PosCore\Modules\ExchangeRates\BcvRateFetcher;
use PosCore\Modules\ExchangeRates\ExchangeRateService;
use InvalidArgumentException;

final class BcvRateFetcherTest extends TestCase
{
    public function testParsesOfficialUsdBlockFromBcvHtml(): void
    {
        $html = <<<'HTML'
<div id="dolar" class="col-sm-12 col-xs-12">
  <div class="row recuadrotsmc">
    <div class="col-sm-6 col-xs-6"><span> USD</span></div>
    <div class="col-sm-6 col-xs-6 centrado"><strong> 52,18934500 </strong></div>
  </div>
</div>
HTML;

        self::assertSame('52.1893', BcvRateFetcher::parseUsdRateFromBcvHtml($html));
    }

    public function testParsesFechaValorFromBcvHtml(): void
    {
        $htmlEs = '<div>Fecha Valor: <span>Lunes, 28 Diciembre 2026</span></div>';
        $htmlIso = '<div>Fecha Valor: <span content="2026-12-28T00:00:00-04:00">28/12/2026</span></div>';
        $htmlSlash = '<div>Fecha Valor: 28/12/2026</div>';

        self::assertSame('2026-12-28', BcvRateFetcher::parseFechaValorFromBcvHtml($htmlEs));
        self::assertSame('2026-12-28', BcvRateFetcher::parseFechaValorFromBcvHtml($htmlIso));
        self::assertSame('2026-12-28', BcvRateFetcher::parseFechaValorFromBcvHtml($htmlSlash));
    }

    public function testNormalizesVenezuelanThousandsAndDecimalSeparators(): void
    {
        self::assertSame('52.1894', BcvRateFetcher::normalizeVenezuelanRateString('52,18935'));
        self::assertSame('1250.4500', BcvRateFetcher::normalizeVenezuelanRateString('1.250,45'));
        self::assertNull(BcvRateFetcher::normalizeVenezuelanRateString('0,0000'));
        self::assertNull(BcvRateFetcher::normalizeVenezuelanRateString('1.250.000'));
        self::assertNull(BcvRateFetcher::normalizeVenezuelanRateString('invalido'));
    }

    public function testStrictManualRateAndEffectiveDateValidation(): void
    {
        self::assertSame('1250.4500', ExchangeRateService::parseStrictRate('1.250,45'));
        self::assertSame('52.1893', ExchangeRateService::parseStrictRate('52.1893'));
        self::assertTrue(ExchangeRateService::isValidEffectiveDate('2026-12-28'));
        self::assertFalse(ExchangeRateService::isValidEffectiveDate('2026-02-31'));

        $this->expectException(InvalidArgumentException::class);
        ExchangeRateService::parseStrictRate('99999999999.0000');
    }

    public function testEvaluateRateFreshnessFlagsStaleRateAfterThreshold(): void
    {
        $now = new \DateTimeImmutable('2026-12-25 18:00:00');

        $fresh = ExchangeRateService::evaluateRateFreshness(
            ['tasa_ves' => '50.0000', 'creado_en' => '2026-12-25 06:00:00'],
            24,
            $now,
        );
        self::assertSame(12, $fresh['horas_sin_actualizar']);
        self::assertSame(24, $fresh['umbral_alerta_horas']);
        self::assertFalse($fresh['esta_vencida']);

        $stale = ExchangeRateService::evaluateRateFreshness(
            ['tasa_ves' => '50.0000', 'creado_en' => '2026-12-24 16:00:00'],
            24,
            $now,
        );
        self::assertSame(26, $stale['horas_sin_actualizar']);
        self::assertTrue($stale['esta_vencida']);
    }

    public function testParsesDolarApiJsonForUsdAndEurWithoutFloatLoss(): void
    {
        $usdJson = '{"fuente":"oficial","nombre":"Oficial","moneda":"USD","promedio":52.18935,"fechaActualizacion":"2026-12-27T21:00:00Z"}';
        $usd = BcvRateFetcher::parseDolarApiJson($usdJson, 'USD');
        self::assertNotNull($usd);
        self::assertSame('52.1894', $usd['tasa_ves']);
        self::assertSame('2026-12-27', $usd['fecha_vigencia']);

        $eurJson = '{"fuente":"oficial","nombre":"Oficial","moneda":"EUR","promedio":56.40123,"fechaActualizacion":"2026-12-27T02:00:00Z"}';
        $eur = BcvRateFetcher::parseDolarApiJson($eurJson, 'EUR');
        self::assertNotNull($eur);
        self::assertSame('56.4012', $eur['tasa_ves']);
        // 02:00Z corresponde al dia previo en America/Caracas (-04:00)
        self::assertSame('2026-12-26', $eur['fecha_vigencia']);

        // Rechazar moneda distinta o valor cero
        self::assertNull(BcvRateFetcher::parseDolarApiJson($eurJson, 'USD'));
        self::assertNull(BcvRateFetcher::parseDolarApiJson('{"moneda":"USD","promedio":0}', 'USD'));
    }

    public function testParsesOfficialEuroBlockFromBcvHtml(): void
    {
        $html = <<<'HTML'
<div id="euro" class="col-sm-12 col-xs-12">
  <div class="row recuadrotsmc">
    <div class="col-sm-6 col-xs-6"><span> EUR</span></div>
    <div class="col-sm-6 col-xs-6 centrado"><strong> 56,40124000 </strong></div>
  </div>
</div>
HTML;

        self::assertSame('56.4012', BcvRateFetcher::parseEuroRateFromBcvHtml($html));
    }

    public function testUsesDolarApiFirstAndFallsBackToBcv(): void
    {
        $calls = [];
        $primaryOk = new BcvRateFetcher(function (string $url) use (&$calls): array {
            $calls[] = $url;
            return [
                'body' => '{"moneda":"USD","promedio":53.2500,"fechaActualizacion":"2026-12-27T18:00:00Z"}',
                'http_code' => 200,
                'error' => '',
            ];
        });

        $result = $primaryOk->fetchOfficialRate('USD');
        self::assertSame('dolarapi', $result['fuente_api']);
        self::assertSame('53.2500', $result['tasa_ves']);
        self::assertSame(['https://ve.dolarapi.com/v1/dolares/oficial'], $calls);

        $fallbackCalls = [];
        $fallbackOk = new BcvRateFetcher(function (string $url) use (&$fallbackCalls): array {
            $fallbackCalls[] = $url;
            if (str_contains($url, 'dolarapi.com')) {
                return ['body' => false, 'http_code' => 503, 'error' => 'Timeout'];
            }
            return [
                'body' => '<div id="euro"><strong> 57,1050 </strong></div><div>Fecha Valor: 28/12/2026</div>',
                'http_code' => 200,
                'error' => '',
            ];
        });

        $eurResult = $fallbackOk->fetchOfficialRate('EUR');
        self::assertSame('bcv_directo', $eurResult['fuente_api']);
        self::assertSame('EUR', $eurResult['codigo_moneda']);
        self::assertSame('57.1050', $eurResult['tasa_ves']);
        self::assertSame('2026-12-28', $eurResult['fecha_vigencia']);
        self::assertCount(2, $fallbackCalls);
    }

    public function testThrowsWhenBothDolarApiAndBcvFail(): void
    {
        $fetcher = new BcvRateFetcher(static fn(): array => [
            'body' => false,
            'http_code' => 0,
            'error' => 'Sin red',
        ]);

        try {
            $fetcher->fetchOfficialRate('USD');
            self::fail('Debe lanzar DomainException cuando ambas fuentes fallan.');
        } catch (\PosCore\Core\Exceptions\DomainException $e) {
            self::assertSame(503, $e->httpStatus());
            self::assertSame('BCV_FETCH_UNAVAILABLE', $e->errorCode());
            self::assertSame('Sin red', $e->details()['dolarapi_error']);
            self::assertSame('Sin red', $e->details()['bcv_error']);
        }
    }

    public function testCurrencyNormalizationAcceptsUsdAndEurOnly(): void
    {
        self::assertSame('USD', ExchangeRateService::normalizeCurrencyCode(null));
        self::assertSame('EUR', ExchangeRateService::normalizeCurrencyCode('eur'));

        $this->expectException(\PosCore\Core\Exceptions\ValidationException::class);
        ExchangeRateService::normalizeCurrencyCode('COP');
    }

    public function testSyncDeduplicatesIdenticalRateAndRateLimitBlocksFourthBurst(): void
    {
        $pdo = new class ('sqlite::memory:') extends \PDO {
            public function __construct(string $dsn)
            {
                parent::__construct($dsn);
            }

            public function prepare(string $query, array $options = []): \PDOStatement|false
            {
                return parent::prepare((string) preg_replace('/\bFOR\s+UPDATE\b/i', '', $query), $options);
            }
        };
        $pdo->setAttribute(\PDO::ATTR_ERRMODE, \PDO::ERRMODE_EXCEPTION);
        $pdo->setAttribute(\PDO::ATTR_DEFAULT_FETCH_MODE, \PDO::FETCH_ASSOC);
        $pdo->exec(<<<'SQL'
CREATE TABLE usuarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre_completo TEXT NOT NULL
);
CREATE TABLE tasas_cambio (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    codigo_moneda TEXT NOT NULL,
    tasa_ves TEXT NOT NULL,
    origen TEXT NOT NULL,
    fecha_vigencia TEXT NOT NULL,
    activo INTEGER NOT NULL DEFAULT 1,
    creado_por INTEGER NULL,
    creado_en TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE registros_auditoria (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id INTEGER NULL,
    terminal_id INTEGER NULL,
    accion TEXT NOT NULL,
    tipo_entidad TEXT NOT NULL,
    entidad_id TEXT NOT NULL,
    antes_json TEXT NULL,
    despues_json TEXT NULL,
    direccion_ip TEXT NULL
);
INSERT INTO usuarios (nombre_completo) VALUES ('Admin');
SQL);

        $today = (new \DateTimeImmutable('today'))->format('Y-m-d');
        $fetcher = new BcvRateFetcher(static fn(): array => [
            'body' => sprintf('{"moneda":"USD","promedio":55.1234,"fechaActualizacion":"%sT16:00:00Z"}', $today),
            'http_code' => 200,
            'error' => '',
        ]);
        $service = new ExchangeRateService(
            pdo: $pdo,
            rateRepo: new \PosCore\Modules\ExchangeRates\ExchangeRateRepository($pdo),
            auditLogger: new \PosCore\Core\Audit\AuditLogger($pdo),
            bcvFetcher: $fetcher,
        );

        $first = $service->syncFromBcv(['id' => 1], '127.0.0.1', 'USD');
        self::assertArrayNotHasKey('sin_cambios', $first);

        $second = $service->syncFromBcv(['id' => 1], '127.0.0.1', 'USD');
        self::assertTrue($second['sin_cambios']);
        self::assertSame($first['id'], $second['id']);
        self::assertSame(1, (int) $pdo->query('SELECT COUNT(*) FROM tasas_cambio')->fetchColumn());

        // Verificar rate limit dedicado (3 rafaga, 4ta bloqueada con HTTP 429)
        $rlDir = sys_get_temp_dir() . '/mostra_ratesync_rl_test_' . bin2hex(random_bytes(4));
        $limiter = new \PosCore\Core\Http\Middlewares\RateLimitMiddleware(
            capacity: 3,
            refillPerSecond: 0.033,
            storageDir: $rlDir,
        );
        $req = new \PosCore\Core\Http\Request('POST', '/api/tasas-cambio/sincronizar-bcv', server: ['REMOTE_ADDR' => '10.0.0.99']);
        $noop = static function (): void {};

        $limiter->handle($req, $noop);
        $limiter->handle($req, $noop);
        $limiter->handle($req, $noop);

        try {
            $limiter->handle($req, $noop);
            self::fail('La 4ta solicitud consecutiva debe responder HTTP 429.');
        } catch (\PosCore\Core\Exceptions\AppException $e) {
            self::assertSame(429, $e->httpStatus());
            self::assertSame('RATE_LIMIT_EXCEEDED', $e->errorCode());
        } finally {
            foreach (glob($rlDir . '/*') ?: [] as $f) {
                @unlink($f);
            }
            @rmdir($rlDir);
        }
    }
}
