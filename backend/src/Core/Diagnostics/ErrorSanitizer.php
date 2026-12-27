<?php

declare(strict_types=1);

namespace PosCore\Core\Diagnostics;

/**
 * Sanitizador estricto para logs y reportes de diagnostico (DIA-02).
 * Oculta credenciales, tokens, llaves y cabeceras sensibles antes de persistir o exportar.
 */
final class ErrorSanitizer
{
    public const string REDACTED = '[OCULTO]';

    /** @var list<string> */
    private const array SENSITIVE_KEY_TOKENS = [
        'clave',
        'password',
        'passwd',
        'contrasena',
        'pin',
        'token',
        'authorization',
        'api_key',
        'apikey',
        'secret',
        'secreto',
        'cookie',
        'set-cookie',
        'credential',
        'credencial',
        'fiscal_archive_key',
        'app_secret',
        'db_password',
        'x-api-key',
    ];

    private const int MAX_STRING_LENGTH = 4000;
    private const int MAX_ARRAY_ITEMS = 40;
    private const int MAX_DEPTH = 5;

    private function __construct() {}

    public static function sanitizeKey(string $key): bool
    {
        $normalized = strtolower(trim($key));
        foreach (self::SENSITIVE_KEY_TOKENS as $token) {
            if ($normalized === $token || str_contains($normalized, $token)) {
                return true;
            }
        }
        return false;
    }

    public static function sanitizeString(string $value, int $maxLength = self::MAX_STRING_LENGTH): string
    {
        if ($value === '') {
            return '';
        }

        // Ocultar cabeceras Authorization: Bearer ...
        $sanitized = preg_replace(
            '/\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+\/=]{6,}/i',
            '$1 ' . self::REDACTED,
            $value,
        ) ?? $value;

        // Ocultar pares clave=valor o clave:valor en texto plano / JSON embebido / query strings
        $sanitized = preg_replace(
            '/(["\']?(?:clave|clave_hash|password|passwd|contrasena|pin|pin_hash|token|access_token|refresh_token|authorization|api[_-]?key|secret|secreto|app_secret|db_password|fiscal_archive_key|cookie)["\']?\s*[:=]\s*["\']?)([^"\'\s,&;}\]]+)/i',
            '$1' . self::REDACTED,
            $sanitized,
        ) ?? $sanitized;

        // Ocultar contraseñas en DSN tipo mysql://user:pass@host
        $sanitized = preg_replace(
            '/([a-z][a-z0-9+.\-]*:\/\/[^:\/\s]+:)([^@\s]+)(@)/i',
            '$1' . self::REDACTED . '$3',
            $sanitized,
        ) ?? $sanitized;

        // Ocultar tokens con formato JWT/HMAC (header.payload.signature largos)
        $sanitized = preg_replace(
            '/\b[A-Za-z0-9\-_]{16,}\.[A-Za-z0-9\-_]{16,}\.[A-Za-z0-9\-_]{16,}\b/',
            self::REDACTED,
            $sanitized,
        ) ?? $sanitized;

        $sanitized = trim($sanitized);
        if (mb_strlen($sanitized) > $maxLength) {
            return mb_substr($sanitized, 0, max(0, $maxLength - 3)) . '...';
        }

        return $sanitized;
    }

    /**
     * @param mixed $value
     */
    public static function sanitizeValue(mixed $value, int $depth = 0): mixed
    {
        if ($depth >= self::MAX_DEPTH) {
            return '[TRUNCADO]';
        }

        if ($value === null || is_bool($value) || is_int($value) || is_float($value)) {
            return $value;
        }

        if (is_string($value)) {
            return self::sanitizeString($value);
        }

        if (is_array($value)) {
            $out = [];
            $count = 0;
            foreach ($value as $k => $v) {
                if ($count >= self::MAX_ARRAY_ITEMS) {
                    $out['_truncado'] = true;
                    break;
                }
                if (is_string($k) && self::sanitizeKey($k)) {
                    $out[$k] = self::REDACTED;
                } else {
                    $out[$k] = self::sanitizeValue($v, $depth + 1);
                }
                $count++;
            }
            return $out;
        }

        return self::sanitizeString((string) json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    }

    /**
     * Sanitiza un arreglo de contexto para persistirlo en JSONL o JSON de MariaDB.
     *
     * @param array<string, mixed>|null $context
     * @return array<string, mixed>|null
     */
    public static function sanitizeContext(?array $context): ?array
    {
        if ($context === null || $context === []) {
            return null;
        }

        /** @var array<string, mixed> $clean */
        $clean = self::sanitizeValue($context, 0);
        return $clean;
    }

    /**
     * Elimina rutas absolutas extensas del servidor y deja la ruta relativa util.
     */
    public static function normalizeFilePath(?string $path): ?string
    {
        if ($path === null || trim($path) === '') {
            return null;
        }
        $clean = str_replace('\\', '/', trim($path));
        $clean = self::sanitizeString($clean, 255);
        foreach (['/backend/', '/frontend/', '/print-agent/'] as $marker) {
            $pos = strpos($clean, $marker);
            if ($pos !== false) {
                return substr($clean, $pos + 1);
            }
        }
        return mb_strlen($clean) > 255 ? mb_substr($clean, -255) : $clean;
    }

    /**
     * Calcula una huella SHA-256 estable para deduplicar errores equivalentes.
     */
    public static function computeFingerprint(
        string $origin,
        string $module,
        ?string $errorCode,
        ?string $file,
        ?int $line,
        string $message,
    ): string {
        $normalizedMessage = strtolower(trim($message));
        // Reemplazar IDs numericos y marcas de tiempo para agrupar ocurrencias iguales
        $normalizedMessage = preg_replace('/\b\d{4}-\d{2}-\d{2}[t\s]\d{2}:\d{2}:\d{2}(?:\.\d+)?z?\b/i', '<ts>', $normalizedMessage) ?? $normalizedMessage;
        $normalizedMessage = preg_replace('/\b\d+\b/', '<n>', $normalizedMessage) ?? $normalizedMessage;
        $normalizedMessage = preg_replace('/\s+/', ' ', $normalizedMessage) ?? $normalizedMessage;
        $normalizedMessage = mb_substr($normalizedMessage, 0, 240);

        $signature = implode('|', [
            strtolower(trim($origin)),
            strtolower(trim($module)),
            strtoupper(trim((string) $errorCode)),
            strtolower(trim((string) $file)),
            (string) ($line ?? 0),
            $normalizedMessage,
        ]);

        return hash('sha256', $signature);
    }
}
