<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Customers;

use PHPUnit\Framework\TestCase;
use PosCore\Modules\Customers\CustomerService;

final class CustomerDocumentTest extends TestCase
{
    public function testNormalizesDocumentNumberWithoutDashesOrSpaces(): void
    {
        self::assertSame('12345678', CustomerService::normalizeDocumentNumber(' 12.345.678 '));
        self::assertSame('401234560', CustomerService::normalizeDocumentNumber('40123456-0'));
        self::assertSame('AB12345', CustomerService::normalizeDocumentNumber('ab-123 45'));
    }
}
