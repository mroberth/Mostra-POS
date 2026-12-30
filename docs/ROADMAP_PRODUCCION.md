# 🚀 Roadmap hacia Producción — Mostra

Plan operativo y checklist para llevar **Mostra** desde piloto supervisado en 1 caja hasta producción real en tienda (**1 PC principal / servidor LAN + N estaciones cliente por switch**).

**Estados:**
- `[ ]` Pendiente
- `[~]` En progreso
- `[x]` Completado

> Ver historial de fases funcionales ya cerradas en [`ROADMAP.md`](../ROADMAP.md) y decisiones arquitectónicas cerradas en [`Memory.md`](../Memory.md).

---

## Fase P0 — Bloqueadores obligatorios (antes de abrir al público)

- [x] `PROD-01` **Despliegue LAN real (sin `vite` ni `php -S`)**
  - Configurar servidor web de producción (**Nginx / Caddy / Apache** + **PHP-FPM** + **MariaDB** en `127.0.0.1:3306`) sirviendo `frontend/dist` y `/api/*` (+ `/uploads/*`) bajo **un solo origen** (ej. `http://192.168.1.10`, eliminando CORS y el puerto `5173`).
  - Ajustar `frontend/src/shared/api/client.ts` y `frontend/src/shared/diagnostics/errorReporter.ts` para resolver la API usando el mismo origen (`window.location.origin`) cuando no exista `VITE_API_URL` explícito (compatible con Nginx/Caddy y con proxy de Vite en desarrollo LAN).
  - Documentar/agregar plantillas listas en `deploy/` (Caddyfile, Nginx, `vite` proxy LAN).

- [x] `PROD-02` **Multi-caja real (eliminar `CAJA-01` fijo y URL fija de `print-agent`)**
  - Reemplazar las referencias fijas a `'CAJA-01'` en `PosPage.tsx`, `SaleReturnModal.tsx`, `cashApi.ts`, `salesApi.ts`, `settingsApi.ts`, `errorReporter.ts` y `SetupWizardSteps.tsx` por un módulo central de estación (`stationConfig.ts`, persistido en `localStorage`).
  - Permitir **listar, crear y editar terminales** (`CAJA-01`, `CAJA-02`, …) incluyendo nombre, almacén por defecto, modo de impresora (`ninguno` / `agente_escpos` / `agente_fiscal`), URL del agente local y estado activo/inactivo.
  - Agregar en **Configuración** una sección para asignar **qué terminal y qué URL de `print-agent` usa este equipo**, de modo que dos o más PCs puedan abrir turnos, emitir ventas, manejar tickets en espera e imprimir cada una en su propia impresora sin colisiones.

- [x] `PROD-03` **Seguridad y entorno productivo** *(plantilla, usuario BD y auditor CLI listos; activar `.env` productivo al instalar en el servidor de la tienda)*
  - Pasar `backend/.env` a `APP_ENV=production`, `APP_DEBUG=false`.
  - Generar secretos fuertes únicos para firma de tokens (`HMAC-SHA256`) y clave de archivo fiscal.
  - Usar usuario dedicado en MariaDB (sin `root`) y mantener el puerto `3306` cerrado a la red LAN.
  - Configurar firewall del servidor para permitir únicamente HTTP (`80`/`443`) y `print-agent` solo en localhost (o subred LAN si una impresora se comparte).

- [x] `PROD-04` **Respaldos automáticos y restauración probada** *(checksums SHA-256, rotación `--keep=30`, `restore_backup.php` y `crontab-mostra.example` listos; validar restauración en vivo al instalar en la tienda)*
  - Programar `backend/bin/backup.php` vía `cron` (Linux) o Programador de tareas (Windows) con copia secundaria fuera del disco principal (pendrive / disco externo / NAS / nube).
  - Validar una **restauración completa real** de BD + `backend/public/uploads/` en un entorno limpio.

- [ ] `PROD-05` **Piloto físico de hardware (`V2-18`)**
  - Probar con hardware real: **impresora térmica USB/LAN (`RawSink`)**, **gaveta RJ11**, **lector de código de barras USB**, **Corte X / Cierre Z** y **descarga PDF**.
  - Revisión interactiva autenticada de `/caja` y `/gestion/*` en `1366×768`, `1024×768` y móvil `< 640px`.

