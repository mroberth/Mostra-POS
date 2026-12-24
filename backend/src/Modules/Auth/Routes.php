<?php

declare(strict_types=1);

namespace PosCore\Modules\Auth;

use PosCore\Core\Http\Middlewares\AuthMiddleware;
use PosCore\Core\Http\Middlewares\PermissionMiddleware;
use PosCore\Core\Http\Router;

require_once __DIR__ . '/Controller.php';

function registerAuthRoutes(Router $router): void
{
    $auth = new AuthMiddleware();
    $manageUsers = PermissionMiddleware::require('usuarios.gestionar');

    $router->post('/api/auth/login', 'PosCore\\Modules\\Auth\\loginController');
    $router->get('/api/auth/me', 'PosCore\\Modules\\Auth\\meController', [$auth]);

    $router->get('/api/usuarios', 'PosCore\\Modules\\Auth\\listUsersController', [$auth, $manageUsers]);
    $router->get('/api/roles', 'PosCore\\Modules\\Auth\\listRolesController', [$auth, $manageUsers]);
    $router->post('/api/usuarios', 'PosCore\\Modules\\Auth\\createUserController', [$auth, $manageUsers]);
    $router->put('/api/usuarios/{id}', 'PosCore\\Modules\\Auth\\updateUserController', [$auth, $manageUsers]);
}
