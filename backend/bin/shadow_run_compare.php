<?php

declare(strict_types=1);

/**
 * Script CLI comparador Shadow Run entre uniCenta oPOS y Mostra (MIG-02).
 *
 * Modos de uso:
 *   1) Comparacion desde snapshots JSON (sin requerir BD activa):
 *      php backend/bin/shadow_run_compare.php --legacy-json=uni.json --mostra-json=mostra.json
 *
 *   2) Comparacion en vivo contra ambas BD MariaDB:
 *      php backend/bin/shadow_run_compare.php --source-db=unicenta_opos --desde=2026-12-01 --hasta=2026-12-26
 *
 * Codigos de salida:
 *   0 = Sin discrepancias (coincide = true)
 *   2 = Se detectaron discrepancias
 *   1 = Error de argumentos o conexion
 */

require_once dirname(__DIR__) . '/vendor/autoload.php';

use PosCore\Core\Config\Env;
use PosCore\Core\Database\Connection;
use PosCore\Core\Money\Decimal;
use PosCore\Modules\Migration\ShadowRunComparator;
use PosCore\Modules\Migration\UnicentaMapper;

if (PHP_SAPI !== 'cli') {
    fwrite(STDERR, "Este script solo puede ejecutarse desde CLI.\n");
    exit(1);
}

$backendRoot = dirname(__DIR__);
if (is_file($backendRoot . '/.env')) {
    Env::load($backendRoot . '/.env');
} elseif (is_file($backendRoot . '/.env.example')) {
    Env::load($backendRoot . '/.env.example');
}

date_default_timezone_set(Env::get('APP_TIMEZONE', 'America/Caracas') ?? 'America/Caracas');

$opts = getopt('', [
    'legacy-json::',
    'mostra-json::',
    'source-host::',
    'source-port::',
    'source-db::',
    'source-user::',
    'source-pass::',
    'source-dsn::',
    'desde::',
    'hasta::',
    'warehouse-code::',
    'price-mode::',
    'stock-tolerance::',
    'money-tolerance::',
    'format::',
    'report-out::',
    'help',
]);

if ($opts === false || isset($opts['help'])) {
    echo <<<'TXT'
Uso:
  Modo snapshot JSON:
    php backend/bin/shadow_run_compare.php --legacy-json=RUTA --mostra-json=RUTA

  Modo BD en vivo:
    php backend/bin/shadow_run_compare.php --source-db=NOMBRE --desde=YYYY-MM-DD --hasta=YYYY-MM-DD

Opciones:
  --source-host=HOST        Host MariaDB/MySQL de uniCenta (defecto: DB_HOST)
  --source-port=PUERTO      Puerto MariaDB/MySQL de uniCenta (defecto: DB_PORT)
  --source-db=NOMBRE        Base de datos de uniCenta
  --source-user=USUARIO     Usuario lectura uniCenta
  --source-pass=CLAVE       Clave lectura uniCenta
  --source-dsn=DSN          DSN PDO personalizado de uniCenta
  --desde=YYYY-MM-DD        Fecha inicio de ventas/pagos a comparar (modo vivo)
  --hasta=YYYY-MM-DD        Fecha fin de ventas/pagos a comparar (modo vivo)
  --warehouse-code=CODIGO   Almacen en Mostra (defecto: PRINCIPAL)
  --price-mode=usd|ves      Moneda en la que uniCenta registra sus totales (defecto: usd)
  --stock-tolerance=DEC     Tolerancia de inventario (defecto: 0.000)
  --money-tolerance=DEC     Tolerancia monetaria (defecto: 0.01)
  --format=json|markdown    Formato de salida en stdout (defecto: json)
  --report-out=RUTA         Guarda el reporte JSON en el archivo indicado
  --help                    Muestra esta ayuda

TXT;
    exit(isset($opts['help']) ? 0 : 1);
}

/**
 * @return array{stock: array<string, string>, totales: array<string, string>}
 */
function loadSnapshotJson(string $path): array
{
    if (!is_file($path)) {
        throw new RuntimeException("Archivo no encontrado: {$path}");
    }
    $decoded = json_decode((string) file_get_contents($path), true);
    if (!is_array($decoded)) {
        throw new RuntimeException("JSON invalido en: {$path}");
    }

    $stock = [];
    foreach (($decoded['stock'] ?? []) as $key => $val) {
        $stock[(string) $key] = (string) $val;
    }

    $totales = [];
    foreach (($decoded['totales'] ?? []) as $key => $val) {
        $totales[(string) $key] = (string) $val;
    }

    return ['stock' => $stock, 'totales' => $totales];
}

