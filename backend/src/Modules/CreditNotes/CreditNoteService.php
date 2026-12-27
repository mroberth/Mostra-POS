<?php

declare(strict_types=1);

namespace PosCore\Modules\CreditNotes;

use InvalidArgumentException;
use PDO;
use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\NotFoundException;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Core\Money\Decimal;
use PosCore\Modules\CashRegister\CashRegisterRepository;
use PosCore\Modules\ExchangeRates\ExchangeRateRepository;
use PosCore\Modules\Sales\SaleCalculator;
use PosCore\Modules\Sales\SaleRepository;
use Throwable;

final class CreditNoteService
{
    public function __construct(
        private readonly PDO $pdo,
        private readonly CreditNoteRepository $noteRepo,
        private readonly SaleRepository $saleRepo,
        private readonly CashRegisterRepository $cashRepo,
        private readonly ExchangeRateRepository $rateRepo,
        private readonly AuditLogger $auditLogger,
    ) {}

    /**
     * Nucleo puro (testeable sin BD): calcula devolucion parcial/total por linea usando snapshot historico.
     *
     * @param list<array<string, mixed>> $saleLines
     * @param array<int, string> $alreadyReturnedByLineId
     * @param list<array<string, mixed>> $requestedItems
     * @return array{lineas: list<array<string, mixed>>, totales: array<string, string>, totalmente_devuelta: bool}
     */
    public static function calculateCreditNoteLines(
        array $saleLines,
        array $alreadyReturnedByLineId,
        array $requestedItems,
        string $saleBcvRate,
    ): array {
        if ($requestedItems === []) {
            throw new ValidationException('Selecciona al menos un producto para devolver.');
        }

        $saleLinesById = [];
        foreach ($saleLines as $sl) {
            $saleLinesById[(int) $sl['id']] = $sl;
        }

        $subtotalUsd = '0.00';
        $discountUsd = '0.00';
        $ivaUsd = '0.00';
        $totalUsd = '0.00';
        $subtotalVes = '0.00';
        $discountVes = '0.00';
        $ivaVes = '0.00';
        $totalVes = '0.00';

        $returnByLine = [];
        $outLines = [];

        foreach ($requestedItems as $idx => $item) {
            if (!is_array($item)) {
                throw new ValidationException('Item de devolucion invalido en posicion ' . ($idx + 1) . '.');
            }
            $detId = (int) ($item['detalle_venta_id'] ?? 0);
            if ($detId <= 0 || !isset($saleLinesById[$detId])) {
                throw new ValidationException('La linea de venta seleccionada no pertenece a esta factura.');
            }
            if (isset($returnByLine[$detId])) {
                throw new ValidationException('No repitas la misma linea de venta en la devolucion.');
            }

            $qtyRaw = str_replace(',', '.', trim((string) ($item['cantidad'] ?? '')));
            try {
                Decimal::validateDecimal($qtyRaw);
            } catch (InvalidArgumentException) {
                throw new ValidationException('Cantidad de devolucion invalida.');
            }
            $qty = Decimal::roundHalfUp($qtyRaw, Decimal::QTY_SCALE);
            if (!Decimal::isPositive($qty, Decimal::QTY_SCALE)) {
                throw new ValidationException('La cantidad a devolver debe ser mayor a cero.');
            }

            $sl = $saleLinesById[$detId];
            $soldQty = Decimal::roundHalfUp((string) $sl['cantidad'], Decimal::QTY_SCALE);
            $prevReturned = Decimal::roundHalfUp($alreadyReturnedByLineId[$detId] ?? '0.000', Decimal::QTY_SCALE);
            $available = Decimal::sub($soldQty, $prevReturned, Decimal::QTY_SCALE);

            if (Decimal::greaterThan($qty, $available, Decimal::QTY_SCALE)) {
                throw new DomainException(
                    sprintf(
                        'No puedes devolver %s de "%s" (disponible para devolver: %s).',
                        $qty,
                        (string) $sl['nombre_producto_historico'],
                        $available,
                    ),
                    422,
                    'RETURN_QTY_EXCEEDS_AVAILABLE',
                );
            }

            $returnByLine[$detId] = $qty;

            $ratio = Decimal::div($qty, $soldQty, 8);
            $unitUsd = Decimal::roundHalfUp((string) $sl['precio_unitario_usd'], Decimal::RATE_SCALE);
            $lineSubUsd = Decimal::mul($unitUsd, $qty, Decimal::MONEY_SCALE);
            $lineDiscUsd = Decimal::mul((string) $sl['descuento_usd'], $ratio, Decimal::MONEY_SCALE);
            $lineIvaUsd = Decimal::mul((string) $sl['impuesto_iva_usd'], $ratio, Decimal::MONEY_SCALE);
            $lineTotalUsd = Decimal::add(Decimal::sub($lineSubUsd, $lineDiscUsd, Decimal::MONEY_SCALE), $lineIvaUsd, Decimal::MONEY_SCALE);

            $lineSubVes = Decimal::toVes($lineSubUsd, $saleBcvRate, Decimal::MONEY_SCALE);
            $lineDiscVes = Decimal::toVes($lineDiscUsd, $saleBcvRate, Decimal::MONEY_SCALE);
            $lineIvaVes = Decimal::toVes($lineIvaUsd, $saleBcvRate, Decimal::MONEY_SCALE);
            $lineTotalVes = Decimal::add(Decimal::sub($lineSubVes, $lineDiscVes, Decimal::MONEY_SCALE), $lineIvaVes, Decimal::MONEY_SCALE);

            $subtotalUsd = Decimal::add($subtotalUsd, $lineSubUsd, Decimal::MONEY_SCALE);
            $discountUsd = Decimal::add($discountUsd, $lineDiscUsd, Decimal::MONEY_SCALE);
            $ivaUsd = Decimal::add($ivaUsd, $lineIvaUsd, Decimal::MONEY_SCALE);
            $totalUsd = Decimal::add($totalUsd, $lineTotalUsd, Decimal::MONEY_SCALE);

            $subtotalVes = Decimal::add($subtotalVes, $lineSubVes, Decimal::MONEY_SCALE);
            $discountVes = Decimal::add($discountVes, $lineDiscVes, Decimal::MONEY_SCALE);
            $ivaVes = Decimal::add($ivaVes, $lineIvaVes, Decimal::MONEY_SCALE);
            $totalVes = Decimal::add($totalVes, $lineTotalVes, Decimal::MONEY_SCALE);

            $outLines[] = [
                'detalle_venta_id' => $detId,
                'producto_id' => (int) $sl['producto_id'],
                'sku_producto_historico' => (string) $sl['sku_producto_historico'],
                'nombre_producto_historico' => (string) $sl['nombre_producto_historico'],
                'costo_usd_historico' => (string) $sl['costo_usd_historico'],
                'controla_inventario' => (bool) ($sl['controla_inventario'] ?? true),
                'cantidad' => $qty,
                'subtotal_usd' => $lineSubUsd,
                'descuento_usd' => $lineDiscUsd,
                'impuesto_iva_usd' => $lineIvaUsd,
                'total_linea_usd' => $lineTotalUsd,
                'subtotal_ves' => $lineSubVes,
                'descuento_ves' => $lineDiscVes,
                'impuesto_iva_ves' => $lineIvaVes,
                'total_linea_ves' => $lineTotalVes,
            ];
        }

        // Determinar si tras esta nota de credito toda la venta quedo devuelta al 100%
        $fullyReturned = true;
        foreach ($saleLines as $sl) {
            $detId = (int) $sl['id'];
            $soldQty = Decimal::roundHalfUp((string) $sl['cantidad'], Decimal::QTY_SCALE);
            $afterReturned = Decimal::add(
                Decimal::roundHalfUp($alreadyReturnedByLineId[$detId] ?? '0.000', Decimal::QTY_SCALE),
                $returnByLine[$detId] ?? '0.000',
                Decimal::QTY_SCALE,
            );
            if (Decimal::lessThan($afterReturned, $soldQty, Decimal::QTY_SCALE)) {
                $fullyReturned = false;
                break;
            }
        }

        return [
            'lineas' => $outLines,
            'totales' => [
                'subtotal_usd' => $subtotalUsd,
                'descuento_usd' => $discountUsd,
                'impuesto_iva_usd' => $ivaUsd,
                'total_usd' => $totalUsd,
                'subtotal_ves' => $subtotalVes,
                'descuento_ves' => $discountVes,
                'impuesto_iva_ves' => $ivaVes,
                'total_ves' => $totalVes,
            ],
            'totalmente_devuelta' => $fullyReturned,
        ];
    }

