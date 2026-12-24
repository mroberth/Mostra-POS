<?php

declare(strict_types=1);

namespace PosCore\Modules\Printing;

use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Database\Connection;
use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;
use PosCore\Modules\CashRegister\CashRegisterRepository;
use PosCore\Modules\Customers\CustomerRepository;
use PosCore\Modules\ExchangeRates\ExchangeRateRepository;
use PosCore\Modules\Sales\SaleRepository;
use PosCore\Modules\Sales\SaleService;
use PosCore\Modules\Settings\SettingsRepository;

function salePos80cPreviewController(Request $request): void
{
    $saleId = (int) ($request->param('id') ?? 0);
    $pdo = Connection::get();
    $service = new SaleService(
        pdo: $pdo,
        saleRepo: new SaleRepository($pdo),
        cashRepo: new CashRegisterRepository($pdo),
        customerRepo: new CustomerRepository($pdo),
        rateRepo: new ExchangeRateRepository($pdo),
        settingsRepo: new SettingsRepository($pdo),
        auditLogger: new AuditLogger($pdo),
    );

    $sale = $service->getSaleDetail($saleId, $request->user() ?? []);
    $receipt = $sale['comprobante'];
    $plainText = Pos80cReceiptBuilder::buildPlainText($receipt);
    $escPosBase64 = base64_encode(Pos80cReceiptBuilder::buildEscPosBinary($receipt));

    Response::json([
        'numero_venta' => $sale['numero_venta'],
        'columnas' => (int) ($receipt['columnas'] ?? Pos80cReceiptBuilder::DEFAULT_COLUMNS),
        'texto_42_cols' => $plainText,
        'escpos_base64' => $escPosBase64,
        'comprobante' => $receipt,
    ]);
}
