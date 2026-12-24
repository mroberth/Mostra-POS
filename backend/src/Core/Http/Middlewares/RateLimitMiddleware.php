<?php

declare(strict_types=1);

namespace PosCore\Core\Http\Middlewares;

use PosCore\Core\Config\Env;
use PosCore\Core\Exceptions\AppException;
use PosCore\Core\Http\Request;

final class RateLimitMiddleware implements MiddlewareInterface
{
    private readonly int $capacity;
    private readonly float $refillPerSecond;
    private readonly string $storageDir;

    public function __construct(
        ?int $capacity = null,
        ?float $refillPerSecond = null,
        ?string $storageDir = null,
    ) {
        $this->capacity = max(1, $capacity ?? Env::int('RATE_LIMIT_CAPACITY', 120));
        $this->refillPerSecond = max(0.01, $refillPerSecond ?? Env::float('RATE_LIMIT_REFILL_PER_SEC', 2.0));
        $this->storageDir = $storageDir ?? (sys_get_temp_dir() . '/pos_core_ratelimit');
    }

    public function handle(Request $request, callable $next): void
    {
        if ($request->method() === 'OPTIONS') {
            $next($request);
            return;
        }

        if (!is_dir($this->storageDir)) {
            @mkdir($this->storageDir, 0775, true);
        }

        $bucketKey = hash('sha256', $request->ip());
        $bucketFile = $this->storageDir . '/' . $bucketKey . '.json';
        $now = microtime(true);

        $handle = @fopen($bucketFile, 'c+');
        if ($handle === false) {
            // En caso de no poder escribir en almacenamiento temporal, no bloquear la caja LAN
            $next($request);
            return;
        }

        $allowed = true;
        $remainingTokens = $this->capacity - 1;
        $retryAfterSeconds = 1;

        try {
            if (flock($handle, LOCK_EX)) {
                $contents = stream_get_contents($handle);
                $tokens = (float) $this->capacity;
                $lastRefill = $now;

                if (is_string($contents) && $contents !== '') {
                    $decoded = json_decode($contents, true);
                    if (is_array($decoded) && isset($decoded['tokens'], $decoded['last_refill'])) {
                        $tokens = (float) $decoded['tokens'];
                        $lastRefill = (float) $decoded['last_refill'];
                    }
                }

                $elapsed = max(0.0, $now - $lastRefill);
                $tokens = min((float) $this->capacity, $tokens + ($elapsed * $this->refillPerSecond));

                if ($tokens >= 1.0) {
                    $tokens -= 1.0;
                    $remainingTokens = (int) floor($tokens);
                } else {
                    $allowed = false;
                    $remainingTokens = 0;
                    $deficit = 1.0 - $tokens;
                    $retryAfterSeconds = max(1, (int) ceil($deficit / $this->refillPerSecond));
                }

                ftruncate($handle, 0);
                rewind($handle);
                fwrite($handle, json_encode([
                    'tokens' => $tokens,
                    'last_refill' => $now,
                ], JSON_THROW_ON_ERROR));
                fflush($handle);
                flock($handle, LOCK_UN);
            }
        } finally {
            fclose($handle);
        }

        if (!headers_sent()) {
            header('X-RateLimit-Limit: ' . $this->capacity);
            header('X-RateLimit-Remaining: ' . $remainingTokens);
        }

        if (!$allowed) {
            if (!headers_sent()) {
                header('Retry-After: ' . $retryAfterSeconds);
            }

            throw new AppException(
                message: 'Limite de solicitudes excedido. Intente nuevamente en unos segundos.',
                httpStatus: 429,
                errorCode: 'RATE_LIMIT_EXCEEDED',
                details: ['retry_after_seconds' => $retryAfterSeconds],
            );
        }

        $next($request);
    }
}