function findLegacyTableCaseInsensitive(PDO $pdo, string $targetLower): ?string
{
    $stmt = $pdo->query('SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE()');
    foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $name) {
        $str = (string) $name;
        if (strtolower($str) === $targetLower) {
            return $str;
        }
    }
    return null;
}

/**
 * @return array{stock: array<string, string>, totales: array<string, string>}
 */
function loadLegacyLive(PDO $legacyPdo, string $desde, string $hasta, string $priceMode): array
{
    $stock = [];
    $stockTable = findLegacyTableCaseInsensitive($legacyPdo, 'stockcurrent');
    if ($stockTable !== null) {
        $stmt = $legacyPdo->query("SELECT PRODUCT, UNITS FROM `{$stockTable}`");
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $key = trim((string) ($row['PRODUCT'] ?? $row['product'] ?? ''));
            if ($key === '') {
                continue;
            }
            $units = UnicentaMapper::normalizeLegacyDecimal($row['UNITS'] ?? $row['units'] ?? '0', Decimal::QTY_SCALE);
            $stock[$key] = isset($stock[$key])
                ? Decimal::add($stock[$key], $units, Decimal::QTY_SCALE)
                : $units;
        }
    }

    $totales = [
        'total_usd' => '0.00',
        'total_ves' => '0.00',
        'efectivo_usd' => '0.00',
        'efectivo_ves' => '0.00',
    ];

    $paymentsTable = findLegacyTableCaseInsensitive($legacyPdo, 'payments');
    $receiptsTable = findLegacyTableCaseInsensitive($legacyPdo, 'receipts');
    if ($paymentsTable !== null && $receiptsTable !== null) {
        $stmt = $legacyPdo->prepare(
            "SELECT p.PAYMENT, p.TOTAL
             FROM `{$paymentsTable}` p
             INNER JOIN `{$receiptsTable}` r ON r.ID = p.RECEIPT
             WHERE r.DATENEW >= :desde AND r.DATENEW <= :hasta"
        );
        $stmt->execute([
            ':desde' => $desde . ' 00:00:00',
            ':hasta' => $hasta . ' 23:59:59',
        ]);

        $currencySuffix = $priceMode === 'ves' ? 'ves' : 'usd';
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $method = strtolower(trim((string) ($row['PAYMENT'] ?? $row['payment'] ?? '')));
            $amount = UnicentaMapper::normalizeLegacyDecimal($row['TOTAL'] ?? $row['total'] ?? '0', Decimal::MONEY_SCALE);

            $totalKey = 'total_' . $currencySuffix;
            $totales[$totalKey] = Decimal::add($totales[$totalKey], $amount, Decimal::MONEY_SCALE);

            if (in_array($method, ['cash', 'cashrefund'], true)) {
                $cashKey = 'efectivo_' . $currencySuffix;
                $totales[$cashKey] = Decimal::add($totales[$cashKey], $amount, Decimal::MONEY_SCALE);
            }
        }
    }

    return ['stock' => $stock, 'totales' => $totales];
}

/**
 * @return array{stock: array<string, string>, totales: array<string, string>}
 */
