<?php

declare(strict_types=1);

namespace PosCore\Modules\Fiscal;

use PosCore\Core\Http\Middlewares\AuthMiddleware;
use PosCore\Core\Http\Middlewares\PermissionMiddleware;
use PosCore\Core\Http\Router;

require_once __DIR__ . '/Controller.php';

function registerFiscalRoutes(Router $router): void
{
    $auth = new AuthMiddleware();
    $viewFiscal = PermissionMiddleware::require('fiscal.consultar');
    $emitFiscal = PermissionMiddleware::require('fiscal.emitir');
    $configFiscal = PermissionMiddleware::require('fiscal.configurar');

    $router->get('/api/fiscal/series', 'PosCore\\Modules\\Fiscal\\listFiscalSeriesController', [$auth, $viewFiscal]);
    $router->post('/api/fiscal/series', 'PosCore\\Modules\\Fiscal\\createFiscalSeriesController', [$auth, $configFiscal]);

    $router->get('/api/fiscal/documentos', 'PosCore\\Modules\\Fiscal\\listFiscalDocumentsController', [$auth, $viewFiscal]);
    $router->get('/api/fiscal/documentos/{id}', 'PosCore\\Modules\\Fiscal\\getFiscalDocumentDetailController', [$auth, $viewFiscal]);
    $router->post('/api/fiscal/documentos/{id}/reintentar', 'PosCore\\Modules\\Fiscal\\retryFiscalTransmissionController', [$auth, $emitFiscal]);

    $router->post('/api/fiscal/facturas', 'PosCore\\Modules\\Fiscal\\emitFiscalInvoiceController', [$auth, $emitFiscal]);
    $router->post('/api/fiscal/notas-credito', 'PosCore\\Modules\\Fiscal\\emitFiscalCreditNoteController', [$auth, $emitFiscal]);
    $router->post('/api/fiscal/notas-debito', 'PosCore\\Modules\\Fiscal\\emitFiscalDebitNoteController', [$auth, $emitFiscal]);
    $router->post('/api/fiscal/guias-despacho', 'PosCore\\Modules\\Fiscal\\emitDispatchGuideController', [$auth, $emitFiscal]);

    $router->post('/api/fiscal/contingencia', 'PosCore\\Modules\\Fiscal\\registerContingencyDocumentController', [$auth, $emitFiscal]);
    $router->post('/api/fiscal/contingencia/transmitir-cola', 'PosCore\\Modules\\Fiscal\\flushContingencyQueueController', [$auth, $emitFiscal]);

    $router->get('/api/fiscal/libros/ventas', 'PosCore\\Modules\\Fiscal\\getSalesBookController', [$auth, $viewFiscal]);
    $router->get('/api/fiscal/libros/ventas/exportar', 'PosCore\\Modules\\Fiscal\\exportSalesBookController', [$auth, $viewFiscal]);
    $router->get('/api/fiscal/libros/compras', 'PosCore\\Modules\\Fiscal\\getPurchasesBookController', [$auth, $viewFiscal]);
    $router->get('/api/fiscal/libros/compras/exportar', 'PosCore\\Modules\\Fiscal\\exportPurchasesBookController', [$auth, $viewFiscal]);

    $router->get('/api/fiscal/archivos-historicos', 'PosCore\\Modules\\Fiscal\\listHistoricalArchivesController', [$auth, $viewFiscal]);
    $router->post('/api/fiscal/archivos-historicos', 'PosCore\\Modules\\Fiscal\\createHistoricalArchiveController', [$auth, $configFiscal]);
    $router->post('/api/fiscal/archivos-historicos/{id}/verificar', 'PosCore\\Modules\\Fiscal\\verifyHistoricalArchiveController', [$auth, $viewFiscal]);
}
