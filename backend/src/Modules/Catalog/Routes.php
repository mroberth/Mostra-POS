<?php

declare(strict_types=1);

namespace PosCore\Modules\Catalog;

use PosCore\Core\Http\Middlewares\AuthMiddleware;
use PosCore\Core\Http\Middlewares\PermissionMiddleware;
use PosCore\Core\Http\Router;

require_once __DIR__ . '/Controller.php';

function registerCatalogRoutes(Router $router): void
{
    $auth = new AuthMiddleware();
    $canRead = PermissionMiddleware::require('catalogo.consultar');
    $canManage = PermissionMiddleware::require('catalogo.gestionar');

    $router->get('/api/categorias', 'PosCore\\Modules\\Catalog\\listCategoriesController', [$auth, $canRead]);
    $router->post('/api/categorias', 'PosCore\\Modules\\Catalog\\createCategoryController', [$auth, $canManage]);
    $router->put('/api/categorias/{id}', 'PosCore\\Modules\\Catalog\\updateCategoryController', [$auth, $canManage]);

    $router->get('/api/productos', 'PosCore\\Modules\\Catalog\\listProductsController', [$auth, $canRead]);
    $router->get('/api/productos/buscar-codigo/{codigo}', 'PosCore\\Modules\\Catalog\\lookupProductByCodeController', [$auth, $canRead]);
    $router->get('/api/productos/{id}', 'PosCore\\Modules\\Catalog\\getProductController', [$auth, $canRead]);
    $router->post('/api/productos', 'PosCore\\Modules\\Catalog\\createProductController', [$auth, $canManage]);
    $router->put('/api/productos/{id}', 'PosCore\\Modules\\Catalog\\updateProductController', [$auth, $canManage]);
    $router->post('/api/productos/{id}/imagen', 'PosCore\\Modules\\Catalog\\uploadProductImageController', [$auth, $canManage]);
}
