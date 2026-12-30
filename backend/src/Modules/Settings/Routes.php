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
    $router->get('/api/configuraciones/respaldos/estado', 'PosCore\\Modules\\Settings\\getBackupStatusController', [$auth, $manageSettings]);
    $router->post('/api/configuraciones/respaldos/ejecutar', 'PosCore\\Modules\\Settings\\runBackupController', [$auth, $manageSettings]);
    $router->get('/api/configuraciones/perfiles-rubro', 'PosCore\\Modules\\Settings\\listBusinessProfilesController', [$auth]);
    $router->post('/api/configuraciones/aplicar-perfil', 'PosCore\\Modules\\Settings\\applyBusinessProfileController', [$auth, $manageSettings]);

    $router->get('/api/preferencias', 'PosCore\\Modules\\Settings\\getUserPreferencesController', [$auth]);
    $router->put('/api/preferencias', 'PosCore\\Modules\\Settings\\updateUserPreferencesController', [$auth]);

    $router->get('/api/impuestos', 'PosCore\\Modules\\Settings\\listTaxesController', [$auth]);
    $router->post('/api/impuestos', 'PosCore\\Modules\\Settings\\createTaxController', [$auth, $manageSettings]);
    $router->put('/api/impuestos/{id}', 'PosCore\\Modules\\Settings\\updateTaxController', [$auth, $manageSettings]);

    $router->get('/api/terminales', 'PosCore\\Modules\\Settings\\listTerminalsController', [$auth]);
    $router->post('/api/terminales', 'PosCore\\Modules\\Settings\\createTerminalController', [$auth, $manageSettings]);
    $router->put('/api/terminales/{id}', 'PosCore\\Modules\\Settings\\updateTerminalController', [$auth, $manageSettings]);
}
