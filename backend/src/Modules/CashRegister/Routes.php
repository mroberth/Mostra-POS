<?php

declare(strict_types=1);

namespace PosCore\Modules\CashRegister;

use PosCore\Core\Http\Middlewares\AuthMiddleware;
use PosCore\Core\Http\Middlewares\PermissionMiddleware;
use PosCore\Core\Http\Router;

require_once __DIR__ . '/Controller.php';

function registerCashRegisterRoutes(Router $router): void
{
    $auth = new AuthMiddleware();
    $canOpenClose = PermissionMiddleware::require('caja.abrir_cerrar');
    $canViewFlow = PermissionMiddleware::require('caja.ver_flujo');
    $canMoveCash = PermissionMiddleware::require('caja.movimientos_efectivo');

    $router->get('/api/caja/sesiones/activa', 'PosCore\\Modules\\CashRegister\\getActiveCashSessionController', [$auth]);
    $router->get('/api/caja/sesiones', 'PosCore\\Modules\\CashRegister\\listCashSessionsController', [$auth, $canViewFlow]);
    $router->post('/api/caja/sesiones/abrir', 'PosCore\\Modules\\CashRegister\\openCashSessionController', [$auth, $canOpenClose]);
    $router->get('/api/caja/sesiones/{id}/flujo', 'PosCore\\Modules\\CashRegister\\getCashSessionFlowController', [$auth, $canViewFlow]);
    $router->post('/api/caja/sesiones/{id}/movimientos', 'PosCore\\Modules\\CashRegister\\createCashMovementController', [$auth, $canMoveCash]);
    $router->post('/api/caja/sesiones/{id}/cerrar', 'PosCore\\Modules\\CashRegister\\closeCashSessionController', [$auth, $canOpenClose]);
}
