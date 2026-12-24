<?php

declare(strict_types=1);

namespace PosCore\Core\Http;

use PosCore\Core\Exceptions\ValidationException;

final class Request
{
    /** @var array<string, mixed>|null */
    private ?array $parsedJson = null;

    /** @var array<string, mixed>|null */
    private ?array $authenticatedUser = null;

    /**
     * @param array<string, mixed> $query
     * @param array<string, string> $headers
     * @param array<string, string> $params
     * @param array<string, mixed> $server
     * @param array<string, mixed> $post
     * @param array<string, mixed> $files
     */
    public function __construct(
        private readonly string $method,
        private readonly string $path,
        private readonly array $query = [],
        private readonly array $headers = [],
        private readonly string $rawBody = '',
        private array $params = [],
        private readonly array $server = [],
        private readonly array $post = [],
        private readonly array $files = [],
    ) {}

    public static function fromGlobals(): self
    {
        $method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
        $requestUri = (string) ($_SERVER['REQUEST_URI'] ?? '/');
        $rawPath = (string) (parse_url($requestUri, PHP_URL_PATH) ?: '/');
        $normalizedPath = $rawPath !== '/' ? rtrim($rawPath, '/') : '/';

        $headers = [];
        foreach ($_SERVER as $key => $value) {
            if (!is_string($value)) {
                continue;
            }
            if (str_starts_with($key, 'HTTP_')) {
                $headerName = strtolower(str_replace('_', '-', substr($key, 5)));
                $headers[$headerName] = $value;
            } elseif (in_array($key, ['CONTENT_TYPE', 'CONTENT_LENGTH'], true)) {
                $headerName = strtolower(str_replace('_', '-', $key));
                $headers[$headerName] = $value;
            }
        }

        // Fallbacks para Apache / FastCGI cuando HTTP_AUTHORIZATION no se propaga directamente
        if (!isset($headers['authorization'])) {
            $redirectAuth = $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? null;
            if (is_string($redirectAuth) && $redirectAuth !== '') {
                $headers['authorization'] = $redirectAuth;
            } elseif (function_exists('apache_request_headers')) {
                $apacheHeaders = apache_request_headers();
                if (is_array($apacheHeaders)) {
                    foreach ($apacheHeaders as $k => $v) {
                        if (strtolower((string) $k) === 'authorization' && is_string($v) && $v !== '') {
                            $headers['authorization'] = $v;
                            break;
                        }
                    }
                }
            }
        }

        $rawBody = file_get_contents('php://input');

        return new self(
            method: $method,
            path: $normalizedPath === '' ? '/' : $normalizedPath,
            query: $_GET,
            headers: $headers,
            rawBody: $rawBody !== false ? $rawBody : '',
            params: [],
            server: $_SERVER,
            post: $_POST,
            files: $_FILES,
        );
    }

    public function method(): string
    {
        return $this->method;
    }

    public function path(): string
    {
        return $this->path;
    }

    public function query(?string $key = null, mixed $default = null): mixed
    {
        if ($key === null) {
            return $this->query;
        }

        return $this->query[$key] ?? $default;
    }

    public function post(?string $key = null, mixed $default = null): mixed
    {
        if ($key === null) {
            return $this->post;
        }

        return $this->post[$key] ?? $default;
    }

    /**
     * @return array<string, mixed>
     */
    public function files(): array
    {
        return $this->files;
    }

    /**
     * @return array<string, mixed>|null
     */
    public function file(string $key): ?array
    {
        $item = $this->files[$key] ?? null;
        return is_array($item) ? $item : null;
    }

    public function header(string $name, ?string $default = null): ?string
    {
        $normalized = strtolower($name);
        return $this->headers[$normalized] ?? $default;
    }

    /**
     * @return array<string, string>
     */
    public function headers(): array
    {
        return $this->headers;
    }

    public function rawBody(): string
    {
        return $this->rawBody;
    }

    /**
     * @return array<string, mixed>
     */
    public function json(): array
    {
        if ($this->parsedJson !== null) {
            return $this->parsedJson;
        }

        $trimmed = trim($this->rawBody);
        if ($trimmed === '') {
            $this->parsedJson = [];
            return $this->parsedJson;
        }

        $decoded = json_decode($trimmed, true);
        if (json_last_error() !== JSON_ERROR_NONE || !is_array($decoded)) {
            throw new ValidationException(
                message: 'El cuerpo de la solicitud no contiene un objeto JSON valido.',
                details: ['json_error' => json_last_error_msg()],
                errorCode: 'INVALID_JSON',
            );
        }

        $this->parsedJson = $decoded;
        return $this->parsedJson;
    }

    public function param(string $name, ?string $default = null): ?string
    {
        return $this->params[$name] ?? $default;
    }

    /**
     * @param array<string, string> $params
     */
    public function setParams(array $params): void
    {
        $this->params = $params;
    }

    /**
     * @return array<string, mixed>|null
     */
    public function user(): ?array
    {
        return $this->authenticatedUser;
    }

    /**
     * @param array<string, mixed> $user
     */
    public function setUser(array $user): void
    {
        $this->authenticatedUser = $user;
    }

    public function ip(): string
    {
        $remoteAddr = $this->server['REMOTE_ADDR'] ?? null;
        return is_string($remoteAddr) && $remoteAddr !== '' ? $remoteAddr : '127.0.0.1';
    }
}
