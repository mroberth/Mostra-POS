<?php

declare(strict_types=1);

use Phinx\Seed\AbstractSeed;
use PosCore\Core\Config\Env;

/**
 * Seeder base idempotente en espanol para Mostra.
 * Inicializa configuraciones (marca blanca), roles, permisos, rol_permisos,
 * impuestos SENIAT, almacen PRINCIPAL, terminal CAJA-01 y usuario administrador.
 */
final class BaseInicialSeeder extends AbstractSeed
{
    public function run(): void
    {
        /** @var PDO $pdo */
        $pdo = $this->getAdapter()->getConnection();
        $startedTransaction = !$pdo->inTransaction();

        if ($startedTransaction) {
            $pdo->beginTransaction();
        }

        try {
            $this->seedConfiguraciones($pdo);
            $roleIds = $this->seedRoles($pdo);
            $permissionIds = $this->seedPermisos($pdo);
            $this->seedRolPermisos($pdo, $roleIds, $permissionIds);
            $this->seedImpuestos($pdo);
            $almacenId = $this->seedAlmacenPrincipal($pdo);
            $this->seedTerminalPorDefecto($pdo, $almacenId);
            $this->seedUsuarioAdministrador($pdo, $roleIds['admin']);

            if ($startedTransaction && $pdo->inTransaction()) {
                $pdo->commit();
            }
        } catch (Throwable $e) {
            if ($startedTransaction && $pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }

    private function seedConfiguraciones(PDO $pdo): void
    {
        $configuraciones = [
            ['comercio.nombre', 'Mi Comercio C.A.', 'texto', 'comercio', 'Razon social o nombre comercial del negocio'],
            ['comercio.rif', 'J-00000000-0', 'texto', 'comercio', 'RIF fiscal del comercio'],
            ['comercio.direccion', 'Barquisimeto, Edo. Lara', 'texto', 'comercio', 'Direccion fiscal impresa en comprobantes'],
            ['comercio.telefono', '+58 412-0000000', 'texto', 'comercio', 'Telefono de contacto del comercio'],
            ['comercio.ruta_logo', null, 'texto', 'comercio', 'Ruta local al logotipo en formato WebP/PNG'],
            ['fiscal.igtf_habilitado', 'false', 'booleano', 'fiscal', 'Activa calculo de IGTF sobre pagos en divisas'],
            ['fiscal.tasa_igtf', '3.00', 'numero', 'fiscal', 'Porcentaje de IGTF aplicable a pagos en divisas'],
            ['pos.permitir_inventario_negativo', 'true', 'booleano', 'pos', 'Permite facturar con saldo <= 0 dejando bandera de auditoria'],
            ['caja.cierre_ciego', 'false', 'booleano', 'caja', 'Oculta saldos esperados y diferencias al cajero durante el cierre de caja'],
            ['caja.redondeo_efectivo_ves', '0', 'numero', 'caja', 'Multiplo opcional para redondear sugerencias de vuelto en efectivo Bs (0, 1, 5 o 10)'],
            ['tasas.alerta_horas_vencimiento', '24', 'numero', 'tasas', 'Horas sin actualizar la tasa BCV antes de mostrar alerta visual no bloqueante'],
            ['impresion.pie_ticket', 'Gracias por su compra', 'texto', 'impresion', 'Mensaje final en tickets termicos'],
            ['impresion.columnas_ticket', '42', 'numero', 'impresion', 'Ancho en columnas para impresora POS-80C (80mm)'],
        ];

        $stmt = $pdo->prepare(<<<'SQL'
INSERT INTO configuraciones (clave, valor, tipo_valor, grupo, descripcion)
VALUES (:clave, :valor, :tipo_valor, :grupo, :descripcion)
ON DUPLICATE KEY UPDATE
    tipo_valor = VALUES(tipo_valor),
    grupo = VALUES(grupo),
    descripcion = VALUES(descripcion)
SQL);

        foreach ($configuraciones as [$clave, $valor, $tipoValor, $grupo, $descripcion]) {
            $stmt->execute([
                ':clave' => $clave,
                ':valor' => $valor,
                ':tipo_valor' => $tipoValor,
                ':grupo' => $grupo,
                ':descripcion' => $descripcion,
            ]);
        }
    }

    /**
     * @return array<string, int>
     */
    private function seedRoles(PDO $pdo): array
    {
        $roles = [
            ['admin', 'Administrador', 'Acceso total al sistema, costos, margenes, configuraciones y reportes'],
            ['supervisor', 'Supervisor', 'Autorizacion de anulaciones, descuentos manuales, arqueos y ajustes de inventario'],
            ['cajero', 'Cajero', 'Operacion de facturacion, cobros mixtos, apertura y cierre de turno'],
        ];

        $stmt = $pdo->prepare(<<<'SQL'
INSERT INTO roles (codigo, nombre, descripcion)
VALUES (:codigo, :nombre, :descripcion)
ON DUPLICATE KEY UPDATE
    nombre = VALUES(nombre),
    descripcion = VALUES(descripcion)
SQL);

        foreach ($roles as [$codigo, $nombre, $descripcion]) {
            $stmt->execute([
                ':codigo' => $codigo,
                ':nombre' => $nombre,
                ':descripcion' => $descripcion,
            ]);
        }

        $rows = $pdo->query('SELECT id, codigo FROM roles')->fetchAll(PDO::FETCH_ASSOC);
        $map = [];
        foreach ($rows as $row) {
            $map[(string) $row['codigo']] = (int) $row['id'];
        }

        return $map;
    }

    /**
     * @return array<string, int>
     */
    private function seedPermisos(PDO $pdo): array
    {
        $permisos = [
            ['configuraciones.gestionar', 'configuraciones', 'Modificar parametros del comercio, impuestos e impresion'],
            ['usuarios.gestionar', 'seguridad', 'Crear, editar y desactivar usuarios y asignar roles'],
            ['tasas_cambio.actualizar', 'tasas_cambio', 'Registrar o sincronizar tasa oficial BCV'],
            ['catalogo.consultar', 'catalogo', 'Consultar productos, categorias y precios de venta'],
            ['catalogo.gestionar', 'catalogo', 'Crear y actualizar productos, categorias e imagenes'],
            ['productos.ver_costo', 'catalogo', 'Visualizar costo_usd y margenes de ganancia (exclusivo admin)'],
            ['clientes.gestionar', 'clientes', 'Registrar y actualizar datos de clientes'],
            ['ventas.crear', 'ventas', 'Facturar, poner tickets en espera y registrar pagos mixtos'],
            ['ventas.descuento_manual', 'ventas', 'Aplicar descuentos manuales en lineas o total de venta'],
            ['ventas.anular', 'ventas', 'Anular ventas completadas y revertir inventario'],
            ['caja.abrir_cerrar', 'caja', 'Abrir sesion de caja y ejecutar cierre de turno'],
            ['caja.ver_flujo', 'caja', 'Consultar arqueo parcial y flujo en vivo por moneda'],
            ['caja.movimientos_efectivo', 'caja', 'Registrar ingresos y egresos manuales de efectivo'],
            ['inventario.consultar', 'inventario', 'Consultar existencias por almacen y kardex'],
            ['inventario.ajustar', 'inventario', 'Registrar entradas, salidas, traspasos y ajustes manuales'],
            ['reportes.flujo_detallado', 'reportes', 'Ver reporte administrativo detallado por factura (exclusivo admin)'],
            ['reportes.ganancias', 'reportes', 'Ver reporte de utilidad, costos y margenes (exclusivo admin)'],
        ];

        $stmt = $pdo->prepare(<<<'SQL'
INSERT INTO permisos (codigo, modulo, descripcion)
VALUES (:codigo, :modulo, :descripcion)
ON DUPLICATE KEY UPDATE
    modulo = VALUES(modulo),
    descripcion = VALUES(descripcion)
SQL);

        foreach ($permisos as [$codigo, $modulo, $descripcion]) {
            $stmt->execute([
                ':codigo' => $codigo,
                ':modulo' => $modulo,
                ':descripcion' => $descripcion,
            ]);
        }

        $rows = $pdo->query('SELECT id, codigo FROM permisos')->fetchAll(PDO::FETCH_ASSOC);
        $map = [];
        foreach ($rows as $row) {
            $map[(string) $row['codigo']] = (int) $row['id'];
        }

        return $map;
    }

    /**
     * @param array<string, int> $roleIds
     * @param array<string, int> $permissionIds
     */
    private function seedRolPermisos(PDO $pdo, array $roleIds, array $permissionIds): void
    {
        $matrix = [
            'admin' => array_keys($permissionIds),
            'supervisor' => [
                'tasas_cambio.actualizar',
                'catalogo.consultar',
                'catalogo.gestionar',
                'clientes.gestionar',
                'ventas.crear',
                'ventas.descuento_manual',
                'ventas.anular',
                'caja.abrir_cerrar',
                'caja.ver_flujo',
                'caja.movimientos_efectivo',
                'inventario.consultar',
                'inventario.ajustar',
            ],
            'cajero' => [
                'catalogo.consultar',
                'clientes.gestionar',
                'ventas.crear',
                'caja.abrir_cerrar',
                'caja.ver_flujo',
                'inventario.consultar',
            ],
        ];

        $stmt = $pdo->prepare(<<<'SQL'
INSERT IGNORE INTO rol_permisos (rol_id, permiso_id)
VALUES (:rol_id, :permiso_id)
SQL);

        foreach ($matrix as $roleCode => $permCodes) {
            $rolId = $roleIds[$roleCode];
            foreach ($permCodes as $permCode) {
                $stmt->execute([
                    ':rol_id' => $rolId,
                    ':permiso_id' => $permissionIds[$permCode],
                ]);
            }
        }
    }

    private function seedImpuestos(PDO $pdo): void
    {
        $impuestos = [
            ['EXENTO', 'Exento (0%)', '0.0000', '0', 0, 1],
            ['IVA_8', 'IVA Reducido (8%)', '8.0000', '2', 0, 1],
            ['IVA_16', 'IVA General (16%)', '16.0000', '1', 1, 1],
        ];

        $stmt = $pdo->prepare(<<<'SQL'
INSERT INTO impuestos (codigo, nombre, tasa, codigo_fiscal, por_defecto, activo)
VALUES (:codigo, :nombre, :tasa, :codigo_fiscal, :por_defecto, :activo)
ON DUPLICATE KEY UPDATE
    nombre = VALUES(nombre),
    tasa = VALUES(tasa),
    codigo_fiscal = VALUES(codigo_fiscal),
    por_defecto = VALUES(por_defecto),
    activo = VALUES(activo)
SQL);

        foreach ($impuestos as [$codigo, $nombre, $tasa, $codigoFiscal, $porDefecto, $activo]) {
            $stmt->execute([
                ':codigo' => $codigo,
                ':nombre' => $nombre,
                ':tasa' => $tasa,
                ':codigo_fiscal' => $codigoFiscal,
                ':por_defecto' => $porDefecto,
                ':activo' => $activo,
            ]);
        }
    }

    private function seedAlmacenPrincipal(PDO $pdo): int
    {
        $stmt = $pdo->prepare(<<<'SQL'
INSERT INTO almacenes (codigo, nombre, por_defecto, activo)
VALUES ('PRINCIPAL', 'Almacen Principal', 1, 1)
ON DUPLICATE KEY UPDATE
    nombre = VALUES(nombre),
    por_defecto = VALUES(por_defecto),
    activo = VALUES(activo)
SQL);
        $stmt->execute();

        $query = $pdo->prepare('SELECT id FROM almacenes WHERE codigo = :codigo LIMIT 1');
        $query->execute([':codigo' => 'PRINCIPAL']);

        return (int) $query->fetchColumn();
    }

    private function seedTerminalPorDefecto(PDO $pdo, int $almacenId): void
    {
        $stmt = $pdo->prepare(<<<'SQL'
INSERT INTO terminales (codigo, nombre, almacen_por_defecto_id, modo_impresora, url_agente_impresora, activo)
VALUES ('CAJA-01', 'Caja Principal 01', :almacen_id, 'agente_escpos', 'http://127.0.0.1:9100', 1)
ON DUPLICATE KEY UPDATE
    nombre = VALUES(nombre),
    almacen_por_defecto_id = VALUES(almacen_por_defecto_id),
    activo = VALUES(activo)
SQL);
        $stmt->execute([':almacen_id' => $almacenId]);
    }

    private function seedUsuarioAdministrador(PDO $pdo, int $adminRoleId): void
    {
        $username = Env::get('SEED_ADMIN_USER', 'admin') ?? 'admin';
        $plainPassword = Env::get('SEED_ADMIN_PASSWORD', 'Admin123*ChangeMe') ?? 'Admin123*ChangeMe';
        $algo = defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT;
        $passwordHash = password_hash($plainPassword, $algo);

        $stmt = $pdo->prepare(<<<'SQL'
INSERT INTO usuarios (rol_id, nombre_usuario, nombre_completo, clave_hash, activo)
VALUES (:rol_id, :nombre_usuario, 'Administrador del Sistema', :clave_hash, 1)
ON DUPLICATE KEY UPDATE
    rol_id = VALUES(rol_id),
    activo = 1
SQL);

        $stmt->execute([
            ':rol_id' => $adminRoleId,
            ':nombre_usuario' => $username,
            ':clave_hash' => $passwordHash,
        ]);
    }
}
