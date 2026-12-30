-- =============================================================================
-- Mostra — Creacion de usuario MariaDB dedicado para produccion (PROD-03)
-- Ejecutar como root en el servidor LAN (NUNCA usar root en backend/.env):
--   sudo mariadb < deploy/mariadb-user.sql
--
-- IMPORTANTE: reemplazar 'CAMBIA_ESTA_CLAVE_SEGURA' antes de ejecutar.
-- =============================================================================

CREATE DATABASE IF NOT EXISTS `pos_core`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

CREATE USER IF NOT EXISTS 'mostra_app'@'127.0.0.1'
  IDENTIFIED BY 'CAMBIA_ESTA_CLAVE_SEGURA';

CREATE USER IF NOT EXISTS 'mostra_app'@'localhost'
  IDENTIFIED BY 'CAMBIA_ESTA_CLAVE_SEGURA';

-- Privilegios minimos necesarios para operar Mostra y ejecutar migraciones/dumps
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, DROP, REFERENCES, TRIGGER, LOCK TABLES, SHOW VIEW
  ON `pos_core`.* TO 'mostra_app'@'127.0.0.1';

GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, DROP, REFERENCES, TRIGGER, LOCK TABLES, SHOW VIEW
  ON `pos_core`.* TO 'mostra_app'@'localhost';

FLUSH PRIVILEGES;
