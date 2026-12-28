<?php

declare(strict_types=1);

namespace PosCore\Modules\Sales;

use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Database\Connection;
use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;
use PosCore\Modules\CashRegister\CashRegisterRepository;
use PosCore\Modules\Customers\CustomerRepository;
use PosCore\Modules\ExchangeRates\ExchangeRateRepository;
use PosCore\Modules\Settings\SettingsRepository;

function makeSaleService(): SaleService
{
    $pdo = Connection::get();

    return new SaleService(
        pdo: $pdo,
        saleRepo: new SaleRepository($pdo),
        cashRepo: new CashRegisterRepository($pdo),
        customerRepo: new CustomerRepository($pdo),
        rateRepo: new ExchangeRateRepository($pdo),
        settingsRepo: new SettingsRepository($pdo),
        auditLogger: new AuditLogger($pdo),
    );
}

function createSaleController(Request $request): void
{
    $user = $request->user() ?? [];
    $result = makeSaleService()->createSale($request->json(), $user, $request->ip());
    Response::json($result, 201);
}

function listSalesController(Request $request): void
{
    Response::json(makeSaleService()->listSales($request->query()));
}

function getSaleController(Request $request): void
{
    $saleId = (int) ($request->param('id') ?? 0);
    $user = $request->user() ?? [];
    Response::json(makeSaleService()->getSaleDetail($saleId, $user));
}

function voidSaleController(Request $request): void
{
    $saleId = (int) ($request->param('id') ?? 0);
    $user = $request->user() ?? [];
    $result = makeSaleService()->voidSale($saleId, $request->json(), $user, $request->ip());
    Response::json($result);
}

function listHeldTicketsController(Request $request): void
{
    $terminalIdRaw = $request->query('terminal_id');
    $terminalId = $terminalIdRaw !== null && $terminalIdRaw !== '' ? (int) $terminalIdRaw : null;
    $terminalCode = $request->query('terminal_codigo');

    Response::json(
        makeSaleService()->listHeldTickets(
            $terminalId,
            is_string($terminalCode) ? $terminalCode : null,
        ),
    );
}

function createHeldTicketController(Request $request): void
{
    $user = $request->user() ?? [];
    $result = makeSaleService()->createHeldTicket($request->json(), $user);
    Response::json($result, 201);
}

function deleteHeldTicketController(Request $request): void
{
    $id = (int) ($request->param('id') ?? 0);
    makeSaleService()->deleteHeldTicket($id);
    Response::json(['deleted' => true, 'id' => $id]);
}

function checkPaymentReferenceController(Request $request): void
{
    $method = strtolower(trim((string) ($request->query('metodo_pago', '') ?? '')));
    $reference = trim((string) ($request->query('referencia', '') ?? ''));
    $amount = trim((string) ($request->query('monto', '') ?? ''));

    $checkedMethods = ['pago_movil', 'zelle', 'debito', 'credito', 'biopago'];
    if (
        $reference === ''
        || !in_array($method, $checkedMethods, true)
        || $amount === ''
        || preg_match('/^\d+(\.\d{1,2})?$/', $amount) !== 1
    ) {
        Response::json(['duplicada' => false]);
        return;
    }

    $normalizedAmount = \PosCore\Core\Money\Decimal::roundHalfUp($amount, 2);
    $todayStart = date('Y-m-d 00:00:00');
    $tomorrowStart = date('Y-m-d 00:00:00', strtotime('+1 day'));

    $repo = new SaleRepository(Connection::get());
    $duplicate = $repo->existsDuplicatePaymentReference(
        $method,
        $reference,
        $normalizedAmount,
        $todayStart,
        $tomorrowStart,
    );

    Response::json([
        'duplicada' => $duplicate,
        'metodo_pago' => $method,
        'referencia' => $reference,
        'monto' => $normalizedAmount,
    ]);
}
