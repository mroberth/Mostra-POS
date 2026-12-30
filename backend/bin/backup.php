<?php

declare(strict_types=1);

/**
 * Script CLI multiplataforma de respaldo local para Mostra (OPE-06).
 * Respalda MariaDB (via mysqldump/mariadb-dump) y el directorio public/uploads/
 * dentro de backend/storage/backups/, escribiendo last_backup.json.
 *
 * Uso manual o cron:
 *   php backend/bin/backup.php
 *   php backend/bin/backup.php --dest=/ruta/usb/respaldos
 */

require_once dirname(__DIR__) . '/vendor/autoload.php';

use PosCore\Core\Config\Env;

$backendRoot = dirname(__DIR__);
if (is_file($backendRoot . '/.env')) {
    Env::load($backendRoot . '/.env');
} elseif (is_file($backendRoot . '/.env.example')) {
    Env::load($backendRoot . '/.env.example');
}

$timezone = Env::get('APP_TIMEZONE', 'America/Caracas') ?? 'America/Caracas';
date_default_timezone_set($timezone);

$secondaryDir = Env::get('BACKUP_SECONDARY_DIR', '');
$retentionCount = Env::int('BACKUP_RETENTION_COUNT', 30);
foreach ($argv as $arg) {
    if (str_starts_with($arg, '--dest=')) {
        $secondaryDir = trim(substr($arg, 7));
    } elseif (str_starts_with($arg, '--keep=')) {
        $retentionCount = (int) trim(substr($arg, 7));
    }
}
$retentionCount = max(0, $retentionCount);

/**
 * Ejecuta respaldo de BD + uploads y devuelve el manifiesto guardado en last_backup.json.
 *
 * @return array<string, mixed>
 */
