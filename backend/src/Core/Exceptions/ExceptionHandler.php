<?php

declare(strict_types=1);

namespace PosCore\Core\Exceptions;

use ErrorException;
use PosCore\Core\Config\Env;
use PosCore\Core\Diagnostics\ErrorLogWriter;
use PosCore\Core\Http\Response;
use Throwable;

final class ExceptionHandler
{
    private static bool $shutdownRegistered = false;
    private static bool $handledCurrentError = false;

    public static function register(): void
    {
        self::$handledCurrentError = false;

        set_error_handler(static function (int $severity, string $message, string $file, int $line): bool {
            if (!(error_reporting() & $severity)) {
                return false;
            }
            throw new ErrorException($message, 0, $severity, $file, $line);
        });

        set_exception_handler([self::class, 'handle']);

        if (!self::$shutdownRegistered) {
            self::$shutdownRegistered = true;
            register_shutdown_function([self::class, 'handleShutdown']);
        }
    }

    public static function handleShutdown(): void
    {
        if (self::$handledCurrentError) {
            return;
        }

        $lastError = error_get_last();
        if (!is_array($lastError)) {
            return;
        }

        $fatalTypes = [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR, E_USER_ERROR];
        if (!in_array((int) ($lastError['type'] ?? 0), $fatalTypes, true)) {
            return;
        }

        self::$handledCurrentError = true;
        $route = null;
        $method = null;
        if (PHP_SAPI !== 'cli') {
            $parsedPath = parse_url((string) ($_SERVER['REQUEST_URI'] ?? ''), PHP_URL_PATH);
            $route = is_string($parsedPath) && $parsedPath !== '' ? $parsedPath : null;
            $rawMethod = (string) ($_SERVER['REQUEST_METHOD'] ?? '');
            $method = $rawMethod !== '' ? $rawMethod : null;
        }

        ErrorLogWriter::record([
            'origen' => 'backend',
            'severidad' => 'critico',
            'modulo' => $route !== null ? ErrorLogWriter::inferModuleFromPath($route) : 'php',
            'codigo_error' => 'PHP_FATAL_ERROR',
            'mensaje' => (string) ($lastError['message'] ?? 'Error fatal de PHP.'),
            'metodo_http' => $method,
            'ruta' => $route,
            'estado_http' => 500,
            'archivo' => isset($lastError['file']) ? (string) $lastError['file'] : null,
            'linea' => isset($lastError['line']) ? (int) $lastError['line'] : null,
            'contexto' => ['tipo_php' => (int) ($lastError['type'] ?? 0)],
        ], skipDatabase: true);

        if (PHP_SAPI !== 'cli' && !headers_sent()) {
            Response::error(
                code: 'INTERNAL_SERVER_ERROR',
                message: 'Error interno del servidor.',
                status: 500,
                details: [],
            );
        }
    }

    public static function handle(Throwable $exception): void
    {
        self::$handledCurrentError = true;
        $isProduction = strtolower((string) Env::get('APP_ENV', 'production')) === 'production';
        $isDebug = !$isProduction && Env::bool('APP_DEBUG', false);

        if ($exception instanceof RepositoryException) {
            $status = $exception->httpStatus();
            ErrorLogWriter::recordThrowable(
                exception: $exception,
                origin: 'backend',
                severity: $status >= 503 ? 'critico' : 'error',
                module: 'base_datos',
                httpStatus: $status,
                errorCode: $exception->errorCode(),
                context: $exception->details(),
                skipDatabase: $status >= 503,
            );

            Response::error(
                code: $exception->errorCode(),
                message: $exception->getMessage(),
                status: $status,
                details: $isDebug ? $exception->details() : [],
            );
            return;
        }

        if ($exception instanceof AppException) {
            $status = $exception->httpStatus();
            if ($status >= 500) {
                ErrorLogWriter::recordThrowable(
                    exception: $exception,
                    origin: 'backend',
                    severity: 'error',
                    module: 'backend',
                    httpStatus: $status,
                    errorCode: $exception->errorCode(),
                    context: $exception->details(),
                );
            }

            Response::error(
                code: $exception->errorCode(),
                message: $exception->getMessage(),
                status: $status,
                details: $exception->details(),
            );
            return;
        }

        ErrorLogWriter::recordThrowable(
            exception: $exception,
            origin: 'backend',
            severity: 'critico',
            module: 'backend',
            httpStatus: 500,
            errorCode: 'INTERNAL_SERVER_ERROR',
        );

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
