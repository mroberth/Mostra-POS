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
}
