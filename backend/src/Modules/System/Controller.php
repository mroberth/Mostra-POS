<?php

declare(strict_types=1);

namespace PosCore\Modules\System;

use PosCore\Core\Database\Connection;
use PosCore\Core\Exceptions\AuthException;
use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;
use PosCore\Core\Security\TokenManager;
use PosCore\Modules\Auth\AuthRepository;

function buildSystemPulseService(): SystemPulseService
{
    $pdo = Connection::get();
    return new SystemPulseService(new SystemPulseRepository($pdo));
}

/**
 * Resuelve el actor autenticado si existe cabecera Authorization Bearer.
 * - Sin cabecera: retorna null (pulso publico para pantalla Login).
 * - Con cabecera invalida/expirada: lanza AuthException 401 para que el cliente cierre sesion.
 *
 * @return array<string, mixed>|null
 */
function resolvePulseActor(Request $request): ?array
{
    $header = $request->header('authorization');
    if ($header === null || trim($header) === '') {
        return null;
    }

    if (!preg_match('/^Bearer\s+(.+)$/i', trim($header), $matches)) {
        throw AuthException::unauthorized('Formato de token Bearer invalido.');
    }

    $claims = (new TokenManager())->verify($matches[1]);
    $userId = (int) ($claims['sub'] ?? 0);
    if ($userId <= 0) {
        throw AuthException::unauthorized('Token de autenticacion invalido.');
    }

    $repo = new AuthRepository(Connection::get());
    $user = $repo->findActiveUserContextById($userId);
    if ($user === null) {
        throw AuthException::unauthorized('Usuario inactivo o no encontrado.');
    }

    return $user;
}

/**
 * Controlador independiente (sin clases) para GET /api/sistema/pulso.
 */
function getSystemPulseController(Request $request): void
{
    $actor = resolvePulseActor($request);
    $result = buildSystemPulseService()->getPulse($actor);
    Response::json($result, 200);
}
