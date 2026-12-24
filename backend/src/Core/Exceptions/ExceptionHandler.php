<?php

declare(strict_types=1);

namespace PosCore\Core\Exceptions;

use ErrorException;
use PosCore\Core\Config\Env;
use PosCore\Core\Http\Response;
use Throwable;

final class ExceptionHandler
{
    public static function register(): void
    {
        set_error_handler(static function (int $severity, string $message, string $file, int $line): bool {
            if (!(error_reporting() & $severity)) {
                return false;
            }
            throw new ErrorException($message, 0, $severity, $file, $line);
        });

        set_exception_handler([self::class, 'handle']);
    }

    public static function handle(Throwable $exception): void
    {
        $isProduction = strtolower((string) Env::get('APP_ENV', 'production')) === 'production';
        $isDebug = !$isProduction && Env::bool('APP_DEBUG', false);

        if ($exception instanceof RepositoryException) {
            Response::error(
                code: $exception->errorCode(),
                message: $exception->getMessage(),
                status: $exception->httpStatus(),
                details: $isDebug ? $exception->details() : [],
            );
            return;
        }

        if ($exception instanceof AppException) {
            Response::error(
                code: $exception->errorCode(),
                message: $exception->getMessage(),
                status: $exception->httpStatus(),
                details: $exception->details(),
            );
            return;
        }

        $message = $isDebug
            ? $exception->getMessage()
            : 'Error interno del servidor.';

        Response::error(
            code: 'INTERNAL_SERVER_ERROR',
            message: $message,
            status: 500,
            details: [],
        );
    }
}
