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
