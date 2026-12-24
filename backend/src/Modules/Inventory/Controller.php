<?php

declare(strict_types=1);

namespace PosCore\Modules\Inventory;

use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Database\Connection;
use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;

function makeInventoryService(): InventoryService
{
    $pdo = Connection::get();
    return new InventoryService(
        pdo: $pdo,
        repo: new InventoryRepository($pdo),
        auditLogger: new AuditLogger($pdo),
    );
}

function listWarehousesController(Request $request): void
{
    $includeInactive = in_array(strtolower((string) ($request->query('incluir_inactivos') ?? '')), ['1', 'true'], true);
    Response::json(makeInventoryService()->listWarehouses($includeInactive));
}

function createWarehouseController(Request $request): void
{
    $result = makeInventoryService()->createWarehouse($request->json(), $request->user() ?? [], $request->ip());
    Response::json($result, 201);
}

function updateWarehouseController(Request $request): void
{
    $id = (int) ($request->param('id') ?? 0);
    $result = makeInventoryService()->updateWarehouse($id, $request->json(), $request->user() ?? [], $request->ip());
    Response::json($result);
}

function listStockLevelsController(Request $request): void
{
    Response::json(makeInventoryService()->listStockLevels($request->query(), $request->user() ?? []));
}

function listKardexController(Request $request): void
{
    Response::json(makeInventoryService()->listKardex($request->query(), $request->user() ?? []));
}

function registerInventoryMovementController(Request $request): void
{
    $result = makeInventoryService()->registerMovement($request->json(), $request->user() ?? [], $request->ip());
    Response::json($result, 201);
}

function transferInventoryController(Request $request): void
{
    $result = makeInventoryService()->transferStock($request->json(), $request->user() ?? [], $request->ip());
    Response::json($result, 201);
}
