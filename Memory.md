# 🧠 Memory.md — Decisiones Cerradas, Estado del Plan y Preferencias

Este documento registra los acuerdos técnicos definitivos y el avance del proyecto. **No reabrir debates sobre los puntos cerrados aquí.**

## 1. Decisiones Arquitectónicas Cerradas

1. **Producto reutilizable:** Nombre clave interno `Mostra`. Toda personalización del comercio (nombre, RIF, dirección, logo, parámetros fiscales) reside en la tabla `configuraciones`.
2. **Backend:** **PHP 8.5 puro** con **Composer**, patrón **Service-Repository**, capa `Core` reutilizable, middlewares propios (incluyendo rate limit), excepciones estandarizadas y **controladores sin clases** (funciones independientes que instancian Services). Sin Laravel ni frameworks pesados.
3. **Frontend:** **React + Vite + Tailwind CSS v4**. Aplicación SPA optimizada para modo Kiosco/App en LAN con estado local del carrito en memoria (`0 ms` de latencia en escaneo y cálculos).
4. **Base de datos:** **MariaDB** (`InnoDB`, `utf8mb4_unicode_ci`). Esquema **100% en español**, en **minúsculas y `snake_case`**, **sin tildes, diéresis ni la letra `ñ`** en tablas, columnas, índices, constraints ni valores `ENUM` (conservando siglas estándar: `usd`, `ves`, `bcv`, `iva`, `igtf`, `rif`, `sku`, `legacy_id`). Cero `BLOB` para imágenes de productos (se almacenan como WebP en disco).
5. **Impresión y hardware:** Capa desacoplada (_Adapter Pattern_). En v1 se implementa impresión térmica **POS-80C (42 cols)** y **58 mm (32 cols)** con agente local en **C# / .NET 8 Minimal API** (`print-agent/`, monitor visual `/monitor`, escáner virtual `/escaner`, `VirtualSink`, `RawSink`, `IPrinterSink`) y respaldo legacy PHP (`server.php`), sincronizados con `Pos80cReceiptBuilder` (`DOCUMENTO NO FISCAL`, `desglose_iva`, `Base IGTF`, `banco_codigo`, `dato_pagador`). El contrato `IPrinterSink` queda listo para enchufar posteriormente impresoras fiscales SENIAT (`FiscalSink` / TFHKA).
6. **Autenticación y RBAC en LAN:** Tokens Bearer firmados con `HMAC-SHA256` (`Core\Security\TokenManager`) sin dependencias externas, validando usuario activo y permisos de `roles`/`permisos`/`rol_permisos` en `AuthMiddleware` y `PermissionMiddleware`. Campos sensibles (`costo_usd`, márgenes, reportes administrativos) se filtran estrictamente en backend para cualquier rol distinto de `admin`.
7. **Imágenes WebP sin depender de `ext-gd`:** El frontend redimensiona y convierte a WebP vía Canvas (`160px` miniatura y `600px` ficha en `frontend/src/shared/utils/imageWebp.ts`) y `WebpImageProcessor` valida MIME/bytes reales en servidor (usando `ext-gd` automáticamente si está presente), guardando archivos en `backend/public/uploads/`.

## 2. Decisiones de UI / UX Aprobadas (Mostra v2 — 2026-12-28)

