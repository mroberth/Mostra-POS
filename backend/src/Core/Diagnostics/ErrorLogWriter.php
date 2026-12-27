<?php

declare(strict_types=1);

namespace PosCore\Core\Diagnostics;

use DateTimeImmutable;
use PDO;
use PosCore\Core\Database\Connection;
use Throwable;

/**
 * Escritor de errores en doble capa (DIA-02):
 * 1) Archivo JSONL diario en backend/storage/logs/errores-YYYY-MM-DD.jsonl (funciona sin MariaDB).
 * 2) Tabla 'registros_errores' en MariaDB deduplicada por huella_hash (mejor esfuerzo).
 */
final class ErrorLogWriter
{
    private static bool $writing = false;
    private static ?string $overrideLogsDir = null;

    private function __construct() {}

    public static function setLogsDirectory(?string $dir): void
    {
        self::$overrideLogsDir = $dir !== null && trim($dir) !== '' ? rtrim($dir, '/\\') : null;
    }

    public static function logsDirectory(): string
    {
        if (self::$overrideLogsDir !== null) {
            return self::$overrideLogsDir;
        }
        return dirname(__DIR__, 3) . '/storage/logs';
    }

    /**
     * @param array<string, mixed> $entry
     * @param PDO|null $pdo Conexión opcional (si es null intenta Connection::get() salvo que $skipDatabase=true)
     * @return array<string, mixed> Registro sanitizado escrito
     */
    public static function record(array $entry, ?PDO $pdo = null, bool $skipDatabase = false): array
    {
        if (self::$writing) {
            return [];
        }

        self::$writing = true;
        try {
            $now = new DateTimeImmutable('now');
            $timestamp = $now->format('Y-m-d H:i:s');
            $dateKey = $now->format('Y-m-d');

            $origin = self::normalizeOrigin((string) ($entry['origen'] ?? 'backend'));
            $severity = self::normalizeSeverity((string) ($entry['severidad'] ?? 'error'));
            $module = self::truncate((string) ($entry['modulo'] ?? 'sistema'), 60) ?: 'sistema';
            $errorCodeRaw = isset($entry['codigo_error']) ? trim((string) $entry['codigo_error']) : '';
            $errorCode = $errorCodeRaw !== '' ? self::truncate($errorCodeRaw, 80) : null;
            $message = ErrorSanitizer::sanitizeString((string) ($entry['mensaje'] ?? 'Error no especificado.'), 500);
            if ($message === '') {
                $message = 'Error no especificado.';
            }

            $httpMethodRaw = isset($entry['metodo_http']) ? strtoupper(trim((string) $entry['metodo_http'])) : '';
            $httpMethod = $httpMethodRaw !== '' ? self::truncate($httpMethodRaw, 10) : null;

            $routeRaw = isset($entry['ruta']) ? trim((string) $entry['ruta']) : '';
            $route = $routeRaw !== '' ? ErrorSanitizer::sanitizeString($routeRaw, 255) : null;

            $httpStatus = isset($entry['estado_http']) && is_numeric($entry['estado_http'])
                ? max(100, min(599, (int) $entry['estado_http']))
                : null;

            $file = ErrorSanitizer::normalizeFilePath(isset($entry['archivo']) ? (string) $entry['archivo'] : null);
            $line = isset($entry['linea']) && is_numeric($entry['linea']) && (int) $entry['linea'] > 0
                ? (int) $entry['linea']
                : null;

            $traceRaw = isset($entry['traza_sanitizada']) ? trim((string) $entry['traza_sanitizada']) : '';
            $trace = $traceRaw !== '' ? ErrorSanitizer::sanitizeString($traceRaw, 3500) : null;

            $contextInput = is_array($entry['contexto'] ?? null) ? $entry['contexto'] : null;
            $context = ErrorSanitizer::sanitizeContext($contextInput);

            $userId = isset($entry['usuario_id']) && is_numeric($entry['usuario_id']) && (int) $entry['usuario_id'] > 0
                ? (int) $entry['usuario_id']
                : null;
            $roleRaw = isset($entry['rol_codigo']) ? trim((string) $entry['rol_codigo']) : '';
            $roleCode = $roleRaw !== '' ? self::truncate($roleRaw, 40) : null;
            $terminalRaw = isset($entry['terminal_codigo']) ? trim((string) $entry['terminal_codigo']) : '';
            $terminalCode = $terminalRaw !== '' ? self::truncate($terminalRaw, 30) : null;

            $fingerprint = ErrorSanitizer::computeFingerprint(
                origin: $origin,
                module: $module,
                errorCode: $errorCode,
                file: $file,
                line: $line,
                message: $message,
            );

            $record = [
                'fecha' => $timestamp,
                'huella_hash' => $fingerprint,
                'origen' => $origin,
                'severidad' => $severity,
                'modulo' => $module,
                'codigo_error' => $errorCode,
                'mensaje' => $message,
                'metodo_http' => $httpMethod,
                'ruta' => $route,
                'estado_http' => $httpStatus,
                'archivo' => $file,
                'linea' => $line,
                'traza_sanitizada' => $trace,
                'contexto' => $context,
                'usuario_id' => $userId,
                'rol_codigo' => $roleCode,
                'terminal_codigo' => $terminalCode,
            ];

            // Capa 1: archivo JSONL (siempre primero, funciona con MariaDB caida)
            self::appendJsonl($dateKey, $record);

            // Capa 2: MariaDB (mejor esfuerzo, deduplicado por huella_hash)
            if (!$skipDatabase) {
                $dbOk = self::persistToDatabase($record, $pdo);
                $record['guardado_bd'] = $dbOk;
            } else {
                $record['guardado_bd'] = false;
            }

            return $record;
        } finally {
            self::$writing = false;
        }
    }

