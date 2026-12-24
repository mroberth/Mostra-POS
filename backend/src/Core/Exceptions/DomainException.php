<?php

declare(strict_types=1);

namespace PosCore\Core\Exceptions;

use Throwable;

final class DomainException extends AppException
{
    /**
     * @param array<string, mixed> $details
     */
    public function __construct(
        string $message,
        int $httpStatus = 422,
        string $errorCode = 'DOMAIN_ERROR',
        array $details = [],
        ?Throwable $previous = null,
    ) {
        parent::__construct($message, $httpStatus, $errorCode, $details, $previous);
    }
}