- **Sistema de diseño oficial (DMR Stack v2 — Operate & UX):** Especificación completa en [`docs/DESIGN_V2.md`](docs/DESIGN_V2.md), 15 pantallas aprobadas en PNG en [`docs/disenos-v2/`](docs/disenos-v2/) y proyecto editable en Stitch (`https://stitch.google.com/projects/2981605341500001345`).
- **Solo modo claro (decisión cerrada):** No se implementará modo oscuro. El sistema opera exclusivamente en **`THEME: light`** (`--bg-canvas: #F8F9FA`, `--bg-chrome: #EAEEF4`, `--bg-surface: #FFFFFF`, Navy `#0A1136`, Teal `#008BA5`, Mint `#26D3B4` con tinta `#0A1136`). Fuentes `Plus Jakarta Sans` y `JetBrains Mono` (`tabular-nums`) empaquetadas en local (`@fontsource-variable/*`).
- **Marca blanca real (logo por tienda + badge discreto Mostra):** Cada tienda configurada muestra su propio **logo** (WebP/PNG/JPG desde `configuraciones` / `backend/public/uploads/`, con monograma automático si no existe) y **nombre comercial** en Login, Selector de modo, Caja, Gestión y tickets. **`Mostra`** aparece como badge discreto (`Mostra · Punto de venta`). `Desarrollado por DMR Stack` solo en Login, Asistente de primera vez y Acerca de / Diagnóstico.
- **Dos experiencias separadas (1 backend, 2 rutas):**
  - `/configurar`: Asistente de primera vez (5 pasos: *Datos del negocio + logo*, *Tasa BCV e impuestos*, *Admin y caja*, *Impresora opcional*, *Productos opcional*). Se bloquea permanentemente una vez completado.
  - `/login`: Split screen Navy con logo/nombre de la tienda, badge discreto `Mostra`, cambio rápido por PIN y firma `Desarrollado por DMR Stack`.
  - `/elegir-modo`: Solo para **`admin`** (el **`cajero`** aterriza directo en `/caja`). Permite abrir `/caja` y `/gestion` en pestañas distintas en tiempo real.
  - `/caja`: **POS Opción A** (`1366×768` / `1024×768` sin scroll en totales ni CTA): grilla 3×3 con miniaturas (`object-contain` sobre `#F1F5F9`), **clic derecho / mantener presionado** para abrir modal de foto ampliada + precios Detal/Mayor, alertas no bloqueantes (`Por agotarse`, `Sin existencia`), modal de **Cobro Mixto (`F8`)** con 7 métodos VE, IGTF 3% dinámico solo sobre divisas y sugerencia de vuelto mixto, y modal de cierre **Venta Emitida** (vista previa `POS-80C` 80 mm).
  - `/gestion/*`: Sidebar fija `#EAEEF4` agrupada (*Operación*, *Inventario*, *Comercial*, *Sistema*), enlace `Abrir Caja (POS)`, topbar con indicador `● En vivo` y `BCV`, y pantallas: `Resumen en vivo`, `Cuadre de caja (Corte X / Cierre Z)`, `Ventas`, `Productos e inventario`, `Movimientos de inventario`, `Compras y proveedores`, `Clientes`, `Créditos y abonos`, `Reportes`, `Tasa BCV e impuestos` y `Configuración`.
- **Roles activos en v2 (decisión cerrada):** **`cajero`** (solo `/caja`), **`admin`** (acceso total) y **`soporte`** (diagnóstico aislado activable por CLI). **No se usa el rol `supervisor` en el frontend v2** (el backend conserva compatibilidad de tabla/migraciones existentes).
- **Atajos definitivos de Caja (decisión cerrada):** **`F2`** Buscar/Escáner, **`F4`** Cliente, **`F6`** En espera, **`F8`** Cobrar, **`F10`** Detal/Mayor, **`Esc`** Cancelar/Cerrar modal (`F1` opcional para ayuda contextual).
- **Lenguaje venezolano cotidiano:** La UI evita tecnicismos contables: **`Movimientos de inventario`** (no *"Kardex"*), **`Créditos y abonos`** (no *"Cuentas por cobrar"*), **`Por agotarse` / `Sin existencia`** (no *"Stock bajo/negativo"*), **`Cuadre de caja (Corte X / Cierre Z)`** (no *"Arqueo"*), **`Código`** (no *"SKU"* solo). La BD mantiene sus nombres técnicos en español `snake_case`.
- **Sincronización en tiempo real en LAN:** Endpoint ligero `GET /api/sistema/pulso` + hook `useLiveSync` (polling cada `4 s` en `/gestion` y al enfocar pestaña; `15 s` en `/caja` y `/login` para detectar cambios de tasa BCV o impuestos sin interrumpir cobros).
- **Documentos e identificaciones VE:** Todo campo de cédula/RIF/documento en la UI usa el componente reutilizable `DocumentField` (`<select>` para `tipo_documento`: `V`/`E`/`J`/`G`/`P` junto al input numérico/alfanumérico), evitando que el usuario escriba manualmente la letra del prefijo. *(Nota: la tabla `usuarios` no tiene columnas de cédula en el esquema actual).*
- **Teléfonos móviles VE:** Todo campo de teléfono usa `PhoneVeField` (`<select>` de operadora `0412`/`0422` Digitel, `0414`/`0424` Movistar, `0416`/`0426` Movilnet + `7` dígitos) y se **empaqueta** como 11 dígitos sin separadores en BD (ej. `04129298008`) vía `Core\Text\PhoneVe`. Unicidad garantizada con `UNIQUE KEY` (`uq_clientes_telefono`, `uq_proveedores_telefono`) + validación cruzada entre `clientes` y `proveedores` (`409 DUPLICATE_PHONE`).
- **Formato numérico venezolano estricto:** Todo monto (`USD` y `VES`), tasa BCV y cantidad visible en la UI usa **punto (`.`) para miles y coma (`,`) para decimales** (`money.ts` y `localeVe.ts`).
- **Reorganización del frontend (decisión cerrada):** El prototipo anterior ya fue renombrado a **`frontend-viejo/`** (solo lectura para reutilizar clientes API, `posMath.ts`, `changeSuggester.ts`, `imageWebp.ts`, formateadores). El nuevo producto real se construye desde cero en **`frontend/`**.

