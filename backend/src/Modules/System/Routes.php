<?php

declare(strict_types=1);

namespace PosCore\Modules\System;

use PosCore\Core\Http\Router;

require_once __DIR__ . '/Controller.php';

function registerSystemRoutes(Router $router): void
{
    $router->get('/api/sistema/pulso', 'PosCore\\Modules\\System\\getSystemPulseController');
}
