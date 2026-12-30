# Despliegue LAN de Mostra (1 PC principal + N estaciones por switch)

Guia rapida para instalar **Mostra** en una tienda real usando **un solo origen HTTP** (sin `vite` ni `php -S` en produccion).

## 1. Arquitectura recomendada

- **PC Principal (Servidor LAN — IP fija, ej. `192.168.1.10`)**
  - MariaDB escuchando **solo en `127.0.0.1:3306`** (nunca expuesto a la red).
  - PHP-FPM + Nginx ([`nginx-mostra.conf`](nginx-mostra.conf)) o Caddy ([`Caddyfile`](Caddyfile)) sirviendo `frontend/dist`, `/api/*` y `/uploads/*` en el puerto `80`.
  - Si esta PC tambien cobra, ejecutar `print-agent` local en `127.0.0.1:9100`.
- **Estaciones cliente (Caja 2, Caja 3, Admin)**
  - **No requieren MariaDB, PHP ni Node.** Solo abrir `http://192.168.1.10/caja` o `http://192.168.1.10/gestion`.
  - Si la estacion tiene impresora termica/gaveta propia, ejecutar `print-agent` localmente (`127.0.0.1:9100`).

## 2. Pasos de instalacion y seguridad (`PROD-01` + `PROD-03`)

1. Fijar IP estatica en el router (reserva DHCP) o en el sistema operativo (ej. `192.168.1.10`).
2. Asegurar MariaDB en `127.0.0.1` (`bind-address = 127.0.0.1` en `my.cnf` / `50-server.cnf`) y crear el usuario dedicado:
   ```bash
   # Editar la clave dentro de deploy/mariadb-user.sql antes de ejecutar
   sudo mariadb < deploy/mariadb-user.sql
   ```
3. Generar claves seguras y crear `backend/.env` desde [`backend/.env.production.example`](../backend/.env.production.example):
   ```bash
   php backend/bin/check_production.php --generate-secrets
   cp backend/.env.production.example backend/.env
   # Pegar APP_SECRET, FISCAL_ARCHIVE_KEY y DB_PASSWORD generados en backend/.env
   ```
4. Verificar preparacion de seguridad y entorno:
   ```bash
   php backend/bin/check_production.php
   ```
   Corregir cualquier `[FAIL]` antes de abrir la tienda.
5. Compilar el frontend con API en mismo origen (`VITE_API_URL` vacio en `frontend/.env` o usando `frontend/.env.example`):
   ```bash
   cd frontend
   npm ci
   npm run build
   ```
6. Activar **Nginx** ([`nginx-mostra.conf`](nginx-mostra.conf)) o **Caddy** ([`Caddyfile`](Caddyfile)) ajustando rutas y socket PHP-FPM.
7. Abrir **solo el puerto TCP `80`** (y `443` si aplica) en el firewall del servidor. Mantener `3306` cerrado.
8. Confirmar que el usuario tecnico `soporte` permanezca desactivado (`php backend/bin/support_user.php disable`).

## 3. Respaldos automaticos y prueba de restauracion (`PROD-04`)

1. Ejecutar un primer respaldo manual (incluyendo ruta secundaria a pendrive o disco externo):
   ```bash
   php backend/bin/backup.php --keep=30 --dest=/mnt/respaldo-usb/mostra
   ```
2. Verificar integridad SHA-256 del ultimo respaldo (no modifica nada):
   ```bash
   php backend/bin/restore_backup.php --latest --verify-only
   ```
3. Probar una restauracion real en una **base de datos limpia de prueba** (sin tocar la tienda activa):
   ```bash
   php backend/bin/restore_backup.php --latest --target-db=pos_core_restore_test
   ```
4. Programar ejecucion diaria:
   - **Linux:** copiar las lineas de [`crontab-mostra.example`](crontab-mostra.example) en `crontab -e`.
   - **Windows:** crear tarea diaria en el *Programador de tareas* ejecutando `php.exe C:\mostra\backend\bin\backup.php --keep=30 --dest=E:\respaldos-mostra`.
5. **Restauracion de emergencia sobre la tienda activa** (solo si la BD o `uploads/` se perdieron):
   ```bash
   php backend/bin/restore_backup.php --snapshot=mostra_YYYYMMDD_HHMMSS --apply --confirm=RESTAURAR
   ```

## 4. Configurar cada caja (Multi-caja — `PROD-02`)

1. Abrir `http://192.168.1.10/gestion/configuracion` como administrador.
2. En **Cajas y terminales (Multi-caja)**, crear cada estacion (`CAJA-01`, `CAJA-02`, ...).
3. En cada PC cliente, entrar una sola vez a **Configuracion** y pulsar **`Usar en este equipo`** en la caja correspondiente.
4. Ajustar la **URL del agente de impresion local** (`http://127.0.0.1:9100` si la impresora esta conectada a esa PC, o la IP del agente compartido) y pulsar **`Probar`**.

## 5. Pruebas rapidas en LAN de desarrollo (antes de Nginx)

`vite.config.ts` incluye proxy para `/api` y `/uploads`:
1. Dejar `VITE_API_URL=` vacio en `frontend/.env`.
2. Abrir puertos `5173` (y `9100` si otra PC usa el monitor virtual de la laptop) en el firewall.
3. Arrancar `./start.sh --lan` y abrir `http://<IP_LAPTOP>:5173` desde otra PC.