## 3. Estructura del Monorepo

```text
pos-core/
├── AGENTS.md
├── Context.md
├── Memory.md
├── ROADMAP.md          # Guía viva de fases y tareas legibles para agentes de IA
├── Skills.md
├── docs/
│   ├── assets/         # mostra-logo.png
│   ├── disenos-v2/     # 15 pantallas PNG aprobadas desde Stitch (00- a 14-)
│   ├── DESIGN_V2.md    # Especificación oficial DMR Stack v2 (solo claro + 10 leyes UX + glosario VE)
│   ├── db_schema.md
│   └── api_contract.md
├── backend/            # PHP 8.5 puro (Core, 12 módulos, Phinx, PHPUnit, bin/backup.php)
├── frontend-viejo/     # Pre-prototipo React anterior (solo referencia/reutilización)
├── frontend/           # NUEVO Frontend v2 (React 19 + Vite + Tailwind v4, /caja y /gestion)
└── print-agent/        # Agente local .NET 8 (VirtualSink /monitor, /escaner, RawSink) + server.php legacy
```

## 4. Estado Actual y Roadmap

Ver el detalle completo y checklist por ID en [`ROADMAP.md`](ROADMAP.md).

- [x] **Paso 0:** Definición de arquitectura, stack y documentos base (`AGENTS`, `Context`, `Memory`, `Skills`).
- [x] **Fase 0:** Diseño de `docs/db_schema.md`, inicialización de `backend/` (Composer, Core, Phinx/Migraciones, PHPUnit) y `frontend/` (Vite + React + Tailwind v4).
- [x] **Fase 1:** Módulos base (`Settings`, `Auth`, `ExchangeRates`, `Catalog` con WebP y búsqueda rápida).
- [x] **Fase 2:** Núcleo de ventas y caja (`Customers`, `Sales`, `Payments` mixtos + vueltos, `CashRegister`, pantalla principal de ventas conectada a la API).
- [x] **Fase 3:** Inventario (`Kardex`), reportes (`Flujo Detallado`, ganancias) y adaptador de impresión `POS-80C` / `print-agent` .NET 8.
- [~] **Fase 4 (7/8):** Ayuda interactiva en 3 capas (`HelpDrawer`, `HelpTip`, `driver.js`, glosario de 14 términos, `F1`). Pendiente solo `HLP-08` (revisión visual interactiva en navegador).
- [x] **Fase 5 (7/7):** Quick wins operativos VE (`OPE-01` bancos/antiduplicado, `OPE-02` vuelto óptimo y redondeo Bs, `OPE-03` cierre ciego, `OPE-04` devoluciones parciales NC/ND, `OPE-05` presupuestos 1 clic, `OPE-06` backup CLI/UI + alerta tasa BCV >24h, `OPE-07` ticket `POS-80C` y `/monitor` sincronizado).
- [x] **Fase 6 (4/4):** Personalización marca blanca (`PER-01` perfiles por rubro, `PER-02` paleta dinámica WCAG AA + logo térmico ESC/POS, `PER-03` constructor visual de comprobantes + QR + habladores de anaquel Code 128B offline, `PER-04` preferencias por usuario/terminal).
- [x] **Fase 7 (4/4):** Gestión comercial extendida (`COM-01` cuentas por cobrar indexadas a USD con abonos BCV del día y recibo térmico, `COM-02` proveedores y compras vinculadas a `entrada_compra` en Kardex + recálculo de precios, `COM-03` retenciones IVA/ISLR recibidas, `COM-04` decodificador EAN-13 de balanzas y compartición PNG/WhatsApp offline).
- [x] **Fase 8 (7/7):** Cumplimiento fiscal SENIAT (`FIS-01` series sin saltos, `FIS-02` adaptador Imprenta Digital `Sandbox` + `Http`, `FIS-03` modo contingencia y cola de transmisión, `FIS-04` Libros Fiscales Ventas/Compras en Bs + CSV/TXT, `FIS-05` `FiscalSink` TFHKA/Bixolon en `print-agent`, `FIS-06` NC/ND/Guías fiscales vinculadas a factura/control origen, `FIS-07` Archivo histórico 10 años cifrado `AES-256-GCM` + `SHA-256`).
- [x] **Fase 9 (2/2):** Migración desde uniCenta oPOS (`MIG-01`: `UnicentaMapper`, `UnicentaImporter` en *streaming* sin OOM con `MEDIUMBLOB`, `backend/bin/import_unicenta.php` — **verificado en vivo** contra `unicentaopos`: 1 categoría, 293 productos, 254 imágenes extraídas a disco, 267 saldos en Kardex; `MIG-02`: `ShadowRunComparator`, `backend/bin/shadow_run_compare.php`).
- [-] **Fase 10:** Chatbot guiado (`BOT-01`–`BOT-03`) — *pospuesto para los próximos meses (2026-12-27)*.
- [x] **Fase 11 (5/5):** Diagnóstico y observabilidad del desarrollador (`DIA-01`–`DIA-05`): migración `20261226000010` (`soporte` aislado con `sistema.diagnosticar` y tabla `registros_errores`), CLI `backend/bin/support_user.php` (desactivado por defecto), `ErrorSanitizer` + `ErrorLogWriter` (JSONL + MariaDB), `ExceptionHandler` con shutdown fatal, captura frontend (`ErrorBoundary`, `window.onerror`, `unhandledrejection`, `client.ts`, `printAdapter.ts`), endpoints `/api/sistema/*` y `SystemDiagnosticsView`.
- [~] **Fase 12 — Mostra v2 (`V2-01`–`V2-17` ✅, `V2-18` en cierre):** Nuevo `frontend/` (React 19 + Vite 6 + Tailwind v4 + fuentes `@fontsource-variable/*` offline, solo modo claro), endpoint `GET /api/sistema/pulso`, `/configurar` (5 pasos + bloqueo), `/login`, `/elegir-modo`, `/caja` Opción A (`04-`–`07-`), `/gestion/*` (`08-`–`14-` + Ventas/NC, Clientes, Reportes, Configuración, Diagnóstico), code-splitting `React.lazy`, `DocumentField` unificado (`<select>` tipo + número), deduplicación de tasa BCV manual/auto y corrección de los `293` productos migrados de uniCenta (`÷ 935.4800` en MariaDB con respaldo JSON). Pendiente: revisión autenticada `/caja` y `/gestion/*`, piloto físico escáner + `POS-80C` y archivo/retiro de `frontend-viejo/`.

**Última verificación técnica:** 11 migraciones Phinx (esquema al día en entorno local) · PHPUnit `182/182` (`768` assertions) · `print-agent` xUnit `33/33` · `frontend npm run build` OK (`React.lazy` chunk inicial `~287 kB`).
