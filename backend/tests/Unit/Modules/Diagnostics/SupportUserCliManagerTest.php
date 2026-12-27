<?php

declare(strict_types=1);

namespace PosCore\Tests\Unit\Modules\Diagnostics;

use InvalidArgumentException;
use PDO;
use PHPUnit\Framework\TestCase;
use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Security\TokenManager;
use PosCore\Modules\Auth\AuthRepository;
use PosCore\Modules\Auth\AuthService;
use PosCore\Modules\Diagnostics\SupportUserCliManager;
use RuntimeException;

final class SupportUserCliManagerTest extends TestCase
{
    private PDO $pdo;

    protected function setUp(): void
    {
        $this->pdo = new PDO('sqlite::memory:');
        $this->pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $this->pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);

        $this->pdo->exec(<<<'SQL'
CREATE TABLE roles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    codigo TEXT NOT NULL UNIQUE,
    nombre TEXT NOT NULL,
    descripcion TEXT NULL
);
CREATE TABLE usuarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    rol_id INTEGER NOT NULL,
    nombre_usuario TEXT NOT NULL UNIQUE,
    nombre_completo TEXT NOT NULL,
    clave_hash TEXT NOT NULL,
    activo INTEGER NOT NULL DEFAULT 1,
    ultimo_acceso_en TEXT NULL,
    creado_en TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE registros_auditoria (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id INTEGER NULL,
    terminal_id INTEGER NULL,
    accion TEXT NOT NULL,
    tipo_entidad TEXT NOT NULL,
    entidad_id TEXT NOT NULL,
    antes_json TEXT NULL,
    despues_json TEXT NULL,
    direccion_ip TEXT NULL
);
INSERT INTO roles (codigo, nombre, descripcion) VALUES ('admin', 'Administrador', 'Rol comercial');
INSERT INTO roles (codigo, nombre, descripcion) VALUES ('soporte', 'Soporte tecnico', 'Solo diagnostico');
SQL);
    }

    public function testCreatesSupportUserDisabledByDefaultAndManagesLifecycle(): void
    {
        $manager = new SupportUserCliManager($this->pdo, new AuditLogger($this->pdo));

        $created = $manager->create('soporte', 'Soporte DMR');
        self::assertSame('soporte', $created['nombre_usuario']);
        self::assertSame('soporte', $created['rol_codigo']);
        self::assertFalse($created['activo'], 'El usuario soporte debe crearse desactivado por defecto.');
        self::assertArrayHasKey('clave_generada', $created);
        self::assertGreaterThanOrEqual(12, strlen($created['clave_generada']));

        $activated = $manager->setActive('soporte', true);
        self::assertTrue($activated['activo']);

        $rotated = $manager->rotatePassword('soporte', 'NuevaClaveSegura123!');
        self::assertTrue($rotated['clave_rotada']);
        self::assertArrayNotHasKey('clave_generada', $rotated);

        $hash = (string) $this->pdo->query("SELECT clave_hash FROM usuarios WHERE nombre_usuario = 'soporte'")->fetchColumn();
        self::assertTrue(password_verify('NuevaClaveSegura123!', $hash));

        $deactivated = $manager->setActive('soporte', false);
        self::assertFalse($deactivated['activo']);

        $status = $manager->getStatus('soporte');
        self::assertNotNull($status);
        self::assertFalse($status['activo']);
        self::assertArrayNotHasKey('clave_hash', $status);
    }

    public function testRejectsWeakPasswordsAndDuplicateUsers(): void
    {
        $manager = new SupportUserCliManager($this->pdo);

        $this->expectException(InvalidArgumentException::class);
        $manager->create('soporte', 'Soporte DMR', 'corta123');
    }

    public function testPreventsDuplicateSupportCreation(): void
    {
        $manager = new SupportUserCliManager($this->pdo);
        $manager->create('soporte', 'Soporte DMR');

        $this->expectException(RuntimeException::class);
        $manager->create('soporte', 'Soporte Duplicado');
    }

    public function testHttpAuthApiExcludesAndBlocksSupportRole(): void
    {
        $manager = new SupportUserCliManager($this->pdo);
        $created = $manager->create('soporte', 'Soporte DMR');

        $authRepo = new AuthRepository($this->pdo);
        $roles = $authRepo->listRoles();
        $roleCodes = array_column($roles, 'codigo');
        self::assertContains('admin', $roleCodes);
        self::assertNotContains('soporte', $roleCodes);

        $users = $authRepo->listUsers();
        $usernames = array_column($users, 'nombre_usuario');
        self::assertNotContains('soporte', $usernames);

        $service = new AuthService(
            pdo: $this->pdo,
            authRepo: $authRepo,
            tokenManager: new TokenManager('clave-secreta-de-pruebas-phpunit-32-bytes-ok'),
            auditLogger: new AuditLogger($this->pdo),
        );

        $supportRoleId = (int) $this->pdo->query("SELECT id FROM roles WHERE codigo = 'soporte'")->fetchColumn();

        try {
            $service->createUser([
                'nombre_usuario' => 'otro_soporte',
                'nombre_completo' => 'No permitido',
                'clave' => 'ClaveSegura1234!',
                'rol_id' => $supportRoleId,
            ], ['id' => 1, 'rol_codigo' => 'admin'], '127.0.0.1');
            self::fail('Debe bloquear la creacion de usuarios soporte por API web.');
        } catch (DomainException $e) {
            self::assertSame(403, $e->httpStatus());
            self::assertSame('SUPPORT_CLI_ONLY', $e->errorCode());
        }

        $sqliteNoForUpdate = new class ('sqlite::memory:') extends PDO {
            public function __construct(string $dsn)
            {
                parent::__construct($dsn);
            }

            public function prepare(string $query, array $options = []): \PDOStatement|false
            {
                return parent::prepare((string) preg_replace('/\bFOR\s+UPDATE\b/i', '', $query), $options);
            }
        };
        $sqliteNoForUpdate->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $sqliteNoForUpdate->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
        $sqliteNoForUpdate->exec(<<<'SQL'
CREATE TABLE roles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    codigo TEXT NOT NULL UNIQUE,
    nombre TEXT NOT NULL,
    descripcion TEXT NULL
);
CREATE TABLE usuarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    rol_id INTEGER NOT NULL,
    nombre_usuario TEXT NOT NULL UNIQUE,
    nombre_completo TEXT NOT NULL,
    clave_hash TEXT NOT NULL,
    activo INTEGER NOT NULL DEFAULT 1,
    ultimo_acceso_en TEXT NULL,
    creado_en TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO roles (codigo, nombre, descripcion) VALUES ('admin', 'Administrador', 'Rol comercial');
INSERT INTO roles (codigo, nombre, descripcion) VALUES ('soporte', 'Soporte tecnico', 'Solo diagnostico');
SQL);

        $updateManager = new SupportUserCliManager($sqliteNoForUpdate);
        $supportForUpdate = $updateManager->create('soporte', 'Soporte DMR');
        $updateService = new AuthService(
            pdo: $sqliteNoForUpdate,
            authRepo: new AuthRepository($sqliteNoForUpdate),
            tokenManager: new TokenManager('clave-secreta-de-pruebas-phpunit-32-bytes-ok'),
            auditLogger: new AuditLogger($sqliteNoForUpdate),
        );

        try {
            $updateService->updateUser((int) $supportForUpdate['id'], [
                'activo' => true,
            ], ['id' => 1, 'rol_codigo' => 'admin'], '127.0.0.1');
            self::fail('Debe bloquear la activacion de usuarios soporte por API web.');
        } catch (DomainException $e) {
            self::assertSame(403, $e->httpStatus());
            self::assertSame('SUPPORT_CLI_ONLY', $e->errorCode());
        }
    }
}