function loadMostraLive(PDO $targetPdo, string $warehouseCode, string $desde, string $hasta): array
{
    $stock = [];
    $stmt = $targetPdo->prepare(
        'SELECT p.legacy_id, n.cantidad
         FROM niveles_inventario n
         INNER JOIN productos p ON p.id = n.producto_id
         INNER JOIN almacenes a ON a.id = n.almacen_id
         WHERE a.codigo = :codigo AND p.legacy_id IS NOT NULL AND p.legacy_id <> \'\''
    );
    $stmt->execute([':codigo' => strtoupper($warehouseCode)]);
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
        $stock[(string) $row['legacy_id']] = Decimal::roundHalfUp((string) $row['cantidad'], Decimal::QTY_SCALE);
    }

    $totales = [
        'total_usd' => '0.00',
        'total_ves' => '0.00',
        'efectivo_usd' => '0.00',
        'efectivo_ves' => '0.00',
    ];

    $salesStmt = $targetPdo->prepare(
        "SELECT
            COALESCE(SUM(total_usd), 0) AS total_usd,
            COALESCE(SUM(total_ves), 0) AS total_ves
         FROM ventas
         WHERE estado = 'completada'
           AND creado_en >= :desde
           AND creado_en <= :hasta"
    );
    $salesStmt->execute([
        ':desde' => $desde . ' 00:00:00',
        ':hasta' => $hasta . ' 23:59:59',
    ]);
    $salesRow = $salesStmt->fetch(PDO::FETCH_ASSOC) ?: [];
    $totales['total_usd'] = Decimal::roundHalfUp((string) ($salesRow['total_usd'] ?? '0'), Decimal::MONEY_SCALE);
    $totales['total_ves'] = Decimal::roundHalfUp((string) ($salesRow['total_ves'] ?? '0'), Decimal::MONEY_SCALE);

    // Flujo neto de efectivo por moneda estrictamente separado (pagos - vueltos - reembolsos)
    $cashStmt = $targetPdo->prepare(
        "SELECT
            p.moneda,
            COALESCE(SUM(CASE WHEN p.tipo_operacion = 'pago' THEN p.monto ELSE -p.monto END), 0) AS neto
         FROM pagos p
         INNER JOIN ventas v ON v.id = p.venta_id
         WHERE v.estado = 'completada'
           AND p.metodo_pago IN ('efectivo_usd', 'efectivo_ves')
           AND p.creado_en >= :desde
           AND p.creado_en <= :hasta
         GROUP BY p.moneda"
    );
    $cashStmt->execute([
        ':desde' => $desde . ' 00:00:00',
        ':hasta' => $hasta . ' 23:59:59',
    ]);
    foreach ($cashStmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
        $moneda = strtoupper((string) $row['moneda']);
        if ($moneda === 'USD') {
            $totales['efectivo_usd'] = Decimal::roundHalfUp((string) $row['neto'], Decimal::MONEY_SCALE);
        } elseif ($moneda === 'VES') {
            $totales['efectivo_ves'] = Decimal::roundHalfUp((string) $row['neto'], Decimal::MONEY_SCALE);
        }
    }

    return ['stock' => $stock, 'totales' => $totales];
}

/**
 * @param array<string, mixed> $report
 */
function formatMarkdownReport(array $report): string
{
    $status = $report['coincide'] ? 'COINCIDE' : 'DISCREPANCIAS';
    $lines = [
        "# Reporte Shadow Run ({$status})",
        '',
        "- Modo: `{$report['modo']}`",
        "- Stock comparados: `{$report['stock']['total_comparados']}` (discrepancias: `" . count($report['stock']['discrepancias']) . "`)",
        "- Solo en uniCenta: `" . count($report['stock']['solo_en_unicenta']) . "` | Solo en Mostra: `" . count($report['stock']['solo_en_mostra']) . "`",
        '',
        '## Totales por moneda (USD / VES separados)',
        '',
        '| Metrica | uniCenta | Mostra | Diferencia | Estado |',
        '| --- | ---: | ---: | ---: | --- |',
    ];

    foreach ($report['totales']['detalle'] as $row) {
        $ok = $row['ok'] ? 'OK' : 'DIF';
        $lines[] = "| `{$row['metrica']}` | {$row['unicenta']} | {$row['mostra']} | {$row['diferencia']} | {$ok} |";
    }

    if ($report['stock']['discrepancias'] !== []) {
        $lines[] = '';
        $lines[] = '## Discrepancias de stock';
        $lines[] = '';
        $lines[] = '| Clave | uniCenta | Mostra | Diferencia |';
        $lines[] = '| --- | ---: | ---: | ---: |';
        foreach (array_slice($report['stock']['discrepancias'], 0, 50) as $d) {
            $lines[] = "| `{$d['clave']}` | {$d['unicenta']} | {$d['mostra']} | {$d['diferencia']} |";
        }
    }

    return implode(PHP_EOL, $lines) . PHP_EOL;
}

