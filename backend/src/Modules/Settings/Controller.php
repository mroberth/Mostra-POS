<?php

declare(strict_types=1);

namespace PosCore\Modules\Settings;

use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Database\Connection;
use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;
use PosCore\Core\Media\WebpImageProcessor;

function buildSettingsService(): SettingsService
{
    $pdo = Connection::get();
    return new SettingsService(
        pdo: $pdo,
        settingsRepo: new SettingsRepository($pdo),
        auditLogger: new AuditLogger($pdo),
        imageProcessor: new WebpImageProcessor(),
    );
}

function publicSettingsController(Request $request): void
{
    Response::json(buildSettingsService()->getPublicBranding(), 200);
}

function getSettingsController(Request $request): void
{
    $user = $request->user() ?? [];
    $permissions = is_array($user['permisos'] ?? null) ? $user['permisos'] : [];
    $canManage = in_array('configuraciones.gestionar', $permissions, true);

    Response::json(buildSettingsService()->getAll($canManage), 200);
}

function updateSettingsController(Request $request): void
{
    $actor = $request->user() ?? [];
    $result = buildSettingsService()->updateSettings($request->json(), $actor, $request->ip());
    Response::json($result, 200);
}

function uploadLogoController(Request $request): void
{
    $actor = $request->user() ?? [];
    $result = buildSettingsService()->uploadLogo($request->files(), $actor, $request->ip());
    Response::json($result, 200);
}

function listTaxesController(Request $request): void
{
    $onlyActive = $request->query('solo_activos') === '1' || $request->query('solo_activos') === 'true';
    Response::json(buildSettingsService()->listTaxes($onlyActive), 200);
}

function createTaxController(Request $request): void
{
    $actor = $request->user() ?? [];
    $result = buildSettingsService()->createTax($request->json(), $actor, $request->ip());
    Response::json($result, 201);
}

function updateTaxController(Request $request): void
{
    $actor = $request->user() ?? [];
    $id = (int) ($request->param('id') ?? '0');
    $result = buildSettingsService()->updateTax($id, $request->json(), $actor, $request->ip());
    Response::json($result, 200);
}

function getBackupStatusController(Request $request): void
{
    Response::json(buildSettingsService()->getBackupStatus(), 200);
}

function runBackupController(Request $request): void
{
    $actor = $request->user() ?? [];
    $result = buildSettingsService()->runBackupNow($actor, $request->ip());
    Response::json($result, 201);
}

function listBusinessProfilesController(Request $request): void
{
    Response::json(buildSettingsService()->listBusinessProfiles(), 200);
}

function applyBusinessProfileController(Request $request): void
{
    $actor = $request->user() ?? [];
    $payload = $request->json();
    $code = (string) ($payload['codigo'] ?? '');
    $result = buildSettingsService()->applyBusinessProfile($code, $actor, $request->ip());
    Response::json($result, 200);
}

function getUserPreferencesController(Request $request): void
{
    $actor = $request->user() ?? [];
    $terminalCode = (string) ($request->query('terminal_codigo') ?? 'CAJA-01');
    $result = buildSettingsService()->getUserPreferences($actor, $terminalCode);
    Response::json($result, 200);
}

function updateUserPreferencesController(Request $request): void
{
    $actor = $request->user() ?? [];
    $result = buildSettingsService()->updateUserPreferences($request->json(), $actor);
    Response::json($result, 200);
}

function listTerminalsController(Request $request): void
{
    $onlyActive = $request->query('solo_activas') === '1' || $request->query('solo_activas') === 'true';
    Response::json(buildSettingsService()->listTerminals($onlyActive), 200);
}

function createTerminalController(Request $request): void
{
    $actor = $request->user() ?? [];
    $result = buildSettingsService()->createTerminal($request->json(), $actor, $request->ip());
    Response::json($result, 201);
}

function updateTerminalController(Request $request): void
{
    $actor = $request->user() ?? [];
    $id = (int) ($request->param('id') ?? '0');
    $result = buildSettingsService()->updateTerminal($id, $request->json(), $actor, $request->ip());
    Response::json($result, 200);
}
