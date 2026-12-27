<?php

declare(strict_types=1);

namespace PosCore\Modules\Diagnostics;

use PosCore\Core\Database\Connection;
use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;
use PosCore\Core\Security\TokenManager;
use PosCore\Modules\Auth\AuthRepository;
use Throwable;

function buildDiagnosticsService(bool $allowDisconnectedDb = false): DiagnosticsService
{
    $pdo = null;
    $repo = null;
    try {
        $pdo = Connection::get();
        $repo = new DiagnosticsRepository($pdo);
    } catch (Throwable $e) {
        if (!$allowDisconnectedDb) {
            throw $e;
        }
    }

    return new DiagnosticsService($pdo, $repo);
}

/**
 * Extrae el usuario autenticado de forma opcional (sin rechazar peticiones anonimas)
 * para correlacionar errores de pantalla Login o red en /api/sistema/errores-cliente.
 *
 * @return array<string, mixed>|null
 */
function resolveOptionalAuthUser(Request $request): ?array
{
    $header = $request->header('authorization');
    if ($header === null || !preg_match('/^Bearer\s+(.+)$/i', trim($header), $matches)) {
        return null;
    }

    try {
        $claims = (new TokenManager())->verify($matches[1]);
        $userId = (int) ($claims['sub'] ?? 0);
        if ($userId <= 0) {
            return null;
        }
        $repo = new AuthRepository(Connection::get());
        return $repo->findActiveUserContextById($userId);
    } catch (Throwable) {
        return null;
    }
}

function ingestClientErrorController(Request $request): void
{
    $user = resolveOptionalAuthUser($request);
    $result = buildDiagnosticsService(allowDisconnectedDb: true)->ingestClientError(
        $request->json(),
        $user,
        $request->ip(),
    );
    Response::json($result, 202);
}

function diagnosticsOverviewController(Request $request): void
{
    $days = (int) ($request->query('dias', 7) ?? 7);
    $result = buildDiagnosticsService(allowDisconnectedDb: true)->getOverview($days);
    Response::json($result, 200);
}

function listDiagnosticsErrorsController(Request $request): void
{
    $result = buildDiagnosticsService()->listErrors([
        'estado' => $request->query('estado'),
        'origen' => $request->query('origen'),
        'severidad' => $request->query('severidad'),
        'modulo' => $request->query('modulo'),
        'desde' => $request->query('desde'),
        'hasta' => $request->query('hasta'),
        'q' => $request->query('q'),
        'limite' => $request->query('limite', 30),
        'desplazamiento' => $request->query('desplazamiento', 0),
    ]);
    Response::json($result, 200);
}

function getDiagnosticsErrorController(Request $request): void
{
    $id = (int) ($request->param('id') ?? '0');
    $result = buildDiagnosticsService()->getErrorDetail($id);
    Response::json($result, 200);
}

function updateDiagnosticsErrorStatusController(Request $request): void
{
    $id = (int) ($request->param('id') ?? '0');
    $actor = $request->user() ?? [];
    $result = buildDiagnosticsService()->updateErrorStatus($id, $request->json(), $actor);
    Response::json($result, 200);
}

function listDiagnosticsJsonlLogsController(Request $request): void
{
    $date = $request->query('fecha');
    $limit = (int) ($request->query('limite', 100) ?? 100);
    $result = buildDiagnosticsService(allowDisconnectedDb: true)->listJsonlLogs(
        is_string($date) ? $date : null,
        $limit,
    );
    Response::json($result, 200);
}

function runDiagnosticsSelfTestController(Request $request): void
{
    $result = buildDiagnosticsService(allowDisconnectedDb: true)->runSelfTest();
    Response::json($result, 200);
}

function buildDiagnosticsAiReportController(Request $request): void
{
    $result = buildDiagnosticsService(allowDisconnectedDb: true)->buildAiReport($request->json());
    Response::json($result, 200);
}
