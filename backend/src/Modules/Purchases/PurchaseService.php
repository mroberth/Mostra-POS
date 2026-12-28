<?php

declare(strict_types=1);

namespace PosCore\Modules\Purchases;

use InvalidArgumentException;
use PDO;
use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\NotFoundException;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Core\Money\Decimal;
use PosCore\Core\Text\PhoneVe;
use PosCore\Modules\ExchangeRates\ExchangeRateRepository;
use PosCore\Modules\Inventory\InventoryRepository;
use Throwable;

final class PurchaseService
{
    public const array ALLOWED_DOC_TYPES = ['J', 'G', 'V', 'E', 'P'];

    public function __construct(
        private readonly PDO $pdo,
        private readonly PurchaseRepository $purchaseRepo,
        private readonly InventoryRepository $inventoryRepo,
        private readonly ExchangeRateRepository $rateRepo,
        private readonly AuditLogger $auditLogger,
    ) {}

    /**
     * @return list<array<string, mixed>>
     */
    public function listSuppliers(string $q = '', bool $onlyActive = false): array
    {
        return $this->purchaseRepo->listSuppliers(trim($q), $onlyActive);
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function createSupplier(array $payload, array $actor, string $ip): array
    {
        $data = self::validateSupplier($payload, null);
        if ($data['telefono'] !== null) {
            $owner = $this->purchaseRepo->findPhoneOwner((string) $data['telefono']);
            if ($owner !== null) {
                throw new DomainException(
                    $owner === 'cliente'
                        ? 'Ese número de teléfono ya está registrado en un cliente.'
                        : 'Ya existe un proveedor registrado con ese número de teléfono.',
                    409,
                    'DUPLICATE_PHONE',
                );
            }
        }
        $id = $this->purchaseRepo->createSupplier($data);
        $created = $this->purchaseRepo->findSupplierById($id);
        $this->auditLogger->record(
            userId: (int) $actor['id'],
            action: 'proveedor.crear',
            entityType: 'proveedores',
            entityId: $id,
            before: null,
            after: $created,
            ipAddress: $ip,
        );
        return $created ?? [];
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function updateSupplier(int $id, array $payload, array $actor, string $ip): array
    {
        $existing = $this->purchaseRepo->findSupplierById($id);
        if ($existing === null) {
            throw new NotFoundException('Proveedor no encontrado.');
        }
        $data = self::validateSupplier($payload, $existing);
        if ($data['telefono'] !== null) {
            $owner = $this->purchaseRepo->findPhoneOwner((string) $data['telefono'], excludeSupplierId: $id);
            if ($owner !== null) {
                throw new DomainException(
                    $owner === 'cliente'
                        ? 'Ese número de teléfono ya está registrado en un cliente.'
                        : 'Ya existe otro proveedor registrado con ese número de teléfono.',
                    409,
                    'DUPLICATE_PHONE',
                );
            }
        }
        $this->purchaseRepo->updateSupplier($id, $data);
        $updated = $this->purchaseRepo->findSupplierById($id);
        $this->auditLogger->record(
            userId: (int) $actor['id'],
            action: 'proveedor.actualizar',
            entityType: 'proveedores',
            entityId: $id,
            before: $existing,
            after: $updated,
            ipAddress: $ip,
        );
        return $updated ?? [];
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listPurchases(): array
    {
        return $this->purchaseRepo->listPurchases();
    }

    /**
     * @return array<string, mixed>
     */
    public function getPurchaseDetail(int $id): array
    {
        $purchase = $this->purchaseRepo->findPurchaseById($id);
        if ($purchase === null) {
            throw new NotFoundException('Compra no encontrada.');
        }
        return $purchase;
    }

    /**
     * Registra una factura de compra en transaccion atomica:
     * - Inserta entrada_compra en Kardex y actualiza niveles_inventario.
     * - Opcionalmente actualiza costo_usd y recalcula precio_detal_usd / precio_mayor_usd por margen %.
     *
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function createPurchase(array $payload, array $actor, string $ip): array
    {
        $supplierId = (int) ($payload['proveedor_id'] ?? 0);
        $invoiceNumber = trim((string) ($payload['numero_factura_proveedor'] ?? ''));
        $controlNumber = trim((string) ($payload['numero_control_proveedor'] ?? ''));
        $invoiceDate = trim((string) ($payload['fecha_factura'] ?? (new \DateTimeImmutable('today'))->format('Y-m-d')));
        $warehouseId = isset($payload['almacen_id']) && $payload['almacen_id'] !== '' ? (int) $payload['almacen_id'] : ($this->purchaseRepo->findDefaultWarehouseId() ?? 0);
        $notes = trim((string) ($payload['notas'] ?? ''));
        $updateCost = array_key_exists('actualizar_costo', $payload) ? (bool) $payload['actualizar_costo'] : true;
        $detalMarkupRaw = trim((string) ($payload['recargo_detal_porcentaje'] ?? ''));
        $mayorMarkupRaw = trim((string) ($payload['recargo_mayor_porcentaje'] ?? ''));
        $rawItems = is_array($payload['items'] ?? null) ? $payload['items'] : [];

        if ($supplierId <= 0 || $this->purchaseRepo->findSupplierById($supplierId) === null) {
            throw new NotFoundException('Proveedor no encontrado.');
        }
        if ($invoiceNumber === '' || mb_strlen($invoiceNumber) > 60) {
            throw new ValidationException('Ingresa el numero de factura del proveedor.');
        }
        if ($warehouseId <= 0) {
            throw new ValidationException('No hay un almacen activo disponible.');
        }
        if ($rawItems === []) {
            throw new ValidationException('Agrega al menos un producto a la compra.');
        }

        $activeRateRow = $this->rateRepo->getActiveRate('USD');
        if ($activeRateRow === null) {
            throw new DomainException('No hay tasa BCV vigente para registrar la compra.', 422, 'MISSING_EXCHANGE_RATE');
        }
        $bcvRate = Decimal::roundHalfUp((string) $activeRateRow['tasa_ves'], Decimal::RATE_SCALE);

        $productIds = [];
        foreach ($rawItems as $item) {
            $pid = (int) ($item['producto_id'] ?? 0);
            if ($pid <= 0) {
                throw new ValidationException('Cada linea debe referenciar un producto valido.');
            }
            $productIds[] = $pid;
        }
        $productsMap = $this->purchaseRepo->findProductsWithTax($productIds);

        $calcInputs = [];
        $preparedLines = [];
        $detalMarkup = $detalMarkupRaw !== '' ? str_replace(',', '.', $detalMarkupRaw) : null;
        $mayorMarkup = $mayorMarkupRaw !== '' ? str_replace(',', '.', $mayorMarkupRaw) : null;

        foreach ($rawItems as $item) {
            $pid = (int) $item['producto_id'];
            if (!isset($productsMap[$pid])) {
                throw new NotFoundException("Producto #{$pid} no encontrado.");
            }
            $qtyRaw = str_replace(',', '.', trim((string) ($item['cantidad'] ?? '')));
            $costRaw = str_replace(',', '.', trim((string) ($item['costo_unitario_usd'] ?? '')));
            if ($qtyRaw === '' || !Decimal::isPositive($qtyRaw, Decimal::QTY_SCALE)) {
                throw new ValidationException('Todas las cantidades deben ser mayores a 0.');
            }
            if ($costRaw === '' || !Decimal::isPositive($costRaw, Decimal::RATE_SCALE)) {
                throw new ValidationException('Todos los costos unitarios USD deben ser mayores a 0.');
            }
            $taxRate = (string) $productsMap[$pid]['impuesto_tasa'];
            $calcInputs[] = [
                'cantidad' => $qtyRaw,
                'costo_unitario_usd' => $costRaw,
                'tasa_impuesto' => $taxRate,
            ];
            $preparedLines[] = [
                'producto_id' => $pid,
                'cantidad' => Decimal::roundHalfUp($qtyRaw, Decimal::QTY_SCALE),
                'costo_unitario_usd' => Decimal::roundHalfUp($costRaw, Decimal::RATE_SCALE),
                'tasa_impuesto' => $taxRate,
            ];
        }

        $invoiceTotals = PurchaseCalculator::calculateInvoice($calcInputs, $bcvRate);

        $this->pdo->beginTransaction();
        try {
            $purchaseNo = $this->purchaseRepo->nextPurchaseNumber();
            $purchaseId = $this->purchaseRepo->insertPurchase([
                'numero_compra' => $purchaseNo,
                'numero_factura_proveedor' => $invoiceNumber,
                'numero_control_proveedor' => $controlNumber !== '' ? $controlNumber : null,
                'proveedor_id' => $supplierId,
                'almacen_id' => $warehouseId,
                'usuario_id' => (int) $actor['id'],
                'tasa_bcv' => $bcvRate,
                'fecha_factura' => $invoiceDate,
                'subtotal_usd' => $invoiceTotals['subtotal_usd'],
                'impuesto_iva_usd' => $invoiceTotals['impuesto_iva_usd'],
                'total_usd' => $invoiceTotals['total_usd'],
                'subtotal_ves' => $invoiceTotals['subtotal_ves'],
                'impuesto_iva_ves' => $invoiceTotals['impuesto_iva_ves'],
                'total_ves' => $invoiceTotals['total_ves'],
                'notas' => $notes !== '' ? mb_substr($notes, 0, 255) : null,
            ]);

            foreach ($preparedLines as $idx => $line) {
                $lt = $invoiceTotals['lineas'][$idx];
                $newDetal = ($detalMarkup !== null && Decimal::isPositive($detalMarkup, 2))
                    ? PurchaseCalculator::applyMarkup($line['costo_unitario_usd'], $detalMarkup)
                    : null;
                $newMayor = ($mayorMarkup !== null && Decimal::isPositive($mayorMarkup, 2))
                    ? PurchaseCalculator::applyMarkup($line['costo_unitario_usd'], $mayorMarkup)
                    : null;

                $this->purchaseRepo->insertPurchaseLine([
                    'compra_id' => $purchaseId,
                    'producto_id' => $line['producto_id'],
                    'cantidad' => $line['cantidad'],
                    'costo_unitario_usd' => $line['costo_unitario_usd'],
                    'tasa_impuesto' => $line['tasa_impuesto'],
                    'impuesto_iva_usd' => $lt['iva_usd'],
                    'total_linea_usd' => $lt['total_usd'],
                    'actualizo_costo' => $updateCost,
                    'nuevo_precio_detal_usd' => $newDetal,
                    'nuevo_precio_mayor_usd' => $newMayor,
                ]);

                // Entrada a Kardex atomica (entrada_compra)
                $currentStock = $this->inventoryRepo->lockAndGetStock($line['producto_id'], $warehouseId);
                $balanceAfter = Decimal::add($currentStock, $line['cantidad'], Decimal::QTY_SCALE);
                $this->inventoryRepo->updateStockLevel($line['producto_id'], $warehouseId, $balanceAfter);
                $this->inventoryRepo->insertMovement(
                    productId: $line['producto_id'],
                    warehouseId: $warehouseId,
                    movementType: 'entrada_compra',
                    quantityDelta: $line['cantidad'],
                    balanceAfter: $balanceAfter,
                    unitCostUsd: $line['costo_unitario_usd'],
                    refType: 'compra',
                    refId: $purchaseId,
                    note: sprintf('Compra %s (Fact. %s)', $purchaseNo, $invoiceNumber),
                    userId: (int) $actor['id'],
                );

                $this->purchaseRepo->updateProductPricesAfterPurchase(
                    $line['producto_id'],
                    $updateCost ? $line['costo_unitario_usd'] : null,
                    $newDetal,
                    $newMayor,
                );
            }

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'compra.crear',
                entityType: 'compras',
                entityId: $purchaseId,
                before: null,
                after: [
                    'numero_compra' => $purchaseNo,
                    'total_usd' => $invoiceTotals['total_usd'],
                    'lineas' => count($preparedLines),
                ],
                ipAddress: $ip,
            );
            $this->pdo->commit();
            return $this->getPurchaseDetail($purchaseId);
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed>|null $existing
     * @return array<string, mixed>
     */
    private static function validateSupplier(array $payload, ?array $existing): array
    {
        $docType = strtoupper(trim((string) ($payload['tipo_documento'] ?? $existing['tipo_documento'] ?? 'J')));
        $docNumber = preg_replace('/[^A-Za-z0-9]/', '', (string) ($payload['numero_documento'] ?? $existing['numero_documento'] ?? '')) ?? '';
        $name = trim((string) ($payload['nombre'] ?? $existing['nombre'] ?? ''));

        if (!in_array($docType, self::ALLOWED_DOC_TYPES, true) || $docNumber === '') {
            throw new ValidationException('Ingresa un tipo y numero de documento/RIF valido.');
        }
        if ($name === '' || mb_strlen($name) > 160) {
            throw new ValidationException('La razon social o nombre del proveedor es obligatorio.');
        }

        $phoneRaw = array_key_exists('telefono', $payload)
            ? trim((string) ($payload['telefono'] ?? ''))
            : (string) ($existing['telefono'] ?? '');
        $phone = null;
        if ($phoneRaw !== '') {
            try {
                $phone = PhoneVe::normalizeOptional($phoneRaw);
            } catch (InvalidArgumentException $e) {
                throw new ValidationException($e->getMessage(), ['telefono' => $e->getMessage()]);
            }
        }

        return [
            'tipo_documento' => $docType,
            'numero_documento' => strtoupper($docNumber),
            'nombre' => $name,
            'telefono' => $phone,
            'correo' => trim((string) ($payload['correo'] ?? $existing['correo'] ?? '')) ?: null,
            'direccion' => trim((string) ($payload['direccion'] ?? $existing['direccion'] ?? '')) ?: null,
            'notas' => trim((string) ($payload['notas'] ?? $existing['notas'] ?? '')) ?: null,
            'activo' => array_key_exists('activo', $payload) ? (bool) $payload['activo'] : (bool) ($existing['activo'] ?? true),
        ];
    }
}
