<?php

declare(strict_types=1);

namespace PosCore\Modules\Migration;

use DateTimeImmutable;
use Generator;
use PDO;
use Pdo\Mysql;
use PosCore\Core\Money\Decimal;
use RuntimeException;
use Throwable;

/**
 * Importador idempotente desde MariaDB/MySQL de uniCenta oPOS (3.x/4.x) hacia Mostra (MIG-01).
 *
 * - Usa legacy_id en categorias, productos y clientes para re-ejecuciones seguras sin duplicar registros.
 * - Extrae imagenes BLOB/MEDIUMBLOB a disco (public/uploads/); cero BLOB en MariaDB.
 * - Registra stock inicial en niveles_inventario y un unico movimiento de apertura en Kardex
 *   (movimientos_inventario con tipo_referencia = 'migracion_unicenta'), respetando ventas ya ocurridas.
 * - Ejecuta todas las escrituras dentro de una transaccion explicita de PDO.
 */
final class UnicentaImporter
{
    /** @var array<string, string|null> */
    private array $legacyTables = [];

    /** @var array<string, array<string, string>> */
    private array $legacyColumnsCache = [];

    /** @var array<string, bool> */
    private array $targetColumnsCache = [];

    public function __construct(
        private readonly PDO $legacyPdo,
        private readonly PDO $targetPdo,
        private readonly string $publicRoot,
        private readonly string $storageDir,
    ) {}

    /**
     * @param array{
     *   dry_run?: bool,
     *   warehouse_code?: string,
     *   price_mode?: 'usd'|'ves',
     *   bcv_rate?: string,
     *   user_id?: int|null,
     *   import_stock?: bool
     * } $options
     * @return array<string, mixed>
     */
    public function import(array $options = []): array
    {
        $dryRun = (bool) ($options['dry_run'] ?? false);
        $warehouseCode = strtoupper(trim((string) ($options['warehouse_code'] ?? 'PRINCIPAL')));
        if ($warehouseCode === '') {
            $warehouseCode = 'PRINCIPAL';
        }

        $priceMode = strtolower(trim((string) ($options['price_mode'] ?? 'usd')));
        if (!in_array($priceMode, ['usd', 'ves'], true)) {
            throw new RuntimeException("Modo de precio invalido '{$priceMode}'. Use 'usd' o 'ves'.");
        }

        $bcvRate = UnicentaMapper::normalizeLegacyDecimal($options['bcv_rate'] ?? '1.0000', Decimal::RATE_SCALE);
        if ($priceMode === 'ves' && !Decimal::isPositive($bcvRate, Decimal::RATE_SCALE)) {
            throw new RuntimeException('Para --price-mode=ves debe indicar una --bcv-rate positiva.');
        }

        $importStock = (bool) ($options['import_stock'] ?? true);
        $requestedUserId = isset($options['user_id']) && $options['user_id'] !== null ? (int) $options['user_id'] : null;

        $this->loadLegacyTableMap();

        $warnings = [];
        $summary = [
            'ejecutado_en' => (new DateTimeImmutable('now'))->format('Y-m-d H:i:s'),
            'modo' => $dryRun ? 'dry_run' : 'importacion_real',
            'almacen_codigo' => $warehouseCode,
            'modo_precio_origen' => $priceMode,
            'tasa_bcv' => $bcvRate,
            'categorias' => ['leidas' => 0, 'insertadas' => 0, 'actualizadas' => 0, 'imagenes_extraidas' => 0],
            'productos' => ['leidos' => 0, 'insertados' => 0, 'actualizados' => 0, 'imagenes_extraidas' => 0, 'codigos_barras_omitidos' => 0],
            'clientes' => ['leidos' => 0, 'insertados' => 0, 'actualizados' => 0],
            'stock' => ['leidos' => 0, 'inicializados' => 0, 'ya_inicializados' => 0, 'sin_producto_en_mostra' => 0],
            'advertencias' => [],
            'reporte_archivo' => null,
        ];

        $warehouseId = $this->resolveWarehouseId($warehouseCode);
        if ($warehouseId === null) {
            throw new RuntimeException("No existe el almacen '{$warehouseCode}' en Mostra.");
        }

        $userId = $this->resolveMigrationUserId($requestedUserId);
        if ($importStock && $userId === null && !$dryRun) {
            throw new RuntimeException('No se encontro un usuario activo en Mostra para registrar el movimiento de apertura en Kardex (use --user-id=).');
        }

        $mostraTaxes = $this->loadMostraTaxes();
        if ($mostraTaxes === []) {
            throw new RuntimeException('La tabla impuestos en Mostra esta vacia. Ejecute primero las migraciones/seeds.');
        }
        $fallbackTaxId = $this->resolveFallbackTaxId($mostraTaxes);

        $legacyTaxes = $this->loadLegacyTaxes();
        $hasCustomerCreditCols = $this->targetHasColumn('clientes', 'limite_credito_usd')
            && $this->targetHasColumn('clientes', 'dias_credito');

        if (!$dryRun) {
            $this->targetPdo->beginTransaction();
        }

        try {
            $categoryIdMap = $this->importCategories($dryRun, $summary, $warnings);
            $productIdMap = $this->importProducts(
                $dryRun,
                $categoryIdMap,
                $mostraTaxes,
                $legacyTaxes,
                $fallbackTaxId,
                $priceMode,
                $bcvRate,
                $summary,
                $warnings,
            );
            $this->importCustomers($dryRun, $hasCustomerCreditCols, $summary, $warnings);

            if ($importStock) {
                $this->importInitialStock(
                    $dryRun,
                    $warehouseId,
                    $userId ?? 0,
                    $productIdMap,
                    $summary,
                    $warnings,
                );
            }

            if (!$dryRun) {
                $this->targetPdo->commit();
            }
        } catch (Throwable $e) {
            if (!$dryRun && $this->targetPdo->inTransaction()) {
                $this->targetPdo->rollBack();
            }
            throw $e;
        }

        $summary['advertencias'] = $warnings;

        if (!$dryRun) {
            $summary['reporte_archivo'] = $this->writeReport($summary);
        }

        return $summary;
    }

