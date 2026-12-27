<?php

declare(strict_types=1);

namespace PosCore\Modules\CreditNotes;

use PosCore\Core\Http\Middlewares\AuthMiddleware;
use PosCore\Core\Http\Middlewares\PermissionMiddleware;
use PosCore\Core\Http\Router;

require_once __DIR__ . '/Controller.php';

function registerCreditNotesRoutes(Router $router): void
{
    $auth = new AuthMiddleware();
    $canAdjustSale = PermissionMiddleware::require('ventas.anular');

    $router->get('/api/ventas/{id}/notas', 'PosCore\\Modules\\CreditNotes\\getSaleAdjustmentsController', [$auth, $canAdjustSale]);
    $router->post('/api/ventas/{id}/notas-credito', 'PosCore\\Modules\\CreditNotes\\createCreditNoteController', [$auth, $canAdjustSale]);
    $router->post('/api/ventas/{id}/notas-debito', 'PosCore\\Modules\\CreditNotes\\createDebitNoteController', [$auth, $canAdjustSale]);
}
