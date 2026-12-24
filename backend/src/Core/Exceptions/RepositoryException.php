<?php

declare(strict_types=1);

namespace PosCore\Core\Exceptions;

use Throwable;

final class RepositoryException extends AppException
{
    /**
     * @param array<string, mixed> $details
     */
    public function __construct(
        string $message = 'Error de persistencia en base de datos.',
        int $httpStatus = 500,
        string $errorCode = 'DATABASE_ERROR',
        array $details = [],
        ?Throwable $previous = null,
    ) {
        parent::__construct($message, $httpStatus, $errorCode, $details, $previous);
    }
}