    /**
     * @param array<string, mixed> $summary
     * @param list<string> $warnings
     * @return array<string, int> Mapa legacy_id => mostra categorias.id
     */
    private function importCategories(bool $dryRun, array &$summary, array &$warnings): array
    {
        $table = $this->findLegacyTable('categories');
        if ($table === null) {
            $warnings[] = 'Tabla categories no encontrada en uniCenta; se omite importacion de categorias.';
            return [];
        }

        $desiredCols = $dryRun
            ? ['ID', 'NAME', 'PARENTID', 'CATORDER']
            : ['ID', 'NAME', 'PARENTID', 'IMAGE', 'CATORDER'];
        $cols = $this->pickColumns($table, $desiredCols);

        $existing = $this->loadLegacyIdMap('categorias');
        $mappedRows = [];
        $legacyToMostra = $existing;
        $order = 0;

        foreach ($this->iterateLegacy($table, $cols) as $row) {
            $summary['categorias']['leidas']++;
            $order++;
            $rawOrder = isset($row['CATORDER']) ? (int) $row['CATORDER'] : (isset($row['catorder']) ? (int) $row['catorder'] : $order);
            $data = UnicentaMapper::mapCategory($row, $rawOrder);
            if ($data['legacy_id'] === '') {
                continue;
            }

            $thumbPath = null;
            $rawImage = $row['IMAGE'] ?? $row['image'] ?? null;
            if (!$dryRun && is_string($rawImage) && $rawImage !== '') {
                $extracted = UnicentaMapper::extractBlobImageToDisk(
                    $rawImage,
                    $this->publicRoot,
                    'categorias',
                    $data['legacy_id'],
                );
                if ($extracted !== null) {
                    $thumbPath = $extracted['thumb_path'];
                    $summary['categorias']['imagenes_extraidas']++;
                }
            }

            $mappedRows[] = ['data' => $data, 'thumb' => $thumbPath];

            if (isset($existing[$data['legacy_id']])) {
                $summary['categorias']['actualizadas']++;
                if (!$dryRun) {
                    $id = $existing[$data['legacy_id']];
                    $stmt = $this->targetPdo->prepare(
                        'UPDATE categorias
                         SET nombre = :nombre,
                             orden = :orden,
                             ruta_imagen_miniatura = COALESCE(:thumb, ruta_imagen_miniatura),
                             activo = 1
                         WHERE id = :id'
                    );
                    $stmt->execute([
                        ':nombre' => $data['nombre'],
                        ':orden' => $data['orden'],
                        ':thumb' => $thumbPath,
                        ':id' => $id,
                    ]);
                }
            } else {
                $summary['categorias']['insertadas']++;
                if (!$dryRun) {
                    $stmt = $this->targetPdo->prepare(
                        'INSERT INTO categorias (legacy_id, nombre, orden, ruta_imagen_miniatura, activo)
                         VALUES (:legacy_id, :nombre, :orden, :thumb, 1)'
                    );
                    $stmt->execute([
                        ':legacy_id' => $data['legacy_id'],
                        ':nombre' => $data['nombre'],
                        ':orden' => $data['orden'],
                        ':thumb' => $thumbPath,
                    ]);
                    $legacyToMostra[$data['legacy_id']] = (int) $this->targetPdo->lastInsertId();
                } else {
                    $legacyToMostra[$data['legacy_id']] = -count($legacyToMostra) - 1;
                }
            }
        }

        // Segunda pasada: enlazar jerarquia padre/hijo
        if (!$dryRun) {
            $updateParent = $this->targetPdo->prepare(
                'UPDATE categorias SET categoria_padre_id = :padre_id WHERE id = :id'
            );
            foreach ($mappedRows as $entry) {
                $legacyId = $entry['data']['legacy_id'];
                $parentLegacyId = $entry['data']['parent_legacy_id'];
                if ($parentLegacyId === null || $parentLegacyId === $legacyId) {
                    continue;
                }
                if (isset($legacyToMostra[$legacyId], $legacyToMostra[$parentLegacyId])) {
                    $updateParent->execute([
                        ':padre_id' => $legacyToMostra[$parentLegacyId],
                        ':id' => $legacyToMostra[$legacyId],
                    ]);
                }
            }
        }

        return $legacyToMostra;
    }

