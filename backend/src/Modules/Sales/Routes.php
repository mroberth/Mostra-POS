<?php

declare(strict_types=1);

namespace PosCore\Modules\Sales;

use PosCore\Core\Http\Middlewares\AuthMiddleware;
use PosCore\Core\Http\Middlewares\PermissionMiddleware;
use PosCore\Core\Http\Router;

require_once __DIR__ . '/Controller.php';

function registerSalesRoutes(Router $router): void
{
    $auth = new AuthMiddleware();
    $canSell = PermissionMiddleware::require('ventas.crear');
    $canVoid = PermissionMiddleware::require('ventas.anular');

    $router->post('/api/ventas', 'PosCore\\Modules\\Sales\\createSaleController', [$auth, $canSell]);
    $router->get('/api/ventas/verificar-referencia', 'PosCore\\Modules\\Sales\\checkPaymentReferenceController', [$auth, $canSell]);
    $router->get('/api/ventas', 'PosCore\\Modules\\Sales\\listSalesController', [$auth]);
    $router->get('/api/ventas/{id}', 'PosCore\\Modules\\Sales\\getSaleController', [$auth]);
    $router->post('/api/ventas/{id}/anular', 'PosCore\\Modules\\Sales\\voidSaleController', [$auth, $canVoid]);

    $router->get('/api/tickets-en-espera', 'PosCore\\Modules\\Sales\\listHeldTicketsController', [$auth, $canSell]);
    $router->post('/api/tickets-en-espera', 'PosCore\\Modules\\Sales\\createHeldTicketController', [$auth, $canSell]);
    $router->delete('/api/tickets-en-espera/{id}', 'PosCore\\Modules\\Sales\\deleteHeldTicketController', [$auth, $canSell]);
}