    public static function recordThrowable(
        Throwable $exception,
        string $origin = 'backend',
        string $severity = 'critico',
        string $module = 'backend',
        ?int $httpStatus = 500,
        ?string $errorCode = null,
        ?array $context = null,
        bool $skipDatabase = false,
    ): array {
        $route = null;
        $method = null;
        if (PHP_SAPI !== 'cli') {
            $rawUri = (string) ($_SERVER['REQUEST_URI'] ?? '');
            $parsedPath = parse_url($rawUri, PHP_URL_PATH);
            $route = is_string($parsedPath) && $parsedPath !== '' ? $parsedPath : null;
            $rawMethod = (string) ($_SERVER['REQUEST_METHOD'] ?? '');
            $method = $rawMethod !== '' ? $rawMethod : null;
        }

        if ($module === 'backend' && $route !== null) {
            $module = self::inferModuleFromPath($route);
        }

        $traceLines = explode("\n", $exception->getTraceAsString());
        $compactTrace = implode("\n", array_slice($traceLines, 0, 12));

        return self::record([
            'origen' => $origin,
            'severidad' => $severity,
            'modulo' => $module,
            'codigo_error' => $errorCode ?? $exception::class,
            'mensaje' => $exception->getMessage() !== '' ? $exception->getMessage() : $exception::class,
            'metodo_http' => $method,
            'ruta' => $route,
            'estado_http' => $httpStatus,
            'archivo' => $exception->getFile(),
            'linea' => $exception->getLine(),
            'traza_sanitizada' => $compactTrace,
            'contexto' => $context,
        ], skipDatabase: $skipDatabase);
    }

    /**
     * @return list<string> Fechas disponibles (descendente) YYYY-MM-DD
     */
    public static function listAvailableDates(): array
    {
        $dir = self::logsDirectory();
        if (!is_dir($dir)) {
            return [];
        }

        $files = @glob($dir . '/errores-*.jsonl');
        if (!is_array($files)) {
            return [];
        }

        $dates = [];
        foreach ($files as $file) {
            if (preg_match('/errores-(\d{4}-\d{2}-\d{2})\.jsonl$/', basename($file), $matches) === 1) {
                $dates[] = $matches[1];
            }
        }
        rsort($dates);
        return array_values(array_unique($dates));
    }

