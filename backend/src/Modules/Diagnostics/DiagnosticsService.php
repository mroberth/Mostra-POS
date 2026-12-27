<?php

declare(strict_types=1);

namespace PosCore\Modules\Diagnostics;

use DateTimeImmutable;
use PDO;
use PosCore\Core\Config\Env;
use PosCore\Core\Diagnostics\ErrorLogWriter;
use PosCore\Core\Diagnostics\ErrorSanitizer;
use PosCore\Core\Exceptions\NotFoundException;
use PosCore\Core\Exceptions\ValidationException;
use Throwable;

/**
 * Servicio de diagnostico y observabilidad del desarrollador (DIA-02 a DIA-05).
 * Solo lectura y seguimiento tecnico: nunca expone ventas, costos, clientes ni secretos.
 */
final class DiagnosticsService
{
    /** @var list<string> */
    private const array ALLOWED_STATUSES = ['abierto', 'resuelto', 'ignorado'];

    /** @var list<string> */
    private const array ALLOWED_CLIENT_ORIGINS = ['frontend', 'periferico'];

    /** @var list<string> */
    private const array REQUIRED_EXTENSIONS = ['bcmath', 'openssl', 'zip', 'curl', 'pdo_mysql', 'json', 'mbstring'];

    /** @var list<string> */
    private const array OPTIONAL_EXTENSIONS = ['gd', 'opcache'];

    private readonly string $backendRoot;

    public function __construct(
        private readonly ?PDO $pdo,
        private readonly ?DiagnosticsRepository $repo,
        ?string $backendRoot = null,
    ) {
        $this->backendRoot = $backendRoot !== null ? rtrim($backendRoot, '/\\') : dirname(__DIR__, 3);
    }

    /**
     * Ingesta segura y sanitizada de errores enviados desde el frontend o perifericos (DIA-03).
     *
     * @param array<string, mixed> $payload
     * @param array<string, mixed>|null $authUser
     * @return array<string, mixed>
     */
    public function ingestClientError(array $payload, ?array $authUser, string $ip): array
    {
        $rawOrigin = strtolower(trim((string) ($payload['origen'] ?? 'frontend')));
        $origin = in_array($rawOrigin, self::ALLOWED_CLIENT_ORIGINS, true) ? $rawOrigin : 'frontend';

        $rawSeverity = strtolower(trim((string) ($payload['severidad'] ?? 'error')));
        $severity = in_array($rawSeverity, ['info', 'advertencia', 'error', 'critico'], true) ? $rawSeverity : 'error';

        $message = trim((string) ($payload['mensaje'] ?? ''));
        if ($message === '') {
            throw new ValidationException('El campo mensaje es obligatorio para registrar el error.', [
                'mensaje' => 'Describe brevemente el error ocurrido.',
            ]);
        }

        $module = strtolower(trim((string) ($payload['modulo'] ?? 'frontend')));
        if ($module === '') {
            $module = $origin;
        }

        $context = is_array($payload['contexto'] ?? null) ? $payload['contexto'] : [];
        $context['ip_cliente'] = $ip;

        $httpStatus = isset($payload['estado_http']) && is_numeric($payload['estado_http'])
            ? (int) $payload['estado_http']
            : null;
        if ($httpStatus !== null && ($httpStatus < 100 || $httpStatus > 599)) {
            $httpStatus = null;
        }

        // No registrar errores 401 normales de inicio/validacion de sesion (ya auditados en registros_auditoria)
        $rawRoute = isset($payload['ruta']) ? trim((string) $payload['ruta']) : '';
        $routePath = (string) (parse_url($rawRoute, PHP_URL_PATH) ?: $rawRoute);
        if ($httpStatus === 401 && in_array($routePath, ['/api/auth/login', '/api/auth/me'], true)) {
            return [
                'registrado' => false,
                'omitido' => 'evento_auth_normal',
                'huella_hash' => null,
                'guardado_bd' => false,
            ];
        }

        $recorded = ErrorLogWriter::record([
            'origen' => $origin,
            'severidad' => $severity,
            'modulo' => $module,
            'codigo_error' => isset($payload['codigo_error']) ? (string) $payload['codigo_error'] : null,
            'mensaje' => $message,
            'metodo_http' => isset($payload['metodo_http']) ? (string) $payload['metodo_http'] : null,
            'ruta' => isset($payload['ruta']) ? (string) $payload['ruta'] : null,
            'estado_http' => $httpStatus,
            'archivo' => isset($payload['archivo']) ? (string) $payload['archivo'] : null,
            'linea' => isset($payload['linea']) && is_numeric($payload['linea']) ? (int) $payload['linea'] : null,
            'traza_sanitizada' => isset($payload['traza_sanitizada']) ? (string) $payload['traza_sanitizada'] : null,
            'contexto' => $context,
            'usuario_id' => $authUser !== null ? (int) ($authUser['id'] ?? 0) : null,
            'rol_codigo' => $authUser !== null ? (string) ($authUser['rol_codigo'] ?? '') : null,
            'terminal_codigo' => isset($payload['terminal_codigo']) ? (string) $payload['terminal_codigo'] : null,
        ], pdo: $this->pdo);

        return [
            'registrado' => true,
            'huella_hash' => $recorded['huella_hash'] ?? null,
            'guardado_bd' => (bool) ($recorded['guardado_bd'] ?? false),
        ];
    }

