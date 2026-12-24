<?php

declare(strict_types=1);

namespace PosCore\Core\Http\Middlewares;

use PosCore\Core\Http\Request;

interface MiddlewareInterface
{
    /**
     * @param callable(Request): void $next
     */
    public function handle(Request $request, callable $next): void;
}
