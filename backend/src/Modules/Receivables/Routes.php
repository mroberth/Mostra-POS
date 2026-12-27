<?php

declare(strict_types=1);

namespace PosCore\Modules\Receivables;

use PosCore\Core\Http\Middlewares\AuthMiddleware;
use PosCore\Core\Http\Middlewares\PermissionMiddleware;
use PosCore\Core\Http\Router;

require_once __DIR__ . '/Controller.php';

function registerReceivablesRoutes(Router $router): void
{
    $auth = new AuthMiddleware();
    $manageCxc = PermissionMiddleware::require('cxc.gestionar');
    $manageRetentions = PermissionMiddleware::require('retenciones.gestionar');

    $router->get('/api/cuentas-por-cobrar', 'PosCore\\Modules\\Receivables\\listReceivablesController', [$auth, $manageCxc]);
    $router->post('/api/cuentas-por-cobrar', 'PosCore\\Modules\\Receivables\\createReceivableController', [$auth, $manageCxc]);
    $router->post('/api/cuentas-por-cobrar/{id}/abonos', 'PosCore\\Modules\\Receivables\\registerReceivablePaymentController', [$auth, $manageCxc]);
    $router->get('/api/cuentas-por-cobrar/cliente/{clienteId}/estado-cuenta', 'PosCore\\Modules\\Receivables\\customerStatementController', [$auth, $manageCxc]);

    $router->get('/api/retenciones', 'PosCore\\Modules\\Receivables\\listRetentionsController', [$auth, $manageRetentions]);
    $router->post('/api/retenciones', 'PosCore\\Modules\\Receivables\\createRetentionController', [$auth, $manageRetentions]);
}
