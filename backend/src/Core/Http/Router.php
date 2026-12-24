<?php

declare(strict_types=1);

namespace PosCore\Core\Http;

use PosCore\Core\Exceptions\AppException;
use PosCore\Core\Exceptions\NotFoundException;
use PosCore\Core\Http\Middlewares\MiddlewareInterface;

final class Router
{
    /**
     * @var list<array{
     *   method: string,
     *   pattern: string,
     *   regex: string,
     *   handler: callable,
     *   middlewares: list<MiddlewareInterface|callable>
     * }>
     */
    private array $routes = [];

    /** @var list<MiddlewareInterface|callable> */
    private array $globalMiddlewares = [];

    public function addMiddleware(MiddlewareInterface|callable $middleware): self
    {
        $this->globalMiddlewares[] = $middleware;
        return $this;
    }

    /**
     * @param list<MiddlewareInterface|callable> $middlewares
     */
    public function get(string $path, callable $handler, array $middlewares = []): self
    {
        return $this->addRoute('GET', $path, $handler, $middlewares);
    }

    /**
     * @param list<MiddlewareInterface|callable> $middlewares
     */
    public function post(string $path, callable $handler, array $middlewares = []): self
    {
        return $this->addRoute('POST', $path, $handler, $middlewares);
    }

    /**
     * @param list<MiddlewareInterface|callable> $middlewares
     */
    public function put(string $path, callable $handler, array $middlewares = []): self
    {
        return $this->addRoute('PUT', $path, $handler, $middlewares);
    }

    /**
     * @param list<MiddlewareInterface|callable> $middlewares
     */
    public function patch(string $path, callable $handler, array $middlewares = []): self
    {
        return $this->addRoute('PATCH', $path, $handler, $middlewares);
    }

    /**
     * @param list<MiddlewareInterface|callable> $middlewares
     */
    public function delete(string $path, callable $handler, array $middlewares = []): self
    {
        return $this->addRoute('DELETE', $path, $handler, $middlewares);
    }

    /**
     * @param list<MiddlewareInterface|callable> $middlewares
     */
    public function addRoute(string $method, string $path, callable $handler, array $middlewares = []): self
    {
        $normalized = $path !== '/' ? rtrim($path, '/') : '/';
        $regexPattern = preg_replace_callback(
            '/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/',
            static fn(array $matches): string => '(?P<' . $matches[1] . '>[^/]+)',
            $normalized,
        );

        $this->routes[] = [
            'method' => strtoupper($method),
            'pattern' => $normalized,
            'regex' => '#^' . $regexPattern . '$#',
            'handler' => $handler,
            'middlewares' => $middlewares,
        ];

        return $this;
    }

    public function dispatch(Request $request): void
    {
        $coreDestination = function (Request $req): void {
            $allowedMethodsForPath = [];

            foreach ($this->routes as $route) {
                if (preg_match($route['regex'], $req->path(), $matches) === 1) {
                    if ($route['method'] === $req->method()) {
                        $params = [];
                        foreach ($matches as $key => $value) {
                            if (is_string($key)) {
                                $params[$key] = $value;
                            }
                        }
                        $req->setParams($params);

                        $routePipeline = $this->buildPipeline(
                            $route['middlewares'],
                            static function (Request $finalReq) use ($route): void {
                                ($route['handler'])($finalReq);
                            },
                        );

                        $routePipeline($req);
                        return;
                    }

                    $allowedMethodsForPath[] = $route['method'];
                }
            }

            if ($allowedMethodsForPath !== []) {
                $allowedList = array_values(array_unique($allowedMethodsForPath));
                if (!headers_sent()) {
                    header('Allow: ' . implode(', ', $allowedList));
                }

                throw new AppException(
                    message: sprintf('Metodo HTTP %s no permitido para %s.', $req->method(), $req->path()),
                    httpStatus: 405,
                    errorCode: 'METHOD_NOT_ALLOWED',
                    details: ['allowed_methods' => $allowedList],
                );
            }

            throw new NotFoundException(
                message: sprintf('Ruta no encontrada: %s %s', $req->method(), $req->path()),
                errorCode: 'ROUTE_NOT_FOUND',
            );
        };

        $globalPipeline = $this->buildPipeline($this->globalMiddlewares, $coreDestination);
        $globalPipeline($request);
    }

    /**
     * @param list<MiddlewareInterface|callable> $middlewares
     * @param callable(Request): void $destination
     * @return callable(Request): void
     */
    private function buildPipeline(array $middlewares, callable $destination): callable
    {
        return array_reduce(
            array_reverse($middlewares),
            static function (callable $next, MiddlewareInterface|callable $middleware): callable {
                return static function (Request $request) use ($middleware, $next): void {
                    if ($middleware instanceof MiddlewareInterface) {
                        $middleware->handle($request, $next);
                        return;
                    }

                    $middleware($request, $next);
                };
            },
            $destination,
        );
    }
}
