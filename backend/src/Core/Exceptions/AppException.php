<?php

declare(strict_types=1);

namespace PosCore\Core\Exceptions;

use RuntimeException;
use Throwable;

class AppException extends RuntimeException
{
    /**
     * @param array<string, mixed> $details
     */
    public function __construct(
        string $message,
        private readonly int $httpStatus = 500,
        private readonly string $errorCode = 'APPLICATION_ERROR',
        private readonly array $details = [],
        ?Throwable $previous = null,
    ) {
        parent::__construct($message, $httpStatus, $previous);
    }

    public function httpStatus(): int
    {
        return $this->httpStatus;
    }

    public function errorCode(): string
    {
        return $this->errorCode;
    }

    /**
     * @return array<string, mixed>
     */
    public function details(): array
    {
        return $this->details;
    }
}
