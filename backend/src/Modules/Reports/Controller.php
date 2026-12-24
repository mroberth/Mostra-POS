<?php

declare(strict_types=1);

namespace PosCore\Modules\Reports;

use PosCore\Core\Database\Connection;
use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;

function makeReportsService(): ReportsService
{
    return new ReportsService(new ReportsRepository(Connection::get()));
}

function sendCsvResponse(string $csv, string $filename): void
{
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="' . $filename . '"');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: no-store, private');
    echo $csv;
}

function detailedFlowReportController(Request $request): void
{
    Response::json(makeReportsService()->getDetailedFlow($request->query()));
}

function profitReportController(Request $request): void
{
    Response::json(makeReportsService()->getProfitReport($request->query()));
}

function exportDetailedFlowCsvController(Request $request): void
{
    $report = makeReportsService()->getDetailedFlow($request->query());
    $headers = [
        'Ticket', 'Fecha', 'Estado', 'Terminal', 'Cajero', 'Cliente Doc', 'Cliente',
        'Sin Stock', 'Tasa BCV', 'Subtotal USD', 'Descuento USD', 'IVA USD', 'IGTF USD', 'Total USD',
        'Costo USD', 'Utilidad USD', 'Total VES', 'Efec USD', 'Zelle USD',
        'Efec VES', 'Pago Movil VES', 'Debito VES', 'Credito VES', 'Biopago VES',
        'Vuelto Efec USD', 'Vuelto Zelle USD', 'Vuelto Efec VES', 'Vuelto Pago Movil VES',
    ];
    $rows = [];
    foreach ($report['items'] as $item) {
        $rows[] = [
            $item['numero_venta'],
            $item['creado_en'],
            $item['estado'],
            $item['terminal_codigo'],
            $item['cajero_nombre'],
            $item['cliente_documento'] ?? '',
            $item['cliente_nombre'],
            $item['tiene_sin_stock'] ? 'Si' : 'No',
            ReportsService::formatCsvDecimalVe($item['tasa_bcv']),
            ReportsService::formatCsvDecimalVe($item['subtotal_usd']),
            ReportsService::formatCsvDecimalVe($item['descuento_usd']),
            ReportsService::formatCsvDecimalVe($item['impuesto_iva_usd']),
            ReportsService::formatCsvDecimalVe($item['igtf_usd']),
            ReportsService::formatCsvDecimalVe($item['total_usd']),
            ReportsService::formatCsvDecimalVe($item['costo_total_usd']),
            ReportsService::formatCsvDecimalVe($item['utilidad_bruta_usd']),
            ReportsService::formatCsvDecimalVe($item['total_ves']),
            ReportsService::formatCsvDecimalVe($item['pago_efectivo_usd']),
            ReportsService::formatCsvDecimalVe($item['pago_zelle_usd']),
            ReportsService::formatCsvDecimalVe($item['pago_efectivo_ves']),
            ReportsService::formatCsvDecimalVe($item['pago_pago_movil_ves']),
            ReportsService::formatCsvDecimalVe($item['pago_debito_ves']),
            ReportsService::formatCsvDecimalVe($item['pago_credito_ves']),
            ReportsService::formatCsvDecimalVe($item['pago_biopago_ves']),
            ReportsService::formatCsvDecimalVe($item['vuelto_efectivo_usd']),
            ReportsService::formatCsvDecimalVe($item['vuelto_zelle_usd']),
            ReportsService::formatCsvDecimalVe($item['vuelto_efectivo_ves']),
            ReportsService::formatCsvDecimalVe($item['vuelto_pago_movil_ves']),
        ];
    }

    $csv = ReportsService::buildCsv($headers, $rows, ';');
    $filename = sprintf('flujo_detallado_%s_%s.csv', $report['periodo']['desde'], $report['periodo']['hasta']);
    sendCsvResponse($csv, $filename);
}

function exportProfitCsvController(Request $request): void
{
    $report = makeReportsService()->getProfitReport($request->query());
    $headers = [
        'SKU', 'Producto', 'Unidades', 'Ingreso Neto USD', 'IVA USD',
        'Total Facturado USD (sin IGTF)', 'Costo Total USD', 'Utilidad Bruta USD', 'Margen %', 'Sin Costo',
    ];
    $rows = [];
    foreach ($report['items'] as $item) {
        $rows[] = [
            $item['sku'],
            $item['nombre'],
            ReportsService::formatCsvDecimalVe($item['unidades_vendidas']),
            ReportsService::formatCsvDecimalVe($item['ingreso_neto_usd']),
            ReportsService::formatCsvDecimalVe($item['iva_usd']),
            ReportsService::formatCsvDecimalVe($item['total_facturado_usd']),
            ReportsService::formatCsvDecimalVe($item['costo_total_usd']),
            ReportsService::formatCsvDecimalVe($item['utilidad_bruta_usd']),
            ReportsService::formatCsvDecimalVe($item['margen_porcentaje']),
            $item['sin_costo'] ? 'Si' : 'No',
        ];
    }

    $csv = ReportsService::buildCsv($headers, $rows, ';');
    $filename = sprintf('ganancias_%s_%s.csv', $report['periodo']['desde'], $report['periodo']['hasta']);
    sendCsvResponse($csv, $filename);
}