    /**
     * @param array<string, int> $categoryIdMap
     * @param list<array{id: int, tasa: string, por_defecto: int}> $mostraTaxes
     * @param array{by_id: array<string, mixed>, by_category: array<string, mixed>} $legacyTaxes
     * @param array<string, mixed> $summary
     * @param list<string> $warnings
     * @return array<string, array{id: int, costo_usd: string}> Mapa legacy_id => info producto en Mostra
     */
    private function importProducts(
        bool $dryRun,
        array $categoryIdMap,
        array $mostraTaxes,
        array $legacyTaxes,
        int $fallbackTaxId,
        string $priceMode,
        string $bcvRate,
        array &$summary,
        array &$warnings,
    ): array {
        $table = $this->findLegacyTable('products');
        if ($table === null) {
            $warnings[] = 'Tabla products no encontrada en uniCenta; se omite importacion de productos.';
            return [];
        }

        $desiredCols = [
            'ID', 'REFERENCE', 'CODE', 'NAME', 'PRICEBUY', 'PRICESELL',
            'CATEGORY', 'TAXCAT', 'TAXID', 'STOCKCOST', 'ISSERVICE', 'ISSCALE',
        ];
        if (!$dryRun) {
            $desiredCols[] = 'IMAGE';
        }
        $cols = $this->pickColumns($table, $desiredCols);

        $existingByLegacy = $this->loadLegacyIdMap('productos');
        $existingBySku = $this->loadColumnMap('productos', 'sku', 'id');
        $existingBarcodes = $this->loadColumnMap('productos', 'codigo_barras', 'id');

        $productInfoMap = [];

        foreach ($this->iterateLegacy($table, $cols) as $row) {
            $summary['productos']['leidos']++;
            $legacyId = trim((string) ($row['ID'] ?? $row['id'] ?? ''));
            if ($legacyId === '') {
                continue;
            }

            $catLegacy = trim((string) ($row['CATEGORY'] ?? $row['category'] ?? ''));
            $resolvedCategoryId = ($catLegacy !== '' && isset($categoryIdMap[$catLegacy]) && $categoryIdMap[$catLegacy] > 0)
                ? $categoryIdMap[$catLegacy]
                : null;

            $taxCat = trim((string) ($row['TAXCAT'] ?? $row['taxcat'] ?? ''));
            $taxIdLegacy = trim((string) ($row['TAXID'] ?? $row['taxid'] ?? ''));
            $legacyRate = null;
            if ($taxIdLegacy !== '' && array_key_exists($taxIdLegacy, $legacyTaxes['by_id'])) {
                $legacyRate = $legacyTaxes['by_id'][$taxIdLegacy];
            } elseif ($taxCat !== '' && array_key_exists($taxCat, $legacyTaxes['by_category'])) {
                $legacyRate = $legacyTaxes['by_category'][$taxCat];
            }

            $resolvedTaxId = $legacyRate !== null
                ? UnicentaMapper::matchTaxIdFromLegacyRate($legacyRate, $mostraTaxes, $fallbackTaxId)
                : $fallbackTaxId;

            $data = UnicentaMapper::mapProduct($row, $resolvedTaxId, $resolvedCategoryId, $priceMode, $bcvRate);
            if (!Decimal::isPositive($data['precio_detal_usd'], Decimal::RATE_SCALE)) {
                $warnings[] = "Producto legacy '{$data['sku']}' ({$data['nombre']}) tiene precio_detal_usd en 0.0000.";
            }

            $targetId = $existingByLegacy[$legacyId] ?? ($existingBySku[$data['sku']] ?? null);

            // Proteger restriccion UNIQUE de codigo_barras si dos productos legacy comparten codigo
            $barcode = $data['codigo_barras'];
            if ($barcode !== null && isset($existingBarcodes[$barcode])) {
                $ownerId = $existingBarcodes[$barcode];
                if ($targetId === null || $ownerId !== $targetId) {
                    $barcode = null;
                    $summary['productos']['codigos_barras_omitidos']++;
                    $warnings[] = "Codigo de barras duplicado omitido para SKU '{$data['sku']}'.";
                }
            }

            $thumbPath = null;
            $largePath = null;
            $rawImage = $row['IMAGE'] ?? $row['image'] ?? null;
            if (!$dryRun && is_string($rawImage) && $rawImage !== '') {
                $extracted = UnicentaMapper::extractBlobImageToDisk(
                    $rawImage,
                    $this->publicRoot,
                    'productos',
                    $legacyId,
                );
                if ($extracted !== null) {
                    $thumbPath = $extracted['thumb_path'];
                    $largePath = $extracted['large_path'];
                    $summary['productos']['imagenes_extraidas']++;
                }
            }

            if ($targetId !== null) {
                $summary['productos']['actualizados']++;
                if (!$dryRun) {
                    $stmt = $this->targetPdo->prepare(
                        'UPDATE productos
                         SET legacy_id = :legacy_id,
                             categoria_id = :categoria_id,
                             impuesto_id = :impuesto_id,
                             codigo_barras = :codigo_barras,
                             nombre = :nombre,
                             texto_busqueda = :texto_busqueda,
                             unidad_medida = :unidad_medida,
                             permite_cantidad_decimal = :permite_decimal,
                             costo_usd = :costo_usd,
                             precio_detal_usd = :precio_detal_usd,
                             ruta_imagen_miniatura = COALESCE(:thumb, ruta_imagen_miniatura),
                             ruta_imagen_grande = COALESCE(:large, ruta_imagen_grande),
                             controla_inventario = :controla_inv
                         WHERE id = :id'
                    );
                    $stmt->execute([
                        ':legacy_id' => $legacyId,
                        ':categoria_id' => $data['categoria_id'],
                        ':impuesto_id' => $data['impuesto_id'],
                        ':codigo_barras' => $barcode,
                        ':nombre' => $data['nombre'],
                        ':texto_busqueda' => $data['texto_busqueda'],
                        ':unidad_medida' => $data['unidad_medida'],
                        ':permite_decimal' => $data['permite_cantidad_decimal'] ? 1 : 0,
                        ':costo_usd' => $data['costo_usd'],
                        ':precio_detal_usd' => $data['precio_detal_usd'],
                        ':thumb' => $thumbPath,
                        ':large' => $largePath,
                        ':controla_inv' => $data['controla_inventario'] ? 1 : 0,
                        ':id' => $targetId,
                    ]);
                }
                if ($barcode !== null) {
                    $existingBarcodes[$barcode] = $targetId;
                }
                $productInfoMap[$legacyId] = ['id' => $targetId, 'costo_usd' => $data['costo_usd']];
            } else {
                $summary['productos']['insertados']++;
                if (!$dryRun) {
                    $stmt = $this->targetPdo->prepare(
                        'INSERT INTO productos (
                            legacy_id, categoria_id, impuesto_id, sku, codigo_barras,
                            nombre, texto_busqueda, unidad_medida, permite_cantidad_decimal,
                            costo_usd, precio_detal_usd, ruta_imagen_miniatura, ruta_imagen_grande,
                            controla_inventario, activo
                        ) VALUES (
                            :legacy_id, :categoria_id, :impuesto_id, :sku, :codigo_barras,
                            :nombre, :texto_busqueda, :unidad_medida, :permite_decimal,
                            :costo_usd, :precio_detal_usd, :thumb, :large,
                            :controla_inv, 1
                        )'
                    );
                    $stmt->execute([
                        ':legacy_id' => $legacyId,
                        ':categoria_id' => $data['categoria_id'],
                        ':impuesto_id' => $data['impuesto_id'],
                        ':sku' => $data['sku'],
                        ':codigo_barras' => $barcode,
                        ':nombre' => $data['nombre'],
                        ':texto_busqueda' => $data['texto_busqueda'],
                        ':unidad_medida' => $data['unidad_medida'],
                        ':permite_decimal' => $data['permite_cantidad_decimal'] ? 1 : 0,
                        ':costo_usd' => $data['costo_usd'],
                        ':precio_detal_usd' => $data['precio_detal_usd'],
                        ':thumb' => $thumbPath,
                        ':large' => $largePath,
                        ':controla_inv' => $data['controla_inventario'] ? 1 : 0,
                    ]);
                    $newId = (int) $this->targetPdo->lastInsertId();
                    $existingByLegacy[$legacyId] = $newId;
                    $existingBySku[$data['sku']] = $newId;
                    if ($barcode !== null) {
                        $existingBarcodes[$barcode] = $newId;
                    }
                    $productInfoMap[$legacyId] = ['id' => $newId, 'costo_usd' => $data['costo_usd']];
                } else {
                    $fakeId = -count($productInfoMap) - 1;
                    $existingBySku[$data['sku']] = $fakeId;
                    if ($barcode !== null) {
                        $existingBarcodes[$barcode] = $fakeId;
                    }
                    $productInfoMap[$legacyId] = ['id' => $fakeId, 'costo_usd' => $data['costo_usd']];
                }
            }
        }

