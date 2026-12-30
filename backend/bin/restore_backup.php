#!/usr/bin/env php
<?php

declare(strict_types=1);

/**
 * Verificador y restaurador seguro de respaldos de Mostra (PROD-04).
 *
 * Modos de uso:
 *   1) Solo verificar integridad (por defecto, 100% seguro, no modifica nada):
 *      php backend/bin/restore_backup.php --latest --verify-only
 *      php backend/bin/restore_backup.php --snapshot=mostra_20261229_020000 --verify-only
 *
 *   2) Probar restauracion en una BD limpia de prueba (no toca la BD activa ni uploads):
 *      php backend/bin/restore_backup.php --latest --target-db=pos_core_restore_test
 *
 *   3) Restauracion completa sobre la tienda activa (exige confirmacion explicita):
 *      php backend/bin/restore_backup.php --snapshot=mostra_20261229_020000 --apply --confirm=RESTAURAR
 */

require_once dirname(__DIR__) . '/vendor/autoload.php';

use PosCore\Core\Config\Env;

$backendRoot = dirname(__DIR__);
if (is_file($backendRoot . '/.env')) {
    Env::load($backendRoot . '/.env');
} elseif (is_file($backendRoot . '/.env.example')) {
    Env::load($backendRoot . '/.env.example');
}

$backupsDir = $backendRoot . '/storage/backups';
$snapshotArg = '';
$useLatest = false;
$verifyOnly = false;
$apply = false;
$confirm = '';
$targetDb = '';

foreach (array_slice($argv, 1) as $arg) {
    if ($arg === '--latest') {
        $useLatest = true;
    } elseif ($arg === '--verify-only') {
        $verifyOnly = true;
    } elseif ($arg === '--apply') {
        $apply = true;
    } elseif (str_starts_with($arg, '--snapshot=')) {
        $snapshotArg = trim(substr($arg, 11));
    } elseif (str_starts_with($arg, '--confirm=')) {
        $confirm = trim(substr($arg, 10));
    } elseif (str_starts_with($arg, '--target-db=')) {
        $targetDb = trim(substr($arg, 12));
    }
}

if (!$apply && $targetDb === '') {
    $verifyOnly = true;
}

if ($useLatest || $snapshotArg === '') {
    $entries = @scandir($backupsDir) ?: [];
    $found = [];
    foreach ($entries as $entry) {
        if (preg_match('/^mostra_\d{8}_\d{6}$/', $entry) === 1 && is_dir($backupsDir . '/' . $entry)) {
            $found[] = $entry;
        }
    }
    rsort($found);
    if ($found === []) {
        fwrite(STDERR, "No se encontraron respaldos en {$backupsDir}.\n");
        exit(1);
    }
    $snapshotArg = $found[0];
}

// Resolver ruta (acepta nombre dentro de storage/backups o ruta absoluta)
$snapshotDir = is_dir($snapshotArg) ? rtrim($snapshotArg, '/\\') : $backupsDir . '/' . basename($snapshotArg);
if (!is_dir($snapshotDir)) {
    fwrite(STDERR, "Respaldo no encontrado: {$snapshotDir}\n");
    exit(1);
}

// 1. Verificar integridad SHA-256 si existe manifiesto
$checksumFile = $snapshotDir . '/checksums.sha256';
$checksumChecked = 0;
if (is_file($checksumFile)) {
    $lines = file($checksumFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [];
    foreach ($lines as $line) {
        if (!preg_match('/^([a-f0-9]{64})\s{2}(.+)$/', $line, $m)) {
            fwrite(STDERR, "Linea invalida en checksums.sha256: {$line}\n");
            exit(1);
        }
        $expectedHash = $m[1];
        $relPath = str_replace(['..\\', '../'], '', $m[2]);
        $fullPath = $snapshotDir . '/' . $relPath;
        if (!is_file($fullPath)) {
            fwrite(STDERR, "Falta archivo listado en checksums.sha256: {$relPath}\n");
            exit(1);
        }
        $actualHash = hash_file('sha256', $fullPath);
        if ($actualHash === false || !hash_equals($expectedHash, $actualHash)) {
            fwrite(STDERR, "CHECKSUM INVALIDO para {$relPath}. Respaldo corrupto o alterado.\n");
            exit(1);
        }
        $checksumChecked++;
    }
}

// 2. Localizar archivo SQL y contar uploads
$sqlFiles = glob($snapshotDir . '/database_*.sql') ?: [];
$sqlFile = $sqlFiles[0] ?? null;
$uploadsSrc = $snapshotDir . '/uploads';
$uploadsCount = 0;
if (is_dir($uploadsSrc)) {
    $iter = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($uploadsSrc, FilesystemIterator::SKIP_DOTS),
    );
    foreach ($iter as $item) {
        if ($item->isFile()) {
            $uploadsCount++;
        }
    }
}

$clientBinary = null;
foreach (['mariadb', 'mysql'] as $candidate) {
    $found = trim((string) shell_exec('command -v ' . escapeshellarg($candidate) . ' 2>/dev/null'));
    if ($found !== '') {
        $clientBinary = $found;
        break;
    }
}

