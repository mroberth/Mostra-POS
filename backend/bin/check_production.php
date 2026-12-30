#!/usr/bin/env php
<?php

declare(strict_types=1);

/**
 * Auditoria CLI de preparacion para produccion (PROD-03).
 * Nunca modifica la BD ni imprime valores secretos.
 *
 * Uso:
 *   php backend/bin/check_production.php
 *   php backend/bin/check_production.php --generate-secrets
 *   php backend/bin/check_production.php --env=/ruta/a/.env
 */

require_once dirname(__DIR__) . '/vendor/autoload.php';

use PosCore\Core\Config\Env;
use PosCore\Core\Database\Connection;
use PosCore\Core\Security\TokenManager;

if (in_array('--generate-secrets', $argv, true)) {
    echo 'APP_SECRET=' . bin2hex(random_bytes(32)) . PHP_EOL;
    echo 'FISCAL_ARCHIVE_KEY=' . bin2hex(random_bytes(32)) . PHP_EOL;
    echo 'DB_PASSWORD=' . rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '=') . PHP_EOL;
    exit(0);
}

$backendRoot = dirname(__DIR__);
$envPath = $backendRoot . '/.env';
foreach ($argv as $arg) {
    if (str_starts_with($arg, '--env=')) {
        $envPath = trim(substr($arg, 6));
    }
}

$checks = [];
$addCheck = static function (string $status, string $name, string $detail) use (&$checks): void {
    $checks[] = ['status' => $status, 'name' => $name, 'detail' => $detail];
};

if (!is_file($envPath)) {
    $addCheck('FAIL', 'Archivo .env', 'No se encontro ' . $envPath);
} else {
    Env::load($envPath);
    $addCheck('OK', 'Archivo .env', 'Cargado desde ' . basename($envPath));
}

// 1. Entorno y debug
$appEnv = strtolower(trim((string) (Env::get('APP_ENV', '') ?? '')));
$appDebug = Env::bool('APP_DEBUG', false);
$addCheck(
    $appEnv === 'production' ? 'OK' : 'FAIL',
    'APP_ENV',
    $appEnv === 'production' ? 'production' : sprintf('Actual: "%s" (debe ser "production").', $appEnv ?: 'vacio'),
);
$addCheck(
    !$appDebug ? 'OK' : 'FAIL',
    'APP_DEBUG',
    !$appDebug ? 'false (sin trazas internas expuestas)' : 'true (desactivar en produccion).',
);

// 2. Secretos criptograficos
$appSecret = trim((string) (Env::get('APP_SECRET', '') ?? ''));
$isPlaceholder = static fn(string $val): bool =>
    $val === ''
    || $val === TokenManager::DEFAULT_DEV_SECRET
    || str_contains(strtolower($val), 'cambia')
    || str_contains(strtolower($val), 'reemplaza')
    || str_contains(strtolower($val), 'changeme');

if ($isPlaceholder($appSecret) || strlen($appSecret) < 32) {
    $addCheck('FAIL', 'APP_SECRET', 'Ausente, de ejemplo o menor a 32 caracteres. Genera uno con --generate-secrets.');
} else {
    $addCheck('OK', 'APP_SECRET', sprintf('Configurado (%d caracteres).', strlen($appSecret)));
}

$fiscalKey = trim((string) (Env::get('FISCAL_ARCHIVE_KEY', '') ?? ''));
if ($isPlaceholder($fiscalKey) || strlen($fiscalKey) < 32) {
    $addCheck('WARN', 'FISCAL_ARCHIVE_KEY', 'No configurada o insegura (minimo 32 caracteres si usas Archivo Fiscal 10 anos).');
} elseif ($fiscalKey === $appSecret) {
    $addCheck('WARN', 'FISCAL_ARCHIVE_KEY', 'Usa una clave distinta a APP_SECRET para mayor aislamiento.');
} else {
    $addCheck('OK', 'FISCAL_ARCHIVE_KEY', sprintf('Configurada e independiente (%d caracteres).', strlen($fiscalKey)));
}

// 3. Base de datos y aislamiento de red
$dbHost = strtolower(trim((string) (Env::get('DB_HOST', '') ?? '')));
$dbUser = trim((string) (Env::get('DB_USERNAME', '') ?? ''));
$dbPass = (string) (Env::get('DB_PASSWORD', '') ?? '');

$addCheck(
    in_array($dbHost, ['127.0.0.1', 'localhost', '::1'], true) ? 'OK' : 'WARN',
    'DB_HOST',
    in_array($dbHost, ['127.0.0.1', 'localhost', '::1'], true)
        ? $dbHost . ' (restringido a local)'
        : $dbHost . ' (asegura que el puerto 3306 no quede abierto a toda la red).',
);
$addCheck(
    $dbUser !== '' && strtolower($dbUser) !== 'root' ? 'OK' : 'FAIL',
    'DB_USERNAME',
    $dbUser !== '' && strtolower($dbUser) !== 'root'
        ? sprintf('Usuario dedicado ("%s").', $dbUser)
        : sprintf('Actual: "%s" (usa un usuario dedicado, ej. mostra_app; ver deploy/mariadb-user.sql).', $dbUser ?: 'vacio'),
);
$addCheck(
    strlen($dbPass) >= 12 && !$isPlaceholder($dbPass) ? 'OK' : 'FAIL',
    'DB_PASSWORD',
    strlen($dbPass) >= 12 && !$isPlaceholder($dbPass)
        ? 'Configurada (longitud >= 12).'
        : 'Vacia, de ejemplo o demasiado corta (usa al menos 12 caracteres).',
);

