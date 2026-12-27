<?php

declare(strict_types=1);

namespace PosCore\Modules\ExchangeRates;

use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Database\Connection;
use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;
use PosCore\Modules\Settings\SettingsRepository;

function buildExchangeRateService(): ExchangeRateService
{
    $pdo = Connection::get();
    return new ExchangeRateService(
        pdo: $pdo,
        rateRepo: new ExchangeRateRepository($pdo),
        auditLogger: new AuditLogger($pdo),
        bcvFetcher: new BcvRateFetcher(),
        settingsRepo: new SettingsRepository($pdo),
    );
}

function getActiveRateController(Request $request): void
{
    $active = buildExchangeRateService()->getActive('USD');
    Response::json($active, 200);
}

function listRatesHistoryController(Request $request): void
{
    $limit = (int) ($request->query('limite', '30'));
    $offset = (int) ($request->query('desplazamiento', '0'));
    $paged = $request->query('paginado') === '1' || $request->query('paginado') === 'true';

    $service = buildExchangeRateService();
    if ($paged) {
        Response::json($service->getHistoryPaged($limit, $offset, 'USD'), 200);
        return;
    }

    $history = $service->getHistory($limit, 'USD', $offset);
    Response::json($history, 200);
}

function createManualRateController(Request $request): void
{
    $actor = $request->user() ?? [];
    $created = buildExchangeRateService()->registerManualRate($request->json(), $actor, $request->ip());
    Response::json($created, 201);
}

function syncBcvRateController(Request $request): void
{
    $actor = $request->user() ?? [];
    $created = buildExchangeRateService()->syncFromBcv($actor, $request->ip());
    Response::json($created, 201);
}
