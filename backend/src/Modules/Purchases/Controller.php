<?php

declare(strict_types=1);

namespace PosCore\Modules\Purchases;

use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Database\Connection;
use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;
use PosCore\Modules\ExchangeRates\ExchangeRateRepository;
use PosCore\Modules\Inventory\InventoryRepository;

function buildPurchaseService(): PurchaseService
{
    $pdo = Connection::get();
    return new PurchaseService(
        pdo: $pdo,
        purchaseRepo: new PurchaseRepository($pdo),
        inventoryRepo: new InventoryRepository($pdo),
        rateRepo: new ExchangeRateRepository($pdo),
        auditLogger: new AuditLogger($pdo),
    );
}

function listSuppliersController(Request $request): void
{
    $q = (string) ($request->query('q') ?? '');
    $onlyActive = $request->query('solo_activos') === '1';
    Response::json(buildPurchaseService()->listSuppliers($q, $onlyActive), 200);
}

function createSupplierController(Request $request): void
{
    $actor = $request->user() ?? [];
    Response::json(buildPurchaseService()->createSupplier($request->json(), $actor, $request->ip()), 201);
}

function updateSupplierController(Request $request): void
{
    $actor = $request->user() ?? [];
    $id = (int) ($request->param('id') ?? '0');
    Response::json(buildPurchaseService()->updateSupplier($id, $request->json(), $actor, $request->ip()), 200);
}

function listPurchasesController(Request $request): void
{
    Response::json(buildPurchaseService()->listPurchases(), 200);
}

function getPurchaseDetailController(Request $request): void
{
    $id = (int) ($request->param('id') ?? '0');
    Response::json(buildPurchaseService()->getPurchaseDetail($id), 200);
}

function createPurchaseController(Request $request): void
{
    $actor = $request->user() ?? [];
    Response::json(buildPurchaseService()->createPurchase($request->json(), $actor, $request->ip()), 201);
}
