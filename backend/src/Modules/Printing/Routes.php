<?php

declare(strict_types=1);

namespace PosCore\Modules\Printing;

use PosCore\Core\Http\Middlewares\AuthMiddleware;
use PosCore\Core\Http\Router;

require_once __DIR__ . '/Controller.php';

function registerPrintingRoutes(Router $router): void
{
    $auth = new AuthMiddleware();
    $router->get('/api/ventas/{id}/ticket-pos80c', 'PosCore\\Modules\\Printing\\salePos80cPreviewController', [$auth]);
}
