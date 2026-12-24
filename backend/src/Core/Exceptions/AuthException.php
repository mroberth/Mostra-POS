<?php

declare(strict_types=1);

namespace PosCore\Core\Exceptions;

use Throwable;

final class AuthException extends AppException
{
    /**
     * @param array<string, mixed> $details
     */
    public function __construct(
        string $message = 'No autenticado.',
        int $httpStatus = 401,
        string $errorCode = 'UNAUTHORIZED',
        array $details = [],
        ?Throwable $previous = null,
    ) {
        parent::__construct($message, $httpStatus, $errorCode, $details, $previous);
    }

    public static function unauthorized(string $message = 'Credenciales invalidas o sesion expirada.'): self
    {
        return new self($message, 401, 'UNAUTHORIZED');
    }

    public static function forbidden(string $message = 'No tiene permisos suficientes para realizar esta accion.'): self
    {
        return new self($message, 403, 'FORBIDDEN');
    }
}