function runMostraBackup(string $backendRoot, string $secondaryDir = '', int $retentionCount = 30): array
{
    $backupsDir = $backendRoot . '/storage/backups';
    if (!is_dir($backupsDir) && !mkdir($backupsDir, 0775, true) && !is_dir($backupsDir)) {
        throw new RuntimeException('No se pudo crear el directorio de respaldos: ' . $backupsDir);
    }

    $timestamp = date('Ymd_His');
    $isoNow = date('Y-m-d H:i:s');
    $snapshotDir = $backupsDir . '/mostra_' . $timestamp;
    if (!mkdir($snapshotDir, 0775, true) && !is_dir($snapshotDir)) {
        throw new RuntimeException('No se pudo crear la carpeta del respaldo.');
    }

    $dbHost = Env::get('DB_HOST', '127.0.0.1') ?? '127.0.0.1';
    $dbPort = Env::get('DB_PORT', '3306') ?? '3306';
    $dbName = Env::get('DB_DATABASE', 'pos_core') ?? 'pos_core';
    $dbUser = Env::get('DB_USERNAME', 'root') ?? 'root';
    $dbPass = Env::get('DB_PASSWORD', '') ?? '';

    $dumpBinary = null;
    foreach (['mariadb-dump', 'mysqldump'] as $candidate) {
        $check = trim((string) shell_exec('command -v ' . escapeshellarg($candidate) . ' 2>/dev/null'));
        if ($check !== '') {
            $dumpBinary = $check;
            break;
        }
    }

    $sqlFile = $snapshotDir . '/database_' . $dbName . '.sql';
    $dbDumpOk = false;
    $dbDumpNote = '';

    if ($dumpBinary !== null) {
        $envPrefix = $dbPass !== '' ? 'MYSQL_PWD=' . escapeshellarg($dbPass) . ' ' : '';
        $cmd = sprintf(
            '%s%s --host=%s --port=%s --user=%s --single-transaction --routines --triggers %s > %s 2>/dev/null',
            $envPrefix,
            escapeshellcmd($dumpBinary),
            escapeshellarg($dbHost),
            escapeshellarg($dbPort),
            escapeshellarg($dbUser),
            escapeshellarg($dbName),
            escapeshellarg($sqlFile),
        );
        $exitCode = 0;
        $output = [];
        exec($cmd, $output, $exitCode);
        if ($exitCode === 0 && is_file($sqlFile) && filesize($sqlFile) > 0) {
            $dbDumpOk = true;
            $dbDumpNote = basename($dumpBinary) . ' OK';
        } else {
            @unlink($sqlFile);
            $dbDumpNote = 'No se pudo volcar la BD con ' . basename($dumpBinary) . ' (codigo ' . $exitCode . ').';
        }
    } else {
        $dbDumpNote = 'No se encontro mariadb-dump ni mysqldump en el PATH.';
    }

    // Copiar public/uploads/ (imagenes WebP de productos y logotipo)
    $uploadsSrc = $backendRoot . '/public/uploads';
    $uploadsDst = $snapshotDir . '/uploads';
    $uploadsCount = 0;
    if (is_dir($uploadsSrc)) {
        $iterator = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($uploadsSrc, FilesystemIterator::SKIP_DOTS),
            RecursiveIteratorIterator::SELF_FIRST,
        );
        foreach ($iterator as $item) {
            $rel = substr($item->getPathname(), strlen($uploadsSrc) + 1);
            if ($rel === '' || str_ends_with($rel, '.gitkeep')) {
                continue;
            }
            $target = $uploadsDst . '/' . $rel;
            if ($item->isDir()) {
                if (!is_dir($target)) {
                    @mkdir($target, 0775, true);
                }
            } elseif ($item->isFile()) {
                $parent = dirname($target);
                if (!is_dir($parent)) {
                    @mkdir($parent, 0775, true);
                }
                if (@copy($item->getPathname(), $target)) {
                    $uploadsCount++;
                }
            }
        }
    }

    // Generar manifiesto SHA-256 para verificacion de integridad antes de restaurar
    $checksumLines = [];
    $totalBytes = 0;
    $sizeIter = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($snapshotDir, FilesystemIterator::SKIP_DOTS),
    );
    foreach ($sizeIter as $file) {
        if ($file->isFile()) {
            $totalBytes += $file->getSize();
            $rel = str_replace('\\', '/', substr($file->getPathname(), strlen($snapshotDir) + 1));
            if ($rel !== 'checksums.sha256') {
                $hash = hash_file('sha256', $file->getPathname());
                if ($hash !== false) {
                    $checksumLines[] = $hash . '  ' . $rel;
                }
            }
        }
    }
    sort($checksumLines);
    if ($checksumLines !== []) {
        file_put_contents($snapshotDir . '/checksums.sha256', implode("\n", $checksumLines) . "\n");
        $totalBytes += (int) filesize($snapshotDir . '/checksums.sha256');
    }

    // Copia secundaria opcional (USB / carpeta de red / nube sincronizada)
    $secondaryOk = false;
    $secondaryNote = null;
    if ($secondaryDir !== '') {
        if (!is_dir($secondaryDir)) {
            @mkdir($secondaryDir, 0775, true);
        }
        if (is_dir($secondaryDir) && is_writable($secondaryDir)) {
            $secTarget = rtrim($secondaryDir, '/\\') . '/mostra_' . $timestamp;
            $copied = 0;
            $secIter = new RecursiveIteratorIterator(
                new RecursiveDirectoryIterator($snapshotDir, FilesystemIterator::SKIP_DOTS),
                RecursiveIteratorIterator::SELF_FIRST,
            );
            foreach ($secIter as $item) {
                $rel = substr($item->getPathname(), strlen($snapshotDir) + 1);
                $dest = $secTarget . '/' . $rel;
                if ($item->isDir()) {
                    @mkdir($dest, 0775, true);
                } elseif ($item->isFile()) {
                    @mkdir(dirname($dest), 0775, true);
                    if (@copy($item->getPathname(), $dest)) {
                        $copied++;
                    }
                }
            }
            $secondaryOk = $copied > 0 || $totalBytes === 0;
            $secondaryNote = $secondaryOk ? 'Copia secundaria completada' : 'No se pudieron copiar archivos al destino secundario';
        } else {
            $secondaryNote = 'Destino secundario no accesible o sin permisos de escritura';
        }
    }

    if (!$dbDumpOk && $uploadsCount === 0) {
        throw new RuntimeException('Respaldo incompleto: ' . $dbDumpNote);
    }

    // Rotacion segura: conservar los ultimos N snapshots mostra_YYYYMMDD_HHMMSS
    $prunedCount = 0;
    if ($retentionCount > 0) {
        $prunedCount = pruneOldSnapshots($backupsDir, $retentionCount);
    }

    $manifest = [
        'ultimo_exitoso_en' => $isoNow,
        'carpeta' => basename($snapshotDir),
        'bd_incluida' => $dbDumpOk,
        'bd_detalle' => $dbDumpNote,
        'archivos_uploads' => $uploadsCount,
        'tamano_bytes' => $totalBytes,
        'checksums_sha256' => $checksumLines !== [],
        'respaldos_depurados' => $prunedCount,
        'retencion_configurada' => $retentionCount,
        'copia_secundaria_ok' => $secondaryOk,
        'copia_secundaria_ruta' => $secondaryDir !== '' ? $secondaryDir : null,
        'copia_secundaria_detalle' => $secondaryNote,
    ];

    file_put_contents(
        $backupsDir . '/last_backup.json',
        json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
    );

    return $manifest;
}

function pruneOldSnapshots(string $backupsDir, int $keep): int
{
    $entries = @scandir($backupsDir);
    if (!is_array($entries)) {
        return 0;
    }

    $snapshots = [];
    foreach ($entries as $entry) {
        if (preg_match('/^mostra_\d{8}_\d{6}$/', $entry) === 1 && is_dir($backupsDir . '/' . $entry)) {
            $snapshots[] = $entry;
        }
    }
    rsort($snapshots);

    $removed = 0;
    foreach (array_slice($snapshots, $keep) as $oldName) {
        $target = $backupsDir . '/' . $oldName;
        $iter = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($target, FilesystemIterator::SKIP_DOTS),
            RecursiveIteratorIterator::CHILD_FIRST,
        );
        foreach ($iter as $item) {
            if ($item->isDir()) {
                @rmdir($item->getPathname());
            } else {
                @unlink($item->getPathname());
            }
        }
        if (@rmdir($target)) {
            $removed++;
        }
    }

    return $removed;
}

if (PHP_SAPI === 'cli' && realpath((string) ($_SERVER['SCRIPT_FILENAME'] ?? '')) === __FILE__) {
    try {
        $result = runMostraBackup($backendRoot, $secondaryDir, $retentionCount);
        echo json_encode(['ok' => true, 'data' => $result], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . PHP_EOL;
        exit(0);
    } catch (Throwable $e) {
        fwrite(STDERR, 'Error en respaldo: ' . $e->getMessage() . PHP_EOL);
        exit(1);
    }
}
