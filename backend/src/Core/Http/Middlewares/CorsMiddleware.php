<?php

declare(strict_types=1);

namespace PosCore\Core\Http\Middlewares;

use PosCore\Core\Config\Env;
use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;

final class CorsMiddleware implements MiddlewareInterface
{
    /** @var list<string> */
    private readonly array $allowedOrigins;

    /**
     * @param list<string>|null $allowedOrigins
     */
    public function __construct(?array $allowedOrigins = null)
    {
        if ($allowedOrigins !== null) {
            $this->allowedOrigins = $allowedOrigins;
            return;
        }

        $raw = Env::get('CORS_ALLOWED_ORIGINS', '*') ?? '*';
        $parsed = array_values(array_filter(array_map('trim', explode(',', $raw)), static fn(string $v): bool => $v !== ''));
        $this->allowedOrigins = $parsed !== [] ? $parsed : ['*'];
    }

    public function handle(Request $request, callable $next): void
    {
        $origin = $request->header('origin');
        $allowOriginHeader = $this->resolveAllowedOrigin($origin);

        if (!headers_sent()) {
            if ($allowOriginHeader !== null) {
                header("Access-Control-Allow-Origin: {$allowOriginHeader}");
                if ($allowOriginHeader !== '*') {
                    header('Vary: Origin');
                }
            }

            header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
            header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Terminal-Code, X-Requested-With');
            header('Access-Control-Expose-Headers: Content-Disposition');
            header('Access-Control-Max-Age: 86400');
        }

        if ($request->method() === 'OPTIONS') {
            Response::noContent();
            return;
        }

        $next($request);
    }

    private function resolveAllowedOrigin(?string $requestOrigin): ?string
    {
        if (in_array('*', $this->allowedOrigins, true)) {
            return '*';
        }

        if ($requestOrigin !== null && in_array($requestOrigin, $this->allowedOrigins, true)) {
            return $requestOrigin;
        }

        return null;
    }
}