    /**
     * Resumen integral para la consola de diagnostico (DIA-04).
     *
     * @return array<string, mixed>
     */
    public function getOverview(int $days = 7): array
    {
        $dbConnected = false;
        $dbLatencyMs = null;
        $metrics = null;
        $dbError = null;

        if ($this->pdo !== null && $this->repo !== null) {
            try {
                $t0 = hrtime(true);
                $this->pdo->query('SELECT 1');
                $dbLatencyMs = round((hrtime(true) - $t0) / 1_000_000, 2);
                $dbConnected = true;
                $metrics = $this->repo->getStabilityMetrics($days);
            } catch (Throwable $e) {
                $dbConnected = false;
                $dbError = ErrorSanitizer::sanitizeString($e->getMessage(), 200);
            }
        }

        if ($metrics === null) {
            $metrics = $this->buildFallbackMetricsFromJsonl();
        }

        $migrations = $this->checkPendingMigrations();
        $backup = $this->readBackupStatus();
        $fiscalQueue = $this->repo !== null && $dbConnected
            ? $this->repo->getFiscalQueueSummary()
            : ['disponible' => false, 'con_error' => 0, 'contingencia_pendiente' => 0, 'pendientes' => 0, 'fallos_recientes' => []];
        $printAgent = $this->checkPrintAgents();
        $phpErrorLog = $this->readPhpErrorLogTail(40);

        return [
            'generado_en' => (new DateTimeImmutable('now'))->format(DATE_ATOM),
            'entorno' => [
                'app_env' => Env::get('APP_ENV', 'production') ?? 'production',
                'app_debug' => Env::bool('APP_DEBUG', false),
                'php_version' => PHP_VERSION,
                'sapi' => PHP_SAPI,
                'zona_horaria' => date_default_timezone_get(),
                'memoria_limite' => (string) ini_get('memory_limit'),
                'memoria_uso_mb' => round(memory_get_usage(true) / 1_048_576, 2),
                'extensiones' => $this->inspectExtensions(),
                'disco' => $this->inspectDiskSpace(),
            ],
            'base_datos' => [
                'conectada' => $dbConnected,
                'latencia_ms' => $dbLatencyMs,
                'error' => $dbError,
            ],
            'metricas' => $metrics,
            'migraciones' => $migrations,
            'respaldo' => $backup,
            'cola_fiscal' => $fiscalQueue,
            'print_agent' => $printAgent,
            'logs_jsonl' => [
                'fechas_disponibles' => ErrorLogWriter::listAvailableDates(),
                'directorio_escribible' => is_writable(ErrorLogWriter::logsDirectory()),
            ],
            'php_error_log' => $phpErrorLog,
        ];
    }

