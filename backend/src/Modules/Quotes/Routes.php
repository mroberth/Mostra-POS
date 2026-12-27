<?php

declare(strict_types=1);

namespace PosCore\Modules\Quotes;

use PosCore\Core\Http\Middlewares\AuthMiddleware;
use PosCore\Core\Http\Middlewares\PermissionMiddleware;
use PosCore\Core\Http\Router;

require_once __DIR__ . '/Controller.php';

function registerQuotesRoutes(Router $router): void
{
    $auth = new AuthMiddleware();
    $canSell = PermissionMiddleware::require('ventas.crear');

    $router->get('/api/presupuestos', 'PosCore\\Modules\\Quotes\\listQuotesController', [$auth, $canSell]);
    $router->post('/api/presupuestos', 'PosCore\\Modules\\Quotes\\createQuoteController', [$auth, $canSell]);
    $router->get('/api/presupuestos/{id}', 'PosCore\\Modules\\Quotes\\getQuoteController', [$auth, $canSell]);
    $router->post('/api/presupuestos/{id}/anular', 'PosCore\\Modules\\Quotes\\voidQuoteController', [$auth, $canSell]);
    $router->post('/api/presupuestos/{id}/preparar-venta', 'PosCore\\Modules\\Quotes\\prepareQuoteForCartController', [$auth, $canSell]);
}
