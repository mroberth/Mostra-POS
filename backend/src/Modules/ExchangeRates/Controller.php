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
    $currency = (string) ($request->query('moneda', 'USD') ?? 'USD');
    $active = buildExchangeRateService()->getActive($currency);
    Response::json($active, 200);
}

function listRatesHistoryController(Request $request): void
{
    $currency = (string) ($request->query('moneda', 'USD') ?? 'USD');
    $limit = (int) ($request->query('limite', '30'));
    $offset = (int) ($request->query('desplazamiento', '0'));
    $paged = $request->query('paginado') === '1' || $request->query('paginado') === 'true';

    $service = buildExchangeRateService();
    if ($paged) {
        Response::json($service->getHistoryPaged($limit, $offset, $currency), 200);
        return;
    }

    $history = $service->getHistory($limit, $currency, $offset);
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
    $body = $request->json();
    $currency = (string) ($body['codigo_moneda'] ?? $request->query('moneda', 'USD') ?? 'USD');
    $created = buildExchangeRateService()->syncFromBcv($actor, $request->ip(), $currency);
    $status = !empty($created['sin_cambios']) ? 200 : 201;
    Response::json($created, $status);
}