    /**
     * @param array<string, mixed> $filters
     * @return array<string, mixed>
     */
    public function listErrors(array $filters): array
    {
        if ($this->repo === null) {
            throw new \RuntimeException('Base de datos no disponible para listar errores.');
        }

        $cleanFilters = [];
        foreach (['estado', 'origen', 'severidad', 'modulo', 'desde', 'hasta', 'q'] as $key) {
            $val = isset($filters[$key]) ? trim((string) $filters[$key]) : '';
            if ($val !== '') {
                $cleanFilters[$key] = $val;
            }
        }
        $cleanFilters['limite'] = isset($filters['limite']) ? max(1, min(100, (int) $filters['limite'])) : 30;
        $cleanFilters['desplazamiento'] = isset($filters['desplazamiento']) ? max(0, (int) $filters['desplazamiento']) : 0;

        $result = $this->repo->listErrors($cleanFilters);
        return [
            'items' => $result['items'],
            'total' => $result['total'],
            'limite' => $cleanFilters['limite'],
            'desplazamiento' => $cleanFilters['desplazamiento'],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function getErrorDetail(int $id): array
    {
        if ($this->repo === null) {
            throw new NotFoundException('Registro de error no disponible.');
        }
        $item = $this->repo->findErrorById($id);
        if ($item === null) {
            throw new NotFoundException('Registro de error no encontrado.');
        }
        return $item;
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function updateErrorStatus(int $id, array $payload, array $actor): array
    {
        if ($this->repo === null) {
            throw new NotFoundException('Registro de error no disponible.');
        }

        $status = strtolower(trim((string) ($payload['estado'] ?? '')));
        if (!in_array($status, self::ALLOWED_STATUSES, true)) {
            throw new ValidationException('Estado invalido.', [
                'estado' => 'Usa "abierto", "resuelto" o "ignorado".',
            ]);
        }

        $noteRaw = isset($payload['nota_resolucion']) ? trim((string) $payload['nota_resolucion']) : '';
        $note = $noteRaw !== '' ? ErrorSanitizer::sanitizeString($noteRaw, 500) : null;

        $existing = $this->repo->findErrorById($id);
        if ($existing === null) {
            throw new NotFoundException('Registro de error no encontrado.');
        }

        $this->repo->updateErrorStatus($id, $status, $note, (int) ($actor['id'] ?? 0));
        return $this->repo->findErrorById($id) ?? $existing;
    }

    /**
     * @return array<string, mixed>
     */
    public function listJsonlLogs(?string $date = null, int $limit = 100): array
    {
        $cleanDate = $date !== null && preg_match('/^\d{4}-\d{2}-\d{2}$/', trim($date)) === 1
            ? trim($date)
            : null;
        $dates = ErrorLogWriter::listAvailableDates();
        $activeDate = $cleanDate ?? ($dates[0] ?? null);

        return [
            'fechas_disponibles' => $dates,
            'fecha_activa' => $activeDate,
            'entradas' => ErrorLogWriter::readJsonlEntries($activeDate, $limit),
        ];
    }

    /**
     * Ejecuta pruebas rapidas de salud 100% de solo lectura (DIA-05).
     * Prohibido ejecutar SQL arbitrario o modificar datos comerciales.
     *
     * @return array<string, mixed>
     */
    public function runSelfTest(): array
    {
        $checks = [];

        // 1. Conexion MariaDB (SELECT 1)
        $dbOk = false;
        $dbDetail = 'No hay instancia PDO configurada.';
        $dbLatency = null;
        if ($this->pdo !== null) {
            try {
                $t0 = hrtime(true);
                $stmt = $this->pdo->query('SELECT 1');
                $dbLatency = round((hrtime(true) - $t0) / 1_000_000, 2);
                $dbOk = $stmt !== false && (int) $stmt->fetchColumn() === 1;
                $dbDetail = $dbOk ? sprintf('Conexion activa (%.2f ms).', $dbLatency) : 'Respuesta inesperada de SELECT 1.';
            } catch (Throwable $e) {
                $dbDetail = ErrorSanitizer::sanitizeString($e->getMessage(), 200);
            }
        }
        $checks[] = [
            'codigo' => 'mariadb',
            'nombre' => 'Conexion MariaDB (solo lectura)',
            'estado' => $dbOk ? 'ok' : 'fallo',
            'detalle' => $dbDetail,
            'latencia_ms' => $dbLatency,
        ];

        // 2. Extensiones PHP requeridas
        $extInfo = $this->inspectExtensions();
        $missingReq = array_keys(array_filter(
            $extInfo['requeridas'],
            static fn(bool $loaded): bool => !$loaded,
        ));
        $checks[] = [
            'codigo' => 'extensiones_php',
            'nombre' => 'Extensiones PHP criticas',
            'estado' => $missingReq === [] ? 'ok' : 'fallo',
            'detalle' => $missingReq === []
                ? 'Todas cargadas: ' . implode(', ', self::REQUIRED_EXTENSIONS)
                : 'Faltan: ' . implode(', ', $missingReq),
        ];

        // 3. Permisos de escritura en directorios clave (sin crear archivos basura)
        $dirs = [
            'uploads' => $this->backendRoot . '/public/uploads',
            'storage/logs' => ErrorLogWriter::logsDirectory(),
            'storage/backups' => $this->backendRoot . '/storage/backups',
        ];
        $dirIssues = [];
        foreach ($dirs as $label => $path) {
            if (!is_dir($path)) {
                $dirIssues[] = "{$label} no existe";
            } elseif (!is_writable($path)) {
                $dirIssues[] = "{$label} sin permiso de escritura";
            }
        }
        $checks[] = [
            'codigo' => 'permisos_directorios',
            'nombre' => 'Escritura en uploads/ y storage/',
            'estado' => $dirIssues === [] ? 'ok' : 'advertencia',
            'detalle' => $dirIssues === [] ? 'uploads/, storage/logs/ y storage/backups/ escribibles.' : implode('; ', $dirIssues),
        ];

        // 4. Espacio libre en disco
        $disk = $this->inspectDiskSpace();
        $diskStatus = 'ok';
        $diskDetail = 'No se pudo consultar el espacio en disco.';
        if ($disk['libre_gb'] !== null) {
            if ($disk['libre_gb'] < 1.0) {
                $diskStatus = 'fallo';
            } elseif ($disk['libre_gb'] < 3.0) {
                $diskStatus = 'advertencia';
            }
            $diskDetail = sprintf('%.2f GB libres de %.2f GB.', $disk['libre_gb'], $disk['total_gb'] ?? 0.0);
        } else {
            $diskStatus = 'advertencia';
        }
        $checks[] = [
            'codigo' => 'disco',
            'nombre' => 'Espacio disponible en disco',
            'estado' => $diskStatus,
            'detalle' => $diskDetail,
        ];

        // 5. Migraciones pendientes
        $migrations = $this->checkPendingMigrations();
        $checks[] = [
            'codigo' => 'migraciones',
            'nombre' => 'Migraciones de esquema Phinx',
            'estado' => $migrations['pendientes_total'] === 0 ? 'ok' : 'advertencia',
            'detalle' => $migrations['pendientes_total'] === 0
                ? sprintf('Esquema al dia (%d migraciones).', $migrations['total_archivos'])
                : sprintf('%d migracion(es) pendiente(s) de aplicar.', $migrations['pendientes_total']),
        ];

        // 6. Respaldo local
        $backup = $this->readBackupStatus();
        $checks[] = [
            'codigo' => 'respaldo',
            'nombre' => 'Ultimo respaldo local',
            'estado' => match ($backup['estado']) {
                'al_dia' => 'ok',
                'pendiente' => 'advertencia',
                default => 'advertencia',
            },
            'detalle' => $backup['ultimo_exitoso_en'] !== null
                ? 'Ultimo respaldo: ' . $backup['ultimo_exitoso_en']
                : 'No se encontro last_backup.json todavia.',
        ];

        // 7. Conectividad print-agent
        $agents = $this->checkPrintAgents();
        $anyOnline = false;
        foreach ($agents as $ag) {
            if ($ag['en_linea']) {
                $anyOnline = true;
                break;
            }
        }
        $checks[] = [
            'codigo' => 'print_agent',
            'nombre' => 'Conectividad con print-agent',
            'estado' => $anyOnline ? 'ok' : 'advertencia',
            'detalle' => $anyOnline
                ? 'Al menos un agente de impresion responde en LAN.'
                : 'No se detecto print-agent activo en las URLs configuradas.',
        ];

        // 8. Higiene de configuracion de seguridad (nunca expone secretos)
        $appEnv = strtolower((string) Env::get('APP_ENV', 'production'));
        $appDebug = Env::bool('APP_DEBUG', false);
        $secretLen = strlen((string) Env::get('APP_SECRET', ''));
        $secIssues = [];
        if ($appEnv === 'production' && $appDebug) {
            $secIssues[] = 'APP_DEBUG esta activo en produccion';
        }
        if ($secretLen < 32) {
            $secIssues[] = 'APP_SECRET menor a 32 caracteres';
        }
        $checks[] = [
            'codigo' => 'seguridad_entorno',
            'nombre' => 'Higiene de entorno (.env)',
            'estado' => $secIssues === [] ? 'ok' : 'advertencia',
            'detalle' => $secIssues === []
                ? sprintf('Entorno %s con APP_SECRET de longitud adecuada.', $appEnv)
                : implode('; ', $secIssues),
        ];

        $passed = 0;
        $warnings = 0;
        $failed = 0;
        foreach ($checks as $c) {
            if ($c['estado'] === 'ok') {
                $passed++;
            } elseif ($c['estado'] === 'advertencia') {
                $warnings++;
            } else {
                $failed++;
            }
        }

        return [
            'ejecutado_en' => (new DateTimeImmutable('now'))->format(DATE_ATOM),
            'estado_global' => $failed > 0 ? 'fallo' : ($warnings > 0 ? 'advertencia' : 'ok'),
            'resumen' => [
                'ok' => $passed,
                'advertencias' => $warnings,
                'fallos' => $failed,
                'total' => count($checks),
            ],
            'checks' => $checks,
        ];
    }

    /**
     * Genera un reporte tecnico en Markdown sanitizado (DIA-04).
     * Si se indica error_id, devuelve unicamente el detalle del error seleccionado.
     * Si no se indica error_id, devuelve el reporte general de salud del sistema.
     *
     * @param array<string, mixed> $options
     * @return array{markdown: string, generado_en: string}
     */
    public function buildAiReport(array $options = []): array
    {
        $now = (new DateTimeImmutable('now'))->format('Y-m-d H:i:s');
        $errorId = isset($options['error_id']) && is_numeric($options['error_id']) ? (int) $options['error_id'] : null;
        $includeSystem = !empty($options['incluir_sistema']);
        $error = null;
        if ($errorId !== null && $errorId > 0 && $this->repo !== null) {
            $error = $this->repo->findErrorById($errorId);
        }

        // Reporte enfocado unicamente en el error seleccionado
        if ($error !== null && !$includeSystem) {
            $lines = [
                '# Reporte de error — Mostra',
                '',
                '- **Generado:** ' . $now,
                '- **ID:** `' . $error['id'] . '` · **Huella:** `' . substr((string) $error['huella_hash'], 0, 16) . '`',
                '- **Origen / Severidad:** `' . $error['origen'] . '` / `' . $error['severidad'] . '`',
                '- **Modulo:** `' . $error['modulo'] . '` · **Estado:** `' . $error['estado'] . '` · **Ocurrencias:** ' . $error['ocurrencias'],
            ];
            if ($error['codigo_error']) {
                $lines[] = '- **Codigo:** `' . ErrorSanitizer::sanitizeString((string) $error['codigo_error'], 80) . '`';
            }
            if ($error['metodo_http'] || $error['ruta'] || $error['estado_http']) {
                $lines[] = sprintf(
                    '- **HTTP:** `%s %s` → `%s`',
                    $error['metodo_http'] ?? '-',
                    ErrorSanitizer::sanitizeString((string) ($error['ruta'] ?? '-'), 200),
                    $error['estado_http'] ?? '-',
                );
            }
            if ($error['archivo']) {
                $lines[] = '- **Ubicacion:** `' . $error['archivo'] . ':' . ($error['linea'] ?? 0) . '`';
            }
            $lines[] = '- **Primera / Ultima vez:** `' . $error['primera_vez'] . '` / `' . $error['ultima_vez'] . '`';
            $lines[] = '';
            $lines[] = '**Mensaje:**';
            $lines[] = '```text';
            $lines[] = ErrorSanitizer::sanitizeString((string) $error['mensaje'], 500);
            $lines[] = '```';
            if (!empty($error['traza_sanitizada'])) {
                $lines[] = '';
                $lines[] = '**Traza sanitizada:**';
                $lines[] = '```text';
                $lines[] = ErrorSanitizer::sanitizeString((string) $error['traza_sanitizada'], 2000);
                $lines[] = '```';
            }
            if (!empty($error['contexto']) && is_array($error['contexto'])) {
                $lines[] = '';
                $lines[] = '**Contexto sanitizado:**';
                $lines[] = '```json';
                $lines[] = (string) json_encode(ErrorSanitizer::sanitizeContext($error['contexto']), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                $lines[] = '```';
            }

            return [
                'markdown' => ErrorSanitizer::sanitizeString(implode("\n", $lines), 8000),
                'generado_en' => $now,
            ];
        }

        $selfTest = $this->runSelfTest();
        $ext = $this->inspectExtensions();
        $disk = $this->inspectDiskSpace();

        $lines = [
            '# Reporte tecnico de diagnostico — Mostra',
            '',
            '- **Generado:** ' . $now,
            '- **Entorno:** `' . (Env::get('APP_ENV', 'production') ?? 'production') . '` (debug: ' . (Env::bool('APP_DEBUG', false) ? 'true' : 'false') . ')',
            '- **PHP:** `' . PHP_VERSION . '` (`' . PHP_SAPI . '`)',
            '- **Disco libre:** ' . ($disk['libre_gb'] !== null ? sprintf('%.2f GB / %.2f GB', $disk['libre_gb'], $disk['total_gb'] ?? 0.0) : 'No disponible'),
            '- **Estado auto-prueba:** `' . $selfTest['estado_global'] . '` (' . $selfTest['resumen']['ok'] . ' ok / ' . $selfTest['resumen']['advertencias'] . ' adv / ' . $selfTest['resumen']['fallos'] . ' fallos)',
            '',
        ];

        $lines[] = '## Extensiones PHP requeridas';
        $extParts = [];
        foreach ($ext['requeridas'] as $name => $loaded) {
            $extParts[] = $name . ':' . ($loaded ? 'OK' : 'FALTA');
        }
        $lines[] = implode(', ', $extParts);
        $lines[] = '';

        $lines[] = '## Auto-prueba de salud (solo lectura)';
        foreach ($selfTest['checks'] as $chk) {
            $lines[] = sprintf('- [%s] **%s:** %s', strtoupper((string) $chk['estado']), $chk['nombre'], ErrorSanitizer::sanitizeString((string) $chk['detalle'], 240));
        }

        $markdown = ErrorSanitizer::sanitizeString(implode("\n", $lines), 12000);

        return [
            'markdown' => $markdown,
            'generado_en' => $now,
        ];
    }

    /**
     * @return array{requeridas: array<string, bool>, opcionales: array<string, bool>}
     */
    private function inspectExtensions(): array
    {
        $req = [];
        foreach (self::REQUIRED_EXTENSIONS as $ext) {
            $req[$ext] = extension_loaded($ext);
        }
        $opt = [];
        foreach (self::OPTIONAL_EXTENSIONS as $ext) {
            $opt[$ext] = extension_loaded($ext);
        }
        return [
            'requeridas' => $req,
            'opcionales' => $opt,
        ];
    }

    /**
     * @return array{libre_gb: float|null, total_gb: float|null, uso_porcentaje: float|null}
     */
    private function inspectDiskSpace(): array
    {
        $free = @disk_free_space($this->backendRoot);
        $total = @disk_total_space($this->backendRoot);
        if (!is_float($free) || !is_float($total) || $total <= 0) {
            return ['libre_gb' => null, 'total_gb' => null, 'uso_porcentaje' => null];
        }
        return [
            'libre_gb' => round($free / 1_073_741_824, 2),
            'total_gb' => round($total / 1_073_741_824, 2),
            'uso_porcentaje' => round((($total - $free) / $total) * 100, 1),
        ];
    }

    /**
     * @return array{total_archivos: int, aplicadas_total: int, pendientes_total: int, pendientes: list<string>}
     */
    private function checkPendingMigrations(): array
    {
        $dir = $this->backendRoot . '/database/migrations';
        $files = is_dir($dir) ? (@glob($dir . '/*.php') ?: []) : [];
        $fileVersions = [];
        foreach ($files as $file) {
            if (preg_match('/^(\d{14})_/', basename($file), $m) === 1) {
                $fileVersions[$m[1]] = basename($file);
            }
        }
        ksort($fileVersions);

        $applied = $this->repo !== null ? $this->repo->getAppliedMigrationVersions() : [];
        $appliedSet = array_flip($applied);

        $pending = [];
        foreach ($fileVersions as $version => $filename) {
            if (!isset($appliedSet[$version])) {
                $pending[] = $filename;
            }
        }

        return [
            'total_archivos' => count($fileVersions),
            'aplicadas_total' => count($applied),
            'pendientes_total' => count($pending),
            'pendientes' => $pending,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function readBackupStatus(): array
    {
        $manifestPath = $this->backendRoot . '/storage/backups/last_backup.json';
        if (!is_file($manifestPath) || !is_readable($manifestPath)) {
            return [
                'estado' => 'sin_respaldo',
                'ultimo_exitoso_en' => null,
                'bd_incluida' => false,
                'tamano_bytes' => 0,
            ];
        }
        $raw = @file_get_contents($manifestPath);
        $decoded = is_string($raw) ? json_decode($raw, true) : null;
        if (!is_array($decoded)) {
            return [
                'estado' => 'sin_respaldo',
                'ultimo_exitoso_en' => null,
                'bd_incluida' => false,
                'tamano_bytes' => 0,
            ];
        }

        $lastDate = isset($decoded['ultimo_exitoso_en']) ? (string) $decoded['ultimo_exitoso_en'] : null;
        $status = 'pendiente';
        if ($lastDate !== null && $lastDate !== '') {
            $ts = strtotime($lastDate);
            if ($ts !== false && (time() - $ts) <= 86400 * 2) {
                $status = 'al_dia';
            }
        }

        return [
            'estado' => $status,
            'ultimo_exitoso_en' => $lastDate,
            'bd_incluida' => (bool) ($decoded['bd_incluida'] ?? false),
            'tamano_bytes' => (int) ($decoded['tamano_bytes'] ?? 0),
        ];
    }

    /**
     * @return list<array{url: string, en_linea: bool, latencia_ms: float|null, detalle: string}>
     */
    private function checkPrintAgents(): array
    {
        $urls = $this->repo !== null ? $this->repo->getConfiguredPrintAgentUrls() : ['http://127.0.0.1:9100'];
        $results = [];

        foreach ($urls as $baseUrl) {
            $normalized = rtrim($baseUrl, '/');
            $parsed = parse_url($normalized);
            $scheme = strtolower((string) ($parsed['scheme'] ?? ''));
            if (!in_array($scheme, ['http', 'https'], true)) {
                continue;
            }

            $endpoint = $normalized . '/api/estado';
            $t0 = hrtime(true);
            $online = false;
            $detail = 'Sin respuesta';

            $ctx = stream_context_create([
                'http' => [
                    'method' => 'GET',
                    'timeout' => 1.5,
                    'ignore_errors' => true,
                    'header' => "Accept: application/json\r\n",
                ],
            ]);
            $body = @file_get_contents($endpoint, false, $ctx);
            $latency = round((hrtime(true) - $t0) / 1_000_000, 2);

            if (is_string($body) && $body !== '') {
                $online = true;
                $detail = 'Agente disponible';
            }

            $results[] = [
                'url' => $normalized,
                'en_linea' => $online,
                'latencia_ms' => $online ? $latency : null,
                'detalle' => $detail,
            ];
        }

        return $results;
    }

    /**
     * @return array{disponible: bool, origen: string|null, lineas: list<string>}
     */
    private function readPhpErrorLogTail(int $maxLines = 40): array
    {
        $candidates = [];
        $configured = Env::get('PHP_ERROR_LOG_PATH');
        if ($configured !== null && trim($configured) !== '') {
            $candidates[] = trim($configured);
        }
        $iniLog = trim((string) ini_get('error_log'));
        if ($iniLog !== '') {
            $candidates[] = $iniLog;
        }
        $candidates[] = '/var/log/apache2/error.log';
        $candidates[] = '/var/log/httpd/error_log';

        foreach ($candidates as $path) {
            if ($path === '' || !is_file($path) || !is_readable($path)) {
                continue;
            }
            $lines = @file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
            if (!is_array($lines)) {
                continue;
            }
            $tail = array_slice($lines, -$maxLines);
            return [
                'disponible' => true,
                'origen' => basename($path),
                'lineas' => array_map(
                    static fn(string $line): string => ErrorSanitizer::sanitizeString($line, 400),
                    $tail,
                ),
            ];
        }

        return [
            'disponible' => false,
            'origen' => null,
            'lineas' => [],
        ];
    }

    /**
     * Respaldo de metricas leyendo solo JSONL cuando MariaDB no esta disponible.
     *
     * @return array<string, mixed>
     */
    private function buildFallbackMetricsFromJsonl(): array
    {
        $entries = ErrorLogWriter::readJsonlEntries(null, 200);
        $total5xx = 0;
        $total4xx = 0;
        $byModule = [];
        $byOrigin = [];
        $byHour = [];

        foreach ($entries as $entry) {
            $status = isset($entry['estado_http']) ? (int) $entry['estado_http'] : 0;
            if ($status >= 500) {
                $total5xx++;
            } elseif ($status >= 400) {
                $total4xx++;
            }
            $mod = (string) ($entry['modulo'] ?? 'sistema');
            $byModule[$mod] = ($byModule[$mod] ?? 0) + 1;
            $orig = (string) ($entry['origen'] ?? 'backend');
            $byOrigin[$orig] = ($byOrigin[$orig] ?? 0) + 1;
            $hour = substr((string) ($entry['fecha'] ?? ''), 0, 13) . ':00';
            if (strlen($hour) === 16) {
                $byHour[$hour] = ($byHour[$hour] ?? 0) + 1;
            }
        }

        arsort($byModule);
        $topModules = [];
        foreach (array_slice($byModule, 0, 5, true) as $mod => $count) {
            $topModules[] = ['modulo' => $mod, 'ocurrencias' => $count, 'grupos' => $count];
        }

        $origins = [];
        foreach ($byOrigin as $orig => $count) {
            $origins[] = ['origen' => $orig, 'grupos' => $count, 'ocurrencias' => $count];
        }

        ksort($byHour);
        $hours = [];
        foreach ($byHour as $label => $count) {
            $hours[] = ['etiqueta' => $label, 'cantidad' => $count];
        }

        $httpTotal = $total5xx + $total4xx;
        return [
            'total_grupos' => count($entries),
            'total_ocurrencias' => count($entries),
            'abiertos' => count($entries),
            'resueltos' => 0,
            'ignorados' => 0,
            'total_5xx' => $total5xx,
            'total_4xx' => $total4xx,
            'porcentaje_5xx' => $httpTotal > 0 ? round(($total5xx / $httpTotal) * 100, 1) : 0.0,
            'errores_por_hora' => $hours,
            'errores_por_dia' => [],
            'top_modulos' => $topModules,
            'top_rutas' => [],
            'por_origen' => $origins,
            'fuente_respaldo_jsonl' => true,
        ];
    }
}
