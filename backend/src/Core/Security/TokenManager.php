<?php

declare(strict_types=1);

namespace PosCore\Core\Security;

use PosCore\Core\Config\Env;
use PosCore\Core\Exceptions\AuthException;
use RuntimeException;

/**
 * Emisor y verificador de tokens Bearer firmados con HMAC-SHA256 (formato JWT HS256).
 * Sin dependencias externas, 100% operativo en LAN sin Internet.
 */
final class TokenManager
{
    public const string DEFAULT_DEV_SECRET = 'pos-core-local-dev-secret-change-in-production-32b';
    private const int MIN_SECRET_LENGTH = 32;
    private const int MIN_TTL_SECONDS = 300;
    private const int MAX_TTL_SECONDS = 86400;

    private readonly string $secret;
    private readonly int $ttlSeconds;

    public function __construct(?string $secret = null, ?int $ttlSeconds = null, ?string $env = null)
    {
        $appEnv = strtolower(trim($env ?? (Env::get('APP_ENV', 'local') ?? 'local')));
        $isLocal = in_array($appEnv, ['local', 'development', 'dev', 'testing'], true);

        $rawSecret = $secret ?? (Env::get('APP_SECRET', '') ?? '');
        $trimmedSecret = trim($rawSecret);

        if (!$isLocal) {
            if ($trimmedSecret === '' || $trimmedSecret === self::DEFAULT_DEV_SECRET) {
                throw new RuntimeException('Falta configurar APP_SECRET seguro en el archivo .env para producción.');
            }
            if (strlen($trimmedSecret) < self::MIN_SECRET_LENGTH) {
                throw new RuntimeException('APP_SECRET debe tener al menos 32 caracteres en producción.');
            }
            $this->secret = $trimmedSecret;
        } else {
            if ($trimmedSecret !== '' && strlen($trimmedSecret) < self::MIN_SECRET_LENGTH) {
                throw new RuntimeException('APP_SECRET debe tener al menos 32 caracteres.');
            }
            $this->secret = $trimmedSecret !== '' ? $trimmedSecret : self::DEFAULT_DEV_SECRET;
        }

        $resolvedTtl = $ttlSeconds ?? Env::int('AUTH_TOKEN_TTL_SECONDS', 43200);
        $this->ttlSeconds = max(self::MIN_TTL_SECONDS, min(self::MAX_TTL_SECONDS, $resolvedTtl));
    }

    /**
     * @param array<string, mixed> $claims
     */
    public function issue(int $userId, string $roleCode, array $claims = []): string
    {
        $now = time();
        $header = ['alg' => 'HS256', 'typ' => 'JWT'];
        $payload = array_merge($claims, [
            'sub' => $userId,
            'rol' => $roleCode,
            'iat' => $now,
            'exp' => $now + $this->ttlSeconds,
        ]);

        $encodedHeader = self::base64UrlEncode(json_encode($header, JSON_THROW_ON_ERROR));
        $encodedPayload = self::base64UrlEncode(json_encode($payload, JSON_THROW_ON_ERROR));
        $signature = hash_hmac('sha256', "{$encodedHeader}.{$encodedPayload}", $this->secret, true);
        $encodedSignature = self::base64UrlEncode($signature);

        return "{$encodedHeader}.{$encodedPayload}.{$encodedSignature}";
    }

    /**
     * @return array<string, mixed>
     */
    public function verify(string $token): array
    {
        $parts = explode('.', trim($token));
        if (count($parts) !== 3) {
            throw AuthException::unauthorized('Token de sesión malformado.');
        }

        [$encodedHeader, $encodedPayload, $encodedSignature] = $parts;

        $expectedSignature = self::base64UrlEncode(
            hash_hmac('sha256', "{$encodedHeader}.{$encodedPayload}", $this->secret, true),
        );

        if (!hash_equals($expectedSignature, $encodedSignature)) {
            throw AuthException::unauthorized('Firma del token de sesión inválida.');
        }

        $headerJson = self::base64UrlDecode($encodedHeader);
        $payloadJson = self::base64UrlDecode($encodedPayload);

        if ($headerJson === null || $payloadJson === null) {
            throw AuthException::unauthorized('Contenido del token de sesión inválido.');
        }

        $header = json_decode($headerJson, true);
        $payload = json_decode($payloadJson, true);

        if (
            !is_array($header)
            || ($header['alg'] ?? null) !== 'HS256'
            || ($header['typ'] ?? null) !== 'JWT'
            || !is_array($payload)
        ) {
            throw AuthException::unauthorized('Estructura del token de sesión no compatible.');
        }

        $now = time();
        $exp = $payload['exp'] ?? null;
        if (!is_int($exp) || $exp <= $now) {
            throw AuthException::unauthorized('La sesión ha expirado. Inicia turno nuevamente.');
        }

        if (isset($payload['iat']) && (!is_int($payload['iat']) || $payload['iat'] > $now + 60)) {
            throw AuthException::unauthorized('Fecha de emisión del token inválida.');
        }

        if (!isset($payload['sub']) || !is_int($payload['sub']) || $payload['sub'] <= 0) {
            throw AuthException::unauthorized('Identificador de usuario inválido en el token.');
        }

        return $payload;
    }

    public function ttlSeconds(): int
    {
        return $this->ttlSeconds;
    }

    private static function base64UrlEncode(string $data): string
    {
        return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
    }

    private static function base64UrlDecode(string $data): ?string
    {
        $remainder = strlen($data) % 4;
        if ($remainder !== 0) {
            $data .= str_repeat('=', 4 - $remainder);
        }

        $decoded = base64_decode(strtr($data, '-_', '+/'), true);
        return $decoded !== false ? $decoded : null;
    }
}