try {
    $stockTolerance = UnicentaMapper::normalizeLegacyDecimal($opts['stock-tolerance'] ?? '0.000', Decimal::QTY_SCALE);
    $moneyTolerance = UnicentaMapper::normalizeLegacyDecimal($opts['money-tolerance'] ?? '0.01', Decimal::MONEY_SCALE);
    $format = strtolower(trim((string) ($opts['format'] ?? 'json')));
    $priceMode = strtolower(trim((string) ($opts['price-mode'] ?? 'usd')));
    if (!in_array($priceMode, ['usd', 'ves'], true)) {
        throw new RuntimeException("Modo de precio invalido '{$priceMode}'. Use 'usd' o 'ves'.");
    }

    $legacyJson = isset($opts['legacy-json']) ? trim((string) $opts['legacy-json']) : '';
    $mostraJson = isset($opts['mostra-json']) ? trim((string) $opts['mostra-json']) : '';

    if ($legacyJson !== '' || $mostraJson !== '') {
        if ($legacyJson === '' || $mostraJson === '') {
            throw new RuntimeException('En modo snapshot debe indicar tanto --legacy-json= como --mostra-json=.');
        }
        $mode = 'snapshot_json';
        $legacyData = loadSnapshotJson($legacyJson);
        $mostraData = loadSnapshotJson($mostraJson);
        $rango = null;
    } else {
        $sourceDsn = isset($opts['source-dsn']) ? trim((string) $opts['source-dsn']) : '';
        $sourceUser = isset($opts['source-user']) ? (string) $opts['source-user'] : (Env::get('DB_USERNAME', 'root') ?? 'root');
        $sourcePass = isset($opts['source-pass']) ? (string) $opts['source-pass'] : (Env::get('DB_PASSWORD', '') ?? '');
        $desde = isset($opts['desde']) ? trim((string) $opts['desde']) : date('Y-m-d');
        $hasta = isset($opts['hasta']) ? trim((string) $opts['hasta']) : date('Y-m-d');
        $warehouseCode = isset($opts['warehouse-code']) ? trim((string) $opts['warehouse-code']) : 'PRINCIPAL';

        if ($sourceDsn === '') {
            $sourceDb = isset($opts['source-db']) ? trim((string) $opts['source-db']) : '';
            if ($sourceDb === '') {
                throw new RuntimeException('Indique --legacy-json/--mostra-json o --source-db (o --source-dsn).');
            }
            $sourceHost = isset($opts['source-host']) ? trim((string) $opts['source-host']) : (Env::get('DB_HOST', '127.0.0.1') ?? '127.0.0.1');
            $sourcePort = isset($opts['source-port']) ? (int) $opts['source-port'] : Env::int('DB_PORT', 3306);
            $sourceDsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $sourceHost, $sourcePort, $sourceDb);
        }

        $legacyPdo = new PDO($sourceDsn, $sourceUser !== '' ? $sourceUser : null, $sourcePass !== '' ? $sourcePass : null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
        $targetPdo = Connection::create();

        $mode = 'mariadb_vivo';
        $legacyData = loadLegacyLive($legacyPdo, $desde, $hasta, $priceMode);
        $mostraData = loadMostraLive($targetPdo, $warehouseCode, $desde, $hasta);
        $rango = ['desde' => $desde, 'hasta' => $hasta, 'almacen' => strtoupper($warehouseCode), 'modo_precio_origen' => $priceMode];
    }

    $stockResult = ShadowRunComparator::compareStock($legacyData['stock'], $mostraData['stock'], $stockTolerance);
    $totalsResult = ShadowRunComparator::compareCurrencyTotals($legacyData['totales'], $mostraData['totales'], $moneyTolerance);

    $report = [
        'modo' => $mode,
        'rango' => $rango,
        'ejecutado_en' => date('Y-m-d H:i:s'),
        'coincide' => $stockResult['coincide'] && $totalsResult['coincide'],
        'stock' => $stockResult,
        'totales' => $totalsResult,
    ];

    if (isset($opts['report-out']) && trim((string) $opts['report-out']) !== '') {
        $outPath = trim((string) $opts['report-out']);
        $dir = dirname($outPath);
        if (!is_dir($dir)) {
            @mkdir($dir, 0775, true);
        }
        file_put_contents(
            $outPath,
            json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        );
    }

    if ($format === 'markdown') {
        echo formatMarkdownReport($report);
    } else {
        echo json_encode(['ok' => true, 'data' => $report], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . PHP_EOL;
    }

    exit($report['coincide'] ? 0 : 2);
} catch (Throwable $e) {
    fwrite(STDERR, json_encode([
        'ok' => false,
        'error' => $e->getMessage(),
    ], JSON_UNESCAPED_UNICODE) . PHP_EOL);
    exit(1);
}
