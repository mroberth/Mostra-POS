<?php

declare(strict_types=1);

namespace PosCore\Modules\Auth;

use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Database\Connection;
use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;
use PosCore\Core\Security\TokenManager;

function buildAuthService(): AuthService
{
    $pdo = Connection::get();
    return new AuthService(
        pdo: $pdo,
        authRepo: new AuthRepository($pdo),
        tokenManager: new TokenManager(),
        auditLogger: new AuditLogger($pdo),
    );
}

function loginController(Request $request): void
{
    $result = buildAuthService()->login($request->json(), $request->ip());
    Response::json($result, 200);
}

function meController(Request $request): void
{
    $user = $request->user() ?? [];
    Response::json(buildAuthService()->me($user), 200);
}

function listUsersController(Request $request): void
{
    Response::json(buildAuthService()->listUsers(), 200);
}

function listRolesController(Request $request): void
{
    Response::json(buildAuthService()->listRoles(), 200);
}

function createUserController(Request $request): void
{
    $actor = $request->user() ?? [];
    $result = buildAuthService()->createUser($request->json(), $actor, $request->ip());
    Response::json($result, 201);
}

function updateUserController(Request $request): void
{
    $actor = $request->user() ?? [];
    $id = (int) ($request->param('id') ?? '0');
    $result = buildAuthService()->updateUser($id, $request->json(), $actor, $request->ip());
    Response::json($result, 200);
}
