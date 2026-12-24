<?php

declare(strict_types=1);

namespace PosCore\Modules\Reports;

use PosCore\Core\Http\Middlewares\AuthMiddleware;
use PosCore\Core\Http\Middlewares\PermissionMiddleware;
use PosCore\Core\Http\Router;

require_once __DIR__ . '/Controller.php';

function registerReportsRoutes(Router $router): void
{
    $auth = new AuthMiddleware();
    $adminOnly = PermissionMiddleware::requireRole('admin');
    $canFlow = PermissionMiddleware::require('reportes.flujo_detallado');
    $canProfit = PermissionMiddleware::require('reportes.ganancias');

    $router->get('/api/reportes/flujo-detallado', 'PosCore\\Modules\\Reports\\detailedFlowReportController', [$auth, $adminOnly, $canFlow]);
    $router->get('/api/reportes/flujo-detallado/exportar-csv', 'PosCore\\Modules\\Reports\\exportDetailedFlowCsvController', [$auth, $adminOnly, $canFlow]);
    $router->get('/api/reportes/ganancias', 'PosCore\\Modules\\Reports\\profitReportController', [$auth, $adminOnly, $canProfit]);
    $router->get('/api/reportes/ganancias/exportar-csv', 'PosCore\\Modules\\Reports\\exportProfitCsvController', [$auth, $adminOnly, $canProfit]);
}
