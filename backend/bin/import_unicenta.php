<?php

declare(strict_types=1);

/**
 * Script CLI de migracion idempotente desde uniCenta oPOS hacia Mostra (MIG-01).
 *
 * Ejemplos de uso:
 *   # Simulacion sin escribir en BD ni en disco:
 *   php backend/bin/import_unicenta.php --source-db=unicenta_opos --source-user=root --source-pass=secreto --dry-run
 *
 *   # Importacion real (precios origen en USD):
 *   php backend/bin/import_unicenta.php --source-db=unicenta_opos --source-user=root --source-pass=secreto --warehouse-code=PRINCIPAL
 *
 *   # Importacion real si uniCenta tenia precios en VES:
 *   php backend/bin/import_unicenta.php --source-db=unicenta_opos --price-mode=ves --bcv-rate=52.3500
 */

require_once dirname(__DIR__) . '/vendor/autoload.php';

use PosCore\Core\Config\Env;
use PosCore\Core\Database\Connection;
use PosCore\Modules\Migration\UnicentaImporter;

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
    'source-host::',
    'source-port::',
    'source-db::',
    'source-user::',
    'source-pass::',
    'source-dsn::',
    'warehouse-code::',
    'price-mode::',
    'bcv-rate::',
    'user-id::',
    'skip-stock',
    'dry-run',
    'help',
]);

if ($opts === false || isset($opts['help'])) {
    echo <<<'TXT'
Uso: php backend/bin/import_unicenta.php [opciones]

Opciones origen (uniCenta oPOS):
  --source-host=HOST        Host MariaDB/MySQL de uniCenta (defecto: 127.0.0.1)
  --source-port=PUERTO      Puerto MariaDB/MySQL de uniCenta (defecto: 3306)
  --source-db=NOMBRE        Base de datos de uniCenta (requerido si no usa --source-dsn)
  --source-user=USUARIO     Usuario lectura uniCenta (defecto: DB_USERNAME de .env)
  --source-pass=CLAVE       Clave lectura uniCenta (defecto: DB_PASSWORD de .env)
  --source-dsn=DSN          DSN PDO personalizado (alternativa a host/port/db)

Opciones de importacion:
  --warehouse-code=CODIGO   Almacen destino en Mostra (defecto: PRINCIPAL)
  --price-mode=usd|ves      Moneda de PRICEBUY/PRICESELL en uniCenta (defecto: usd)
  --bcv-rate=TASA           Tasa BCV para convertir si --price-mode=ves (ej. 52.3500)
  --user-id=ID              ID de usuario Mostra para el movimiento de apertura en Kardex
  --skip-stock              No importar saldos iniciales de stockcurrent
  --dry-run                 Simula el mapeo sin escribir en Mostra ni extraer imagenes
  --help                    Muestra esta ayuda

TXT;
    exit(isset($opts['help']) ? 0 : 1);
}

try {
    $sourceDsn = isset($opts['source-dsn']) ? trim((string) $opts['source-dsn']) : '';
    $sourceUser = isset($opts['source-user']) ? (string) $opts['source-user'] : (Env::get('DB_USERNAME', 'root') ?? 'root');
    $sourcePass = isset($opts['source-pass']) ? (string) $opts['source-pass'] : (Env::get('DB_PASSWORD', '') ?? '');

    if ($sourceDsn === '') {
        $sourceDb = isset($opts['source-db']) ? trim((string) $opts['source-db']) : '';
        if ($sourceDb === '') {
            throw new RuntimeException('Debe indicar --source-db=NOMBRE o --source-dsn=DSN.');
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

    $importer = new UnicentaImporter(
        legacyPdo: $legacyPdo,
        targetPdo: $targetPdo,
        publicRoot: $backendRoot . '/public',
        storageDir: $backendRoot . '/storage',
    );

    $result = $importer->import([
        'dry_run' => isset($opts['dry-run']),
        'warehouse_code' => isset($opts['warehouse-code']) ? (string) $opts['warehouse-code'] : 'PRINCIPAL',
        'price_mode' => isset($opts['price-mode']) ? (string) $opts['price-mode'] : 'usd',
        'bcv_rate' => isset($opts['bcv-rate']) ? (string) $opts['bcv-rate'] : '1.0000',
        'user_id' => isset($opts['user-id']) && $opts['user-id'] !== '' ? (int) $opts['user-id'] : null,
        'import_stock' => !isset($opts['skip-stock']),
    ]);

    echo json_encode(['ok' => true, 'data' => $result], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . PHP_EOL;
    exit(0);
} catch (Throwable $e) {
    fwrite(STDERR, json_encode([
        'ok' => false,
        'error' => $e->getMessage(),
    ], JSON_UNESCAPED_UNICODE) . PHP_EOL);
    exit(1);
}
