<?php

declare(strict_types=1);

namespace PosCore\Core\Exceptions;

use Throwable;

final class NotFoundException extends AppException
{
    /**
     * @param array<string, mixed> $details
     */
    public function __construct(
        string $message = 'Recurso no encontrado.',
        string $errorCode = 'NOT_FOUND',
        array $details = [],
        ?Throwable $previous = null,
    ) {
        parent::__construct($message, 404, $errorCode, $details, $previous);
    }
}
