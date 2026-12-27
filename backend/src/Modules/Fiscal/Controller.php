<?php

declare(strict_types=1);

namespace PosCore\Modules\Fiscal;

use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Database\Connection;
use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;
use PosCore\Modules\ExchangeRates\ExchangeRateRepository;
use PosCore\Modules\Sales\SaleRepository;
use PosCore\Modules\Settings\SettingsRepository;

function buildFiscalService(): FiscalService
{
    $pdo = Connection::get();
    return new FiscalService(
        pdo: $pdo,
        fiscalRepo: new FiscalRepository($pdo),
        saleRepo: new SaleRepository($pdo),
        rateRepo: new ExchangeRateRepository($pdo),
        settingsRepo: new SettingsRepository($pdo),
        auditLogger: new AuditLogger($pdo),
    );
}

function listFiscalSeriesController(Request $request): void
{
    $onlyActive = $request->query('solo_activas') === '1';
    Response::json(buildFiscalService()->listSeries($onlyActive), 200);
}

function createFiscalSeriesController(Request $request): void
{
    $actor = $request->user() ?? [];
    Response::json(buildFiscalService()->createSeries($request->json(), $actor, $request->ip()), 201);
}

function listFiscalDocumentsController(Request $request): void
{
    Response::json(buildFiscalService()->listDocuments([
        'tipo_documento' => $request->query('tipo_documento'),
        'estado_transmision' => $request->query('estado_transmision'),
        'desde' => $request->query('desde'),
        'hasta' => $request->query('hasta'),
        'limite' => $request->query('limite'),
    ]), 200);
}

function getFiscalDocumentDetailController(Request $request): void
{
    $id = (int) ($request->param('id') ?? '0');
    Response::json(buildFiscalService()->getDocumentDetail($id), 200);
}

function emitFiscalInvoiceController(Request $request): void
{
    $actor = $request->user() ?? [];
    Response::json(buildFiscalService()->emitInvoiceFromSale($request->json(), $actor, $request->ip()), 201);
}

function emitFiscalCreditNoteController(Request $request): void
{
    $actor = $request->user() ?? [];
    Response::json(buildFiscalService()->emitFiscalAdjustmentNote('nota_credito', $request->json(), $actor, $request->ip()), 201);
}

function emitFiscalDebitNoteController(Request $request): void
{
    $actor = $request->user() ?? [];
    Response::json(buildFiscalService()->emitFiscalAdjustmentNote('nota_debito', $request->json(), $actor, $request->ip()), 201);
}

function emitDispatchGuideController(Request $request): void
{
    $actor = $request->user() ?? [];
    Response::json(buildFiscalService()->emitDispatchGuide($request->json(), $actor, $request->ip()), 201);
}

function registerContingencyDocumentController(Request $request): void
{
    $actor = $request->user() ?? [];
    Response::json(buildFiscalService()->registerContingencyDocument($request->json(), $actor, $request->ip()), 201);
}

function retryFiscalTransmissionController(Request $request): void
{
    $actor = $request->user() ?? [];
    $id = (int) ($request->param('id') ?? '0');
    Response::json(buildFiscalService()->retryTransmission($id, $actor, $request->ip()), 200);
}

function flushContingencyQueueController(Request $request): void
{
    $actor = $request->user() ?? [];
    Response::json(buildFiscalService()->flushContingencyQueue($actor, $request->ip()), 200);
}

function getSalesBookController(Request $request): void
{
    $from = (string) ($request->query('desde') ?? '');
    $to = (string) ($request->query('hasta') ?? '');
    $includeUsd = $request->query('incluir_ref_usd') !== '0';
    Response::json(buildFiscalService()->getSalesBook($from, $to, $includeUsd), 200);
}

function exportSalesBookController(Request $request): void
{
    $from = (string) ($request->query('desde') ?? '');
    $to = (string) ($request->query('hasta') ?? '');
    $format = (string) ($request->query('formato') ?? 'csv');
    $includeUsd = $request->query('incluir_ref_usd') !== '0';
    $exported = buildFiscalService()->exportSalesBook($from, $to, $format, $includeUsd);

    http_response_code(200);
    header('Content-Type: ' . $exported['content_type']);
    header('Content-Disposition: attachment; filename="' . $exported['filename'] . '"');
    echo $exported['body'];
}

function getPurchasesBookController(Request $request): void
{
    $from = (string) ($request->query('desde') ?? '');
    $to = (string) ($request->query('hasta') ?? '');
    $includeUsd = $request->query('incluir_ref_usd') !== '0';
    Response::json(buildFiscalService()->getPurchasesBook($from, $to, $includeUsd), 200);
}

function exportPurchasesBookController(Request $request): void
{
    $from = (string) ($request->query('desde') ?? '');
    $to = (string) ($request->query('hasta') ?? '');
    $format = (string) ($request->query('formato') ?? 'csv');
    $includeUsd = $request->query('incluir_ref_usd') !== '0';
    $exported = buildFiscalService()->exportPurchasesBook($from, $to, $format, $includeUsd);

    http_response_code(200);
    header('Content-Type: ' . $exported['content_type']);
    header('Content-Disposition: attachment; filename="' . $exported['filename'] . '"');
    echo $exported['body'];
}

function listHistoricalArchivesController(Request $request): void
{
    Response::json(buildFiscalService()->listHistoricalArchives(), 200);
}

function createHistoricalArchiveController(Request $request): void
{
    $actor = $request->user() ?? [];
    Response::json(buildFiscalService()->createHistoricalArchive($request->json(), $actor, $request->ip()), 201);
}

function verifyHistoricalArchiveController(Request $request): void
{
    $id = (int) ($request->param('id') ?? '0');
    Response::json(buildFiscalService()->verifyHistoricalArchive($id), 200);
}
