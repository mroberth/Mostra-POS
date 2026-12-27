<?php

declare(strict_types=1);

namespace PosCore\Modules\Quotes;

use DateTimeImmutable;
use InvalidArgumentException;
use PDO;
use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\NotFoundException;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Core\Money\Decimal;
use PosCore\Modules\Catalog\CatalogRepository;
use PosCore\Modules\Catalog\CatalogService;
use PosCore\Modules\Customers\CustomerRepository;
use PosCore\Modules\ExchangeRates\ExchangeRateRepository;
use PosCore\Modules\Sales\SaleRepository;
use PosCore\Modules\Settings\SettingsRepository;
use Throwable;

final class QuoteService
{
    public function __construct(
        private readonly PDO $pdo,
        private readonly QuoteRepository $quoteRepo,
        private readonly SaleRepository $saleRepo,
        private readonly CatalogRepository $catalogRepo,
        private readonly CustomerRepository $customerRepo,
        private readonly ExchangeRateRepository $rateRepo,
        private readonly SettingsRepository $settingsRepo,
        private readonly AuditLogger $auditLogger,
    ) {}

    /**
     * Nucleo puro (testeable sin BD) para calcular lineas y totales bimonetarios de un presupuesto.
     *
     * @param list<array{product: array<string, mixed>, cantidad: string, tarifa_forzada?: string, descuento_usd?: string}> $rawLines
     * @return array{modo_tarifa: 'detal'|'mayor'|'mixto', lineas: list<array<string, mixed>>, totales: array<string, string>}
     */
    public static function calculateQuote(array $rawLines, string $bcvRate, string $globalMode = 'auto'): array
    {
        if ($rawLines === []) {
            throw new ValidationException('El presupuesto debe contener al menos un producto.');
        }

        Decimal::validateDecimal($bcvRate);
        if (!Decimal::isPositive($bcvRate, Decimal::RATE_SCALE)) {
            throw new DomainException('No existe una tasa BCV vigente valida para cotizar.', 422, 'MISSING_EXCHANGE_RATE');
        }
        $rate = Decimal::roundHalfUp($bcvRate, Decimal::RATE_SCALE);

        $lines = [];
        $subtotalUsd = '0.00';
        $totalDiscountUsd = '0.00';
        $totalIvaUsd = '0.00';
        $subtotalVes = '0.00';
        $totalDiscountVes = '0.00';
        $totalIvaVes = '0.00';
        $hasRetail = false;
        $hasWholesale = false;

        foreach ($rawLines as $idx => $entry) {
            $product = $entry['product'];
            $qtyRaw = str_replace(',', '.', trim((string) ($entry['cantidad'] ?? '1')));
            try {
                Decimal::validateDecimal($qtyRaw);
            } catch (InvalidArgumentException) {
                throw new ValidationException('Cantidad invalida en la linea ' . ($idx + 1) . '.');
            }
            $qty = Decimal::roundHalfUp($qtyRaw, Decimal::QTY_SCALE);
            if (!Decimal::isPositive($qty, Decimal::QTY_SCALE)) {
                throw new ValidationException('La cantidad en la linea ' . ($idx + 1) . ' debe ser mayor a cero.');
            }

            $forcedMode = (string) ($entry['tarifa_forzada'] ?? $globalMode);
            if (!in_array($forcedMode, ['auto', 'detal', 'mayor'], true)) {
                $forcedMode = 'auto';
            }

            $priceResolution = CatalogService::resolveUnitPriceUsd($product, $qty, $forcedMode);
            $tier = $priceResolution['tarifa'];
            if ($tier === 'mayor') {
                $hasWholesale = true;
            } else {
                $hasRetail = true;
            }

            $taxRate = Decimal::roundHalfUp((string) ($product['impuesto_tasa'] ?? '0.0000'), Decimal::RATE_SCALE);
            $isFixedVes = (bool) ($product['es_precio_fijo_ves'] ?? false)
                && isset($product['precio_fijo_ves'])
                && is_string($product['precio_fijo_ves']);

            if ($isFixedVes) {
                $unitPriceVes = Decimal::roundHalfUp((string) $product['precio_fijo_ves'], Decimal::RATE_SCALE);
                $unitPriceUsd = Decimal::toUsd($unitPriceVes, $rate, Decimal::RATE_SCALE);
            } else {
                $unitPriceUsd = $priceResolution['precio_unitario_usd'];
                $unitPriceVes = Decimal::toVes($unitPriceUsd, $rate, Decimal::RATE_SCALE);
            }

            $lineSubtotalUsd = Decimal::mul($unitPriceUsd, $qty, Decimal::MONEY_SCALE);
            $lineDiscountRaw = str_replace(',', '.', trim((string) ($entry['descuento_usd'] ?? '0.00')));
            try {
                Decimal::validateDecimal($lineDiscountRaw);
            } catch (InvalidArgumentException) {
                throw new ValidationException('Descuento invalido en la linea ' . ($idx + 1) . '.');
            }
            $lineDiscountUsd = Decimal::roundHalfUp($lineDiscountRaw, Decimal::MONEY_SCALE);
            if (Decimal::isNegative($lineDiscountUsd, Decimal::MONEY_SCALE)) {
                throw new ValidationException('El descuento no puede ser negativo en la linea ' . ($idx + 1) . '.');
            }
            if (Decimal::greaterThan($lineDiscountUsd, $lineSubtotalUsd, Decimal::MONEY_SCALE)) {
                throw new ValidationException(
                    sprintf('El descuento en "%s" excede el subtotal de la linea.', (string) ($product['nombre'] ?? '')),
                );
            }

            $taxableUsd = Decimal::sub($lineSubtotalUsd, $lineDiscountUsd, Decimal::MONEY_SCALE);
            $lineIvaUsd = Decimal::isPositive($taxRate, Decimal::RATE_SCALE)
                ? Decimal::mul($taxableUsd, Decimal::div($taxRate, '100', 6), Decimal::MONEY_SCALE)
                : '0.00';
            $lineTotalUsd = Decimal::add($taxableUsd, $lineIvaUsd, Decimal::MONEY_SCALE);

            $lineSubtotalVes = $isFixedVes
                ? Decimal::mul($unitPriceVes, $qty, Decimal::MONEY_SCALE)
                : Decimal::toVes($lineSubtotalUsd, $rate, Decimal::MONEY_SCALE);
            $lineDiscountVes = Decimal::isPositive($lineDiscountUsd, Decimal::MONEY_SCALE)
                ? Decimal::toVes($lineDiscountUsd, $rate, Decimal::MONEY_SCALE)
                : '0.00';
            if (Decimal::greaterThan($lineDiscountVes, $lineSubtotalVes, Decimal::MONEY_SCALE)) {
                $lineDiscountVes = $lineSubtotalVes;
            }
            $taxableVes = Decimal::sub($lineSubtotalVes, $lineDiscountVes, Decimal::MONEY_SCALE);
            $lineIvaVes = Decimal::isPositive($taxRate, Decimal::RATE_SCALE)
                ? Decimal::mul($taxableVes, Decimal::div($taxRate, '100', 6), Decimal::MONEY_SCALE)
                : '0.00';
            $lineTotalVes = Decimal::add($taxableVes, $lineIvaVes, Decimal::MONEY_SCALE);

            $subtotalUsd = Decimal::add($subtotalUsd, $lineSubtotalUsd, Decimal::MONEY_SCALE);
            $totalDiscountUsd = Decimal::add($totalDiscountUsd, $lineDiscountUsd, Decimal::MONEY_SCALE);
            $totalIvaUsd = Decimal::add($totalIvaUsd, $lineIvaUsd, Decimal::MONEY_SCALE);

            $subtotalVes = Decimal::add($subtotalVes, $lineSubtotalVes, Decimal::MONEY_SCALE);
            $totalDiscountVes = Decimal::add($totalDiscountVes, $lineDiscountVes, Decimal::MONEY_SCALE);
            $totalIvaVes = Decimal::add($totalIvaVes, $lineIvaVes, Decimal::MONEY_SCALE);

            $lines[] = [
                'producto_id' => (int) $product['id'],
                'sku_producto_historico' => (string) $product['sku'],
                'nombre_producto_historico' => (string) $product['nombre'],
                'cantidad' => $qty,
                'tarifa_precio' => $tier,
                'precio_unitario_usd' => $unitPriceUsd,
                'precio_unitario_ves' => $unitPriceVes,
                'descuento_usd' => $lineDiscountUsd,
                'descuento_ves' => $lineDiscountVes,
                'tasa_impuesto_historico' => $taxRate,
                'impuesto_iva_usd' => $lineIvaUsd,
                'impuesto_iva_ves' => $lineIvaVes,
                'total_linea_usd' => $lineTotalUsd,
                'total_linea_ves' => $lineTotalVes,
            ];
        }

        $saleMode = ($hasRetail && $hasWholesale) ? 'mixto' : ($hasWholesale ? 'mayor' : 'detal');
        $totalUsd = Decimal::add(Decimal::sub($subtotalUsd, $totalDiscountUsd, Decimal::MONEY_SCALE), $totalIvaUsd, Decimal::MONEY_SCALE);
        $totalVes = Decimal::add(Decimal::sub($subtotalVes, $totalDiscountVes, Decimal::MONEY_SCALE), $totalIvaVes, Decimal::MONEY_SCALE);

        return [
            'modo_tarifa' => $saleMode,
            'lineas' => $lines,
            'totales' => [
                'subtotal_usd' => $subtotalUsd,
                'descuento_usd' => $totalDiscountUsd,
                'impuesto_iva_usd' => $totalIvaUsd,
                'total_usd' => $totalUsd,
                'subtotal_ves' => $subtotalVes,
                'descuento_ves' => $totalDiscountVes,
                'impuesto_iva_ves' => $totalIvaVes,
                'total_ves' => $totalVes,
            ],
        ];
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function createQuote(array $payload, array $actor, string $ip): array
    {
        $rawItems = is_array($payload['items'] ?? null) ? $payload['items'] : [];
        if ($rawItems === []) {
            throw new ValidationException('El presupuesto debe incluir al menos un producto.');
        }

        $activeRateRow = $this->rateRepo->getActiveRate('USD');
        if ($activeRateRow === null) {
            throw new DomainException('No hay una tasa BCV vigente configurada.', 422, 'MISSING_EXCHANGE_RATE');
        }
        $activeRate = Decimal::roundHalfUp((string) $activeRateRow['tasa_ves'], Decimal::RATE_SCALE);

        $customerId = isset($payload['cliente_id']) && $payload['cliente_id'] !== '' && $payload['cliente_id'] !== null
            ? (int) $payload['cliente_id']
            : null;
        if ($customerId !== null && $this->customerRepo->findById($customerId) === null) {
            throw new ValidationException('El cliente seleccionado no existe.');
        }

        $defaultValid = (new DateTimeImmutable('today'))->modify('+7 days')->format('Y-m-d');
        $validUntil = trim((string) ($payload['valido_hasta'] ?? $defaultValid));
        $parsedDate = DateTimeImmutable::createFromFormat('!Y-m-d', $validUntil);
        if ($parsedDate === false || $parsedDate->format('Y-m-d') !== $validUntil) {
            throw new ValidationException('Fecha de vigencia invalida (formato AAAA-MM-DD).', [
                'valido_hasta' => 'Usa una fecha valida (AAAA-MM-DD).',
            ]);
        }

        $notesRaw = trim((string) ($payload['notas'] ?? ''));
        if (mb_strlen($notesRaw) > 500) {
            throw new ValidationException('Las notas no pueden superar 500 caracteres.');
        }
        $notes = $notesRaw !== '' ? $notesRaw : null;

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
            $calcLines[] = [
                'product' => $productsMap[$pid],
                'cantidad' => (string) ($item['cantidad'] ?? '1'),
                'tarifa_forzada' => isset($item['tarifa_forzada']) ? (string) $item['tarifa_forzada'] : (string) ($payload['modo_tarifa'] ?? 'auto'),
                'descuento_usd' => (string) ($item['descuento_usd'] ?? '0.00'),
            ];
        }

        $calculated = self::calculateQuote($calcLines, $activeRate, (string) ($payload['modo_tarifa'] ?? 'auto'));

        $this->pdo->beginTransaction();
        try {
            $quoteId = $this->quoteRepo->insertQuote([
                'usuario_id' => (int) $actor['id'],
                'cliente_id' => $customerId,
                'tasa_bcv' => $activeRate,
                'modo_tarifa' => $calculated['modo_tarifa'],
                'subtotal_usd' => $calculated['totales']['subtotal_usd'],
                'descuento_usd' => $calculated['totales']['descuento_usd'],
                'impuesto_iva_usd' => $calculated['totales']['impuesto_iva_usd'],
                'total_usd' => $calculated['totales']['total_usd'],
                'subtotal_ves' => $calculated['totales']['subtotal_ves'],
                'descuento_ves' => $calculated['totales']['descuento_ves'],
                'impuesto_iva_ves' => $calculated['totales']['impuesto_iva_ves'],
                'total_ves' => $calculated['totales']['total_ves'],
                'valido_hasta' => $validUntil,
                'notas' => $notes,
            ]);

            foreach ($calculated['lineas'] as $line) {
                $this->quoteRepo->insertQuoteLine($quoteId, $line);
            }

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'presupuesto.crear',
                entityType: 'presupuestos',
                entityId: $quoteId,
                before: null,
                after: [
                    'numero_presupuesto' => sprintf('P-%08d', $quoteId),
                    'total_usd' => $calculated['totales']['total_usd'],
                    'tasa_bcv' => $activeRate,
                    'valido_hasta' => $validUntil,
                ],
                ipAddress: $ip,
            );

            $this->pdo->commit();
            return $this->getQuoteDetail($quoteId);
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
    public function listQuotes(array $query): array
    {
        $rows = $this->quoteRepo->listQuotes(
            search: isset($query['q']) ? (string) $query['q'] : null,
            status: isset($query['estado']) ? (string) $query['estado'] : null,
            limit: (int) ($query['limite'] ?? 50),
        );

        $today = (new DateTimeImmutable('today'))->format('Y-m-d');
        return array_map(static fn(array $row): array => self::projectSummary($row, $today), $rows);
    }

    /**
     * @return array<string, mixed>
     */
    public function getQuoteDetail(int $quoteId): array
    {
        $header = $this->quoteRepo->findById($quoteId);
        if ($header === null) {
            throw new NotFoundException('Presupuesto no encontrado.');
        }

        $lines = $this->quoteRepo->findLines($quoteId);
        $today = (new DateTimeImmutable('today'))->format('Y-m-d');
        $summary = self::projectSummary($header, $today);

        $settings = $this->settingsRepo->getByKeys([
            'comercio.nombre',
            'comercio.rif',
            'comercio.direccion',
            'comercio.telefono',
        ]);

        $activeRateRow = $this->rateRepo->getActiveRate('USD');
        $currentRate = $activeRateRow !== null
            ? Decimal::roundHalfUp((string) $activeRateRow['tasa_ves'], Decimal::RATE_SCALE)
            : (string) $header['tasa_bcv'];

        $totalActualVes = Decimal::toVes((string) $header['total_usd'], $currentRate, Decimal::MONEY_SCALE);

        return array_merge($summary, [
            'comercio' => [
                'nombre' => (string) ($settings['comercio.nombre'] ?? 'Mostra'),
                'rif' => (string) ($settings['comercio.rif'] ?? ''),
                'direccion' => (string) ($settings['comercio.direccion'] ?? ''),
                'telefono' => $settings['comercio.telefono'] ?? null,
            ],
            'cliente' => $header['cliente_id'] !== null && $header['cliente_nombre'] !== null ? [
                'id' => (int) $header['cliente_id'],
                'tipo_documento' => (string) $header['cliente_tipo_documento'],
                'numero_documento' => (string) $header['cliente_numero_documento'],
                'documento_completo' => (string) $header['cliente_tipo_documento'] . '-' . (string) $header['cliente_numero_documento'],
                'nombre' => (string) $header['cliente_nombre'],
                'telefono' => $header['cliente_telefono'],
                'direccion' => $header['cliente_direccion'],
            ] : null,
            'recalculo_tasa_actual' => [
                'tasa_bcv_actual' => $currentRate,
                'total_ves_actual' => $totalActualVes,
                'tasa_cambio' => !Decimal::equals($currentRate, (string) $header['tasa_bcv'], Decimal::RATE_SCALE),
            ],
            'detalle' => array_map(static fn(array $l): array => [
                'id' => (int) $l['id'],
                'producto_id' => (int) $l['producto_id'],
                'sku_producto_historico' => (string) $l['sku_producto_historico'],
                'nombre_producto_historico' => (string) $l['nombre_producto_historico'],
                'cantidad' => (string) $l['cantidad'],
                'tarifa_precio' => (string) $l['tarifa_precio'],
                'precio_unitario_usd' => (string) $l['precio_unitario_usd'],
                'precio_unitario_ves' => (string) $l['precio_unitario_ves'],
                'descuento_usd' => (string) $l['descuento_usd'],
                'descuento_ves' => (string) $l['descuento_ves'],
                'tasa_impuesto_historico' => (string) $l['tasa_impuesto_historico'],
                'impuesto_iva_usd' => (string) $l['impuesto_iva_usd'],
                'impuesto_iva_ves' => (string) $l['impuesto_iva_ves'],
                'total_linea_usd' => (string) $l['total_linea_usd'],
                'total_linea_ves' => (string) $l['total_linea_ves'],
            ], $lines),
        ]);
    }

    /**
     * Prepara los productos frescos del catalogo para cargar un presupuesto al carrito POS en 1 clic.
     *
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function prepareForCart(int $quoteId, array $actor): array
    {
        $header = $this->quoteRepo->findById($quoteId);
        if ($header === null) {
            throw new NotFoundException('Presupuesto no encontrado.');
        }
        if ($header['estado'] === 'convertido') {
            throw new DomainException('Este presupuesto ya fue convertido en venta.', 409, 'QUOTE_ALREADY_CONVERTED');
        }
        if ($header['estado'] === 'anulado') {
            throw new DomainException('Este presupuesto esta anulado y no puede cargarse a caja.', 409, 'QUOTE_VOIDED');
        }

        $activeRateRow = $this->rateRepo->getActiveRate('USD');
        $activeRate = $activeRateRow !== null ? (string) $activeRateRow['tasa_ves'] : null;

        $lines = $this->quoteRepo->findLines($quoteId);
        $cartItems = [];
        $skipped = [];

        foreach ($lines as $line) {
            $productRow = $this->catalogRepo->findProductById((int) $line['producto_id']);
            if ($productRow === null || !(bool) $productRow['activo']) {
                $skipped[] = (string) $line['nombre_producto_historico'];
                continue;
            }
            $projected = CatalogService::projectProductForActor($productRow, $actor, $activeRate);
            $cartItems[] = [
                'product' => $projected,
                'cantidad' => (string) $line['cantidad'],
                'tarifa_forzada' => (string) $line['tarifa_precio'],
                'descuento_usd' => (string) $line['descuento_usd'],
            ];
        }

        if ($cartItems === []) {
            throw new DomainException('Ninguno de los productos de este presupuesto sigue activo en el catalogo.', 422, 'QUOTE_NO_ACTIVE_PRODUCTS');
        }

        $customer = null;
        if ($header['cliente_id'] !== null && $header['cliente_nombre'] !== null) {
            $customer = [
                'id' => (int) $header['cliente_id'],
                'tipo_documento' => (string) $header['cliente_tipo_documento'],
                'numero_documento' => (string) $header['cliente_numero_documento'],
                'documento_completo' => (string) $header['cliente_tipo_documento'] . '-' . (string) $header['cliente_numero_documento'],
                'nombre' => (string) $header['cliente_nombre'],
                'telefono' => $header['cliente_telefono'],
                'direccion' => $header['cliente_direccion'],
                'activo' => true,
            ];
        }

        return [
            'presupuesto_id' => (int) $header['id'],
            'numero_presupuesto' => (string) $header['numero_presupuesto'],
            'modo_tarifa' => $header['modo_tarifa'] === 'mixto' ? 'auto' : (string) $header['modo_tarifa'],
            'cliente' => $customer,
            'tasa_bcv_origen' => (string) $header['tasa_bcv'],
            'tasa_bcv_actual' => $activeRate,
            'items' => $cartItems,
            'productos_omitidos' => $skipped,
        ];
    }

    /**
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function voidQuote(int $quoteId, array $actor, string $ip): array
    {
        $header = $this->quoteRepo->findById($quoteId);
        if ($header === null) {
            throw new NotFoundException('Presupuesto no encontrado.');
        }
        if ($header['estado'] === 'convertido') {
            throw new DomainException('No puedes anular un presupuesto que ya fue facturado.', 409, 'QUOTE_ALREADY_CONVERTED');
        }
        if ($header['estado'] === 'anulado') {
            throw new DomainException('Este presupuesto ya esta anulado.', 409, 'QUOTE_VOIDED');
        }

        $this->quoteRepo->markVoided($quoteId);
        $this->auditLogger->record(
            userId: (int) $actor['id'],
            action: 'presupuesto.anular',
            entityType: 'presupuestos',
            entityId: $quoteId,
            before: ['estado' => $header['estado']],
            after: ['estado' => 'anulado'],
            ipAddress: $ip,
        );

        return $this->getQuoteDetail($quoteId);
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    public static function projectSummary(array $row, string $todayYmd): array
    {
        $rawState = (string) $row['estado'];
        $validUntil = (string) $row['valido_hasta'];
        $effectiveState = ($rawState === 'vigente' && $validUntil < $todayYmd) ? 'vencido' : $rawState;

        return [
            'id' => (int) $row['id'],
            'numero_presupuesto' => (string) $row['numero_presupuesto'],
            'usuario_nombre' => (string) $row['usuario_nombre'],
            'cliente_nombre' => $row['cliente_nombre'],
            'cliente_documento' => ($row['cliente_tipo_documento'] ?? null) !== null && ($row['cliente_numero_documento'] ?? null) !== null
                ? (string) $row['cliente_tipo_documento'] . '-' . (string) $row['cliente_numero_documento']
                : null,
            'tasa_bcv' => (string) $row['tasa_bcv'],
            'modo_tarifa' => (string) $row['modo_tarifa'],
            'subtotal_usd' => (string) $row['subtotal_usd'],
            'descuento_usd' => (string) $row['descuento_usd'],
            'impuesto_iva_usd' => (string) $row['impuesto_iva_usd'],
            'total_usd' => (string) $row['total_usd'],
            'subtotal_ves' => (string) $row['subtotal_ves'],
            'descuento_ves' => (string) $row['descuento_ves'],
            'impuesto_iva_ves' => (string) $row['impuesto_iva_ves'],
            'total_ves' => (string) $row['total_ves'],
            'valido_hasta' => $validUntil,
            'notas' => $row['notas'],
            'estado' => $effectiveState,
            'venta_id' => $row['venta_id'] !== null ? (int) $row['venta_id'] : null,
            'venta_numero' => $row['venta_numero'] ?? null,
            'convertido_en' => $row['convertido_en'],
            'creado_en' => (string) $row['creado_en'],
        ];
    }
}
