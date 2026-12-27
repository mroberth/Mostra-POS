<?php

declare(strict_types=1);

namespace PosCore\Modules\Sales;

use InvalidArgumentException;
use PDO;
use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Exceptions\AuthException;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\NotFoundException;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Core\Money\Decimal;
use PosCore\Modules\CashRegister\CashRegisterRepository;
use PosCore\Modules\Customers\CustomerRepository;
use PosCore\Modules\ExchangeRates\ExchangeRateRepository;
use PosCore\Modules\Settings\SettingsRepository;
use Throwable;

final class SaleService
{
    public function __construct(
        private readonly PDO $pdo,
        private readonly SaleRepository $saleRepo,
        private readonly CashRegisterRepository $cashRepo,
        private readonly CustomerRepository $customerRepo,
        private readonly ExchangeRateRepository $rateRepo,
        private readonly SettingsRepository $settingsRepo,
        private readonly AuditLogger $auditLogger,
    ) {}

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function createSale(array $payload, array $actor, string $ip): array
    {
        $rawItems = is_array($payload['items'] ?? null) ? $payload['items'] : [];
        $rawPayments = is_array($payload['pagos'] ?? null) ? $payload['pagos'] : [];
        $rawChanges = is_array($payload['vueltos'] ?? null) ? $payload['vueltos'] : [];

        if ($rawItems === []) {
            throw new ValidationException('La venta debe contener al menos un producto.');
        }
        if ($rawPayments === []) {
            throw new ValidationException('Registra al menos un metodo de pago para cobrar.');
        }

        // Validar permiso para descuentos manuales si alguna linea trae descuento > 0
        $hasManualDiscount = false;
        foreach ($rawItems as $item) {
            if (!is_array($item)) {
                continue;
            }
            $dRaw = str_replace(',', '.', trim((string) ($item['descuento_usd'] ?? '0.00')));
            if ($dRaw !== '' && preg_match('/^-?\d+(\.\d+)?$/', $dRaw) === 1 && Decimal::isPositive($dRaw, Decimal::MONEY_SCALE)) {
                $hasManualDiscount = true;
                break;
            }
        }
        $userPerms = is_array($actor['permisos'] ?? null) ? $actor['permisos'] : [];
        if ($hasManualDiscount && !in_array('ventas.descuento_manual', $userPerms, true)) {
            throw AuthException::forbidden('No tienes permiso para aplicar descuentos manuales.');
        }

        // Verificar tasa BCV vigente y consistencia con expected_exchange_rate
        $activeRateRow = $this->rateRepo->getActiveRate('USD');
        if ($activeRateRow === null) {
            throw new DomainException(
                'No hay una tasa BCV vigente configurada. Registrala antes de facturar.',
                422,
                'MISSING_EXCHANGE_RATE',
            );
        }
        $activeRate = Decimal::roundHalfUp((string) $activeRateRow['tasa_ves'], Decimal::RATE_SCALE);

        if (isset($payload['expected_exchange_rate']) && trim((string) $payload['expected_exchange_rate']) !== '') {
            $expectedRaw = str_replace(',', '.', trim((string) $payload['expected_exchange_rate']));
            try {
                Decimal::validateDecimal($expectedRaw);
            } catch (InvalidArgumentException) {
                throw new ValidationException('El campo expected_exchange_rate no es valido.');
            }
            $expectedRate = Decimal::roundHalfUp($expectedRaw, Decimal::RATE_SCALE);
            if (!Decimal::equals($expectedRate, $activeRate, Decimal::RATE_SCALE)) {
                throw new DomainException(
                    'La tasa BCV cambio mientras preparabas el cobro. Revisa el nuevo total en bolivares antes de confirmar.',
                    409,
                    'EXCHANGE_RATE_CHANGED',
                    [
                        'expected_exchange_rate' => $expectedRate,
                        'active_exchange_rate' => $activeRate,
                    ],
                );
            }
        }

        // Resolver terminal y cliente
        $terminalId = $this->resolveTerminalId(
            isset($payload['terminal_id']) && $payload['terminal_id'] !== '' ? (int) $payload['terminal_id'] : null,
            isset($payload['terminal_codigo']) ? (string) $payload['terminal_codigo'] : null,
        );

        $customerId = isset($payload['cliente_id']) && $payload['cliente_id'] !== '' && $payload['cliente_id'] !== null
            ? (int) $payload['cliente_id']
            : null;
        if ($customerId !== null && $this->customerRepo->findById($customerId) === null) {
            throw new ValidationException('El cliente seleccionado no existe.');
        }

        // Leer configuraciones fiscales (inventario negativo siempre permitido con alerta visible en POS)
        $settings = $this->settingsRepo->getByKeys([
            'fiscal.igtf_habilitado',
            'fiscal.tasa_igtf',
        ]);
        $igtfEnabled = strtolower((string) ($settings['fiscal.igtf_habilitado'] ?? 'false')) === 'true';
        $igtfRatePercent = (string) ($settings['fiscal.tasa_igtf'] ?? '3.00');
        $allowNegativeStock = true;

        // Cargar productos involucrados
        $productIds = [];
        foreach ($rawItems as $item) {
            if (!is_array($item) || (int) ($item['producto_id'] ?? 0) <= 0) {
                throw new ValidationException('Cada linea debe incluir un producto_id valido.');
            }
            $productIds[] = (int) $item['producto_id'];
        }
        $productsMap = $this->saleRepo->findProductsForSale($productIds);

        $calcLines = [];
        foreach ($rawItems as $item) {
            $pid = (int) $item['producto_id'];
            if (!isset($productsMap[$pid])) {
                throw new NotFoundException(sprintf('Producto ID %d no encontrado.', $pid));
            }
            $product = $productsMap[$pid];
            if (!(bool) $product['activo']) {
                throw new DomainException(
                    sprintf('El producto "%s" esta inactivo y no se puede vender.', (string) $product['nombre']),
                    422,
                    'INACTIVE_PRODUCT',
                );
            }
            $retailPriceUsd = (string) ($product['precio_detal_usd'] ?? '0.0000');
            $isFixedVes = (bool) ($product['es_precio_fijo_ves'] ?? false) && Decimal::isPositive((string) ($product['precio_fijo_ves'] ?? '0.00'), Decimal::MONEY_SCALE);
            if (!$isFixedVes && !Decimal::isPositive($retailPriceUsd, Decimal::RATE_SCALE)) {
                throw new DomainException(
                    sprintf('El producto "%s" no tiene precio asignado ($0.00). Actualizalo en Catalogo antes de facturar.', (string) $product['nombre']),
                    422,
                    'INVALID_PRODUCT_PRICE',
                );
            }
            $calcLines[] = [
                'product' => $product,
                'cantidad' => (string) ($item['cantidad'] ?? '1'),
                'tarifa_forzada' => isset($item['tarifa_forzada']) ? (string) $item['tarifa_forzada'] : (string) ($payload['modo_tarifa'] ?? 'auto'),
                'descuento_usd' => (string) ($item['descuento_usd'] ?? '0.00'),
            ];
        }

        $globalMode = (string) ($payload['modo_tarifa'] ?? 'auto');
        $calculated = SaleCalculator::calculate(
            rawLines: $calcLines,
            rawPayments: $rawPayments,
            rawChanges: $rawChanges,
            bcvRate: $activeRate,
            igtfEnabled: $igtfEnabled,
            igtfRatePercent: $igtfRatePercent,
            globalMode: $globalMode,
        );

        $heldTicketId = isset($payload['ticket_en_espera_id']) && $payload['ticket_en_espera_id'] !== '' && $payload['ticket_en_espera_id'] !== null
            ? (int) $payload['ticket_en_espera_id']
            : null;
        $quoteId = isset($payload['presupuesto_id']) && $payload['presupuesto_id'] !== '' && $payload['presupuesto_id'] !== null
            ? (int) $payload['presupuesto_id']
            : null;

        $this->pdo->beginTransaction();
        try {
            $openSession = $this->cashRepo->findOpenSessionByTerminal($terminalId, forUpdate: true);
            if ($openSession === null) {
                throw new DomainException(
                    'Debes abrir una sesion de caja en esta terminal antes de facturar.',
                    409,
                    'NO_OPEN_CASH_SESSION',
                );
            }

            $warehouseId = $openSession['almacen_por_defecto_id'] !== null
                ? (int) $openSession['almacen_por_defecto_id']
                : $this->saleRepo->findDefaultWarehouseId();
            if ($warehouseId === null) {
                throw new DomainException('No existe un almacen configurado para descontar inventario.', 422, 'MISSING_WAREHOUSE');
            }

            $saleId = $this->saleRepo->insertSale([
                'sesion_caja_id' => (int) $openSession['id'],
                'almacen_id' => $warehouseId,
                'usuario_id' => (int) $actor['id'],
                'cliente_id' => $customerId,
                'tasa_bcv' => $calculated['tasa_bcv'],
                'modo_tarifa' => $calculated['modo_tarifa'],
                'subtotal_usd' => $calculated['totales']['subtotal_usd'],
                'descuento_usd' => $calculated['totales']['descuento_usd'],
                'impuesto_iva_usd' => $calculated['totales']['impuesto_iva_usd'],
                'base_igtf_usd' => $calculated['totales']['base_igtf_usd'],
                'igtf_usd' => $calculated['totales']['igtf_usd'],
                'total_usd' => $calculated['totales']['total_usd'],
                'subtotal_ves' => $calculated['totales']['subtotal_ves'],
                'descuento_ves' => $calculated['totales']['descuento_ves'],
                'impuesto_iva_ves' => $calculated['totales']['impuesto_iva_ves'],
                'igtf_ves' => $calculated['totales']['igtf_ves'],
                'total_ves' => $calculated['totales']['total_ves'],
            ]);

            foreach ($calculated['lineas'] as $line) {
                $soldNegative = false;

                if ($line['controla_inventario']) {
                    $currentStock = $this->saleRepo->lockAndGetStock((int) $line['producto_id'], $warehouseId);
                    $balanceAfter = Decimal::sub($currentStock, (string) $line['cantidad'], Decimal::QTY_SCALE);

                    if (!$allowNegativeStock && Decimal::isNegative($balanceAfter, Decimal::QTY_SCALE)) {
                        throw new DomainException(
                            sprintf(
                                'Stock insuficiente para "%s" (disponible: %s, solicitado: %s).',
                                (string) $line['nombre_producto_historico'],
                                $currentStock,
                                (string) $line['cantidad'],
                            ),
                            422,
                            'INSUFFICIENT_STOCK',
                        );
                    }

                    $soldNegative = Decimal::isNegative($balanceAfter, Decimal::QTY_SCALE);

                    $this->saleRepo->insertInventoryMovement(
                        productId: (int) $line['producto_id'],
                        warehouseId: $warehouseId,
                        movementType: 'venta',
                        quantityDelta: Decimal::sub('0.000', (string) $line['cantidad'], Decimal::QTY_SCALE),
                        balanceAfter: $balanceAfter,
                        unitCostUsd: (string) $line['costo_usd_historico'],
                        refType: 'venta',
                        refId: $saleId,
                        note: sprintf('Salida por venta V-%08d', $saleId),
                        userId: (int) $actor['id'],
                    );
                    $this->saleRepo->updateStockLevel((int) $line['producto_id'], $warehouseId, $balanceAfter);
                }

                $this->saleRepo->insertSaleLine($saleId, $line, $soldNegative);
            }

            // Validar referencias duplicadas en el mismo dia (pago movil, zelle, punto, biopago)
            $seenRefsInRequest = [];
            $todayStart = date('Y-m-d 00:00:00');
            $tomorrowStart = date('Y-m-d 00:00:00', strtotime('+1 day'));
            $refCheckedMethods = ['pago_movil', 'zelle', 'debito', 'credito', 'biopago'];

            foreach ($calculated['pagos'] as $payment) {
                $method = (string) $payment['metodo_pago'];
                $ref = isset($payment['referencia']) ? trim((string) $payment['referencia']) : '';
                if ($ref === '' || !in_array($method, $refCheckedMethods, true)) {
                    continue;
                }
                $amount = (string) $payment['monto'];
                $dedupeKey = $method . '|' . mb_strtolower($ref, 'UTF-8') . '|' . $amount;

                if (isset($seenRefsInRequest[$dedupeKey]) || $this->saleRepo->existsDuplicatePaymentReference($method, $ref, $amount, $todayStart, $tomorrowStart)) {
                    throw new DomainException(
                        sprintf('Ya existe un pago registrado hoy con la referencia "%s" por el mismo monto (%s). Verifica el comprobante antes de confirmar.', $ref, $amount),
                        409,
                        'DUPLICATE_PAYMENT_REFERENCE',
                        [
                            'metodo_pago' => $method,
                            'referencia' => $ref,
                            'monto' => $amount,
                        ],
                    );
                }
                $seenRefsInRequest[$dedupeKey] = true;
            }

            foreach ($calculated['pagos'] as $payment) {
                $this->saleRepo->insertPayment($saleId, (int) $openSession['id'], $payment);
            }
            foreach ($calculated['vueltos'] as $change) {
                $this->saleRepo->insertPayment($saleId, (int) $openSession['id'], $change);
            }

            if ($heldTicketId !== null) {
                $this->saleRepo->deleteHeldTicket($heldTicketId);
            }

            if ($quoteId !== null) {
                $qStmt = $this->pdo->prepare('SELECT id, estado FROM presupuestos WHERE id = :id LIMIT 1 FOR UPDATE');
                $qStmt->execute([':id' => $quoteId]);
                $quoteRow = $qStmt->fetch(PDO::FETCH_ASSOC);
                if ($quoteRow !== false && $quoteRow['estado'] !== 'convertido' && $quoteRow['estado'] !== 'anulado') {
                    $qUpd = $this->pdo->prepare(
                        "UPDATE presupuestos SET estado = 'convertido', venta_id = :venta_id, convertido_en = NOW() WHERE id = :id",
                    );
                    $qUpd->execute([
                        ':venta_id' => $saleId,
                        ':id' => $quoteId,
                    ]);
                }
            }

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                terminalId: $terminalId,
                action: 'venta.crear',
                entityType: 'ventas',
                entityId: $saleId,
                before: null,
                after: [
                    'numero_venta' => sprintf('V-%08d', $saleId),
                    'total_usd' => $calculated['totales']['total_usd'],
                    'total_ves' => $calculated['totales']['total_ves'],
                    'tasa_bcv' => $calculated['tasa_bcv'],
                ],
                ipAddress: $ip,
            );

            $this->pdo->commit();
            return $this->getSaleDetail($saleId, $actor);
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * @param array<string, mixed> $query
     * @return list<array<string, mixed>>
     */
    public function listSales(array $query): array
    {
        $sessionId = isset($query['sesion_caja_id']) && $query['sesion_caja_id'] !== ''
            ? (int) $query['sesion_caja_id']
            : null;
        $status = isset($query['estado']) && $query['estado'] !== ''
            ? (string) $query['estado']
            : null;
        $limit = (int) ($query['limite'] ?? 40);

        $rows = $this->saleRepo->listSales($sessionId, $status, $limit);
        return array_map(static function (array $row): array {
            $row['id'] = (int) $row['id'];
            $row['sesion_caja_id'] = (int) $row['sesion_caja_id'];
            $row['cliente_documento'] = $row['cliente_tipo_documento'] !== null && $row['cliente_numero_documento'] !== null
                ? (string) $row['cliente_tipo_documento'] . '-' . (string) $row['cliente_numero_documento']
                : null;
            return $row;
        }, $rows);
    }

    /**
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function getSaleDetail(int $saleId, array $actor): array
    {
        $header = $this->saleRepo->findSaleHeaderById($saleId);
        if ($header === null) {
            throw new NotFoundException('Venta no encontrada.');
        }

        $lines = $this->saleRepo->findSaleLines($saleId);
        $payments = $this->saleRepo->findSalePayments($saleId);
        $isAdmin = ($actor['rol_codigo'] ?? '') === 'admin';

        $settings = $this->settingsRepo->getByKeys([
            'comercio.nombre',
            'comercio.rif',
            'comercio.direccion',
            'comercio.telefono',
            'comercio.ruta_logo',
            'fiscal.tasa_igtf',
            'impresion.pie_ticket',
            'impresion.columnas_ticket',
            'impresion.logo_termico_escpos',
            'impresion.bloques_ticket',
            'impresion.qr_url',
            'impresion.qr_etiqueta',
            'impresion.garantias_categoria',
        ]);

        return self::projectSaleDetail($header, $lines, $payments, $settings, $isAdmin);
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function voidSale(int $saleId, array $payload, array $actor, string $ip): array
    {
        $reason = trim((string) ($payload['motivo_anulacion'] ?? $payload['motivo'] ?? ''));
        if ($reason === '' || mb_strlen($reason) > 255) {
            throw new ValidationException('Indica el motivo de anulacion (maximo 255 caracteres).', [
                'motivo_anulacion' => 'El motivo de anulacion es obligatorio.',
            ]);
        }

        $this->pdo->beginTransaction();
        try {
            $header = $this->saleRepo->findSaleHeaderById($saleId, forUpdate: true);
            if ($header === null) {
                throw new NotFoundException('Venta no encontrada.');
            }
            if ((string) $header['estado'] !== 'completada') {
                throw new DomainException(
                    'Solo se pueden anular ventas en estado completada.',
                    409,
                    'SALE_ALREADY_VOIDED',
                );
            }

            $session = $this->cashRepo->findSessionById((int) $header['sesion_caja_id'], forUpdate: true);
            if ($session === null || (string) $session['estado'] !== 'abierta') {
                throw new DomainException(
                    'No se puede anular una venta perteneciente a una sesion de caja cerrada. Registra una devolucion en la sesion abierta actual.',
                    409,
                    'CASH_SESSION_CLOSED',
                );
            }

            $lines = $this->saleRepo->findSaleLines($saleId);
            $warehouseId = (int) $header['almacen_id'];

            $this->saleRepo->markSaleVoided($saleId, (int) $actor['id'], $reason);

            foreach ($lines as $line) {
                if (!(bool) $line['controla_inventario']) {
                    continue;
                }
                $productId = (int) $line['producto_id'];
                $qty = (string) $line['cantidad'];
                $currentStock = $this->saleRepo->lockAndGetStock($productId, $warehouseId);
                $balanceAfter = Decimal::add($currentStock, $qty, Decimal::QTY_SCALE);

                $this->saleRepo->insertInventoryMovement(
                    productId: $productId,
                    warehouseId: $warehouseId,
                    movementType: 'anulacion_venta',
                    quantityDelta: $qty,
                    balanceAfter: $balanceAfter,
                    unitCostUsd: (string) $line['costo_usd_historico'],
                    refType: 'venta',
                    refId: $saleId,
                    note: sprintf('Reversion por anulacion %s: %s', (string) $header['numero_venta'], mb_substr($reason, 0, 180)),
                    userId: (int) $actor['id'],
                );
                $this->saleRepo->updateStockLevel($productId, $warehouseId, $balanceAfter);
            }

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                terminalId: (int) $header['terminal_id'],
                action: 'venta.anular',
                entityType: 'ventas',
                entityId: $saleId,
                before: ['estado' => 'completada', 'numero_venta' => $header['numero_venta']],
                after: ['estado' => 'anulada', 'motivo_anulacion' => $reason],
                ipAddress: $ip,
            );

            $this->pdo->commit();
            return $this->getSaleDetail($saleId, $actor);
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listHeldTickets(?int $terminalId, ?string $terminalCode): array
    {
        $resolvedTerminalId = $this->resolveTerminalId($terminalId, $terminalCode);
        $rows = $this->saleRepo->listHeldTickets($resolvedTerminalId);

        return array_map(static fn(array $row): array => self::hydrateHeldTicket($row), $rows);
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function createHeldTicket(array $payload, array $actor): array
    {
        $terminalId = $this->resolveTerminalId(
            isset($payload['terminal_id']) && $payload['terminal_id'] !== '' ? (int) $payload['terminal_id'] : null,
            isset($payload['terminal_codigo']) ? (string) $payload['terminal_codigo'] : null,
        );
        $labelRaw = trim((string) ($payload['etiqueta'] ?? ''));
        $label = $labelRaw !== '' ? mb_substr($labelRaw, 0, 100) : null;

        $cartData = $payload['datos_carrito'] ?? null;
        if (!is_array($cartData) || empty($cartData['items'])) {
            throw new ValidationException('No se puede poner en espera un carrito vacio.');
        }

        $cartJson = json_encode($cartData, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($cartJson === false) {
            throw new ValidationException('Datos del carrito invalidos.');
        }

        $id = $this->saleRepo->insertHeldTicket($terminalId, (int) $actor['id'], $label, $cartJson);
        $created = $this->saleRepo->findHeldTicketById($id);

        return $created !== null ? self::hydrateHeldTicket($created) : [];
    }

    public function deleteHeldTicket(int $id): void
    {
        $existing = $this->saleRepo->findHeldTicketById($id);
        if ($existing === null) {
            throw new NotFoundException('Ticket en espera no encontrado.');
        }

        $this->saleRepo->deleteHeldTicket($id);
    }

    /**
     * Proyeccion RBAC de detalle de venta + payload listo para adaptador de impresion POS-80C.
     * Nunca expone costo_usd_historico a roles distintos de admin.
     *
     * @param array<string, mixed> $header
     * @param list<array<string, mixed>> $lines
     * @param list<array<string, mixed>> $payments
     * @param array<string, string|null> $settings
     * @return array<string, mixed>
     */
    public static function projectSaleDetail(
        array $header,
        array $lines,
        array $payments,
        array $settings,
        bool $isAdmin,
    ): array {
        $projectedLines = array_map(static function (array $line) use ($isAdmin): array {
            $item = [
                'id' => (int) $line['id'],
                'producto_id' => (int) $line['producto_id'],
                'sku_producto_historico' => (string) $line['sku_producto_historico'],
                'nombre_producto_historico' => (string) $line['nombre_producto_historico'],
                'cantidad' => (string) $line['cantidad'],
                'tarifa_precio' => (string) $line['tarifa_precio'],
                'precio_unitario_usd' => (string) $line['precio_unitario_usd'],
                'precio_unitario_ves' => (string) $line['precio_unitario_ves'],
                'descuento_usd' => (string) $line['descuento_usd'],
                'descuento_ves' => (string) $line['descuento_ves'],
                'tasa_impuesto_historico' => (string) $line['tasa_impuesto_historico'],
                'impuesto_iva_usd' => (string) $line['impuesto_iva_usd'],
                'impuesto_iva_ves' => (string) $line['impuesto_iva_ves'],
                'total_linea_usd' => (string) $line['total_linea_usd'],
                'total_linea_ves' => (string) $line['total_linea_ves'],
                'vendido_con_inventario_negativo' => (bool) $line['vendido_con_inventario_negativo'],
            ];
            if ($isAdmin) {
                $item['costo_usd_historico'] = (string) $line['costo_usd_historico'];
            }
            return $item;
        }, $lines);

        $projectedPayments = array_map(static fn(array $p): array => [
            'id' => (int) $p['id'],
            'tipo_operacion' => (string) $p['tipo_operacion'],
            'metodo_pago' => (string) $p['metodo_pago'],
            'moneda' => (string) $p['moneda'],
            'monto' => (string) $p['monto'],
            'tasa_bcv' => (string) $p['tasa_bcv'],
            'monto_equivalente_ves' => (string) $p['monto_equivalente_ves'],
            'aplica_igtf' => (bool) $p['aplica_igtf'],
            'referencia' => $p['referencia'],
            'banco_codigo' => $p['banco_codigo'] ?? null,
            'dato_pagador' => $p['dato_pagador'] ?? null,
            'creado_en' => (string) $p['creado_en'],
        ], $payments);

        // Desglose de base imponible por alicuota de IVA (exento / reducido / general)
        $ivaBuckets = [];
        foreach ($projectedLines as $line) {
            $rateKey = Decimal::roundHalfUp((string) $line['tasa_impuesto_historico'], Decimal::RATE_SCALE);
            $lineTaxVes = (string) $line['impuesto_iva_ves'];
            $lineTotalVes = (string) $line['total_linea_ves'];
            $lineBaseVes = Decimal::sub($lineTotalVes, $lineTaxVes, Decimal::MONEY_SCALE);

            if (!isset($ivaBuckets[$rateKey])) {
                $ivaBuckets[$rateKey] = [
                    'tasa' => $rateKey,
                    'base_ves' => '0.00',
                    'impuesto_ves' => '0.00',
                    'exento' => Decimal::isZero($rateKey, Decimal::RATE_SCALE),
                ];
            }
            $ivaBuckets[$rateKey]['base_ves'] = Decimal::add($ivaBuckets[$rateKey]['base_ves'], $lineBaseVes, Decimal::MONEY_SCALE);
            $ivaBuckets[$rateKey]['impuesto_ves'] = Decimal::add($ivaBuckets[$rateKey]['impuesto_ves'], $lineTaxVes, Decimal::MONEY_SCALE);
        }
        ksort($ivaBuckets);
        $ivaBreakdown = array_values($ivaBuckets);

        $baseIgtfUsd = (string) $header['base_igtf_usd'];
        $baseIgtfVes = Decimal::isPositive($baseIgtfUsd, Decimal::MONEY_SCALE)
            ? Decimal::toVes($baseIgtfUsd, (string) $header['tasa_bcv'], Decimal::MONEY_SCALE)
            : '0.00';
        $igtfRate = (string) ($settings['fiscal.tasa_igtf'] ?? '3.00');

        $clientBlock = null;
        if ($header['cliente_id'] !== null && $header['cliente_nombre'] !== null) {
            $clientBlock = [
                'id' => (int) $header['cliente_id'],
                'documento' => (string) $header['cliente_tipo_documento'] . '-' . (string) $header['cliente_numero_documento'],
                'nombre' => (string) $header['cliente_nombre'],
                'telefono' => $header['cliente_telefono'],
                'direccion' => $header['cliente_direccion'],
            ];
        }

        // Ahorro estimado por tarifa Mayor (PER-03) usando bcmath sin mutar historicos
        $wholesaleSavingsUsd = '0.00';
        $warrantyTexts = [];
        $warrantyMapRaw = $settings['impresion.garantias_categoria'] ?? '{}';
        $warrantyMap = is_string($warrantyMapRaw) ? json_decode($warrantyMapRaw, true) : null;
        $warrantyMap = is_array($warrantyMap) ? $warrantyMap : [];

        foreach ($lines as $rawLine) {
            if (($rawLine['tarifa_precio'] ?? '') === 'mayor' && isset($rawLine['precio_detal_actual_usd'])) {
                $detalUnit = (string) $rawLine['precio_detal_actual_usd'];
                $appliedUnit = (string) $rawLine['precio_unitario_usd'];
                if (Decimal::greaterThan($detalUnit, $appliedUnit, Decimal::RATE_SCALE)) {
                    $diffUnit = Decimal::sub($detalUnit, $appliedUnit, Decimal::RATE_SCALE);
                    $lineSaving = Decimal::mul($diffUnit, (string) $rawLine['cantidad'], Decimal::MONEY_SCALE);
                    $wholesaleSavingsUsd = Decimal::add($wholesaleSavingsUsd, $lineSaving, Decimal::MONEY_SCALE);
                }
            }

            $catId = isset($rawLine['categoria_id']) && $rawLine['categoria_id'] !== null
                ? (string) $rawLine['categoria_id']
                : null;
            if ($catId !== null && isset($warrantyMap[$catId]) && trim((string) $warrantyMap[$catId]) !== '') {
                $wText = trim((string) $warrantyMap[$catId]);
                if (!in_array($wText, $warrantyTexts, true)) {
                    $warrantyTexts[] = $wText;
                }
            }
        }

        $wholesaleSavingsVes = Decimal::isPositive($wholesaleSavingsUsd, Decimal::MONEY_SCALE)
            ? Decimal::toVes($wholesaleSavingsUsd, (string) $header['tasa_bcv'], Decimal::MONEY_SCALE)
            : '0.00';

        $blocksRaw = $settings['impresion.bloques_ticket'] ?? null;
        $receiptBlocks = null;
        if (is_string($blocksRaw) && trim($blocksRaw) !== '') {
            $decodedBlocks = json_decode($blocksRaw, true);
            if (is_array($decodedBlocks)) {
                $receiptBlocks = $decodedBlocks;
            }
        }

        $qrUrl = trim((string) ($settings['impresion.qr_url'] ?? ''));
        $qrLabel = trim((string) ($settings['impresion.qr_etiqueta'] ?? 'Siguenos en WhatsApp'));
        $thermalLogoEnabled = in_array(strtolower(trim((string) ($settings['impresion.logo_termico_escpos'] ?? 'false'))), ['1', 'true', 'si', 'yes'], true);

        $receiptPayload = [
            'numero_venta' => (string) $header['numero_venta'],
            'fecha_emision' => (string) $header['creado_en'],
            'columnas' => (int) ($settings['impresion.columnas_ticket'] ?? 42),
            'estado_fiscal' => (string) ($header['estado_fiscal'] ?? 'ninguno'),
            'numero_factura_fiscal' => $header['numero_factura_fiscal'] ?? null,
            'vendedor' => (string) ($header['cajero_nombre'] ?? ''),
            'bloques_ticket' => $receiptBlocks,
            'logo_termico_escpos' => $thermalLogoEnabled,
            'ahorro_mayor_usd' => $wholesaleSavingsUsd,
            'ahorro_mayor_ves' => $wholesaleSavingsVes,
            'garantias_categoria' => $warrantyTexts,
            'qr' => $qrUrl !== '' ? ['url' => $qrUrl, 'etiqueta' => $qrLabel] : null,
            'comercio' => [
                'nombre' => (string) ($settings['comercio.nombre'] ?? 'Mostra'),
                'rif' => (string) ($settings['comercio.rif'] ?? ''),
                'direccion' => (string) ($settings['comercio.direccion'] ?? ''),
                'telefono' => $settings['comercio.telefono'] ?? null,
                'ruta_logo' => $settings['comercio.ruta_logo'] ?? null,
                'pie_ticket' => $settings['impresion.pie_ticket'] ?? 'Gracias por su compra',
            ],
            'cliente' => $clientBlock !== null ? [
                'documento' => $clientBlock['documento'],
                'nombre' => $clientBlock['nombre'],
            ] : null,
            'tasa_bcv' => (string) $header['tasa_bcv'],
            'items' => array_map(static fn(array $l): array => [
                'sku' => $l['sku_producto_historico'],
                'nombre' => $l['nombre_producto_historico'],
                'cantidad' => $l['cantidad'],
                'precio_unitario_ves' => $l['precio_unitario_ves'],
                'precio_unitario_usd' => $l['precio_unitario_usd'],
                'total_linea_ves' => $l['total_linea_ves'],
                'total_linea_usd' => $l['total_linea_usd'],
                'exento' => Decimal::isZero((string) $l['tasa_impuesto_historico'], Decimal::RATE_SCALE),
            ], $projectedLines),
            'desglose_iva' => $ivaBreakdown,
            'totales' => [
                'subtotal_ves' => (string) $header['subtotal_ves'],
                'descuento_ves' => (string) $header['descuento_ves'],
                'impuesto_iva_ves' => (string) $header['impuesto_iva_ves'],
                'base_igtf_ves' => $baseIgtfVes,
                'tasa_igtf' => $igtfRate,
                'igtf_ves' => (string) $header['igtf_ves'],
                'total_ves' => (string) $header['total_ves'],
                'total_usd' => (string) $header['total_usd'],
            ],
            'pagos' => array_map(static fn(array $p): array => [
                'tipo_operacion' => $p['tipo_operacion'],
                'metodo_pago' => $p['metodo_pago'],
                'moneda' => $p['moneda'],
                'monto' => $p['monto'],
                'referencia' => $p['referencia'],
                'banco_codigo' => $p['banco_codigo'],
                'dato_pagador' => $p['dato_pagador'],
            ], $projectedPayments),
        ];

        return [
            'id' => (int) $header['id'],
            'numero_venta' => (string) $header['numero_venta'],
            'sesion_caja_id' => (int) $header['sesion_caja_id'],
            'almacen_id' => (int) $header['almacen_id'],
            'terminal_id' => (int) $header['terminal_id'],
            'terminal_codigo' => (string) $header['terminal_codigo'],
            'cajero_nombre' => (string) $header['cajero_nombre'],
            'cliente' => $clientBlock,
            'tasa_bcv' => (string) $header['tasa_bcv'],
            'modo_tarifa' => (string) $header['modo_tarifa'],
            'subtotal_usd' => (string) $header['subtotal_usd'],
            'descuento_usd' => (string) $header['descuento_usd'],
            'impuesto_iva_usd' => (string) $header['impuesto_iva_usd'],
            'base_igtf_usd' => (string) $header['base_igtf_usd'],
            'igtf_usd' => (string) $header['igtf_usd'],
            'total_usd' => (string) $header['total_usd'],
            'subtotal_ves' => (string) $header['subtotal_ves'],
            'descuento_ves' => (string) $header['descuento_ves'],
            'impuesto_iva_ves' => (string) $header['impuesto_iva_ves'],
            'igtf_ves' => (string) $header['igtf_ves'],
            'total_ves' => (string) $header['total_ves'],
            'estado' => (string) $header['estado'],
            'motivo_anulacion' => $header['motivo_anulacion'],
            'anulado_por_nombre' => $header['anulado_por_nombre'],
            'anulado_en' => $header['anulado_en'],
            'estado_fiscal' => (string) $header['estado_fiscal'],
            'creado_en' => (string) $header['creado_en'],
            'detalle' => $projectedLines,
            'pagos' => $projectedPayments,
            'comprobante' => $receiptPayload,
        ];
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private static function hydrateHeldTicket(array $row): array
    {
        $decoded = json_decode((string) $row['datos_carrito_json'], true);
        return [
            'id' => (int) $row['id'],
            'terminal_id' => (int) $row['terminal_id'],
            'usuario_id' => (int) $row['usuario_id'],
            'usuario_nombre' => (string) $row['usuario_nombre'],
            'etiqueta' => $row['etiqueta'],
            'datos_carrito' => is_array($decoded) ? $decoded : [],
            'creado_en' => (string) $row['creado_en'],
        ];
    }

    private function resolveTerminalId(?int $terminalId, ?string $terminalCode): int
    {
        if ($terminalId !== null && $terminalId > 0) {
            $terminal = $this->cashRepo->findTerminalById($terminalId);
            if ($terminal === null || !$terminal['activo']) {
                throw new NotFoundException('Terminal de caja no encontrada o inactiva.');
            }
            return (int) $terminal['id'];
        }

        $code = trim((string) ($terminalCode ?? 'CAJA-01'));
        if ($code === '') {
            $code = 'CAJA-01';
        }
        $terminal = $this->cashRepo->findTerminalByCode($code);
        if ($terminal === null || !$terminal['activo']) {
            throw new NotFoundException(sprintf('Terminal "%s" no encontrada o inactiva.', $code));
        }

        return (int) $terminal['id'];
    }
}
