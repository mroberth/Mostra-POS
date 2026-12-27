#!/usr/bin/env php
<?php

declare(strict_types=1);

/**
 * Script CLI exclusivo para crear, activar, desactivar y rotar la clave del
 * usuario tecnico 'soporte' (DIA-01).
 *
 * El rol 'soporte' esta aislado de permisos comerciales (solo 'sistema.diagnosticar')
 * y permanece desactivado por defecto en produccion.
 *
 * Uso:
 *   php backend/bin/support_user.php crear [--usuario=soporte] [--nombre="Soporte tecnico"] [--clave=... | --generar] [--activar]
 *   php backend/bin/support_user.php activar [--usuario=soporte]
 *   php backend/bin/support_user.php desactivar [--usuario=soporte]
 *   php backend/bin/support_user.php rotar-clave [--usuario=soporte] [--clave=... | --generar]
 *   php backend/bin/support_user.php estado [--usuario=soporte]
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => false, 'error' => ['code' => 'CLI_ONLY', 'message' => 'Este script solo puede ejecutarse por CLI.']]);
    exit(1);
}

require_once dirname(__DIR__) . '/vendor/autoload.php';

use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Config\Env;
use PosCore\Core\Database\Connection;
use PosCore\Modules\Diagnostics\SupportUserCliManager;

$backendRoot = dirname(__DIR__);
if (is_file($backendRoot . '/.env')) {
    Env::load($backendRoot . '/.env');
} elseif (is_file($backendRoot . '/.env.example')) {
    Env::load($backendRoot . '/.env.example');
}

$timezone = Env::get('APP_TIMEZONE', 'America/Caracas') ?? 'America/Caracas';
date_default_timezone_set($timezone);

function printSupportCliHelp(): void
{
    echo <<<'TXT'
Gestion CLI del usuario tecnico 'soporte' (Mostra — Fase 11)

Uso:
  php backend/bin/support_user.php <comando> [opciones]

Comandos:
  crear         Crea el usuario soporte (DESACTIVADO por defecto)
  activar       Activa temporalmente la cuenta soporte
  desactivar    Desactiva la cuenta soporte (recomendado tras terminar)
  rotar-clave   Asigna una nueva clave (min. 12 caracteres) o genera una segura
  estado        Muestra el estado actual de la cuenta soporte

Opciones:
  --usuario=NOMBRE   Nombre de usuario (por defecto: soporte)
  --nombre=TEXTO     Nombre completo (solo para crear)
  --clave=VALOR      Clave en texto plano (no recomendado en historial; prefiere prompt o --generar)
  --generar          Genera una clave aleatoria segura de 20 caracteres
  --activar          Solo para 'crear': activar inmediatamente tras crear
  --help             Muestra esta ayuda

TXT;
}

/**
 * Lee una clave por consola sin mostrar caracteres si el entorno POSIX lo permite.
 */
function promptHiddenPassword(string $prompt): string
{
    fwrite(STDOUT, $prompt);
    $sttyAvailable = function_exists('shell_exec') && PHP_OS_FAMILY !== 'Windows' && stream_isatty(STDIN);
    if ($sttyAvailable) {
        @shell_exec('stty -echo');
    }
    $line = fgets(STDIN);
    if ($sttyAvailable) {
        @shell_exec('stty echo');
        fwrite(STDOUT, PHP_EOL);
    }
    return is_string($line) ? rtrim($line, "\r\n") : '';
}

$args = array_slice($argv, 1);
if ($args === [] || in_array('--help', $args, true) || in_array('-h', $args, true)) {
    printSupportCliHelp();
    exit(0);
}

$command = strtolower(trim((string) array_shift($args)));
$options = [
    'usuario' => SupportUserCliManager::DEFAULT_USERNAME,
    'nombre' => SupportUserCliManager::DEFAULT_FULL_NAME,
    'clave' => null,
    'generar' => false,
    'activar' => false,
];

foreach ($args as $arg) {
    if (str_starts_with($arg, '--usuario=')) {
        $options['usuario'] = trim(substr($arg, 10));
    } elseif (str_starts_with($arg, '--nombre=')) {
        $options['nombre'] = trim(substr($arg, 9));
    } elseif (str_starts_with($arg, '--clave=')) {
        $options['clave'] = substr($arg, 8);
    } elseif ($arg === '--generar') {
        $options['generar'] = true;
    } elseif ($arg === '--activar') {
        $options['activar'] = true;
    } else {
        fwrite(STDERR, "Opcion desconocida: {$arg}\n");
        exit(2);
    }
}

try {
    $pdo = Connection::get();
    $manager = new SupportUserCliManager($pdo, new AuditLogger($pdo));

    switch ($command) {
        case 'crear':
            $password = $options['clave'];
            if (!$options['generar'] && ($password === null || $password === '')) {
                $password = promptHiddenPassword('Clave para soporte (min. 12 caracteres, vacio para generar): ');
                if ($password === '') {
                    $password = null;
                }
            }
            $result = $manager->create(
                username: $options['usuario'],
                fullName: $options['nombre'],
                password: $options['generar'] ? null : $password,
                activate: $options['activar'],
            );
            echo json_encode(['ok' => true, 'data' => $result], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . PHP_EOL;
            if (!$result['activo']) {
                fwrite(STDOUT, "Nota: La cuenta quedo DESACTIVADA por seguridad. Activala solo cuando la necesites con:\n");
                fwrite(STDOUT, "  php backend/bin/support_user.php activar --usuario={$result['nombre_usuario']}\n");
            }
            exit(0);

        case 'activar':
            $result = $manager->setActive($options['usuario'], true);
            echo json_encode(['ok' => true, 'data' => $result], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . PHP_EOL;
            fwrite(STDOUT, "Advertencia: Recuerda ejecutar 'desactivar' al finalizar las tareas de soporte.\n");
            exit(0);

        case 'desactivar':
            $result = $manager->setActive($options['usuario'], false);
            echo json_encode(['ok' => true, 'data' => $result], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . PHP_EOL;
            exit(0);

        case 'rotar-clave':
            $password = $options['clave'];
            if (!$options['generar'] && ($password === null || $password === '')) {
                $password = promptHiddenPassword('Nueva clave para soporte (min. 12 caracteres, vacio para generar): ');
                if ($password === '') {
                    $password = null;
                }
            }
            $result = $manager->rotatePassword(
                username: $options['usuario'],
                newPassword: $options['generar'] ? null : $password,
            );
            echo json_encode(['ok' => true, 'data' => $result], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . PHP_EOL;
            exit(0);

        case 'estado':
            $status = $manager->getStatus($options['usuario']);
            if ($status === null) {
                echo json_encode([
                    'ok' => true,
                    'data' => [
                        'existe' => false,
                        'nombre_usuario' => strtolower(trim($options['usuario'])),
                    ],
                ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . PHP_EOL;
                exit(0);
            }
            echo json_encode([
                'ok' => true,
                'data' => ['existe' => true] + $status,
            ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . PHP_EOL;
            exit(0);

        default:
            fwrite(STDERR, "Comando invalido: {$command}\n");
            printSupportCliHelp();
            exit(2);
    }
} catch (Throwable $e) {
    fwrite(STDERR, 'Error: ' . $e->getMessage() . PHP_EOL);
    exit(1);
}
