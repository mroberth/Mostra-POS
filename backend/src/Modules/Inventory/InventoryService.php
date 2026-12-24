<?php

declare(strict_types=1);

namespace PosCore\Modules\Inventory;

use InvalidArgumentException;
use PDO;
use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\NotFoundException;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Core\Money\Decimal;
use PosCore\Core\Text\SearchNormalizer;
use Throwable;

final class InventoryService
{
    public const string MAX_DECIMAL_12_3 = '999999999.999';
    public const string MAX_DECIMAL_14_4 = '9999999999.9999';

    public const array ALLOWED_MANUAL_TYPES = ['entrada_compra', 'entrada_manual', 'salida_manual', 'ajuste'];

    public const array ALLOWED_KARDEX_TYPES = [
        'venta',
        'anulacion_venta',
        'entrada_compra',
        'entrada_manual',
        'salida_manual',
        'entrada_traspaso',
        'salida_traspaso',
        'ajuste',
    ];

    public function __construct(
        private readonly PDO $pdo,
        private readonly InventoryRepository $repo,
        private readonly AuditLogger $auditLogger,
    ) {}

    /**
     * @return list<array<string, mixed>>
     */
    public function listWarehouses(bool $includeInactive = false): array
    {
        return $this->repo->listWarehouses($includeInactive);
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function createWarehouse(array $payload, array $actor, string $ip): array
    {
        $code = strtoupper(trim((string) ($payload['codigo'] ?? '')));
        $name = trim((string) ($payload['nombre'] ?? ''));
        $isDefault = (bool) ($payload['por_defecto'] ?? false);
        $active = array_key_exists('activo', $payload) ? (bool) $payload['activo'] : true;

        $errors = [];
        if ($code === '' || preg_match('/^[A-Z0-9_-]{2,30}$/', $code) !== 1) {
            $errors['codigo'] = 'Usa 2 a 30 caracteres (letras, numeros, guion o guion bajo).';
        }
        if ($name === '' || mb_strlen($name) > 100) {
            $errors['nombre'] = 'El nombre del almacen es obligatorio (maximo 100 caracteres).';
        }
        if ($isDefault && !$active) {
            $errors['activo'] = 'El almacen principal debe permanecer activo.';
        }
        if ($errors !== []) {
            throw new ValidationException('Revisa los datos del almacen.', $errors);
        }
        if ($this->repo->existsWarehouseCode($code)) {
            throw new DomainException('Ya existe un almacen con ese codigo.', 409, 'DUPLICATE_WAREHOUSE_CODE');
        }
        if ($this->repo->existsWarehouseName($name)) {
            throw new DomainException('Ya existe un almacen con ese nombre.', 409, 'DUPLICATE_WAREHOUSE_NAME');
        }

        $this->pdo->beginTransaction();
        try {
            if ($isDefault) {
                $this->repo->clearDefaultWarehouse();
            }
            $id = $this->repo->createWarehouse($code, $name, $isDefault, $active);
            $created = $this->repo->findWarehouseById($id);

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'almacen.crear',
                entityType: 'almacenes',
                entityId: $id,
                before: null,
                after: $created,
                ipAddress: $ip,
            );
            $this->pdo->commit();
            return $created ?? [];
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
    public function updateWarehouse(int $id, array $payload, array $actor, string $ip): array
    {
        $existing = $this->repo->findWarehouseById($id);
        if ($existing === null) {
            throw new NotFoundException('Almacen no encontrado.');
        }

        $code = strtoupper(trim((string) ($payload['codigo'] ?? $existing['codigo'])));
        $name = trim((string) ($payload['nombre'] ?? $existing['nombre']));
        $isDefault = array_key_exists('por_defecto', $payload) ? (bool) $payload['por_defecto'] : (bool) $existing['por_defecto'];
        $active = array_key_exists('activo', $payload) ? (bool) $payload['activo'] : (bool) $existing['activo'];

        $errors = [];
        if ($code === '' || preg_match('/^[A-Z0-9_-]{2,30}$/', $code) !== 1) {
            $errors['codigo'] = 'Usa 2 a 30 caracteres (letras, numeros, guion o guion bajo).';
        }
        if ($name === '' || mb_strlen($name) > 100) {
            $errors['nombre'] = 'El nombre del almacen es obligatorio (maximo 100 caracteres).';
        }
        if ($isDefault && !$active) {
            $errors['activo'] = 'El almacen principal debe permanecer activo.';
        }
        if ((bool) $existing['por_defecto'] && !$isDefault) {
            $errors['por_defecto'] = 'Para cambiar el almacen principal, marca otro almacen como principal.';
        }
        if ($errors !== []) {
            throw new ValidationException('Revisa los datos del almacen.', $errors);
        }
        if ($this->repo->existsWarehouseCode($code, excludeId: $id)) {
            throw new DomainException('Ya existe otro almacen con ese codigo.', 409, 'DUPLICATE_WAREHOUSE_CODE');
        }
        if ($this->repo->existsWarehouseName($name, excludeId: $id)) {
            throw new DomainException('Ya existe otro almacen con ese nombre.', 409, 'DUPLICATE_WAREHOUSE_NAME');
        }
        if ((bool) $existing['activo'] && !$active) {
            if ((bool) $existing['por_defecto']) {
                throw new DomainException('No puedes desactivar el almacen principal.', 409, 'DEFAULT_WAREHOUSE_REQUIRED');
            }
            if ($this->repo->countNonZeroStockByWarehouse($id) > 0) {
                throw new DomainException(
                    'No puedes desactivar un almacen con existencias distintas de cero. Traspasa el stock primero.',
                    409,
                    'WAREHOUSE_HAS_STOCK',
                );
            }
            if ($this->repo->countActiveTerminalsByWarehouse($id) > 0) {
                throw new DomainException(
                    'No puedes desactivar un almacen asignado a una terminal activa.',
                    409,
                    'WAREHOUSE_IN_USE',
                );
            }
        }

        $this->pdo->beginTransaction();
        try {
            if ($isDefault) {
                $this->repo->clearDefaultWarehouse();
            }
            $this->repo->updateWarehouse($id, $code, $name, $isDefault, $active);
            $updated = $this->repo->findWarehouseById($id);

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'almacen.actualizar',
                entityType: 'almacenes',
                entityId: $id,
                before: $existing,
                after: $updated,
                ipAddress: $ip,
            );
            $this->pdo->commit();
            return $updated ?? [];
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * @param array<string, mixed> $query
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function listStockLevels(array $query, array $actor): array
    {
        $rawQ = trim((string) ($query['q'] ?? ''));
        $normalizedQ = $rawQ !== '' ? SearchNormalizer::normalize($rawQ) : '';
        $warehouseId = isset($query['almacen_id']) && $query['almacen_id'] !== '' ? (int) $query['almacen_id'] : null;
        $onlyLow = in_array(strtolower((string) ($query['solo_bajo_minimo'] ?? '')), ['1', 'true'], true);
        $onlyNeg = in_array(strtolower((string) ($query['solo_negativos'] ?? '')), ['1', 'true'], true);
        $limit = max(1, min(200, (int) ($query['limite'] ?? 60)));
        $offset = max(0, (int) ($query['desplazamiento'] ?? 0));

        $result = $this->repo->listStockLevels([
            'q' => $normalizedQ,
            'almacen_id' => $warehouseId,
            'solo_bajo_minimo' => $onlyLow,
            'solo_negativos' => $onlyNeg,
            'limite' => $limit,
            'desplazamiento' => $offset,
        ]);

        $isAdmin = ($actor['rol_codigo'] ?? '') === 'admin';
        $items = array_map(
            static fn(array $row): array => self::projectStockRow($row, $isAdmin),
            $result['items'],
        );

        return [
            'items' => $items,
            'total' => $result['total'],
            'limite' => $limit,
            'desplazamiento' => $offset,
        ];
    }

    /**
     * @param array<string, mixed> $query
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function listKardex(array $query, array $actor): array
    {
        $productId = isset($query['producto_id']) && $query['producto_id'] !== '' ? (int) $query['producto_id'] : null;
        $warehouseId = isset($query['almacen_id']) && $query['almacen_id'] !== '' ? (int) $query['almacen_id'] : null;
        $movementTypeRaw = isset($query['tipo_movimiento']) ? trim((string) $query['tipo_movimiento']) : '';
        $movementType = null;
        if ($movementTypeRaw !== '') {
            if (!in_array($movementTypeRaw, self::ALLOWED_KARDEX_TYPES, true)) {
                throw new ValidationException('Tipo de movimiento de filtro invalido.', [
                    'tipo_movimiento' => 'Selecciona un tipo de movimiento valido.',
                ]);
            }
            $movementType = $movementTypeRaw;
        }
        $from = self::normalizeDateParam($query['desde'] ?? null);
        $to = self::normalizeDateParam($query['hasta'] ?? null);
        $limit = max(1, min(200, (int) ($query['limite'] ?? 60)));
        $offset = max(0, (int) ($query['desplazamiento'] ?? 0));

        $result = $this->repo->listKardex([
            'producto_id' => $productId,
            'almacen_id' => $warehouseId,
            'tipo_movimiento' => $movementType,
            'desde' => $from,
            'hasta' => $to,
            'limite' => $limit,
            'desplazamiento' => $offset,
        ]);

        $isAdmin = ($actor['rol_codigo'] ?? '') === 'admin';
        $items = array_map(
            static fn(array $row): array => self::projectKardexRow($row, $isAdmin),
            $result['items'],
        );

        return [
            'items' => $items,
            'total' => $result['total'],
            'limite' => $limit,
            'desplazamiento' => $offset,
        ];
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function registerMovement(array $payload, array $actor, string $ip): array
    {
        $productId = (int) ($payload['producto_id'] ?? 0);
        $warehouseId = (int) ($payload['almacen_id'] ?? 0);
        $type = trim((string) ($payload['tipo_movimiento'] ?? ''));
        $noteRaw = trim((string) ($payload['nota'] ?? ''));
        if (mb_strlen($noteRaw) > 255) {
            throw new ValidationException('La nota no puede superar 255 caracteres.', [
                'nota' => 'Maximo 255 caracteres.',
            ]);
        }
        $note = $noteRaw !== '' ? $noteRaw : null;
        $isAdmin = ($actor['rol_codigo'] ?? '') === 'admin';

        if (!in_array($type, self::ALLOWED_MANUAL_TYPES, true)) {
            throw new ValidationException('Tipo de movimiento invalido.', [
                'tipo_movimiento' => 'Usa entrada_compra, entrada_manual, salida_manual o ajuste.',
            ]);
        }

        $product = $this->repo->findProductBasic($productId);
        if ($product === null) {
            throw new NotFoundException('Producto no encontrado.');
        }
        if (!(bool) $product['activo']) {
            throw new DomainException('No se pueden registrar movimientos sobre un producto inactivo.', 422, 'INACTIVE_PRODUCT');
        }
        if (!(bool) $product['controla_inventario']) {
            throw new DomainException('Este producto no controla inventario.', 422, 'INVENTORY_NOT_TRACKED');
        }
        $warehouse = $this->repo->findWarehouseById($warehouseId);
        if ($warehouse === null || !$warehouse['activo']) {
            throw new NotFoundException('Almacen no encontrado o inactivo.');
        }

        $allowDecimal = (bool) $product['permite_cantidad_decimal'];
        $minAlert = null;
        if (array_key_exists('alerta_inventario_minimo', $payload) && trim((string) ($payload['alerta_inventario_minimo'] ?? '')) !== '') {
            $minAlert = self::parseDecimalQty((string) $payload['alerta_inventario_minimo'], 'alerta_inventario_minimo', $allowDecimal, true);
        }

        $purchaseCostUsd = null;
        if ($isAdmin && $type === 'entrada_compra' && isset($payload['costo_unitario_usd']) && trim((string) $payload['costo_unitario_usd']) !== '') {
            $purchaseCostUsd = self::parseStrictUnitCost((string) $payload['costo_unitario_usd']);
        }

        $currentProductCost = Decimal::roundHalfUp((string) $product['costo_usd'], Decimal::RATE_SCALE);
        $unitCostForKardex = $purchaseCostUsd ?? $currentProductCost;
        // Regla de negocio: reemplazar costo maestro solo si el nuevo costo es MAYOR al actual
        $updatedMasterCost = self::resolveHigherUnitCost($currentProductCost, $purchaseCostUsd);

        $this->pdo->beginTransaction();
        try {
            $currentStock = $this->repo->lockAndGetStock($productId, $warehouseId);

            if ($type === 'ajuste' && isset($payload['cantidad_contada']) && trim((string) $payload['cantidad_contada']) !== '') {
                $counted = self::parseDecimalQty((string) $payload['cantidad_contada'], 'cantidad_contada', $allowDecimal, true);
                $delta = Decimal::sub($counted, $currentStock, Decimal::QTY_SCALE);
                $balanceAfter = $counted;
            } else {
                $rawQty = (string) ($payload['cantidad'] ?? '');
                $qty = self::parseDecimalQty($rawQty, 'cantidad', $allowDecimal, allowZero: false, allowNegative: $type === 'ajuste');
                if ($type === 'salida_manual') {
                    if (Decimal::isNegative($qty, Decimal::QTY_SCALE)) {
                        throw new ValidationException('La cantidad de salida debe ser positiva.', ['cantidad' => 'Usa un valor positivo.']);
                    }
                    $delta = Decimal::sub('0.000', $qty, Decimal::QTY_SCALE);
                    self::assertSufficientOriginStock($currentStock, $qty, (string) $warehouse['codigo']);
                } elseif ($type === 'ajuste') {
                    $delta = $qty;
                } else {
                    if (Decimal::isNegative($qty, Decimal::QTY_SCALE)) {
                        throw new ValidationException('La cantidad de entrada debe ser positiva.', ['cantidad' => 'Usa un valor positivo.']);
                    }
                    $delta = $qty;
                }
                $balanceAfter = Decimal::add($currentStock, $delta, Decimal::QTY_SCALE);
            }

            if (Decimal::compare(ltrim($balanceAfter, '-'), self::MAX_DECIMAL_12_3, Decimal::QTY_SCALE) > 0) {
                throw new ValidationException('El saldo resultante excede el limite maximo permitido.', [
                    'cantidad' => 'El saldo final supera el limite permitido.',
                ]);
            }

            if (Decimal::isZero($delta, Decimal::QTY_SCALE)) {
                throw new DomainException('La variacion de inventario es cero; no hay cambios por registrar.', 422, 'ZERO_INVENTORY_DELTA');
            }

            $movementId = $this->repo->insertMovement(
                productId: $productId,
                warehouseId: $warehouseId,
                movementType: $type,
                quantityDelta: $delta,
                balanceAfter: $balanceAfter,
                unitCostUsd: $unitCostForKardex,
                refType: 'manual',
                refId: null,
                note: $note,
                userId: (int) $actor['id'],
            );

            $this->repo->updateStockLevel($productId, $warehouseId, $balanceAfter, $minAlert);
            if ($updatedMasterCost !== null) {
                $this->repo->updateProductCost($productId, $updatedMasterCost);
            }

            $afterAudit = [
                'movimiento_id' => $movementId,
                'producto_id' => $productId,
                'almacen_id' => $warehouseId,
                'tipo_movimiento' => $type,
                'saldo_anterior' => $currentStock,
                'variacion_cantidad' => $delta,
                'saldo_posterior' => $balanceAfter,
                'nota' => $note,
            ];

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'inventario.ajustar',
                entityType: 'movimientos_inventario',
                entityId: $movementId,
                before: ['cantidad' => $currentStock],
                after: $afterAudit,
                ipAddress: $ip,
            );

            $this->pdo->commit();

            return [
                'movimiento_id' => $movementId,
                'producto_id' => $productId,
                'almacen_id' => $warehouseId,
                'tipo_movimiento' => $type,
                'saldo_anterior' => $currentStock,
                'variacion_cantidad' => $delta,
                'saldo_posterior' => $balanceAfter,
            ];
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Traspaso atomico entre dos almacenes bloqueando filas en orden determinista para evitar deadlocks.
     *
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function transferStock(array $payload, array $actor, string $ip): array
    {
        $productId = (int) ($payload['producto_id'] ?? 0);
        $fromWarehouseId = (int) ($payload['almacen_origen_id'] ?? 0);
        $toWarehouseId = (int) ($payload['almacen_destino_id'] ?? 0);
        $noteRaw = trim((string) ($payload['nota'] ?? ''));
        if (mb_strlen($noteRaw) > 255) {
            throw new ValidationException('La nota no puede superar 255 caracteres.', [
                'nota' => 'Maximo 255 caracteres.',
            ]);
        }
        $note = $noteRaw !== '' ? $noteRaw : null;

        if ($fromWarehouseId <= 0 || $toWarehouseId <= 0 || $fromWarehouseId === $toWarehouseId) {
            throw new ValidationException('Selecciona dos almacenes distintos para realizar el traspaso.');
        }

        $product = $this->repo->findProductBasic($productId);
        if ($product === null) {
            throw new NotFoundException('Producto no encontrado.');
        }
        if (!(bool) $product['activo']) {
            throw new DomainException('No se puede traspasar un producto inactivo.', 422, 'INACTIVE_PRODUCT');
        }
        if (!(bool) $product['controla_inventario']) {
            throw new DomainException('Este producto no controla inventario.', 422, 'INVENTORY_NOT_TRACKED');
        }
        $fromWh = $this->repo->findWarehouseById($fromWarehouseId);
        $toWh = $this->repo->findWarehouseById($toWarehouseId);
        if ($fromWh === null || !$fromWh['activo'] || $toWh === null || !$toWh['activo']) {
            throw new NotFoundException('Almacen de origen o destino no encontrado o inactivo.');
        }

        $qty = self::parseDecimalQty(
            (string) ($payload['cantidad'] ?? ''),
            'cantidad',
            (bool) $product['permite_cantidad_decimal'],
            allowZero: false,
            allowNegative: false,
        );
        if (!Decimal::isPositive($qty, Decimal::QTY_SCALE)) {
            throw new ValidationException('La cantidad a traspasar debe ser mayor a cero.');
        }

        $unitCost = Decimal::roundHalfUp((string) $product['costo_usd'], Decimal::RATE_SCALE);

        $this->pdo->beginTransaction();
        try {
            // Bloqueo en orden ascendente de almacen_id para prevenir deadlocks
            $ids = [$fromWarehouseId, $toWarehouseId];
            sort($ids);
            $lockedBalances = [];
            foreach ($ids as $wid) {
                $lockedBalances[$wid] = $this->repo->lockAndGetStock($productId, $wid);
            }

            $fromBefore = $lockedBalances[$fromWarehouseId];
            $toBefore = $lockedBalances[$toWarehouseId];
            self::assertSufficientOriginStock($fromBefore, $qty, (string) $fromWh['codigo']);
            $fromAfter = Decimal::sub($fromBefore, $qty, Decimal::QTY_SCALE);
            $toAfter = Decimal::add($toBefore, $qty, Decimal::QTY_SCALE);
            if (Decimal::compare($toAfter, self::MAX_DECIMAL_12_3, Decimal::QTY_SCALE) > 0) {
                throw new ValidationException('El saldo resultante en destino excede el limite maximo permitido.', [
                    'cantidad' => 'El saldo final en destino supera el limite permitido.',
                ]);
            }

            $outNote = $note ?? sprintf('Traspaso hacia %s', (string) $toWh['codigo']);
            $inNote = $note ?? sprintf('Traspaso desde %s', (string) $fromWh['codigo']);

            $outMovId = $this->repo->insertMovement(
                productId: $productId,
                warehouseId: $fromWarehouseId,
                movementType: 'salida_traspaso',
                quantityDelta: Decimal::sub('0.000', $qty, Decimal::QTY_SCALE),
                balanceAfter: $fromAfter,
                unitCostUsd: $unitCost,
                refType: 'traspaso',
                refId: null,
                note: $outNote,
                userId: (int) $actor['id'],
            );
            $inMovId = $this->repo->insertMovement(
                productId: $productId,
                warehouseId: $toWarehouseId,
                movementType: 'entrada_traspaso',
                quantityDelta: $qty,
                balanceAfter: $toAfter,
                unitCostUsd: $unitCost,
                refType: 'traspaso',
                refId: $outMovId,
                note: $inNote,
                userId: (int) $actor['id'],
            );

            $this->repo->updateStockLevel($productId, $fromWarehouseId, $fromAfter);
            $this->repo->updateStockLevel($productId, $toWarehouseId, $toAfter);

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'inventario.traspasar',
                entityType: 'movimientos_inventario',
                entityId: $outMovId,
                before: ['origen' => $fromBefore, 'destino' => $toBefore],
                after: ['origen' => $fromAfter, 'destino' => $toAfter, 'cantidad' => $qty, 'entrada_id' => $inMovId],
                ipAddress: $ip,
            );

            $this->pdo->commit();

            return [
                'producto_id' => $productId,
                'cantidad' => $qty,
                'almacen_origen_id' => $fromWarehouseId,
                'saldo_origen_posterior' => $fromAfter,
                'almacen_destino_id' => $toWarehouseId,
                'saldo_destino_posterior' => $toAfter,
                'movimiento_salida_id' => $outMovId,
                'movimiento_entrada_id' => $inMovId,
            ];
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Proyeccion RBAC: nunca exponer costo_usd ni valorizacion a roles distintos de admin.
     *
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    public static function projectStockRow(array $row, bool $isAdmin): array
    {
        $qty = (string) $row['cantidad'];
        $minAlert = (string) $row['alerta_inventario_minimo'];

        $item = [
            'producto_id' => (int) $row['producto_id'],
            'sku' => (string) $row['sku'],
            'codigo_barras' => $row['codigo_barras'],
            'nombre' => (string) $row['nombre'],
            'unidad_medida' => (string) $row['unidad_medida'],
            'permite_cantidad_decimal' => (bool) $row['permite_cantidad_decimal'],
            'categoria_nombre' => $row['categoria_nombre'],
            'almacen_id' => (int) $row['almacen_id'],
            'almacen_codigo' => (string) $row['almacen_codigo'],
            'almacen_nombre' => (string) $row['almacen_nombre'],
            'cantidad' => $qty,
            'alerta_inventario_minimo' => $minAlert,
            'bajo_minimo' => Decimal::lessThanOrEqual($qty, $minAlert, Decimal::QTY_SCALE),
            'negativo' => Decimal::isNegative($qty, Decimal::QTY_SCALE),
            'actualizado_en' => $row['actualizado_en'],
        ];

        if ($isAdmin) {
            $costUsd = (string) $row['costo_usd'];
            $item['costo_usd'] = $costUsd;
            $item['valor_inventario_usd'] = Decimal::isPositive($qty, Decimal::QTY_SCALE)
                ? Decimal::mul($qty, $costUsd, Decimal::MONEY_SCALE)
                : '0.00';
        }

        return $item;
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    public static function projectKardexRow(array $row, bool $isAdmin): array
    {
        $item = [
            'id' => (int) $row['id'],
            'producto_id' => (int) $row['producto_id'],
            'sku' => (string) $row['sku'],
            'producto_nombre' => (string) $row['producto_nombre'],
            'unidad_medida' => (string) $row['unidad_medida'],
            'almacen_id' => (int) $row['almacen_id'],
            'almacen_codigo' => (string) $row['almacen_codigo'],
            'almacen_nombre' => (string) $row['almacen_nombre'],
            'tipo_movimiento' => (string) $row['tipo_movimiento'],
            'variacion_cantidad' => (string) $row['variacion_cantidad'],
            'saldo_posterior' => (string) $row['saldo_posterior'],
            'tipo_referencia' => $row['tipo_referencia'],
            'referencia_id' => $row['referencia_id'] !== null ? (int) $row['referencia_id'] : null,
            'nota' => $row['nota'],
            'usuario_nombre' => (string) $row['usuario_nombre'],
            'creado_en' => (string) $row['creado_en'],
        ];

        if ($isAdmin) {
            $item['costo_unitario_usd'] = (string) $row['costo_unitario_usd'];
        }

        return $item;
    }

    public static function assertSufficientOriginStock(
        string $availableStock,
        string $outboundQty,
        string $warehouseCode,
    ): void {
        if (Decimal::compare($outboundQty, $availableStock, Decimal::QTY_SCALE) > 0) {
            throw new DomainException(
                sprintf(
                    'Stock insuficiente en %s (disponible: %s, solicitado: %s).',
                    $warehouseCode,
                    $availableStock,
                    $outboundQty,
                ),
                409,
                'INSUFFICIENT_STOCK',
                [
                    'almacen_codigo' => $warehouseCode,
                    'disponible' => $availableStock,
                    'solicitado' => $outboundQty,
                ],
            );
        }
    }

    /**
     * Regla de negocio: en compras, reemplazar el costo maestro solo si el nuevo costo es MAYOR al actual.
     */
    public static function resolveHigherUnitCost(string $currentCost, ?string $purchaseCost): ?string
    {
        if ($purchaseCost === null) {
            return null;
        }
        $current = Decimal::roundHalfUp($currentCost, Decimal::RATE_SCALE);
        $incoming = Decimal::roundHalfUp($purchaseCost, Decimal::RATE_SCALE);
        if (Decimal::compare($incoming, $current, Decimal::RATE_SCALE) > 0) {
            return $incoming;
        }
        return null;
    }

    public static function parseStrictUnitCost(string $raw): string
    {
        $trimmed = trim($raw);
        if (
            (str_contains($trimmed, '.') && str_contains($trimmed, ','))
            || substr_count($trimmed, '.') > 1
            || substr_count($trimmed, ',') > 1
        ) {
            throw new ValidationException('Usa un solo punto o coma decimal, sin separador de miles.', [
                'costo_unitario_usd' => 'Usa un solo punto o coma decimal.',
            ]);
        }

        $normalized = str_replace(',', '.', $trimmed);
        try {
            Decimal::validateDecimal($normalized);
        } catch (InvalidArgumentException) {
            throw new ValidationException('Costo unitario en USD invalido.', [
                'costo_unitario_usd' => 'Ingresa un monto numerico valido.',
            ]);
        }

        if (str_contains($normalized, '.')) {
            $parts = explode('.', $normalized, 2);
            if (strlen($parts[1]) > Decimal::RATE_SCALE) {
                throw new ValidationException('Maximo 4 decimales para el costo unitario.', [
                    'costo_unitario_usd' => 'Ingresa maximo 4 decimales.',
                ]);
            }
        }

        $cost = Decimal::roundHalfUp($normalized, Decimal::RATE_SCALE);
        if (Decimal::isNegative($cost, Decimal::RATE_SCALE)) {
            throw new ValidationException('El costo unitario en USD no puede ser negativo.', [
                'costo_unitario_usd' => 'El costo no puede ser negativo.',
            ]);
        }
        if (Decimal::compare($cost, self::MAX_DECIMAL_14_4, Decimal::RATE_SCALE) > 0) {
            throw new ValidationException('El costo unitario supera el limite maximo permitido.', [
                'costo_unitario_usd' => 'Supera el limite maximo permitido.',
            ]);
        }

        return $cost;
    }

    public static function parseDecimalQty(
        string $raw,
        string $field,
        bool $allowDecimal,
        bool $allowZero = false,
        bool $allowNegative = false,
    ): string {
        $trimmed = trim($raw);
        if ($trimmed === '') {
            throw new ValidationException('Ingresa una cantidad numerica valida.', [$field => 'Cantidad obligatoria.']);
        }
        if (
            (str_contains($trimmed, '.') && str_contains($trimmed, ','))
            || substr_count($trimmed, '.') > 1
            || substr_count($trimmed, ',') > 1
        ) {
            throw new ValidationException('Usa un solo punto o coma decimal, sin separador de miles.', [
                $field => 'Usa un solo punto o coma decimal.',
            ]);
        }

        $normalized = str_replace(',', '.', $trimmed);
        try {
            Decimal::validateDecimal($normalized);
        } catch (InvalidArgumentException) {
            throw new ValidationException('Ingresa una cantidad numerica valida.', [$field => 'Cantidad invalida.']);
        }

        // Validar decimales sobre el texto original (evita que "1.0004" se redondee a 1 en productos enteros)
        if (str_contains($normalized, '.')) {
            $parts = explode('.', $normalized, 2);
            $frac = $parts[1];
            if (strlen($frac) > Decimal::QTY_SCALE) {
                throw new ValidationException('Ingresa maximo 3 decimales.', [$field => 'Maximo 3 decimales.']);
            }
            if (!$allowDecimal && rtrim($frac, '0') !== '') {
                throw new ValidationException('Este producto no permite cantidades decimales.', [$field => 'Usa numeros enteros.']);
            }
        }

        $qty = Decimal::roundHalfUp($normalized, Decimal::QTY_SCALE);
        if (Decimal::compare(ltrim($qty, '-'), self::MAX_DECIMAL_12_3, Decimal::QTY_SCALE) > 0) {
            throw new ValidationException('La cantidad supera el limite maximo permitido.', [$field => 'Supera el limite permitido.']);
        }
        if (!$allowZero && Decimal::isZero($qty, Decimal::QTY_SCALE)) {
            throw new ValidationException('La cantidad no puede ser cero.', [$field => 'Ingresa una cantidad distinta de cero.']);
        }
        if (!$allowNegative && Decimal::isNegative($qty, Decimal::QTY_SCALE)) {
            throw new ValidationException('La cantidad no puede ser negativa.', [$field => 'Usa un valor positivo.']);
        }

        return $qty;
    }

    private static function normalizeDateParam(mixed $raw): ?string
    {
        if (!is_string($raw)) {
            return null;
        }
        $trimmed = trim($raw);
        return preg_match('/^\d{4}-\d{2}-\d{2}$/', $trimmed) === 1 ? $trimmed : null;
    }
}
