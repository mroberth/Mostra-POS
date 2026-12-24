<?php

declare(strict_types=1);

namespace PosCore\Modules\Auth;

use PosCore\Core\Exceptions\AppException;

/**
 * Control de intentos fallidos de inicio de sesión por (IP + usuario).
 * Bloquea temporalmente tras 5 intentos fallidos en 10 minutos sin paralizar toda la tienda.
 */
final class LoginThrottle
{
    public const int MAX_ATTEMPTS = 5;
    public const int WINDOW_SECONDS = 600;
    public const int LOCK_SECONDS = 600;

    private readonly string $storageDir;

    public function __construct(?string $storageDir = null)
    {
        $this->storageDir = $storageDir ?? (sys_get_temp_dir() . '/pos_core_login_throttle');
    }

    public function assertNotLocked(string $ip, string $username): void
    {
        $state = $this->readState($ip, $username);
        $now = time();
        $lockedUntil = (int) ($state['locked_until'] ?? 0);

        if ($lockedUntil > $now) {
            $retryAfter = $lockedUntil - $now;
            $minutes = max(1, (int) ceil($retryAfter / 60));
            if (!headers_sent()) {
                header('Retry-After: ' . $retryAfter);
            }
            throw new AppException(
                message: sprintf(
                    'Demasiados intentos fallidos. Espera %d minuto(s) antes de volver a intentar.',
                    $minutes,
                ),
                httpStatus: 429,
                errorCode: 'LOGIN_LOCKED',
                details: ['retry_after_seconds' => $retryAfter],
            );
        }
    }

    /**
     * Registra un fallo y devuelve el número de intentos en la ventana actual.
     */
    public function recordFailure(string $ip, string $username): int
    {
        $this->ensureDir();
        $file = $this->filePath($ip, $username);
        $now = time();
        $count = 1;

        $handle = @fopen($file, 'c+');
        if ($handle === false) {
            return $count;
        }

        try {
            if (flock($handle, LOCK_EX)) {
                $raw = stream_get_contents($handle);
                $attempts = [];

                if (is_string($raw) && $raw !== '') {
                    $decoded = json_decode($raw, true);
                    if (is_array($decoded) && is_array($decoded['attempts'] ?? null)) {
                        $attempts = array_values(array_filter(
                            $decoded['attempts'],
                            static fn(mixed $ts): bool => is_int($ts) && ($now - $ts) < self::WINDOW_SECONDS,
                        ));
                    }
                }

                $attempts[] = $now;
                $count = count($attempts);
                $lockedUntil = $count >= self::MAX_ATTEMPTS ? $now + self::LOCK_SECONDS : 0;

                ftruncate($handle, 0);
                rewind($handle);
                fwrite($handle, json_encode([
                    'attempts' => $attempts,
                    'locked_until' => $lockedUntil,
                ], JSON_THROW_ON_ERROR));
                fflush($handle);
                flock($handle, LOCK_UN);
            }
        } finally {
            fclose($handle);
        }

        return $count;
    }

    public function clear(string $ip, string $username): void
    {
        $file = $this->filePath($ip, $username);
        if (is_file($file)) {
            @unlink($file);
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function readState(string $ip, string $username): array
    {
        $file = $this->filePath($ip, $username);
        if (!is_file($file)) {
            return [];
        }

        $raw = @file_get_contents($file);
        if (!is_string($raw) || $raw === '') {
            return [];
        }

        $decoded = json_decode($raw, true);
        return is_array($decoded) ? $decoded : [];
    }

    private function ensureDir(): void
    {
        if (!is_dir($this->storageDir)) {
            @mkdir($this->storageDir, 0775, true);
        }
    }

    private function filePath(string $ip, string $username): string
    {
        $key = hash('sha256', strtolower(trim($ip)) . '|' . strtolower(trim($username)));
        return $this->storageDir . '/' . $key . '.json';
    }
}
