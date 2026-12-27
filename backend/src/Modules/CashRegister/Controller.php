<?php

declare(strict_types=1);

namespace PosCore\Modules\CashRegister;

use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Database\Connection;
use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;
use PosCore\Modules\ExchangeRates\ExchangeRateRepository;
use PosCore\Modules\Settings\SettingsRepository;

function makeCashRegisterService(): CashRegisterService
{
    $pdo = Connection::get();

    return new CashRegisterService(
        pdo: $pdo,
        cashRepo: new CashRegisterRepository($pdo),
        rateRepo: new ExchangeRateRepository($pdo),
        auditLogger: new AuditLogger($pdo),
        settingsRepo: new SettingsRepository($pdo),
    );
}

function getActiveCashSessionController(Request $request): void
{
    $terminalIdRaw = $request->query('terminal_id');
    $terminalId = $terminalIdRaw !== null && $terminalIdRaw !== '' ? (int) $terminalIdRaw : null;
    $terminalCode = $request->query('terminal_codigo');

    $session = makeCashRegisterService()->getActiveSession(
        $terminalId,
        is_string($terminalCode) ? $terminalCode : null,
    );

    Response::json($session);
}

function listCashSessionsController(Request $request): void
{
    $terminalIdRaw = $request->query('terminal_id');
    $terminalId = $terminalIdRaw !== null && $terminalIdRaw !== '' ? (int) $terminalIdRaw : null;
    $terminalCode = $request->query('terminal_codigo');
    $limit = (int) ($request->query('limite') ?? 30);

    Response::json(makeCashRegisterService()->listSessions(
        $terminalId,
        $limit,
        is_string($terminalCode) ? $terminalCode : null,
    ));
}

function openCashSessionController(Request $request): void
{
    $user = $request->user() ?? [];
    $result = makeCashRegisterService()->openSession($request->json(), $user, $request->ip());
    Response::json($result, 201);
}

function getCashSessionFlowController(Request $request): void
{
    $sessionId = (int) ($request->param('id') ?? 0);
    Response::json(makeCashRegisterService()->getSessionFlow($sessionId, $request->user()));
}

function createCashMovementController(Request $request): void
{
    $sessionId = (int) ($request->param('id') ?? 0);
    $user = $request->user() ?? [];
    $result = makeCashRegisterService()->addCashMovement($sessionId, $request->json(), $user, $request->ip());
    Response::json($result, 201);
}

function closeCashSessionController(Request $request): void
{
    $sessionId = (int) ($request->param('id') ?? 0);
    $user = $request->user() ?? [];
    $result = makeCashRegisterService()->closeSession($sessionId, $request->json(), $user, $request->ip());
    Response::json($result);
}