    /**
     * Nucleo puro (testeable sin BD): calcula lineas de una Nota de Debito interna.
     *
     * @param list<array<string, mixed>> $requestedItems
     * @return array{lineas: list<array<string, mixed>>, totales: array<string, string>}
     */
    public static function calculateDebitNoteLines(array $requestedItems, string $bcvRate): array
    {
        if ($requestedItems === []) {
            throw new ValidationException('Agrega al menos un concepto para la nota de debito.');
        }

        $rate = Decimal::roundHalfUp($bcvRate, Decimal::RATE_SCALE);
        $subtotalUsd = '0.00';
        $ivaUsd = '0.00';
        $totalUsd = '0.00';
        $subtotalVes = '0.00';
        $ivaVes = '0.00';
        $totalVes = '0.00';
        $outLines = [];

        foreach ($requestedItems as $idx => $item) {
            if (!is_array($item)) {
                throw new ValidationException('Concepto invalido en posicion ' . ($idx + 1) . '.');
            }
            $concept = trim((string) ($item['concepto'] ?? ''));
            if ($concept === '' || mb_strlen($concept) > 180) {
                throw new ValidationException('Describe el concepto del cargo (maximo 180 caracteres).');
            }
            $qtyRaw = str_replace(',', '.', trim((string) ($item['cantidad'] ?? '1')));
            $unitRaw = str_replace(',', '.', trim((string) ($item['monto_unitario_usd'] ?? '')));
            $taxRaw = str_replace(',', '.', trim((string) ($item['tasa_impuesto'] ?? '0')));

            try {
                Decimal::validateDecimal($qtyRaw);
                Decimal::validateDecimal($unitRaw);
                Decimal::validateDecimal($taxRaw);
            } catch (InvalidArgumentException) {
                throw new ValidationException('Cantidad, monto o impuesto invalido en la nota de debito.');
            }

            $qty = Decimal::roundHalfUp($qtyRaw, Decimal::QTY_SCALE);
            $unitUsd = Decimal::roundHalfUp($unitRaw, Decimal::RATE_SCALE);
            $taxRate = Decimal::roundHalfUp($taxRaw, Decimal::RATE_SCALE);

            if (!Decimal::isPositive($qty, Decimal::QTY_SCALE) || !Decimal::isPositive($unitUsd, Decimal::RATE_SCALE)) {
                throw new ValidationException('La cantidad y el monto unitario deben ser mayores a cero.');
            }
            if (Decimal::isNegative($taxRate, Decimal::RATE_SCALE) || Decimal::greaterThan($taxRate, '100.0000', Decimal::RATE_SCALE)) {
                throw new ValidationException('La tasa de impuesto debe estar entre 0 y 100.');
            }

            $lineSubUsd = Decimal::mul($unitUsd, $qty, Decimal::MONEY_SCALE);
            $lineIvaUsd = Decimal::isPositive($taxRate, Decimal::RATE_SCALE)
                ? Decimal::mul($lineSubUsd, Decimal::div($taxRate, '100', 6), Decimal::MONEY_SCALE)
                : '0.00';
            $lineTotalUsd = Decimal::add($lineSubUsd, $lineIvaUsd, Decimal::MONEY_SCALE);

            $lineSubVes = Decimal::toVes($lineSubUsd, $rate, Decimal::MONEY_SCALE);
            $lineIvaVes = Decimal::toVes($lineIvaUsd, $rate, Decimal::MONEY_SCALE);
            $lineTotalVes = Decimal::add($lineSubVes, $lineIvaVes, Decimal::MONEY_SCALE);

            $subtotalUsd = Decimal::add($subtotalUsd, $lineSubUsd, Decimal::MONEY_SCALE);
            $ivaUsd = Decimal::add($ivaUsd, $lineIvaUsd, Decimal::MONEY_SCALE);
            $totalUsd = Decimal::add($totalUsd, $lineTotalUsd, Decimal::MONEY_SCALE);
            $subtotalVes = Decimal::add($subtotalVes, $lineSubVes, Decimal::MONEY_SCALE);
            $ivaVes = Decimal::add($ivaVes, $lineIvaVes, Decimal::MONEY_SCALE);
            $totalVes = Decimal::add($totalVes, $lineTotalVes, Decimal::MONEY_SCALE);

            $outLines[] = [
                'concepto' => $concept,
                'cantidad' => $qty,
                'monto_unitario_usd' => $unitUsd,
                'tasa_impuesto' => $taxRate,
                'impuesto_iva_usd' => $lineIvaUsd,
                'total_linea_usd' => $lineTotalUsd,
                'impuesto_iva_ves' => $lineIvaVes,
                'total_linea_ves' => $lineTotalVes,
            ];
        }

        return [
            'lineas' => $outLines,
            'totales' => [
                'subtotal_usd' => $subtotalUsd,
                'impuesto_iva_usd' => $ivaUsd,
                'total_usd' => $totalUsd,
                'subtotal_ves' => $subtotalVes,
                'impuesto_iva_ves' => $ivaVes,
                'total_ves' => $totalVes,
            ],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function getSaleAdjustments(int $saleId): array
    {
        $sale = $this->saleRepo->findSaleHeaderById($saleId);
        if ($sale === null) {
            throw new NotFoundException('Venta no encontrada.');
        }

        $saleLines = $this->saleRepo->findSaleLines($saleId);
        $returnedMap = $this->noteRepo->getReturnedQuantitiesBySale($saleId);

        $availableLines = array_map(static function (array $line) use ($returnedMap): array {
            $detId = (int) $line['id'];
            $soldQty = Decimal::roundHalfUp((string) $line['cantidad'], Decimal::QTY_SCALE);
            $returned = Decimal::roundHalfUp($returnedMap[$detId] ?? '0.000', Decimal::QTY_SCALE);
            $remaining = Decimal::sub($soldQty, $returned, Decimal::QTY_SCALE);
            if (Decimal::isNegative($remaining, Decimal::QTY_SCALE)) {
                $remaining = '0.000';
            }
            return [
                'detalle_venta_id' => $detId,
                'producto_id' => (int) $line['producto_id'],
                'sku' => (string) $line['sku_producto_historico'],
                'nombre' => (string) $line['nombre_producto_historico'],
                'cantidad_vendida' => $soldQty,
                'cantidad_devuelta' => $returned,
                'cantidad_disponible' => $remaining,
                'precio_unitario_usd' => (string) $line['precio_unitario_usd'],
                'tasa_impuesto' => (string) $line['tasa_impuesto_historico'],
            ];
        }, $saleLines);

        return [
            'venta_id' => $saleId,
            'numero_venta' => (string) $sale['numero_venta'],
            'estado' => (string) $sale['estado'],
            'tasa_bcv' => (string) $sale['tasa_bcv'],
            'lineas_disponibles' => $availableLines,
            'notas_credito' => $this->noteRepo->listCreditNotesBySale($saleId),
            'notas_debito' => $this->noteRepo->listDebitNotesBySale($saleId),
        ];
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function createCreditNote(int $saleId, array $payload, array $actor, string $ip): array
    {
        $reason = trim((string) ($payload['motivo'] ?? ''));
        if ($reason === '' || mb_strlen($reason) > 255) {
            throw new ValidationException('Indica el motivo de la devolucion (maximo 255 caracteres).', [
                'motivo' => 'El motivo es obligatorio.',
            ]);
        }

        $refundMethod = trim((string) ($payload['metodo_reembolso'] ?? 'efectivo_ves'));
        if (!isset(SaleCalculator::PAYMENT_METHOD_CURRENCY[$refundMethod])) {
            throw new ValidationException('Metodo de reembolso invalido.');
        }
        $refundCurrency = SaleCalculator::PAYMENT_METHOD_CURRENCY[$refundMethod];
        $refundRef = trim((string) ($payload['referencia_reembolso'] ?? ''));
        $terminalCode = trim((string) ($payload['terminal_codigo'] ?? 'CAJA-01'));
        $rawItems = is_array($payload['items'] ?? null) ? $payload['items'] : [];

        $this->pdo->beginTransaction();
        try {
            $sale = $this->saleRepo->findSaleHeaderById($saleId, forUpdate: true);
            if ($sale === null) {
                throw new NotFoundException('Venta no encontrada.');
            }
            if ($sale['estado'] !== 'completada') {
                throw new DomainException('Solo puedes emitir notas de credito sobre ventas completadas.', 409, 'SALE_NOT_COMPLETABLE');
            }

            $terminal = $this->cashRepo->findTerminalByCode($terminalCode !== '' ? $terminalCode : 'CAJA-01');
            $openSession = $terminal !== null ? $this->cashRepo->findOpenSessionByTerminal((int) $terminal['id'], forUpdate: true) : null;
            if ($openSession === null) {
                throw new DomainException('Debes tener una sesion de caja abierta para registrar el reembolso.', 409, 'NO_OPEN_CASH_SESSION');
            }

            $saleLines = $this->saleRepo->findSaleLines($saleId);
            $returnedMap = $this->noteRepo->getReturnedQuantitiesBySale($saleId);
            $saleRate = (string) $sale['tasa_bcv'];

            $calc = self::calculateCreditNoteLines($saleLines, $returnedMap, $rawItems, $saleRate);
            $refundAmount = $refundCurrency === 'USD'
                ? $calc['totales']['total_usd']
                : $calc['totales']['total_ves'];

            $creditNoteId = $this->noteRepo->insertCreditNote([
                'venta_id' => $saleId,
                'sesion_caja_id' => (int) $openSession['id'],
                'almacen_id' => (int) $sale['almacen_id'],
                'usuario_id' => (int) $actor['id'],
                'tasa_bcv' => $saleRate,
                'subtotal_usd' => $calc['totales']['subtotal_usd'],
                'descuento_usd' => $calc['totales']['descuento_usd'],
                'impuesto_iva_usd' => $calc['totales']['impuesto_iva_usd'],
                'total_usd' => $calc['totales']['total_usd'],
                'subtotal_ves' => $calc['totales']['subtotal_ves'],
                'descuento_ves' => $calc['totales']['descuento_ves'],
                'impuesto_iva_ves' => $calc['totales']['impuesto_iva_ves'],
                'total_ves' => $calc['totales']['total_ves'],
                'metodo_reembolso' => $refundMethod,
                'moneda_reembolso' => $refundCurrency,
                'monto_reembolso' => $refundAmount,
                'motivo' => $reason,
                'referencia_reembolso' => $refundRef !== '' ? mb_substr($refundRef, 0, 100) : null,
            ]);

            foreach ($calc['lineas'] as $line) {
                $this->noteRepo->insertCreditNoteLine($creditNoteId, $line);
                if ($line['controla_inventario']) {
                    $currentStock = $this->saleRepo->lockAndGetStock((int) $line['producto_id'], (int) $sale['almacen_id']);
                    $newBalance = Decimal::add($currentStock, (string) $line['cantidad'], Decimal::QTY_SCALE);
                    $this->saleRepo->insertInventoryMovement(
                        productId: (int) $line['producto_id'],
                        warehouseId: (int) $sale['almacen_id'],
                        movementType: 'devolucion_cliente',
                        quantityDelta: (string) $line['cantidad'],
                        balanceAfter: $newBalance,
                        unitCostUsd: (string) $line['costo_usd_historico'],
                        refType: 'nota_credito',
                        refId: $creditNoteId,
                        note: sprintf('Devolucion cliente NC-%08d (venta %s)', $creditNoteId, (string) $sale['numero_venta']),
                        userId: (int) $actor['id'],
                    );
                    $this->saleRepo->updateStockLevel((int) $line['producto_id'], (int) $sale['almacen_id'], $newBalance);
                }
            }

            // Registrar salida real en pagos (tipo_operacion = 'reembolso') en la sesion abierta
            $this->saleRepo->insertPayment($saleId, (int) $openSession['id'], [
                'tipo_operacion' => 'reembolso',
                'metodo_pago' => $refundMethod,
                'moneda' => $refundCurrency,
                'monto' => $refundAmount,
                'tasa_bcv' => $saleRate,
                'monto_equivalente_ves' => $calc['totales']['total_ves'],
                'aplica_igtf' => 0,
                'referencia' => $refundRef !== '' ? mb_substr($refundRef, 0, 100) : sprintf('NC-%08d', $creditNoteId),
                'banco_codigo' => null,
                'dato_pagador' => null,
            ]);

            if ($calc['totalmente_devuelta']) {
                $this->noteRepo->markSaleRefunded($saleId);
            }

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                terminalId: (int) $openSession['terminal_id'],
                action: 'nota_credito.crear',
                entityType: 'notas_credito',
                entityId: $creditNoteId,
                before: null,
                after: [
                    'numero_nota' => sprintf('NC-%08d', $creditNoteId),
                    'venta_id' => $saleId,
                    'total_usd' => $calc['totales']['total_usd'],
                    'total_ves' => $calc['totales']['total_ves'],
                    'totalmente_devuelta' => $calc['totalmente_devuelta'],
                ],
                ipAddress: $ip,
            );

            $this->pdo->commit();
            return $this->getSaleAdjustments($saleId);
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function createDebitNote(int $saleId, array $payload, array $actor, string $ip): array
    {
        $reason = trim((string) ($payload['motivo'] ?? ''));
        if ($reason === '' || mb_strlen($reason) > 255) {
            throw new ValidationException('Indica el motivo de la nota de debito (maximo 255 caracteres).', [
                'motivo' => 'El motivo es obligatorio.',
            ]);
        }

        $activeRateRow = $this->rateRepo->getActiveRate('USD');
        if ($activeRateRow === null) {
            throw new DomainException('No hay una tasa BCV vigente configurada.', 422, 'MISSING_EXCHANGE_RATE');
        }
        $rate = (string) $activeRateRow['tasa_ves'];
        $rawItems = is_array($payload['items'] ?? null) ? $payload['items'] : [];

        $calc = self::calculateDebitNoteLines($rawItems, $rate);

        $this->pdo->beginTransaction();
        try {
            $sale = $this->saleRepo->findSaleHeaderById($saleId, forUpdate: true);
            if ($sale === null) {
                throw new NotFoundException('Venta no encontrada.');
            }
            if ($sale['estado'] !== 'completada') {
                throw new DomainException('Solo puedes emitir notas de debito sobre ventas completadas.', 409, 'SALE_NOT_COMPLETABLE');
            }

            $debitNoteId = $this->noteRepo->insertDebitNote([
                'venta_id' => $saleId,
                'usuario_id' => (int) $actor['id'],
                'tasa_bcv' => $rate,
                'subtotal_usd' => $calc['totales']['subtotal_usd'],
                'impuesto_iva_usd' => $calc['totales']['impuesto_iva_usd'],
                'total_usd' => $calc['totales']['total_usd'],
                'subtotal_ves' => $calc['totales']['subtotal_ves'],
                'impuesto_iva_ves' => $calc['totales']['impuesto_iva_ves'],
                'total_ves' => $calc['totales']['total_ves'],
                'motivo' => $reason,
            ]);

            foreach ($calc['lineas'] as $line) {
                $this->noteRepo->insertDebitNoteLine($debitNoteId, $line);
            }

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'nota_debito.crear',
                entityType: 'notas_debito',
                entityId: $debitNoteId,
                before: null,
                after: [
                    'numero_nota' => sprintf('ND-%08d', $debitNoteId),
                    'venta_id' => $saleId,
                    'total_usd' => $calc['totales']['total_usd'],
                    'total_ves' => $calc['totales']['total_ves'],
                ],
                ipAddress: $ip,
            );

            $this->pdo->commit();
            return $this->getSaleAdjustments($saleId);
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }
}
