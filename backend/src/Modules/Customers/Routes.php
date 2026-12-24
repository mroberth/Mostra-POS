<?php

declare(strict_types=1);

namespace PosCore\Modules\Customers;

use PosCore\Core\Http\Middlewares\AuthMiddleware;
use PosCore\Core\Http\Middlewares\PermissionMiddleware;
use PosCore\Core\Http\Router;

require_once __DIR__ . '/Controller.php';

function registerCustomerRoutes(Router $router): void
{
    $auth = new AuthMiddleware();
    $canManage = PermissionMiddleware::require('clientes.gestionar');

    $router->get('/api/clientes', 'PosCore\\Modules\\Customers\\listCustomersController', [$auth]);
    $router->get('/api/clientes/buscar-documento', 'PosCore\\Modules\\Customers\\lookupCustomerByDocumentController', [$auth]);
    $router->get('/api/clientes/{id}', 'PosCore\\Modules\\Customers\\getCustomerController', [$auth]);
    $router->post('/api/clientes', 'PosCore\\Modules\\Customers\\createCustomerController', [$auth, $canManage]);
    $router->put('/api/clientes/{id}', 'PosCore\\Modules\\Customers\\updateCustomerController', [$auth, $canManage]);
}