if ($verifyOnly) {
    echo json_encode([
        'ok' => true,
        'modo' => 'verify_only',
        'snapshot' => basename($snapshotDir),
        'checksums_verificados' => $checksumChecked,
        'checksums_presente' => is_file($checksumFile),
        'sql_presente' => $sqlFile !== null,
        'sql_bytes' => $sqlFile !== null ? (int) filesize($sqlFile) : 0,
        'archivos_uploads' => $uploadsCount,
        'cliente_bd_disponible' => $clientBinary !== null ? basename($clientBinary) : null,
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . PHP_EOL;
    exit(0);
}

// Validaciones de restauracion
if ($sqlFile === null) {
    fwrite(STDERR, "Este respaldo no contiene un archivo database_*.sql.\n");
    exit(1);
}
if ($clientBinary === null) {
    fwrite(STDERR, "No se encontro mariadb ni mysql en el PATH.\n");
    exit(1);
}

$dbHost = Env::get('DB_HOST', '127.0.0.1') ?? '127.0.0.1';
$dbPort = Env::get('DB_PORT', '3306') ?? '3306';
$dbUser = Env::get('DB_USERNAME', 'root') ?? 'root';
$dbPass = Env::get('DB_PASSWORD', '') ?? '';
$activeDb = Env::get('DB_DATABASE', 'pos_core') ?? 'pos_core';

$envPrefix = $dbPass !== '' ? 'MYSQL_PWD=' . escapeshellarg($dbPass) . ' ' : '';

if ($targetDb !== '') {
    if (!preg_match('/^[A-Za-z0-9_]{2,64}$/', $targetDb)) {
        fwrite(STDERR, "Nombre de BD destino invalido: {$targetDb}\n");
        exit(1);
    }
    if ($targetDb === $activeDb && $confirm !== 'RESTAURAR') {
        fwrite(STDERR, "Para sobrescribir la BD activa ({$activeDb}) debes usar --apply --confirm=RESTAURAR.\n");
        exit(1);
    }
    $createCmd = sprintf(
        '%s%s --host=%s --port=%s --user=%s -e %s',
        $envPrefix,
        escapeshellcmd($clientBinary),
        escapeshellarg($dbHost),
        escapeshellarg($dbPort),
        escapeshellarg($dbUser),
        escapeshellarg("CREATE DATABASE IF NOT EXISTS `{$targetDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"),
    );
    $exitCreate = 0;
    exec($createCmd, $outCreate, $exitCreate);
    if ($exitCreate !== 0) {
        fwrite(STDERR, "No se pudo crear la BD de destino {$targetDb} (codigo {$exitCreate}).\n");
        exit(1);
    }

    $restoreCmd = sprintf(
        '%s%s --host=%s --port=%s --user=%s %s < %s',
        $envPrefix,
        escapeshellcmd($clientBinary),
        escapeshellarg($dbHost),
        escapeshellarg($dbPort),
        escapeshellarg($dbUser),
        escapeshellarg($targetDb),
        escapeshellarg($sqlFile),
    );
    $exitRestore = 0;
    exec($restoreCmd, $outRestore, $exitRestore);
    if ($exitRestore !== 0) {
        fwrite(STDERR, "Error restaurando SQL en {$targetDb} (codigo {$exitRestore}).\n");
        exit(1);
    }

    echo json_encode([
        'ok' => true,
        'modo' => 'restore_test_db',
        'snapshot' => basename($snapshotDir),
        'base_datos_destino' => $targetDb,
        'checksums_verificados' => $checksumChecked,
        'uploads_no_tocados' => true,
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . PHP_EOL;
    exit(0);
}

// Restauracion sobre produccion activa
if ($confirm !== 'RESTAURAR') {
    fwrite(STDERR, "Operacion destructiva cancelada. Agrega --confirm=RESTAURAR para sobrescribir {$activeDb} y public/uploads/.\n");
    exit(1);
}

$restoreCmd = sprintf(
    '%s%s --host=%s --port=%s --user=%s %s < %s',
    $envPrefix,
    escapeshellcmd($clientBinary),
    escapeshellarg($dbHost),
    escapeshellarg($dbPort),
    escapeshellarg($dbUser),
    escapeshellarg($activeDb),
    escapeshellarg($sqlFile),
);
$exitRestore = 0;
exec($restoreCmd, $outRestore, $exitRestore);
if ($exitRestore !== 0) {
    fwrite(STDERR, "Error restaurando BD activa {$activeDb} (codigo {$exitRestore}).\n");
    exit(1);
}

$restoredUploads = 0;
$uploadsDst = $backendRoot . '/public/uploads';
if (is_dir($uploadsSrc)) {
    if (!is_dir($uploadsDst)) {
        @mkdir($uploadsDst, 0775, true);
    }
    $iter = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($uploadsSrc, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::SELF_FIRST,
    );
    foreach ($iter as $item) {
        $rel = substr($item->getPathname(), strlen($uploadsSrc) + 1);
        $dest = $uploadsDst . '/' . $rel;
        if ($item->isDir()) {
            if (!is_dir($dest)) {
                @mkdir($dest, 0775, true);
            }
        } elseif ($item->isFile()) {
            @mkdir(dirname($dest), 0775, true);
            if (@copy($item->getPathname(), $dest)) {
                $restoredUploads++;
            }
        }
    }
}

echo json_encode([
    'ok' => true,
    'modo' => 'restore_live',
    'snapshot' => basename($snapshotDir),
    'base_datos_destino' => $activeDb,
    'checksums_verificados' => $checksumChecked,
    'archivos_uploads_restaurados' => $restoredUploads,
], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . PHP_EOL;
