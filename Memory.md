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

## 2. Decisiones de UI / UX Aprobadas

- **Sistema de diseño oficial (DMR Stack):** Se adopta la skill global `~/.gemini/config/skills/dmr-stack-design/` (multiplataforma: `web-app`, `pos-kiosk`, `mobile`; copia duplicada eliminada de `frontend/.antigravity/`). Mostra opera en `MODE: CLIENT` (marca blanca), `web-app` + `pos-kiosk` (React 19 + Vite + Tailwind CSS v4) y `THEME: light` inicial con selector `dark` en vivo persistido en `localStorage` (`pos_core_theme`). Las fuentes `Plus Jakarta Sans Variable` y `JetBrains Mono Variable` se empaquetan localmente (`@fontsource-variable/*`) para operación offline en LAN. Todos los colores, radios web (`4/6/8/12/16px`) y sombra flotante teñida con `#0A1136` se centralizan en `frontend/src/index.css` (regla **85/12/3**, bordes `1px` antes que sombras, cero hexadecimales o colores por defecto en JSX). `LoginScreen` usa panel `hero` (`#0A1136` + acentos `#26D3B4` con tinta `#0A1136`); `AppShell` resalta el destino activo con indicador lateral `#26D3B4`; las tablas de gestión se transforman en `DataCard` de 3 zonas en `< 640px`. La firma `Desarrollado por DMR Stack` se muestra únicamente en superficies de sistema (Login, Acerca de / Diagnóstico).
- **Barra superior discreta de telemetría:** Siempre visible (`TelemetryTopBar`, superficie neutra con borde `1px`) con terminal activa, selector Detal/Mayor, Tasa BCV vigente, estado de conexión LAN y estado de la impresora (con recuperación de errores sin perder el carrito).
- **Layout de pantalla de ventas:** Diseño fijo de **2 columnas** en escritorio (`>= 1024px`, pensado para `1024×768` y `1366×768`) sin scroll vertical en la zona de totales ni en el botón de cobrar; en `< 1024px` alterna entre pestañas táctiles `Catálogo` / `Ticket`.
- **Operación _Keyboard-First_ y táctil:** El foco retorna automáticamente al escáner con `:focus-visible` visible (`#26D3B4`) y áreas táctiles amplias sin depender de `hover`. Atajos estándar: `F1` (Ayuda contextual), `F2` (Buscar/Escáner), `F4` (Detal/Mayor), `F6` (Ver Flujo), `F8` (Ticket en espera), `F10` (Cobrar), `Esc` (Cancelar/Cerrar modal).
- **Ayuda interactiva offline en 3 capas:** `HelpDrawer` (`F1` / botón `?`) + tours spotlight con `driver.js` (`useGuidedTour`, `data-tour`) + `HelpTip` inline vía `createPortal`, respaldados por un catálogo único (`frontend/src/shared/help/catalog.ts`) reutilizable por el futuro chatbot (Fase 10).
- **Jerarquía monetaria y microcopy:** Totales en **USD** y **Bs** siempre claramente diferenciados con `tabular-nums` sin mezclar divisas en arqueos ni cierres. Microcopy en español en tipo oración, acciones concretas y estados completos (`loading`, `empty`, `error`) mediante bloques reutilizables en `frontend/src/shared/components/`.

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
│   ├── db_schema.md
│   └── api_contract.md
├── backend/            # PHP 8.5 puro (Core, 12 módulos, Phinx, PHPUnit, bin/backup.php)
├── frontend/           # React 19 + Vite 6 + Tailwind v4 + driver.js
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

**Última verificación técnica:** 10 migraciones Phinx (esquema al día en entorno local) · PHPUnit `162/162` (`720` assertions) · `print-agent` xUnit `33/33` · `frontend npm run build` OK.
