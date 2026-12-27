<?php

declare(strict_types=1);

namespace PosCore\Modules\Receivables;

use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Database\Connection;
use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;
use PosCore\Modules\ExchangeRates\ExchangeRateRepository;

function buildReceivableService(): ReceivableService
{
    $pdo = Connection::get();
    return new ReceivableService(
        pdo: $pdo,
        repo: new ReceivableRepository($pdo),
        rateRepo: new ExchangeRateRepository($pdo),
        auditLogger: new AuditLogger($pdo),
    );
}

function listReceivablesController(Request $request): void
{
    Response::json(buildReceivableService()->list([
        'cliente_id' => $request->query('cliente_id'),
        'estado' => $request->query('estado'),
        'limite' => $request->query('limite'),
    ]), 200);
}

function createReceivableController(Request $request): void
{
    $actor = $request->user() ?? [];
    Response::json(buildReceivableService()->create($request->json(), $actor, $request->ip()), 201);
}

function registerReceivablePaymentController(Request $request): void
{
    $actor = $request->user() ?? [];
    $id = (int) ($request->param('id') ?? '0');
    Response::json(buildReceivableService()->registerPayment($id, $request->json(), $actor, $request->ip()), 201);
}

function customerStatementController(Request $request): void
{
    $customerId = (int) ($request->param('clienteId') ?? '0');
    Response::json(buildReceivableService()->getCustomerStatement($customerId), 200);
}

function listRetentionsController(Request $request): void
{
    $type = $request->query('tipo');
    Response::json(buildReceivableService()->listRetentions($type !== '' ? $type : null), 200);
}

function createRetentionController(Request $request): void
{
    $actor = $request->user() ?? [];
    Response::json(buildReceivableService()->createRetention($request->json(), $actor, $request->ip()), 201);
}
