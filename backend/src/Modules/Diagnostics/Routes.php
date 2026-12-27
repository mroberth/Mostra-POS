<?php

declare(strict_types=1);

namespace PosCore\Modules\Diagnostics;

use PosCore\Core\Http\Middlewares\AuthMiddleware;
use PosCore\Core\Http\Middlewares\PermissionMiddleware;
use PosCore\Core\Http\Middlewares\RateLimitMiddleware;
use PosCore\Core\Http\Router;

require_once __DIR__ . '/Controller.php';

function registerDiagnosticsRoutes(Router $router): void
{
    $auth = new AuthMiddleware();
    $supportOnly = PermissionMiddleware::requireRole('soporte');
    $canDiagnose = PermissionMiddleware::require('sistema.diagnosticar');

    // Ingesta silenciosa de errores cliente/periferico con rate limit dedicado mas estricto
    $ingestRateLimit = new RateLimitMiddleware(
        capacity: 25,
        refillPerSecond: 0.5,
        storageDir: sys_get_temp_dir() . '/pos_core_client_err_rl',
    );
    $router->post(
        '/api/sistema/errores-cliente',
        'PosCore\\Modules\\Diagnostics\\ingestClientErrorController',
        [$ingestRateLimit],
    );

    // Consola de diagnostico exclusiva del rol tecnico 'soporte'
    $guard = [$auth, $supportOnly, $canDiagnose];
    $router->get('/api/sistema/diagnostico/resumen', 'PosCore\\Modules\\Diagnostics\\diagnosticsOverviewController', $guard);
    $router->get('/api/sistema/diagnostico/errores', 'PosCore\\Modules\\Diagnostics\\listDiagnosticsErrorsController', $guard);
    $router->get('/api/sistema/diagnostico/errores/{id}', 'PosCore\\Modules\\Diagnostics\\getDiagnosticsErrorController', $guard);
    $router->patch('/api/sistema/diagnostico/errores/{id}/estado', 'PosCore\\Modules\\Diagnostics\\updateDiagnosticsErrorStatusController', $guard);
    $router->get('/api/sistema/diagnostico/logs-jsonl', 'PosCore\\Modules\\Diagnostics\\listDiagnosticsJsonlLogsController', $guard);
    $router->post('/api/sistema/diagnostico/self-test', 'PosCore\\Modules\\Diagnostics\\runDiagnosticsSelfTestController', $guard);
    $router->post('/api/sistema/diagnostico/reporte-ia', 'PosCore\\Modules\\Diagnostics\\buildDiagnosticsAiReportController', $guard);
}