    /**
     * @return list<array<string, mixed>>
     */
    public static function readJsonlEntries(?string $date = null, int $limit = 100): array
    {
        $limit = max(1, min(300, $limit));
        $dir = self::logsDirectory();
        if (!is_dir($dir)) {
            return [];
        }

        if ($date !== null && $date !== '') {
            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) !== 1) {
                return [];
            }
            $filePath = $dir . '/errores-' . $date . '.jsonl';
        } else {
            $dates = self::listAvailableDates();
            if ($dates === []) {
                return [];
            }
            $filePath = $dir . '/errores-' . $dates[0] . '.jsonl';
        }

        if (!is_file($filePath) || !is_readable($filePath)) {
            return [];
        }

        $lines = @file($filePath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
        if (!is_array($lines) || $lines === []) {
            return [];
        }

        $slice = array_slice($lines, -$limit);
        $entries = [];
        foreach (array_reverse($slice) as $line) {
            $decoded = json_decode($line, true);
            if (is_array($decoded)) {
                $entries[] = $decoded;
            }
        }

        return $entries;
    }

    public static function inferModuleFromPath(string $path): string
    {
        $trimmed = trim($path, '/');
        $parts = explode('/', $trimmed);
        if (($parts[0] ?? '') === 'api' && isset($parts[1]) && $parts[1] !== '') {
            return self::truncate(strtolower($parts[1]), 60);
        }
        return $parts[0] !== '' ? self::truncate(strtolower($parts[0]), 60) : 'sistema';
    }

    /**
     * @param array<string, mixed> $record
     */
    private static function appendJsonl(string $dateKey, array $record): void
    {
        try {
            $dir = self::logsDirectory();
            if (!is_dir($dir)) {
                @mkdir($dir, 0775, true);
            }
            if (!is_dir($dir) || !is_writable($dir)) {
                return;
            }

            $file = $dir . '/errores-' . $dateKey . '.jsonl';
            $encoded = json_encode($record, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            if (!is_string($encoded)) {
                return;
            }

            @file_put_contents($file, $encoded . PHP_EOL, FILE_APPEND | LOCK_EX);
        } catch (Throwable) {
            // Nunca interrumpir la respuesta HTTP por un fallo al escribir el log
        }
    }

    /**
     * @param array<string, mixed> $record
     */
    private static function persistToDatabase(array $record, ?PDO $pdo): bool
    {
        try {
            $conn = $pdo ?? Connection::get();
            $contextJson = $record['contexto'] !== null
                ? json_encode($record['contexto'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
                : null;

            $stmt = $conn->prepare(<<<'SQL'
INSERT INTO registros_errores (
    huella_hash,
    origen,
    severidad,
    modulo,
    codigo_error,
    mensaje,
    metodo_http,
    ruta,
    estado_http,
    archivo,
    linea,
    traza_sanitizada,
    contexto_json,
    usuario_id,
    rol_codigo,
    terminal_codigo,
    ocurrencias,
    primera_vez,
    ultima_vez,
    estado
) VALUES (
    :huella_hash,
    :origen,
    :severidad,
    :modulo,
    :codigo_error,
    :mensaje,
    :metodo_http,
    :ruta,
    :estado_http,
    :archivo,
    :linea,
    :traza_sanitizada,
    :contexto_json,
    :usuario_id,
    :rol_codigo,
    :terminal_codigo,
    1,
    :primera_vez,
    :ultima_vez,
    'abierto'
)
ON DUPLICATE KEY UPDATE
    ocurrencias = ocurrencias + 1,
    ultima_vez = VALUES(ultima_vez),
    severidad = VALUES(severidad),
    estado_http = COALESCE(VALUES(estado_http), estado_http),
    traza_sanitizada = COALESCE(VALUES(traza_sanitizada), traza_sanitizada),
    contexto_json = COALESCE(VALUES(contexto_json), contexto_json),
    usuario_id = COALESCE(VALUES(usuario_id), usuario_id),
    rol_codigo = COALESCE(VALUES(rol_codigo), rol_codigo),
    terminal_codigo = COALESCE(VALUES(terminal_codigo), terminal_codigo),
    estado = IF(estado = 'resuelto', 'abierto', estado)
SQL);

            $stmt->execute([
                ':huella_hash' => $record['huella_hash'],
                ':origen' => $record['origen'],
                ':severidad' => $record['severidad'],
                ':modulo' => $record['modulo'],
                ':codigo_error' => $record['codigo_error'],
                ':mensaje' => $record['mensaje'],
                ':metodo_http' => $record['metodo_http'],
                ':ruta' => $record['ruta'],
                ':estado_http' => $record['estado_http'],
                ':archivo' => $record['archivo'],
                ':linea' => $record['linea'],
                ':traza_sanitizada' => $record['traza_sanitizada'],
                ':contexto_json' => $contextJson,
                ':usuario_id' => $record['usuario_id'],
                ':rol_codigo' => $record['rol_codigo'],
                ':terminal_codigo' => $record['terminal_codigo'],
                ':primera_vez' => $record['fecha'],
                ':ultima_vez' => $record['fecha'],
            ]);

            return true;
        } catch (Throwable) {
            return false;
        }
    }

    private static function normalizeOrigin(string $value): string
    {
        return match (strtolower(trim($value))) {
            'backend', 'frontend', 'periferico', 'fiscal', 'sistema' => strtolower(trim($value)),
            default => 'sistema',
        };
    }

    private static function normalizeSeverity(string $value): string
    {
        return match (strtolower(trim($value))) {
            'info', 'advertencia', 'error', 'critico' => strtolower(trim($value)),
            default => 'error',
        };
    }

    private static function truncate(string $value, int $max): string
    {
        $clean = trim($value);
        return mb_strlen($clean) > $max ? mb_substr($clean, 0, $max) : $clean;
    }
}
