<?php

declare(strict_types=1);

namespace PosCore\Modules\Purchases;

use PosCore\Core\Http\Middlewares\AuthMiddleware;
use PosCore\Core\Http\Middlewares\PermissionMiddleware;
use PosCore\Core\Http\Router;

require_once __DIR__ . '/Controller.php';

function registerPurchasesRoutes(Router $router): void
{
    $auth = new AuthMiddleware();
    $manageSuppliers = PermissionMiddleware::require('proveedores.gestionar');
    $managePurchases = PermissionMiddleware::require('compras.gestionar');

    $router->get('/api/proveedores', 'PosCore\\Modules\\Purchases\\listSuppliersController', [$auth, $manageSuppliers]);
    $router->post('/api/proveedores', 'PosCore\\Modules\\Purchases\\createSupplierController', [$auth, $manageSuppliers]);
    $router->put('/api/proveedores/{id}', 'PosCore\\Modules\\Purchases\\updateSupplierController', [$auth, $manageSuppliers]);

    $router->get('/api/compras', 'PosCore\\Modules\\Purchases\\listPurchasesController', [$auth, $managePurchases]);
    $router->get('/api/compras/{id}', 'PosCore\\Modules\\Purchases\\getPurchaseDetailController', [$auth, $managePurchases]);
    $router->post('/api/compras', 'PosCore\\Modules\\Purchases\\createPurchaseController', [$auth, $managePurchases]);
}
