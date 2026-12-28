<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

final class TelefonosUnicosYFormatoVe extends AbstractMigration
{
    public function up(): void
    {
        // En MariaDB/InnoDB los valores NULL son distintos dentro de un índice UNIQUE,
        // por lo que teléfonos opcionales omitidos (NULL) no colisionan entre sí.
        $this->execute('ALTER TABLE clientes ADD UNIQUE KEY uq_clientes_telefono (telefono)');
        $this->execute('ALTER TABLE proveedores ADD UNIQUE KEY uq_proveedores_telefono (telefono)');
    }

    public function down(): void
    {
        $this->execute('ALTER TABLE proveedores DROP INDEX uq_proveedores_telefono');
        $this->execute('ALTER TABLE clientes DROP INDEX uq_clientes_telefono');
    }
}
