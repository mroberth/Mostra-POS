<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Core\Text;

use InvalidArgumentException;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use PosCore\Core\Text\PhoneVe;

final class PhoneVeTest extends TestCase
{
    #[DataProvider('validPhonesProvider')]
    public function testNormalizePacksValidVenezuelanMobileNumbers(string $input, string $expected): void
    {
        self::assertSame($expected, PhoneVe::normalizeOptional($input));
    }

    /**
     * @return iterable<string, array{0: string, 1: string}>
     */
    public static function validPhonesProvider(): iterable
    {
        yield 'digitel 0412 packed' => ['04129298008', '04129298008'];
        yield 'digitel 0422 formatted' => ['0422-1234567', '04221234567'];
        yield 'movistar 0414 spaces' => ['0414 555 1234', '04145551234'];
        yield 'movistar 0424 +58' => ['+58 424-9876543', '04249876543'];
        yield 'movilnet 0416 58 prefix' => ['584161112233', '04161112233'];
        yield 'movilnet 0426 parens' => ['(0426) 765-4321', '04267654321'];
    }

    public function testEmptyAndNullReturnNull(): void
    {
        self::assertNull(PhoneVe::normalizeOptional(null));
        self::assertNull(PhoneVe::normalizeOptional(''));
        self::assertNull(PhoneVe::normalizeOptional('   '));
    }

    #[DataProvider('invalidPhonesProvider')]
    public function testInvalidNumbersThrowException(string $input): void
    {
        $this->expectException(InvalidArgumentException::class);
        PhoneVe::normalizeOptional($input);
    }

    /**
     * @return iterable<string, array{0: string}>
     */
    public static function invalidPhonesProvider(): iterable
    {
        yield 'landline prefix' => ['02515551234'];
        yield 'unknown mobile prefix' => ['04189298008'];
        yield 'too short' => ['0412929800'];
        yield 'too long' => ['041292980089'];
        yield 'letters' => ['0412abc8008'];
        yield 'garbage' => ['a'];
    }

    public function testFormatDisplayAddsDash(): void
    {
        self::assertSame('0412-9298008', PhoneVe::formatDisplay('04129298008'));
        self::assertNull(PhoneVe::formatDisplay(null));
    }
}