---

## Fase P1 — Confiabilidad operativa y cumplimiento

- [x] `PROD-06` **Instalador / servicio de `print-agent`** *(plantillas `systemd` Linux, `.ps1` Windows, guía de instalación e indicador en vivo de impresora en `/caja`)*
  - Crear scripts de arranque automático (`systemd` en Linux, servicio/inicio en Windows) y guía para configurar puerto USB/COM o Ethernet (`tcp://IP:9100`).
  - Indicador visual del estado en línea/fuera de línea de la impresora local en la UI.

- [ ] `PROD-07` **Paridad de módulos en `frontend/` v2**
  - Definir cuáles módulos ya implementados en backend requieren pantalla en `frontend/src/modules/gestion/` para el primer cliente: **Presupuestos**, **Retenciones IVA/ISLR**, **Contingencia / Imprenta Digital** y **Archivo histórico fiscal (10 años)**.

- [ ] `PROD-08` **Cumplimiento fiscal real (si aplica al comercio)**
  - Validar `FiscalSink` (TFHKA / Bixolon) o adaptador HTTP de Imprenta Digital homologada con hardware/proveedor real.
  - Revisión de **Libros de Ventas y Compras** en Bolívares junto con el contador del comercio.

- [ ] `PROD-09` **Pruebas automatizadas de frontend / E2E**
  - Añadir pruebas mínimas de humo (login, apertura de caja, venta mixta USD+Bs con IGTF y vuelto, devolución parcial, Corte X y Cierre Z).

---

## Fase P2 — Escalabilidad y mantenimiento

- [ ] `PROD-10` **Filtros y paginación de turnos en backend**
  - Agregar parámetros SQL `estado`, `desde`, `hasta` y paginación a `GET /api/caja/sesiones` antes de superar ~100 turnos acumulados.

- [ ] `PROD-11` **Documentación de despliegue y contingencia eléctrica**
  - Crear `docs/DESPLIEGUE_TIENDA.md` (IP estática en router, instalación, **UPS recomendado** en PC principal, checklist de arranque y soporte).
  - Cerrar `HLP-08` (contraste/atajos) y retirar/limpiar definitivamente `frontend-viejo/` en Git.

- [ ] `PROD-12` **Marcha en paralelo (si migran desde otro POS)**
  - Ejecutar 3–7 días de *shadow run* con `backend/bin/shadow_run_compare.php` antes del corte definitivo.

---

## Registro de avances

| Fecha | ID | Cambio | Estado |
| :--- | :--- | :--- | :---: |
| 2026-12-29 | — | Creación del roadmap de producción tras auditoría técnica del monorepo. | ✅ |
| 2026-12-29 | `PROD-01` | API relativa en mismo origen (`client.ts`, `errorReporter.ts`), proxy `/api` y `/uploads` en `vite.config.ts` y plantillas `deploy/nginx-mostra.conf`, `deploy/Caddyfile` y `deploy/DESPLIEGUE_LAN.md`. | ✅ |
| 2026-12-29 | `PROD-02` | CRUD REST `/api/terminales` (con auditoría y protección de última caja activa), `stationConfig.ts` por navegador, `TerminalesSection.tsx` en Configuración, y URL/modo de `print-agent` dinámico en impresión y escáner. | ✅ |
| 2026-12-29 | `PROD-03` | Plantilla `backend/.env.production.example`, SQL `deploy/mariadb-user.sql` y auditoría CLI `backend/bin/check_production.php` (incluye `--generate-secrets`). | ✅ |
| 2026-12-29 | `PROD-04` | Rotación (`--keep`) y `checksums.sha256` en `backend/bin/backup.php`, nuevo verificador/restaurador seguro `backend/bin/restore_backup.php` (`--verify-only`, `--target-db`, `--apply --confirm=RESTAURAR`) y plantilla `deploy/crontab-mostra.example`. | ✅ |
| 2026-12-29 | `PROD-06` | Plantillas de servicio `deploy/mostra-print-agent.service` (Linux), `deploy/start-print-agent.ps1` (Windows), guía `deploy/install-print-agent.md` e indicador en tiempo real de estado de impresora en la cabecera de `PosPage.tsx`. | ✅ |
