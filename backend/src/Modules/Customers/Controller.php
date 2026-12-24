<?php

declare(strict_types=1);

namespace PosCore\Modules\Customers;

use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Database\Connection;
use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;

function makeCustomerService(): CustomerService
{
    $pdo = Connection::get();

    return new CustomerService(
        pdo: $pdo,
        customerRepo: new CustomerRepository($pdo),
        auditLogger: new AuditLogger($pdo),
    );
}

function listCustomersController(Request $request): void
{
    $result = makeCustomerService()->list($request->query());
    Response::json($result);
}

function getCustomerController(Request $request): void
{
    $id = (int) ($request->param('id') ?? 0);
    Response::json(makeCustomerService()->getById($id));
}

function lookupCustomerByDocumentController(Request $request): void
{
    $docType = (string) ($request->query('tipo_documento') ?? 'V');
    $docNumber = (string) ($request->query('numero_documento') ?? '');
    Response::json(makeCustomerService()->findByDocument($docType, $docNumber));
}

function createCustomerController(Request $request): void
{
    $user = $request->user() ?? [];
    $result = makeCustomerService()->create($request->json(), $user, $request->ip());
    Response::json($result, 201);
}

function updateCustomerController(Request $request): void
{
    $id = (int) ($request->param('id') ?? 0);
    $user = $request->user() ?? [];
    $result = makeCustomerService()->update($id, $request->json(), $user, $request->ip());
    Response::json($result);
}