        return $productInfoMap;
    }

    /**
     * @param array<string, mixed> $summary
     * @param list<string> $warnings
     */
    private function importCustomers(bool $dryRun, bool $hasCreditCols, array &$summary, array &$warnings): void
    {
        $table = $this->findLegacyTable('customers');
        if ($table === null) {
            $warnings[] = 'Tabla customers no encontrada en uniCenta; se omite importacion de clientes.';
            return;
        }

        $cols = $this->pickColumns($table, [
            'ID', 'SEARCHKEY', 'TAXID', 'NAME', 'ADDRESS', 'ADDRESS2',
            'CITY', 'PHONE', 'PHONE2', 'EMAIL', 'MAXDEBT', 'VISIBLE',
        ]);

        $existingByLegacy = $this->loadLegacyIdMap('clientes');
        $existingByDoc = $this->loadCustomerDocMap();

        foreach ($this->iterateLegacy($table, $cols) as $row) {
            $summary['clientes']['leidos']++;
            $data = UnicentaMapper::mapCustomer($row);
            $legacyId = (string) ($data['legacy_id'] ?? '');
            $docKey = $data['tipo_documento'] . '|' . $data['numero_documento'];

            $targetId = ($legacyId !== '' && isset($existingByLegacy[$legacyId]))
                ? $existingByLegacy[$legacyId]
                : ($existingByDoc[$docKey] ?? null);

            if ($targetId !== null) {
                $summary['clientes']['actualizados']++;
                if (!$dryRun) {
                    if ($hasCreditCols) {
                        $stmt = $this->targetPdo->prepare(
                            'UPDATE clientes
                             SET legacy_id = COALESCE(:legacy_id, legacy_id),
                                 nombre = :nombre,
                                 telefono = :telefono,
                                 correo = :correo,
                                 direccion = :direccion,
                                 limite_credito_usd = :limite_credito_usd,
                                 dias_credito = :dias_credito,
                                 activo = :activo
                             WHERE id = :id'
                        );
                        $stmt->execute([
                            ':legacy_id' => $data['legacy_id'],
                            ':nombre' => $data['nombre'],
                            ':telefono' => $data['telefono'],
                            ':correo' => $data['correo'],
                            ':direccion' => $data['direccion'],
                            ':limite_credito_usd' => $data['limite_credito_usd'],
                            ':dias_credito' => $data['dias_credito'],
                            ':activo' => $data['activo'] ? 1 : 0,
                            ':id' => $targetId,
                        ]);
                    } else {
                        $stmt = $this->targetPdo->prepare(
                            'UPDATE clientes
                             SET legacy_id = COALESCE(:legacy_id, legacy_id),
                                 nombre = :nombre,
                                 telefono = :telefono,
                                 correo = :correo,
                                 direccion = :direccion,
                                 activo = :activo
                             WHERE id = :id'
                        );
                        $stmt->execute([
                            ':legacy_id' => $data['legacy_id'],
                            ':nombre' => $data['nombre'],
                            ':telefono' => $data['telefono'],
                            ':correo' => $data['correo'],
                            ':direccion' => $data['direccion'],
                            ':activo' => $data['activo'] ? 1 : 0,
                            ':id' => $targetId,
                        ]);
                    }
                }
            } else {
                $summary['clientes']['insertados']++;
                if (!$dryRun) {
                    if ($hasCreditCols) {
                        $stmt = $this->targetPdo->prepare(
                            'INSERT INTO clientes (
                                legacy_id, tipo_documento, numero_documento, nombre,
                                telefono, correo, direccion, limite_credito_usd, dias_credito, activo
                            ) VALUES (
                                :legacy_id, :tipo_documento, :numero_documento, :nombre,
                                :telefono, :correo, :direccion, :limite_credito_usd, :dias_credito, :activo
                            )'
                        );
                        $stmt->execute([
                            ':legacy_id' => $data['legacy_id'],
                            ':tipo_documento' => $data['tipo_documento'],
                            ':numero_documento' => $data['numero_documento'],
                            ':nombre' => $data['nombre'],
                            ':telefono' => $data['telefono'],
                            ':correo' => $data['correo'],
                            ':direccion' => $data['direccion'],
                            ':limite_credito_usd' => $data['limite_credito_usd'],
                            ':dias_credito' => $data['dias_credito'],
                            ':activo' => $data['activo'] ? 1 : 0,
                        ]);
                    } else {
                        $stmt = $this->targetPdo->prepare(
                            'INSERT INTO clientes (
                                legacy_id, tipo_documento, numero_documento, nombre,
                                telefono, correo, direccion, activo
                            ) VALUES (
                                :legacy_id, :tipo_documento, :numero_documento, :nombre,
                                :telefono, :correo, :direccion, :activo
                            )'
                        );
                        $stmt->execute([
                            ':legacy_id' => $data['legacy_id'],
                            ':tipo_documento' => $data['tipo_documento'],
                            ':numero_documento' => $data['numero_documento'],
                            ':nombre' => $data['nombre'],
                            ':telefono' => $data['telefono'],
                            ':correo' => $data['correo'],
                            ':direccion' => $data['direccion'],
                            ':activo' => $data['activo'] ? 1 : 0,
                        ]);
                    }
                    $newId = (int) $this->targetPdo->lastInsertId();
                    if ($legacyId !== '') {
                        $existingByLegacy[$legacyId] = $newId;
                    }
                    $existingByDoc[$docKey] = $newId;
                } else {
                    $existingByDoc[$docKey] = -count($existingByDoc) - 1;
                }
            }
        }
    }

    /**
     * @param array<string, array{id: int, costo_usd: string}> $productInfoMap
     * @param array<string, mixed> $summary
     * @param list<string> $warnings
     */
    private function importInitialStock(
        bool $dryRun,
        int $warehouseId,
        int $userId,
        array $productInfoMap,
        array &$summary,
        array &$warnings,
    ): void {
        $table = $this->findLegacyTable('stockcurrent');
        if ($table === null) {
            $warnings[] = 'Tabla stockcurrent no encontrada en uniCenta; se omite stock inicial.';
            return;
        }

        $cols = $this->pickColumns($table, ['PRODUCT', 'UNITS']);
        if (count($cols) < 2) {
            $warnings[] = 'La tabla stockcurrent no contiene las columnas PRODUCT y UNITS.';
            return;
        }

        $aggregated = [];
        foreach ($this->iterateLegacy($table, $cols) as $row) {
            $legacyProductId = trim((string) ($row['PRODUCT'] ?? $row['product'] ?? ''));
            if ($legacyProductId === '') {
                continue;
            }
            $units = UnicentaMapper::normalizeLegacyDecimal($row['UNITS'] ?? $row['units'] ?? '0', Decimal::QTY_SCALE);
            $aggregated[$legacyProductId] = isset($aggregated[$legacyProductId])
                ? Decimal::add($aggregated[$legacyProductId], $units, Decimal::QTY_SCALE)
                : $units;
        }

        $summary['stock']['leidos'] = count($aggregated);

        $alreadyInitialized = $this->loadInitializedProductIds($warehouseId);
        $upsertLevel = $this->targetPdo->prepare(
            'INSERT INTO niveles_inventario (producto_id, almacen_id, cantidad, alerta_inventario_minimo)
             VALUES (:producto_id, :almacen_id, :cantidad, 0.000)
             ON DUPLICATE KEY UPDATE cantidad = VALUES(cantidad)'
        );
        $insertMovement = $this->targetPdo->prepare(
            'INSERT INTO movimientos_inventario (
                producto_id, almacen_id, tipo_movimiento, variacion_cantidad,
                saldo_posterior, costo_unitario_usd, tipo_referencia, referencia_id, nota, usuario_id
            ) VALUES (
                :producto_id, :almacen_id, :tipo_movimiento, :variacion_cantidad,
                :saldo_posterior, :costo_unitario_usd, :tipo_referencia, NULL, :nota, :usuario_id
            )'
        );

        foreach ($aggregated as $legacyProductId => $qty) {
            if (!isset($productInfoMap[$legacyProductId])) {
                $summary['stock']['sin_producto_en_mostra']++;
                continue;
            }

            $productId = $productInfoMap[$legacyProductId]['id'];
            $costUsd = $productInfoMap[$legacyProductId]['costo_usd'];

            if ($productId > 0 && isset($alreadyInitialized[$productId])) {
                $summary['stock']['ya_inicializados']++;
                continue;
            }

            $summary['stock']['inicializados']++;
            if (!$dryRun && $productId > 0) {
                $upsertLevel->execute([
                    ':producto_id' => $productId,
                    ':almacen_id' => $warehouseId,
                    ':cantidad' => $qty,
                ]);
                $insertMovement->execute([
                    ':producto_id' => $productId,
                    ':almacen_id' => $warehouseId,
                    ':tipo_movimiento' => Decimal::isNegative($qty, Decimal::QTY_SCALE) ? 'ajuste' : 'entrada_manual',
                    ':variacion_cantidad' => $qty,
                    ':saldo_posterior' => $qty,
                    ':costo_unitario_usd' => $costUsd,
                    ':tipo_referencia' => 'migracion_unicenta',
                    ':nota' => 'Saldo inicial migrado desde uniCenta oPOS',
                    ':usuario_id' => $userId,
                ]);
            }
        }
    }

    /**
     * @return array{by_id: array<string, mixed>, by_category: array<string, mixed>}
     */
    private function loadLegacyTaxes(): array
    {
        $byId = [];
        $byCategory = [];

        $table = $this->findLegacyTable('taxes');
        if ($table === null) {
            return ['by_id' => $byId, 'by_category' => $byCategory];
        }

        $cols = $this->pickColumns($table, ['ID', 'CATEGORY', 'RATE', 'VALIDFROM']);
        if (!in_array('RATE', array_map('strtoupper', $cols), true)) {
            return ['by_id' => $byId, 'by_category' => $byCategory];
        }

        $validFromByCat = [];

        foreach ($this->iterateLegacy($table, $cols) as $row) {
            $id = trim((string) ($row['ID'] ?? $row['id'] ?? ''));
            $cat = trim((string) ($row['CATEGORY'] ?? $row['category'] ?? ''));
            $rate = $row['RATE'] ?? $row['rate'] ?? null;
            $validFrom = (string) ($row['VALIDFROM'] ?? $row['validfrom'] ?? '');

            if ($id !== '') {
                $byId[$id] = $rate;
            }
            if ($cat !== '') {
                if (!isset($validFromByCat[$cat]) || strcmp($validFrom, $validFromByCat[$cat]) >= 0) {
                    $validFromByCat[$cat] = $validFrom;
                    $byCategory[$cat] = $rate;
                }
            }
        }

        return ['by_id' => $byId, 'by_category' => $byCategory];
    }

    private function loadLegacyTableMap(): void
    {
        $this->legacyTables = [];
        $driver = (string) $this->legacyPdo->getAttribute(PDO::ATTR_DRIVER_NAME);

        if ($driver === 'mysql') {
            $stmt = $this->legacyPdo->query(
                'SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE()'
            );
            foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $name) {
                $tableName = (string) $name;
                $this->legacyTables[strtolower($tableName)] = $tableName;
            }
            return;
        }

        if ($driver === 'sqlite') {
            $stmt = $this->legacyPdo->query("SELECT name FROM sqlite_master WHERE type = 'table'");
            foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $name) {
                $tableName = (string) $name;
                $this->legacyTables[strtolower($tableName)] = $tableName;
            }
        }
    }

    private function findLegacyTable(string $lowerName): ?string
    {
        return $this->legacyTables[strtolower($lowerName)] ?? null;
    }

    /**
     * @param list<string> $desiredUpper
     * @return list<string>
     */
    private function pickColumns(string $table, array $desiredUpper): array
    {
        if (!isset($this->legacyColumnsCache[$table])) {
            $map = [];
            $driver = (string) $this->legacyPdo->getAttribute(PDO::ATTR_DRIVER_NAME);
            if ($driver === 'mysql') {
                $stmt = $this->legacyPdo->prepare(
                    'SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
                     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :tbl'
                );
                $stmt->execute([':tbl' => $table]);
                foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $col) {
                    $colName = (string) $col;
                    $map[strtoupper($colName)] = $colName;
                }
            } elseif ($driver === 'sqlite') {
                $stmt = $this->legacyPdo->query('PRAGMA table_info(' . $this->quoteIdent($table) . ')');
                foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $info) {
                    $colName = (string) ($info['name'] ?? '');
                    if ($colName !== '') {
                        $map[strtoupper($colName)] = $colName;
                    }
                }
            }
            $this->legacyColumnsCache[$table] = $map;
        }

        $selected = [];
        foreach ($desiredUpper as $want) {
            $key = strtoupper($want);
            if (isset($this->legacyColumnsCache[$table][$key])) {
                $selected[] = $this->legacyColumnsCache[$table][$key];
            }
        }
        return $selected;
    }

    /**
     * Itera fila por fila sin cargar toda la tabla en memoria (evita OOM con MEDIUMBLOB de uniCenta).
     *
     * @param list<string> $columns
     * @return Generator<int, array<string, mixed>>
     */
    private function iterateLegacy(string $table, array $columns): Generator
    {
        if ($columns === []) {
            return;
        }
        $quotedCols = array_map(fn(string $c): string => $this->quoteIdent($c), $columns);
        $sql = 'SELECT ' . implode(', ', $quotedCols) . ' FROM ' . $this->quoteIdent($table);

        $driver = (string) $this->legacyPdo->getAttribute(PDO::ATTR_DRIVER_NAME);
        $prevBuffered = null;
        if ($driver === 'mysql') {
            $prevBuffered = $this->legacyPdo->getAttribute(Mysql::ATTR_USE_BUFFERED_QUERY);
            $this->legacyPdo->setAttribute(Mysql::ATTR_USE_BUFFERED_QUERY, false);
        }

        $stmt = null;
        try {
            $stmt = $this->legacyPdo->query($sql);
            if ($stmt === false) {
                return;
            }
            while (($row = $stmt->fetch(PDO::FETCH_ASSOC)) !== false) {
                yield $row;
            }
        } finally {
            if ($stmt !== null) {
                $stmt->closeCursor();
            }
            if ($driver === 'mysql' && $prevBuffered !== null) {
                $this->legacyPdo->setAttribute(Mysql::ATTR_USE_BUFFERED_QUERY, (bool) $prevBuffered);
            }
        }
    }

    private function quoteIdent(string $ident): string
    {
        $driver = (string) $this->legacyPdo->getAttribute(PDO::ATTR_DRIVER_NAME);
        $safe = str_replace(['`', '"'], '', $ident);
        return $driver === 'sqlite' ? '"' . $safe . '"' : '`' . $safe . '`';
    }

    private function resolveWarehouseId(string $code): ?int
    {
        $stmt = $this->targetPdo->prepare('SELECT id FROM almacenes WHERE codigo = :codigo LIMIT 1');
        $stmt->execute([':codigo' => $code]);
        $val = $stmt->fetchColumn();
        return $val !== false ? (int) $val : null;
    }

    private function resolveMigrationUserId(?int $requestedId): ?int
    {
        if ($requestedId !== null && $requestedId > 0) {
            $stmt = $this->targetPdo->prepare('SELECT id FROM usuarios WHERE id = :id AND activo = 1 LIMIT 1');
            $stmt->execute([':id' => $requestedId]);
            $found = $stmt->fetchColumn();
            return $found !== false ? (int) $found : null;
        }

        $stmt = $this->targetPdo->query(
            "SELECT u.id
             FROM usuarios u
             INNER JOIN roles r ON r.id = u.rol_id
             WHERE u.activo = 1 AND r.codigo = 'admin'
             ORDER BY u.id ASC
             LIMIT 1"
        );
        $found = $stmt ? $stmt->fetchColumn() : false;
        if ($found !== false) {
            return (int) $found;
        }

        $stmt = $this->targetPdo->query('SELECT id FROM usuarios WHERE activo = 1 ORDER BY id ASC LIMIT 1');
        $found = $stmt ? $stmt->fetchColumn() : false;
        return $found !== false ? (int) $found : null;
    }

    /**
     * @return list<array{id: int, tasa: string, por_defecto: int}>
     */
    private function loadMostraTaxes(): array
    {
        $stmt = $this->targetPdo->query('SELECT id, tasa, por_defecto FROM impuestos WHERE activo = 1 ORDER BY id ASC');
        $rows = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $rows[] = [
                'id' => (int) $row['id'],
                'tasa' => (string) $row['tasa'],
                'por_defecto' => (int) $row['por_defecto'],
            ];
        }
        return $rows;
    }

    /**
     * @param list<array{id: int, tasa: string, por_defecto: int}> $mostraTaxes
     */
    private function resolveFallbackTaxId(array $mostraTaxes): int
    {
        foreach ($mostraTaxes as $tax) {
            if ($tax['por_defecto'] === 1) {
                return $tax['id'];
            }
        }
        return $mostraTaxes[0]['id'];
    }

    /**
     * @return array<string, int>
     */
    private function loadLegacyIdMap(string $table): array
    {
        $stmt = $this->targetPdo->query("SELECT id, legacy_id FROM `{$table}` WHERE legacy_id IS NOT NULL AND legacy_id <> ''");
        $map = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $map[(string) $row['legacy_id']] = (int) $row['id'];
        }
        return $map;
    }

    /**
     * @return array<string, int>
     */
    private function loadColumnMap(string $table, string $column, string $idColumn): array
    {
        $stmt = $this->targetPdo->query("SELECT `{$idColumn}`, `{$column}` FROM `{$table}` WHERE `{$column}` IS NOT NULL AND `{$column}` <> ''");
        $map = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $map[(string) $row[$column]] = (int) $row[$idColumn];
        }
        return $map;
    }

    /**
     * @return array<string, int>
     */
    private function loadCustomerDocMap(): array
    {
        $stmt = $this->targetPdo->query('SELECT id, tipo_documento, numero_documento FROM clientes');
        $map = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $key = $row['tipo_documento'] . '|' . $row['numero_documento'];
            $map[$key] = (int) $row['id'];
        }
        return $map;
    }

    /**
     * @return array<int, true>
     */
    private function loadInitializedProductIds(int $warehouseId): array
    {
        $stmt = $this->targetPdo->prepare(
            "SELECT DISTINCT producto_id
             FROM movimientos_inventario
             WHERE almacen_id = :almacen_id AND tipo_referencia = 'migracion_unicenta'"
        );
        $stmt->execute([':almacen_id' => $warehouseId]);
        $set = [];
        foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $pid) {
            $set[(int) $pid] = true;
        }
        return $set;
    }

    private function targetHasColumn(string $table, string $column): bool
    {
        $key = $table . '.' . $column;
        if (isset($this->targetColumnsCache[$key])) {
            return $this->targetColumnsCache[$key];
        }

        $driver = (string) $this->targetPdo->getAttribute(PDO::ATTR_DRIVER_NAME);
        if ($driver === 'mysql') {
            $stmt = $this->targetPdo->prepare(
                'SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :tbl AND COLUMN_NAME = :col'
            );
            $stmt->execute([':tbl' => $table, ':col' => $column]);
            $exists = ((int) $stmt->fetchColumn()) > 0;
        } else {
            $exists = false;
        }

        $this->targetColumnsCache[$key] = $exists;
        return $exists;
    }

    /**
     * @param array<string, mixed> $summary
     */
    private function writeReport(array $summary): string
    {
        $dir = rtrim($this->storageDir, '/\\') . '/migrations';
        if (!is_dir($dir) && !mkdir($dir, 0775, true) && !is_dir($dir)) {
            throw new RuntimeException('No se pudo crear el directorio de reportes de migracion: ' . $dir);
        }

        $filename = 'unicenta_import_' . date('Ymd_His') . '.json';
        $fullPath = $dir . '/' . $filename;
        file_put_contents(
            $fullPath,
            json_encode($summary, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        );

        return $fullPath;
    }
}
