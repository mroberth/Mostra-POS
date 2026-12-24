<?php

declare(strict_types=1);

namespace PosCore\Modules\Catalog;

use InvalidArgumentException;
use PDO;
use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\NotFoundException;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Core\Media\WebpImageProcessor;
use PosCore\Core\Money\Decimal;
use PosCore\Core\Text\SearchNormalizer;
use PosCore\Modules\ExchangeRates\ExchangeRateRepository;
use Throwable;

final class CatalogService
{
    public function __construct(
        private readonly PDO $pdo,
        private readonly CatalogRepository $catalogRepo,
        private readonly ExchangeRateRepository $rateRepo,
        private readonly AuditLogger $auditLogger,
        private readonly WebpImageProcessor $imageProcessor,
    ) {}

    /**
     * @return list<array<string, mixed>>
     */
    public function listCategories(bool $includeInactive = false): array
    {
        return $this->catalogRepo->listCategories($includeInactive);
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function createCategory(array $payload, array $actor, string $ip): array
    {
        $name = trim((string) ($payload['nombre'] ?? ''));
        $parentId = isset($payload['categoria_padre_id']) && $payload['categoria_padre_id'] !== '' && $payload['categoria_padre_id'] !== null
            ? (int) $payload['categoria_padre_id']
            : null;
        $order = (int) ($payload['orden'] ?? 0);
        $active = array_key_exists('activo', $payload) ? (bool) $payload['activo'] : true;

        $errors = [];
        if ($name === '' || mb_strlen($name) > 120) {
            $errors['nombre'] = 'El nombre de la categoria es obligatorio (maximo 120 caracteres).';
        } elseif ($this->catalogRepo->existsCategoryByName($name)) {
            throw new DomainException('Ya existe una categoria con ese nombre.', 409, 'DUPLICATE_CATEGORY');
        }
        if ($parentId !== null && $this->catalogRepo->findCategoryById($parentId) === null) {
            $errors['categoria_padre_id'] = 'La categoria padre seleccionada no existe.';
        }
        if ($errors !== []) {
            throw new ValidationException('Revisa los datos de la categoria.', $errors);
        }

        $this->pdo->beginTransaction();
        try {
            $id = $this->catalogRepo->createCategory([
                'categoria_padre_id' => $parentId,
                'nombre' => $name,
                'orden' => $order,
                'activo' => $active,
            ]);
            $created = $this->catalogRepo->findCategoryById($id);

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'categoria.crear',
                entityType: 'categorias',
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
    public function updateCategory(int $id, array $payload, array $actor, string $ip): array
    {
        $existing = $this->catalogRepo->findCategoryById($id);
        if ($existing === null) {
            throw new NotFoundException('Categoria no encontrada.');
        }

        $name = trim((string) ($payload['nombre'] ?? $existing['nombre']));
        $parentId = array_key_exists('categoria_padre_id', $payload)
            ? ($payload['categoria_padre_id'] !== '' && $payload['categoria_padre_id'] !== null ? (int) $payload['categoria_padre_id'] : null)
            : $existing['categoria_padre_id'];
        $order = array_key_exists('orden', $payload) ? (int) $payload['orden'] : (int) $existing['orden'];
        $active = array_key_exists('activo', $payload) ? (bool) $payload['activo'] : (bool) $existing['activo'];

        $errors = [];
        if ($name === '' || mb_strlen($name) > 120) {
            $errors['nombre'] = 'El nombre de la categoria es obligatorio (maximo 120 caracteres).';
        } elseif ($this->catalogRepo->existsCategoryByName($name, excludeId: $id)) {
            throw new DomainException('Ya existe otra categoria con ese nombre.', 409, 'DUPLICATE_CATEGORY');
        }
        if ($parentId === $id) {
            $errors['categoria_padre_id'] = 'Una categoria no puede ser padre de si misma.';
        } elseif ($parentId !== null) {
            if ($this->catalogRepo->findCategoryById($parentId) === null) {
                $errors['categoria_padre_id'] = 'La categoria padre seleccionada no existe.';
            } elseif ($this->wouldCreateCategoryCycle($id, $parentId)) {
                $errors['categoria_padre_id'] = 'Esa relacion crearia un ciclo en las categorias.';
            }
        }
        if ($errors !== []) {
            throw new ValidationException('Revisa los datos de la categoria.', $errors);
        }

        $this->pdo->beginTransaction();
        try {
            $this->catalogRepo->updateCategory($id, [
                'categoria_padre_id' => $parentId,
                'nombre' => $name,
                'orden' => $order,
                'activo' => $active,
            ]);
            $updated = $this->catalogRepo->findCategoryById($id);

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'categoria.actualizar',
                entityType: 'categorias',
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
     * @param array<string, mixed> $queryParams
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function listProducts(array $queryParams, array $actor): array
    {
        $rawQ = trim((string) ($queryParams['q'] ?? ''));
        $normalizedQ = $rawQ !== '' ? SearchNormalizer::normalize($rawQ) : '';

        $categoryId = isset($queryParams['categoria_id']) && $queryParams['categoria_id'] !== ''
            ? (int) $queryParams['categoria_id']
            : null;

        $activeFilter = null;
        if (isset($queryParams['activo']) && $queryParams['activo'] !== '') {
            $val = strtolower(trim((string) $queryParams['activo']));
            if (in_array($val, ['1', 'true'], true)) {
                $activeFilter = true;
            } elseif (in_array($val, ['0', 'false'], true)) {
                $activeFilter = false;
            }
        }

        $limit = max(1, min(200, (int) ($queryParams['limite'] ?? 50)));
        $offset = max(0, (int) ($queryParams['desplazamiento'] ?? 0));

        $result = $this->catalogRepo->searchProducts([
            'q' => $normalizedQ,
            'categoria_id' => $categoryId,
            'activo' => $activeFilter,
            'limite' => $limit,
            'desplazamiento' => $offset,
        ]);

        $activeRate = $this->rateRepo->getActiveRate('USD');
        $bcvRate = $activeRate !== null ? (string) $activeRate['tasa_ves'] : null;

        $items = array_map(
            static fn(array $product): array => self::projectProductForActor($product, $actor, $bcvRate),
            $result['items'],
        );

        return [
            'items' => $items,
            'total' => $result['total'],
            'tasa_bcv_vigente' => $bcvRate,
            'limite' => $limit,
            'desplazamiento' => $offset,
        ];
    }

    /**
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function getProduct(int $id, array $actor): array
    {
        $product = $this->catalogRepo->findProductById($id);
        if ($product === null) {
            throw new NotFoundException('Producto no encontrado.');
        }

        $activeRate = $this->rateRepo->getActiveRate('USD');
        $bcvRate = $activeRate !== null ? (string) $activeRate['tasa_ves'] : null;

        return self::projectProductForActor($product, $actor, $bcvRate);
    }

    /**
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function findByCode(string $code, array $actor): array
    {
        $trimmed = trim($code);
        if ($trimmed === '') {
            throw new ValidationException('Ingresa un codigo de barras o SKU para buscar.');
        }

        $product = $this->catalogRepo->findProductByCode($trimmed);
        if ($product === null) {
            throw new NotFoundException('No existe un producto activo con ese codigo.');
        }

        $activeRate = $this->rateRepo->getActiveRate('USD');
        $bcvRate = $activeRate !== null ? (string) $activeRate['tasa_ves'] : null;

        return self::projectProductForActor($product, $actor, $bcvRate);
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function createProduct(array $payload, array $actor, string $ip): array
    {
        $isAdmin = self::isAdmin($actor);
        $data = $this->validateProductPayload($payload, existing: null, isAdmin: $isAdmin);

        if ($this->catalogRepo->existsSku($data['sku'])) {
            throw new DomainException('Ya existe un producto registrado con ese SKU.', 409, 'DUPLICATE_SKU');
        }
        if ($this->catalogRepo->existsSkuAsOtherBarcode($data['sku'])) {
            throw new DomainException('Ese SKU coincide con el codigo de barras de otro producto.', 409, 'DUPLICATE_SKU');
        }
        if ($data['codigo_barras'] !== null) {
            if ($this->catalogRepo->existsBarcode($data['codigo_barras'])) {
                throw new DomainException('Ya existe un producto con ese codigo de barras.', 409, 'DUPLICATE_BARCODE');
            }
            if ($this->catalogRepo->existsBarcodeAsOtherSku($data['codigo_barras'])) {
                throw new DomainException('Ese codigo de barras coincide con el SKU de otro producto.', 409, 'DUPLICATE_BARCODE');
            }
        }

        $this->pdo->beginTransaction();
        try {
            $productId = $this->catalogRepo->createProduct($data);
            $defaultWarehouseId = $this->catalogRepo->findDefaultWarehouseId();
            if ($defaultWarehouseId !== null) {
                $this->catalogRepo->initializeStockLevel($productId, $defaultWarehouseId, $data['alerta_inventario_minimo']);
            }

            $created = $this->catalogRepo->findProductById($productId);

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'producto.crear',
                entityType: 'productos',
                entityId: $productId,
                before: null,
                after: $created,
                ipAddress: $ip,
            );
            $this->pdo->commit();

            $activeRate = $this->rateRepo->getActiveRate('USD');
            $bcvRate = $activeRate !== null ? (string) $activeRate['tasa_ves'] : null;

            return self::projectProductForActor($created ?? [], $actor, $bcvRate);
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
    public function updateProduct(int $id, array $payload, array $actor, string $ip): array
    {
        $existing = $this->catalogRepo->findProductById($id);
        if ($existing === null) {
            throw new NotFoundException('Producto no encontrado.');
        }

        $isAdmin = self::isAdmin($actor);
        $data = $this->validateProductPayload($payload, existing: $existing, isAdmin: $isAdmin);

        if ($this->catalogRepo->existsSku($data['sku'], excludeId: $id)) {
            throw new DomainException('Ya existe otro producto con ese SKU.', 409, 'DUPLICATE_SKU');
        }
        if ($this->catalogRepo->existsSkuAsOtherBarcode($data['sku'], excludeId: $id)) {
            throw new DomainException('Ese SKU coincide con el codigo de barras de otro producto.', 409, 'DUPLICATE_SKU');
        }
        if ($data['codigo_barras'] !== null) {
            if ($this->catalogRepo->existsBarcode($data['codigo_barras'], excludeId: $id)) {
                throw new DomainException('Ya existe otro producto con ese codigo de barras.', 409, 'DUPLICATE_BARCODE');
            }
            if ($this->catalogRepo->existsBarcodeAsOtherSku($data['codigo_barras'], excludeId: $id)) {
                throw new DomainException('Ese codigo de barras coincide con el SKU de otro producto.', 409, 'DUPLICATE_BARCODE');
            }
        }

        $this->pdo->beginTransaction();
        try {
            $this->catalogRepo->updateProduct($id, $data);
            $defaultWarehouseId = $this->catalogRepo->findDefaultWarehouseId();
            if ($defaultWarehouseId !== null) {
                $this->catalogRepo->upsertStockAlert($id, $defaultWarehouseId, $data['alerta_inventario_minimo']);
            }
            $updated = $this->catalogRepo->findProductById($id);

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'producto.actualizar',
                entityType: 'productos',
                entityId: $id,
                before: $existing,
                after: $updated,
                ipAddress: $ip,
            );
            $this->pdo->commit();

            $activeRate = $this->rateRepo->getActiveRate('USD');
            $bcvRate = $activeRate !== null ? (string) $activeRate['tasa_ves'] : null;

            return self::projectProductForActor($updated ?? [], $actor, $bcvRate);
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * @param array<string, mixed> $files
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function uploadProductImage(int $productId, array $files, array $actor, string $ip): array
    {
        $existing = $this->catalogRepo->findProductById($productId);
        if ($existing === null) {
            throw new NotFoundException('Producto no encontrado.');
        }

        $imageFile = isset($files['image']) && is_array($files['image']) ? $files['image'] : null;
        $thumbFile = isset($files['thumb']) && is_array($files['thumb']) ? $files['thumb'] : null;
        $largeFile = isset($files['large']) && is_array($files['large']) ? $files['large'] : null;

        $stored = $this->imageProcessor->storeProductVariants(
            folder: 'productos',
            imageFile: $imageFile,
            thumbFile: $thumbFile,
            largeFile: $largeFile,
        );

        $this->pdo->beginTransaction();
        try {
            $this->catalogRepo->updateProductImages(
                id: $productId,
                thumbPath: $stored['thumb_path'],
                largePath: $stored['large_path'],
            );
            $updated = $this->catalogRepo->findProductById($productId);

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'producto.imagen',
                entityType: 'productos',
                entityId: $productId,
                before: [
                    'ruta_imagen_miniatura' => $existing['ruta_imagen_miniatura'],
                    'ruta_imagen_grande' => $existing['ruta_imagen_grande'],
                ],
                after: [
                    'ruta_imagen_miniatura' => $stored['thumb_path'],
                    'ruta_imagen_grande' => $stored['large_path'],
                ],
                ipAddress: $ip,
            );
            $this->pdo->commit();
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            $this->imageProcessor->deleteRelativePath($stored['thumb_path']);
            $this->imageProcessor->deleteRelativePath($stored['large_path']);
            throw $e;
        }

        if ($existing['ruta_imagen_miniatura'] !== $stored['thumb_path']) {
            $this->imageProcessor->deleteRelativePath(is_string($existing['ruta_imagen_miniatura']) ? $existing['ruta_imagen_miniatura'] : null);
        }
        if ($existing['ruta_imagen_grande'] !== $stored['large_path']) {
            $this->imageProcessor->deleteRelativePath(is_string($existing['ruta_imagen_grande']) ? $existing['ruta_imagen_grande'] : null);
        }

        $activeRate = $this->rateRepo->getActiveRate('USD');
        $bcvRate = $activeRate !== null ? (string) $activeRate['tasa_ves'] : null;

        return self::projectProductForActor($updated ?? [], $actor, $bcvRate);
    }

    /**
     * Proyeccion RBAC obligatoria en Backend (AGENTS.md Seccion 2):
     * Nunca incluir costo_usd ni margenes si el rol autenticado no es 'admin'.
     *
     * @param array<string, mixed> $product
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public static function projectProductForActor(
        array $product,
        array $actor,
        ?string $bcvRate,
    ): array {
        $projected = $product;

        $isFixedVes = (bool) ($projected['es_precio_fijo_ves'] ?? false);
        $fixedPriceVes = $projected['precio_fijo_ves'] ?? null;
        $retailUsd = (string) ($projected['precio_detal_usd'] ?? '0.0000');
        $wholesaleUsd = $projected['precio_mayor_usd'] ?? null;

        if ($isFixedVes && is_string($fixedPriceVes)) {
            $projected['precio_detal_ves'] = Decimal::roundHalfUp($fixedPriceVes, Decimal::MONEY_SCALE);
            $projected['precio_mayor_ves'] = null;
        } elseif ($bcvRate !== null && Decimal::isPositive($bcvRate, Decimal::RATE_SCALE)) {
            $projected['precio_detal_ves'] = Decimal::toVes($retailUsd, $bcvRate, Decimal::MONEY_SCALE);
            $projected['precio_mayor_ves'] = is_string($wholesaleUsd)
                ? Decimal::toVes($wholesaleUsd, $bcvRate, Decimal::MONEY_SCALE)
                : null;
        } else {
            $projected['precio_detal_ves'] = null;
            $projected['precio_mayor_ves'] = null;
        }

        if (!self::isAdmin($actor)) {
            unset(
                $projected['costo_usd'],
                $projected['margen_detal_porcentaje'],
                $projected['recargo_detal_porcentaje'],
                $projected['margen_venta_detal_porcentaje'],
            );
        } else {
            $costUsd = (string) ($projected['costo_usd'] ?? '0.0000');
            if (Decimal::isPositive($costUsd, Decimal::RATE_SCALE) && Decimal::isPositive($retailUsd, Decimal::RATE_SCALE)) {
                $profit = Decimal::sub($retailUsd, $costUsd, Decimal::RATE_SCALE);
                // Recargo sobre costo (markup): (venta - costo) / costo * 100
                $markup = Decimal::mul(Decimal::div($profit, $costUsd, 6), '100', 2);
                // Margen bruto sobre venta: (venta - costo) / venta * 100
                $grossMargin = Decimal::mul(Decimal::div($profit, $retailUsd, 6), '100', 2);
                $projected['margen_detal_porcentaje'] = $markup;
                $projected['recargo_detal_porcentaje'] = $markup;
                $projected['margen_venta_detal_porcentaje'] = $grossMargin;
            } else {
                $projected['margen_detal_porcentaje'] = null;
                $projected['recargo_detal_porcentaje'] = null;
                $projected['margen_venta_detal_porcentaje'] = null;
            }
        }

        return $projected;
    }

    /**
     * Resuelve el precio unitario efectivo USD segun tarifa (detal vs mayor) usando bcmath.
     *
     * @param array<string, mixed> $product
     * @return array{tarifa: 'detal'|'mayor', precio_unitario_usd: string}
     */
    public static function resolveUnitPriceUsd(
        array $product,
        string $quantity,
        string $forcedMode = 'auto',
    ): array {
        Decimal::validateDecimal($quantity);

        $retailUsd = Decimal::roundHalfUp((string) ($product['precio_detal_usd'] ?? '0.0000'), Decimal::RATE_SCALE);
        $wholesaleUsd = isset($product['precio_mayor_usd']) && is_string($product['precio_mayor_usd'])
            ? Decimal::roundHalfUp($product['precio_mayor_usd'], Decimal::RATE_SCALE)
            : null;
        $minWholesaleQty = isset($product['cantidad_minima_mayor']) && is_string($product['cantidad_minima_mayor'])
            ? Decimal::roundHalfUp($product['cantidad_minima_mayor'], Decimal::QTY_SCALE)
            : null;

        if ($forcedMode === 'mayor' && $wholesaleUsd !== null) {
            return ['tarifa' => 'mayor', 'precio_unitario_usd' => $wholesaleUsd];
        }

        if (
            $forcedMode === 'auto'
            && $wholesaleUsd !== null
            && $minWholesaleQty !== null
            && Decimal::isPositive($minWholesaleQty, Decimal::QTY_SCALE)
            && Decimal::greaterThanOrEqual($quantity, $minWholesaleQty, Decimal::QTY_SCALE)
        ) {
            return ['tarifa' => 'mayor', 'precio_unitario_usd' => $wholesaleUsd];
        }

        return ['tarifa' => 'detal', 'precio_unitario_usd' => $retailUsd];
    }

    /**
     * @param array<string, mixed> $actor
     */
    private static function isAdmin(array $actor): bool
    {
        return ($actor['rol_codigo'] ?? '') === 'admin';
    }

    private function wouldCreateCategoryCycle(int $categoryId, int $newParentId): bool
    {
        $visited = [$categoryId => true];
        $currentId = $newParentId;
        while ($currentId !== null) {
            if (isset($visited[$currentId])) {
                return true;
            }
            $visited[$currentId] = true;
            $parent = $this->catalogRepo->findCategoryById($currentId);
            if ($parent === null) {
                return false;
            }
            $currentId = $parent['categoria_padre_id'];
        }
        return false;
    }

    public const MAX_DECIMAL_14_4 = '9999999999.9999';
    public const MAX_DECIMAL_12_3 = '999999999.999';

    /**
     * @param array<string, string> $errors
     */
    public static function parseStrictDecimal(
        mixed $raw,
        string $field,
        int $scale,
        string $maxValue,
        string $invalidMessage,
        array &$errors,
        bool $mustBePositive = false,
    ): string {
        $trimmed = trim((string) $raw);
        if ($trimmed === '') {
            $errors[$field] = $invalidMessage;
            return Decimal::roundHalfUp('0', $scale);
        }

        // Rechazar separadores ambiguos (ej. "1.500,00" o "1,500.00")
        if (
            (str_contains($trimmed, '.') && str_contains($trimmed, ','))
            || substr_count($trimmed, '.') > 1
            || substr_count($trimmed, ',') > 1
        ) {
            $errors[$field] = 'Usa un solo punto o coma decimal, sin separador de miles.';
            return Decimal::roundHalfUp('0', $scale);
        }

        $str = str_replace(',', '.', $trimmed);

        try {
            Decimal::validateDecimal($str);

            if (str_contains($str, '.')) {
                $parts = explode('.', $str, 2);
                if (strlen($parts[1]) > $scale) {
                    $errors[$field] = sprintf('Ingresa maximo %d decimales.', $scale);
                    return Decimal::roundHalfUp('0', $scale);
                }
            }

            if (Decimal::isNegative($str, $scale)) {
                $errors[$field] = 'El valor no puede ser negativo.';
                return Decimal::roundHalfUp('0', $scale);
            }

            $normalized = Decimal::roundHalfUp($str, $scale);
            if ($mustBePositive && !Decimal::isPositive($normalized, $scale)) {
                $errors[$field] = 'El valor debe ser mayor a cero.';
                return Decimal::roundHalfUp('0', $scale);
            }

            if (Decimal::compare($normalized, $maxValue, $scale) > 0) {
                $errors[$field] = 'El valor supera el limite maximo permitido.';
                return Decimal::roundHalfUp('0', $scale);
            }

            return $normalized;
        } catch (InvalidArgumentException) {
            $errors[$field] = $invalidMessage;
            return Decimal::roundHalfUp('0', $scale);
        }
    }

    /**
     * Valida reglas de negocio de precios Detal / Mayor / Costo (sin BD).
     *
     * @param array<string, string> $errors
     */
    public static function validatePricingRules(
        string $costUsd,
        string $retailUsd,
        ?string $wholesaleUsd,
        ?string $minWholesaleQty,
        array &$errors,
    ): void {
        if ($minWholesaleQty !== null && $wholesaleUsd === null && !isset($errors['precio_mayor_usd'])) {
            $errors['precio_mayor_usd'] = 'Indica el precio al mayor o borra la cantidad minima.';
        }

        if ($wholesaleUsd !== null && !isset($errors['precio_mayor_usd'])) {
            if (!Decimal::isPositive($wholesaleUsd, Decimal::RATE_SCALE)) {
                $errors['precio_mayor_usd'] = 'El precio mayor en USD debe ser mayor a cero.';
            } elseif (!isset($errors['precio_detal_usd'])) {
                if (!Decimal::isPositive($retailUsd, Decimal::RATE_SCALE)) {
                    $errors['precio_mayor_usd'] = 'Asigna primero un precio detal mayor a $0.00.';
                } elseif (Decimal::compare($wholesaleUsd, $retailUsd, Decimal::RATE_SCALE) >= 0) {
                    $errors['precio_mayor_usd'] = 'El precio al mayor debe ser menor que el precio detal.';
                }
            }
        }

        // Piso de costo para remates/liquidaciones: nunca vender por debajo del costo
        if (Decimal::isPositive($costUsd, Decimal::RATE_SCALE) && !isset($errors['costo_usd'])) {
            if (
                !isset($errors['precio_detal_usd'])
                && Decimal::isPositive($retailUsd, Decimal::RATE_SCALE)
                && Decimal::compare($retailUsd, $costUsd, Decimal::RATE_SCALE) < 0
            ) {
                $errors['precio_detal_usd'] = sprintf(
                    'El precio detal no puede ser menor al costo ($%s).',
                    $costUsd,
                );
            }

            if (
                $wholesaleUsd !== null
                && !isset($errors['precio_mayor_usd'])
                && Decimal::compare($wholesaleUsd, $costUsd, Decimal::RATE_SCALE) < 0
            ) {
                $errors['precio_mayor_usd'] = sprintf(
                    'El precio al mayor no puede ser menor al costo ($%s).',
                    $costUsd,
                );
            }
        }
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed>|null $existing
     * @return array<string, mixed>
     */
    private function validateProductPayload(array $payload, ?array $existing, bool $isAdmin): array
    {
        $sku = strtoupper(trim((string) ($payload['sku'] ?? ($existing['sku'] ?? ''))));
        $barcodeRaw = array_key_exists('codigo_barras', $payload)
            ? trim((string) ($payload['codigo_barras'] ?? ''))
            : (string) ($existing['codigo_barras'] ?? '');
        $barcode = $barcodeRaw !== '' ? $barcodeRaw : null;

        $name = trim((string) ($payload['nombre'] ?? ($existing['nombre'] ?? '')));
        $categoryId = array_key_exists('categoria_id', $payload)
            ? ($payload['categoria_id'] !== '' && $payload['categoria_id'] !== null ? (int) $payload['categoria_id'] : null)
            : ($existing['categoria_id'] ?? null);
        $taxId = (int) ($payload['impuesto_id'] ?? ($existing['impuesto_id'] ?? 0));
        $unit = strtoupper(trim((string) ($payload['unidad_medida'] ?? ($existing['unidad_medida'] ?? 'UND'))));
        $allowDecimalQty = array_key_exists('permite_cantidad_decimal', $payload)
            ? (bool) $payload['permite_cantidad_decimal']
            : (bool) ($existing['permite_cantidad_decimal'] ?? false);
        $trackInventory = array_key_exists('controla_inventario', $payload)
            ? (bool) $payload['controla_inventario']
            : (bool) ($existing['controla_inventario'] ?? true);
        $active = array_key_exists('activo', $payload)
            ? (bool) $payload['activo']
            : (bool) ($existing['activo'] ?? true);

        // Regla cerrada: todo producto se gestiona con precio base en USD (sin precio fijo en Bs)
        $isFixedVes = false;
        $fixedPriceVes = null;

        $errors = [];

        if ($sku === '' || mb_strlen($sku) > 64) {
            $errors['sku'] = 'El SKU es obligatorio (maximo 64 caracteres).';
        } elseif (preg_match('/[\s\/?#%]/', $sku) === 1) {
            $errors['sku'] = 'El SKU no puede contener espacios ni simbolos / ? # %.';
        }
        if ($barcode !== null && mb_strlen($barcode) > 64) {
            $errors['codigo_barras'] = 'El codigo de barras no puede exceder 64 caracteres.';
        }
        if ($name === '' || mb_strlen($name) > 180) {
            $errors['nombre'] = 'El nombre del producto es obligatorio (maximo 180 caracteres).';
        }
        if ($categoryId !== null && $this->catalogRepo->findCategoryById($categoryId) === null) {
            $errors['categoria_id'] = 'La categoria seleccionada no existe.';
        }
        $requireActiveTax = $existing === null || (int) $existing['impuesto_id'] !== $taxId;
        if ($taxId <= 0 || !$this->catalogRepo->taxExists($taxId, activeOnly: $requireActiveTax)) {
            $errors['impuesto_id'] = 'Selecciona un impuesto activo valido.';
        }
        if ($unit === '' || mb_strlen($unit) > 16) {
            $errors['unidad_medida'] = 'La unidad de medida es obligatoria (ej. UND, KG, LT).';
        }

        // Solo admin puede fijar o modificar costo_usd; otros roles preservan el valor existente o 0.0000
        $costUsd = (string) ($existing['costo_usd'] ?? '0.0000');
        if ($isAdmin && array_key_exists('costo_usd', $payload)) {
            $costRaw = trim((string) $payload['costo_usd']);
            $costUsd = $costRaw === ''
                ? '0.0000'
                : self::parseStrictDecimal(
                    $costRaw,
                    'costo_usd',
                    Decimal::RATE_SCALE,
                    self::MAX_DECIMAL_14_4,
                    'Costo en USD invalido.',
                    $errors,
                );
        }

        $retailInput = array_key_exists('precio_detal_usd', $payload)
            ? trim((string) ($payload['precio_detal_usd'] ?? ''))
            : (string) ($existing['precio_detal_usd'] ?? '0.0000');
        // Permitido guardar 0.0000 como borrador sin precio (bloqueado en facturacion)
        $retailUsd = $retailInput === ''
            ? '0.0000'
            : self::parseStrictDecimal(
                $retailInput,
                'precio_detal_usd',
                Decimal::RATE_SCALE,
                self::MAX_DECIMAL_14_4,
                'Ingresa un precio detal en USD valido (ej. 3.5000).',
                $errors,
            );

        $wholesaleUsd = null;
        $wholesaleInput = array_key_exists('precio_mayor_usd', $payload)
            ? $payload['precio_mayor_usd']
            : ($existing['precio_mayor_usd'] ?? null);
        if ($wholesaleInput !== null && trim((string) $wholesaleInput) !== '') {
            $wholesaleUsd = self::parseStrictDecimal(
                $wholesaleInput,
                'precio_mayor_usd',
                Decimal::RATE_SCALE,
                self::MAX_DECIMAL_14_4,
                'Precio mayor en USD invalido.',
                $errors,
                mustBePositive: true,
            );
        }

        $minWholesaleQty = null;
        $minQtyInput = array_key_exists('cantidad_minima_mayor', $payload)
            ? $payload['cantidad_minima_mayor']
            : ($existing['cantidad_minima_mayor'] ?? null);
        if ($minQtyInput !== null && trim((string) $minQtyInput) !== '') {
            $minWholesaleQty = self::parseStrictDecimal(
                $minQtyInput,
                'cantidad_minima_mayor',
                Decimal::QTY_SCALE,
                self::MAX_DECIMAL_12_3,
                'Cantidad minima de mayor invalida.',
                $errors,
                mustBePositive: true,
            );
        } elseif ($wholesaleUsd !== null && !isset($errors['precio_mayor_usd'])) {
            $errors['cantidad_minima_mayor'] = 'Indica la cantidad minima para activar el precio al mayor.';
        }

        self::validatePricingRules($costUsd, $retailUsd, $wholesaleUsd, $minWholesaleQty, $errors);

        $minStockAlert = (string) ($existing['alerta_inventario_minimo'] ?? '0.000');
        if (array_key_exists('alerta_inventario_minimo', $payload)) {
            $alertRaw = trim((string) ($payload['alerta_inventario_minimo'] ?? ''));
            $minStockAlert = $alertRaw === ''
                ? '0.000'
                : self::parseStrictDecimal(
                    $alertRaw,
                    'alerta_inventario_minimo',
                    Decimal::QTY_SCALE,
                    self::MAX_DECIMAL_12_3,
                    'Alerta de inventario minimo invalida.',
                    $errors,
                );
        }

        if ($errors !== []) {
            throw new ValidationException('Revisa los datos del producto.', $errors);
        }

        return [
            'categoria_id' => $categoryId,
            'impuesto_id' => $taxId,
            'sku' => $sku,
            'codigo_barras' => $barcode,
            'nombre' => $name,
            'texto_busqueda' => SearchNormalizer::buildProductSearchText($sku, $barcode, $name),
            'unidad_medida' => $unit,
            'permite_cantidad_decimal' => $allowDecimalQty,
            'costo_usd' => $costUsd,
            'precio_detal_usd' => $retailUsd,
            'precio_mayor_usd' => $wholesaleUsd,
            'cantidad_minima_mayor' => $minWholesaleQty,
            'es_precio_fijo_ves' => $isFixedVes,
            'precio_fijo_ves' => $fixedPriceVes,
            'controla_inventario' => $trackInventory,
            'activo' => $active,
            'alerta_inventario_minimo' => $minStockAlert,
        ];
    }
}
