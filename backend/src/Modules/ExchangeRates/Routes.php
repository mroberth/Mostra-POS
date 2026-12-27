<?php

declare(strict_types=1);

namespace PosCore\Modules\ExchangeRates;

use PosCore\Core\Http\Middlewares\AuthMiddleware;
use PosCore\Core\Http\Middlewares\PermissionMiddleware;
use PosCore\Core\Http\Middlewares\RateLimitMiddleware;
use PosCore\Core\Http\Router;

require_once __DIR__ . '/Controller.php';

function registerExchangeRateRoutes(Router $router): void
{
    $auth = new AuthMiddleware();
    $updateRate = PermissionMiddleware::require('tasas_cambio.actualizar');

    // Rate limit dedicado para proteger fuentes externas (DolarApi / BCV):
    // rafaga maxima de 3 solicitudes, recarga de 1 token cada ~30 segundos (HTTP 429).
    $syncRateLimit = new RateLimitMiddleware(
        capacity: 3,
        refillPerSecond: 0.033,
        storageDir: sys_get_temp_dir() . '/pos_core_ratesync_rl',
    );

    $router->get('/api/tasas-cambio/vigente', 'PosCore\\Modules\\ExchangeRates\\getActiveRateController', [$auth]);
    $router->get('/api/tasas-cambio', 'PosCore\\Modules\\ExchangeRates\\listRatesHistoryController', [$auth]);
    $router->post('/api/tasas-cambio', 'PosCore\\Modules\\ExchangeRates\\createManualRateController', [$auth, $updateRate]);
    $router->post(
        '/api/tasas-cambio/sincronizar-bcv',
        'PosCore\\Modules\\ExchangeRates\\syncBcvRateController',
        [$auth, $updateRate, $syncRateLimit],
    );
}
