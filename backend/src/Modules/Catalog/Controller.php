<?php

declare(strict_types=1);

namespace PosCore\Modules\Catalog;

use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Database\Connection;
use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;
use PosCore\Core\Media\WebpImageProcessor;
use PosCore\Modules\ExchangeRates\ExchangeRateRepository;

function buildCatalogService(): CatalogService
{
    $pdo = Connection::get();
    return new CatalogService(
        pdo: $pdo,
        catalogRepo: new CatalogRepository($pdo),
        rateRepo: new ExchangeRateRepository($pdo),
        auditLogger: new AuditLogger($pdo),
        imageProcessor: new WebpImageProcessor(),
    );
}

function listCategoriesController(Request $request): void
{
    $includeInactive = $request->query('incluir_inactivas') === '1' || $request->query('incluir_inactivas') === 'true';
    Response::json(buildCatalogService()->listCategories($includeInactive), 200);
}

function createCategoryController(Request $request): void
{
    $actor = $request->user() ?? [];
    $result = buildCatalogService()->createCategory($request->json(), $actor, $request->ip());
    Response::json($result, 201);
}

function updateCategoryController(Request $request): void
{
    $actor = $request->user() ?? [];
    $id = (int) ($request->param('id') ?? '0');
    $result = buildCatalogService()->updateCategory($id, $request->json(), $actor, $request->ip());
    Response::json($result, 200);
}

function listProductsController(Request $request): void
{
    $actor = $request->user() ?? [];
    $query = is_array($request->query()) ? $request->query() : [];
    $result = buildCatalogService()->listProducts($query, $actor);
    Response::json($result, 200);
}

function getProductController(Request $request): void
{
    $actor = $request->user() ?? [];
    $id = (int) ($request->param('id') ?? '0');
    $result = buildCatalogService()->getProduct($id, $actor);
    Response::json($result, 200);
}

function lookupProductByCodeController(Request $request): void
{
    $actor = $request->user() ?? [];
    $code = (string) ($request->param('codigo') ?? '');
    $result = buildCatalogService()->findByCode($code, $actor);
    Response::json($result, 200);
}

function createProductController(Request $request): void
{
    $actor = $request->user() ?? [];
    $result = buildCatalogService()->createProduct($request->json(), $actor, $request->ip());
    Response::json($result, 201);
}

function updateProductController(Request $request): void
{
    $actor = $request->user() ?? [];
    $id = (int) ($request->param('id') ?? '0');
    $result = buildCatalogService()->updateProduct($id, $request->json(), $actor, $request->ip());
    Response::json($result, 200);
}

function uploadProductImageController(Request $request): void
{
    $actor = $request->user() ?? [];
    $id = (int) ($request->param('id') ?? '0');
    $result = buildCatalogService()->uploadProductImage($id, $request->files(), $actor, $request->ip());
    Response::json($result, 200);
}
