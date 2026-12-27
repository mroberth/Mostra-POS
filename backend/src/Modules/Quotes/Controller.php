<?php

declare(strict_types=1);

namespace PosCore\Modules\Quotes;

use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Database\Connection;
use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;
use PosCore\Modules\Catalog\CatalogRepository;
use PosCore\Modules\Customers\CustomerRepository;
use PosCore\Modules\ExchangeRates\ExchangeRateRepository;
use PosCore\Modules\Sales\SaleRepository;
use PosCore\Modules\Settings\SettingsRepository;

function makeQuoteService(): QuoteService
{
    $pdo = Connection::get();

    return new QuoteService(
        pdo: $pdo,
        quoteRepo: new QuoteRepository($pdo),
        saleRepo: new SaleRepository($pdo),
        catalogRepo: new CatalogRepository($pdo),
        customerRepo: new CustomerRepository($pdo),
        rateRepo: new ExchangeRateRepository($pdo),
        settingsRepo: new SettingsRepository($pdo),
        auditLogger: new AuditLogger($pdo),
    );
}

function listQuotesController(Request $request): void
{
    $query = $request->query();
    Response::json(makeQuoteService()->listQuotes(is_array($query) ? $query : []));
}

function createQuoteController(Request $request): void
{
    $user = $request->user() ?? [];
    Response::json(makeQuoteService()->createQuote($request->json(), $user, $request->ip()), 201);
}

function getQuoteController(Request $request): void
{
    $id = (int) ($request->param('id') ?? 0);
    Response::json(makeQuoteService()->getQuoteDetail($id));
}

function voidQuoteController(Request $request): void
{
    $id = (int) ($request->param('id') ?? 0);
    $user = $request->user() ?? [];
    Response::json(makeQuoteService()->voidQuote($id, $user, $request->ip()));
}

function prepareQuoteForCartController(Request $request): void
{
    $id = (int) ($request->param('id') ?? 0);
    $user = $request->user() ?? [];
    Response::json(makeQuoteService()->prepareForCart($id, $user));
}
