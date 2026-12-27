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
foreach ($argv as $arg) {
    if (str_starts_with($arg, '--dest=')) {
        $secondaryDir = trim(substr($arg, 7));
    }
}

/**
 * Ejecuta respaldo de BD + uploads y devuelve el manifiesto guardado en last_backup.json.
 *
 * @return array<string, mixed>
 */
function runMostraBackup(string $backendRoot, string $secondaryDir = ''): array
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

    // Calcular tamano total del snapshot
    $totalBytes = 0;
    $sizeIter = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($snapshotDir, FilesystemIterator::SKIP_DOTS),
    );
    foreach ($sizeIter as $file) {
        if ($file->isFile()) {
            $totalBytes += $file->getSize();
        }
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

    $manifest = [
        'ultimo_exitoso_en' => $isoNow,
        'carpeta' => basename($snapshotDir),
        'bd_incluida' => $dbDumpOk,
        'bd_detalle' => $dbDumpNote,
        'archivos_uploads' => $uploadsCount,
        'tamano_bytes' => $totalBytes,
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

if (PHP_SAPI === 'cli' && realpath((string) ($_SERVER['SCRIPT_FILENAME'] ?? '')) === __FILE__) {
    try {
        $result = runMostraBackup($backendRoot, $secondaryDir);
        echo json_encode(['ok' => true, 'data' => $result], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . PHP_EOL;
        exit(0);
    } catch (Throwable $e) {
        fwrite(STDERR, 'Error en respaldo: ' . $e->getMessage() . PHP_EOL);
        exit(1);
    }
}
