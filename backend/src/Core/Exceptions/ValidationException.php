<?php

declare(strict_types=1);

namespace PosCore\Core\Exceptions;

use Throwable;

final class ValidationException extends AppException
{
    /**
     * @param array<string, mixed> $details
     */
    public function __construct(
        string $message = 'Los datos enviados no son validos.',
        array $details = [],
        string $errorCode = 'VALIDATION_ERROR',
        int $httpStatus = 422,
        ?Throwable $previous = null,
    ) {
        parent::__construct($message, $httpStatus, $errorCode, $details, $previous);
    }
}