// 4. CORS
$cors = trim((string) (Env::get('CORS_ALLOWED_ORIGINS', '') ?? ''));
$addCheck(
    $cors !== '*' ? 'OK' : 'WARN',
    'CORS_ALLOWED_ORIGINS',
    $cors !== '*' ? ($cors ?: '(vacio — solo mismo origen)') : 'Comodin "*" activo (restringe al origen LAN en produccion).',
);

// 5. Extensiones PHP requeridas
$requiredExts = ['pdo_mysql', 'bcmath', 'mbstring', 'openssl', 'json', 'zip'];
$missingExts = array_values(array_filter($requiredExts, static fn(string $ext): bool => !extension_loaded($ext)));
$addCheck(
    $missingExts === [] ? 'OK' : 'FAIL',
    'Extensiones PHP',
    $missingExts === [] ? 'Todas presentes (' . implode(', ', $requiredExts) . ').' : 'Faltan: ' . implode(', ', $missingExts),
);

// 6. Permisos de escritura
foreach (['storage', 'storage/backups', 'storage/logs', 'public/uploads'] as $rel) {
    $path = $backendRoot . '/' . $rel;
    if (!is_dir($path)) {
        $addCheck('WARN', "Directorio {$rel}", 'No existe todavia.');
    } elseif (!is_writable($path)) {
        $addCheck('FAIL', "Directorio {$rel}", 'Sin permisos de escritura.');
    } else {
        $addCheck('OK', "Directorio {$rel}", 'Con permisos de escritura.');
    }
}

// 7. Herramientas de respaldo y estado
$hasDump = false;
foreach (['mariadb-dump', 'mysqldump'] as $bin) {
    $found = trim((string) shell_exec('command -v ' . escapeshellarg($bin) . ' 2>/dev/null'));
    if ($found !== '') {
        $hasDump = true;
        $addCheck('OK', 'Herramienta dump BD', basename($found) . ' disponible.');
        break;
    }
}
if (!$hasDump) {
    $addCheck('FAIL', 'Herramienta dump BD', 'Instala mariadb-client o mysql-client para habilitar respaldos.');
}

$secondaryDir = trim((string) (Env::get('BACKUP_SECONDARY_DIR', '') ?? ''));
if ($secondaryDir === '') {
    $addCheck('WARN', 'BACKUP_SECONDARY_DIR', 'Sin destino secundario (pendrive / disco externo / NAS).');
} elseif (is_dir($secondaryDir) && is_writable($secondaryDir)) {
    $addCheck('OK', 'BACKUP_SECONDARY_DIR', 'Accesible y escribible: ' . $secondaryDir);
} else {
    $addCheck('WARN', 'BACKUP_SECONDARY_DIR', 'No accesible actualmente: ' . $secondaryDir);
}

$lastBackupFile = $backendRoot . '/storage/backups/last_backup.json';
if (is_file($lastBackupFile)) {
    $manifest = json_decode((string) file_get_contents($lastBackupFile), true);
    $lastAt = is_array($manifest) ? (string) ($manifest['ultimo_exitoso_en'] ?? '') : '';
    $ageHours = $lastAt !== '' ? round((time() - (int) strtotime($lastAt)) / 3600, 1) : null;
    if ($ageHours !== null && $ageHours <= 48) {
        $addCheck('OK', 'Ultimo respaldo', sprintf('Hace %.1f h (%s).', $ageHours, $lastAt));
    } else {
        $addCheck('WARN', 'Ultimo respaldo', 'Antiguo o invalido (' . ($lastAt ?: 'sin fecha') . '). Programa cron diario.');
    }
} else {
    $addCheck('WARN', 'Ultimo respaldo', 'Sin registros. Ejecuta php backend/bin/backup.php.');
}

// 8. Verificacion opcional de MariaDB + usuario soporte
try {
    $pdo = Connection::get();
    $addCheck('OK', 'Conexion MariaDB', 'Conectado correctamente.');
    $stmt = $pdo->query("SELECT activo FROM usuarios WHERE nombre_usuario = 'soporte' LIMIT 1");
    $row = $stmt !== false ? $stmt->fetch(PDO::FETCH_ASSOC) : false;
    if ($row !== false && (int) $row['activo'] === 1) {
        $addCheck('WARN', 'Usuario soporte', 'Esta ACTIVO. Desactivalo al finalizar mantenimiento con backend/bin/support_user.php disable.');
    } else {
        $addCheck('OK', 'Usuario soporte', 'Desactivado por defecto.');
    }
} catch (Throwable $e) {
    $addCheck('WARN', 'Conexion MariaDB', 'No verificada en este entorno: ' . $e->getMessage());
}

$fails = 0;
$warns = 0;
foreach ($checks as $c) {
    if ($c['status'] === 'FAIL') $fails++;
    if ($c['status'] === 'WARN') $warns++;
    printf("[%s] %-24s %s\n", $c['status'], $c['name'], $c['detail']);
}

echo PHP_EOL . sprintf('Resumen: %d OK, %d WARN, %d FAIL', count($checks) - $fails - $warns, $warns, $fails) . PHP_EOL;
exit($fails > 0 ? 1 : 0);
