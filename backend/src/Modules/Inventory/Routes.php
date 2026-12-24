<?php

declare(strict_types=1);

namespace PosCore\Modules\Inventory;

use PosCore\Core\Http\Middlewares\AuthMiddleware;
use PosCore\Core\Http\Middlewares\PermissionMiddleware;
use PosCore\Core\Http\Router;

require_once __DIR__ . '/Controller.php';

function registerInventoryRoutes(Router $router): void
{
    $auth = new AuthMiddleware();
    $canRead = PermissionMiddleware::require('inventario.consultar');
    $canAdjust = PermissionMiddleware::require('inventario.ajustar');
    $canManageWh = PermissionMiddleware::require('configuraciones.gestionar');

    $router->get('/api/inventario/almacenes', 'PosCore\\Modules\\Inventory\\listWarehousesController', [$auth, $canRead]);
    $router->post('/api/inventario/almacenes', 'PosCore\\Modules\\Inventory\\createWarehouseController', [$auth, $canManageWh]);
    $router->put('/api/inventario/almacenes/{id}', 'PosCore\\Modules\\Inventory\\updateWarehouseController', [$auth, $canManageWh]);

    $router->get('/api/inventario/existencias', 'PosCore\\Modules\\Inventory\\listStockLevelsController', [$auth, $canRead]);
    // Kardex restringido a roles con inventario.ajustar (no visible para cajero)
    $router->get('/api/inventario/kardex', 'PosCore\\Modules\\Inventory\\listKardexController', [$auth, $canAdjust]);
    $router->post('/api/inventario/movimientos', 'PosCore\\Modules\\Inventory\\registerInventoryMovementController', [$auth, $canAdjust]);
    $router->post('/api/inventario/traspasos', 'PosCore\\Modules\\Inventory\\transferInventoryController', [$auth, $canAdjust]);
}
