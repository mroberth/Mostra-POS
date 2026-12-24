<?php

declare(strict_types=1);

namespace PosCore\Modules\Settings;

use PosCore\Core\Http\Middlewares\AuthMiddleware;
use PosCore\Core\Http\Middlewares\PermissionMiddleware;
use PosCore\Core\Http\Router;

require_once __DIR__ . '/Controller.php';

function registerSettingsRoutes(Router $router): void
{
    $auth = new AuthMiddleware();
    $manageSettings = PermissionMiddleware::require('configuraciones.gestionar');

    $router->get('/api/configuraciones/publica', 'PosCore\\Modules\\Settings\\publicSettingsController');

    $router->get('/api/configuraciones', 'PosCore\\Modules\\Settings\\getSettingsController', [$auth]);
    $router->put('/api/configuraciones', 'PosCore\\Modules\\Settings\\updateSettingsController', [$auth, $manageSettings]);
    $router->post('/api/configuraciones/logo', 'PosCore\\Modules\\Settings\\uploadLogoController', [$auth, $manageSettings]);

    $router->get('/api/impuestos', 'PosCore\\Modules\\Settings\\listTaxesController', [$auth]);
    $router->post('/api/impuestos', 'PosCore\\Modules\\Settings\\createTaxController', [$auth, $manageSettings]);
    $router->put('/api/impuestos/{id}', 'PosCore\\Modules\\Settings\\updateTaxController', [$auth, $manageSettings]);
}
