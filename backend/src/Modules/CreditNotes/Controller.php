<?php

declare(strict_types=1);

namespace PosCore\Modules\CreditNotes;

use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Database\Connection;
use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;
use PosCore\Modules\CashRegister\CashRegisterRepository;
use PosCore\Modules\ExchangeRates\ExchangeRateRepository;
use PosCore\Modules\Sales\SaleRepository;

function makeCreditNoteService(): CreditNoteService
{
    $pdo = Connection::get();

    return new CreditNoteService(
        pdo: $pdo,
        noteRepo: new CreditNoteRepository($pdo),
        saleRepo: new SaleRepository($pdo),
        cashRepo: new CashRegisterRepository($pdo),
        rateRepo: new ExchangeRateRepository($pdo),
        auditLogger: new AuditLogger($pdo),
    );
}

function getSaleAdjustmentsController(Request $request): void
{
    $saleId = (int) ($request->param('id') ?? 0);
    Response::json(makeCreditNoteService()->getSaleAdjustments($saleId));
}

function createCreditNoteController(Request $request): void
{
    $saleId = (int) ($request->param('id') ?? 0);
    $user = $request->user() ?? [];
    Response::json(makeCreditNoteService()->createCreditNote($saleId, $request->json(), $user, $request->ip()), 201);
}

function createDebitNoteController(Request $request): void
{
    $saleId = (int) ($request->param('id') ?? 0);
    $user = $request->user() ?? [];
    Response::json(makeCreditNoteService()->createDebitNote($saleId, $request->json(), $user, $request->ip()), 201);
}
