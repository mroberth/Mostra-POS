# ROADMAP — Mostra (POS Core)

Guía viva de evolución del producto y **lista de control legible para agentes de IA**. Su objetivo es registrar qué está construido, qué sigue en prioridad y qué falta para cerrar cada fase sin perder el hilo entre sesiones.

---

## Protocolo para agentes de IA

Antes de tomar cualquier tarea de este archivo:
1. Leer [`AGENTS.md`](AGENTS.md), [`Memory.md`](Memory.md) y [`Context.md`](Context.md). No reabrir decisiones cerradas.
2. Verificar la leyenda de estados:
   - `[ ]` **Pendiente** — no iniciada.
   - `[~]` **En progreso** — trabajo parcial en curso.
   - `[x]` **Completado** — implementado y verificado con pruebas.
   - `[-]` **Descartado / Pospuesto** — incluir motivo breve al final de la línea.
3. Trabajar **un bloque o tarea a la vez**, respetando el orden de prioridad (la **Fase 12: Mostra v2 — Nuevo Frontend** es el foco activo actual; consultar `docs/DESIGN_V2.md` y `docs/disenos-v2/`).
4. Si una tarea involucra esquema de BD, reglas fiscales SENIAT o aritmética monetaria:
   - Actualizar primero [`docs/db_schema.md`](docs/db_schema.md) y/o [`docs/api_contract.md`](docs/api_contract.md).
   - Consultar al desarrollador si existe ambigüedad fiscal o de redondeo.
5. Para marcar una tarea como `[x]`, deben pasar los checks aplicables (`composer test` en `backend/`, `dotnet test` en `print-agent/`, `npm run build` en `frontend/`).
6. Al cerrar una tarea, actualizar su casilla y añadir una nota breve con fecha (`YYYY-MM-DD`) si deja alguna decisión técnica relevante.

---

## Resumen de fases

| Fase | Nombre | Prioridad | Estado |
| :--- | :--- | :---: | :---: |
| Fase 0 | Base técnica, esquema MariaDB y arquitectura | — | ✅ Completada |
| Fase 1 | Módulos base (Settings, Auth, BCV, Catalog) | — | ✅ Completada |
| Fase 2 | Núcleo de ventas, pagos mixtos y caja | — | ✅ Completada |
| Fase 3 | Kardex, reportes admin y `print-agent` .NET 8 | — | ✅ Completada |
| Fase 4 | Ayuda interactiva y educación contextual | P1 | 🔧 En progreso (7/8 · en `frontend-viejo/`) |
| Fase 5 | Quick wins operativos para Venezuela | P1 | ✅ Completada (7/7) |
| Fase 6 | Personalización marca blanca y diferenciación | P2 | ✅ Completada (4/4) |
| Fase 7 | Gestión comercial extendida | P2 | ✅ Completada (4/4) |
| Fase 8 | Cumplimiento fiscal SENIAT (meta: antes del 19/04/2027) | P1 / Legal | ✅ Completada (7/7) |
| Fase 9 | Migración desde uniCenta oPOS y *Shadow Run* | P2 | ✅ Completada (2/2) |
| Fase 10 | Asistente / Chatbot guiado (local → híbrido) | P3 | ⏸️ Pospuesta |
| Fase 11 | Diagnóstico y observabilidad del desarrollador (rol `soporte`) | P1 / DevOps | ✅ Completada (5/5) |
| **Fase 12** | **Mostra v2 — Nuevo Frontend (`/caja` y `/gestion`)** | **P0 (Actual)** | 🔧 En cierre (`V2-01`–`V2-17` ✅, `V2-18` ⏳) |

---

## Fases completadas (referencia)

- [x] **Fase 0:** Diseño de `docs/db_schema.md`, inicialización de `backend/` (PHP 8.5, Composer, Phinx, PHPUnit) y `frontend/` (React 19, Vite 6, Tailwind CSS v4).
- [x] **Fase 1:** `Settings`, `Auth` (Bearer HMAC-SHA256 + RBAC), `ExchangeRates` (BCV) y `Catalog` (búsqueda rápida + imágenes WebP cliente/servidor).
- [x] **Fase 2:** `Customers`, `Sales`, pagos y vueltos mixtos (`VES`/`USD`), `CashRegister`, tickets en espera y pantalla principal POS.
- [x] **Fase 3:** `Inventory` (Kardex inmutable + multi-almacén + traspasos), `Reports` (Flujo detallado + Ganancias + CSV solo `admin`), builder `POS-80C` y `print-agent` (.NET 8 con `/monitor` y `/escaner`).

---

## Fase 4 — Ayuda interactiva y educación contextual (P0 · Iniciar aquí)

**Objetivo:** que cualquier usuario sin conocimientos de contaduría, impuestos o facturación pueda entender y operar cada pantalla desde el primer día, 100% offline en LAN.

**Enfoque técnico aprobado (3 capas):**
1. **`HelpDrawer` lateral propio** (botón `?` o atajo `F1` en cada pantalla): explica qué hace el módulo, tareas paso a paso y conceptos clave en español llano.
2. **Recorridos guiados spotlight con `driver.js` (v1):** envuelto en un hook `useGuidedTour(screenId)` estilizado con tokens de `frontend/src/index.css` (claro/oscuro), atributos `data-tour="..."` estables y filtrado por rol (RBAC).
3. **`HelpTip` contextual inline:** ícono `?` táctil/clic/teclado (sin depender de `hover`) junto a campos y términos técnicos (`IGTF`, `Base imponible`, `Kardex`, `Detal/Mayor`, etc.).

> **Preparación para la Fase 10 (Chatbot):** todo el contenido de ayuda vivirá en un catálogo estructurado (`frontend/src/shared/help/catalog.ts`) con IDs, sinónimos, pantalla, rol requerido, pasos y ejemplos numéricos. Ese mismo catálogo alimentará al futuro chatbot sin duplicar documentación.

### Tareas
- [x] `HLP-01` Definir el esquema TypeScript y catálogo base (`frontend/src/shared/help/types.ts` y `catalog.ts`) con textos en español llano, ejemplos en USD/Bs y glosario compartido. *(2026-12-25)*
- [x] `HLP-02` Instalar `driver.js` en `frontend/`, crear el hook `useGuidedTour` y adaptar su CSS a tokens de `frontend/src/index.css` (`light`/`dark`, foco `#26D3B4`, z-index compatible con modales y retorno del foco al escáner al cerrar). *(2026-12-25)*
- [x] `HLP-03` Crear el componente `HelpDrawer` + botón de ayuda (`?` / atajo `F1`) integrados en `ScreenHeader` / `AppShell` (filtrando contenido según rol `admin`/`supervisor`/`cajero`). *(2026-12-25: botón integrado en `TelemetryTopBar` y `LoginScreen` con atajo global `F1`)*
- [x] `HLP-04` Crear el componente `HelpTip` inline (popover/bottom-panel accesible en móvil y escritorio, sin depender de `hover`) y añadirlo en los campos y métricas contables/fiscales más confusos. *(2026-12-25: integrado en `IVA` de POS, `IGTF calculado` de `PaymentModal` y sección `IGTF` de `SettingsView`)*
- [x] `HLP-05` Redactar y conectar recorridos guiados (`data-tour`) y guías rápidas para cada vista: *(2026-12-25: 9 vistas conectadas; `PosView` con 7 pasos interactivos y las demás con anclas de cabecera/sección)*
  - [x] `LoginScreen`
  - [x] `PosView` + `PaymentModal` + `ReceiptPreviewModal`
  - [x] `CashRegisterView` (apertura, flujo en vivo, ingreso/egreso, cierre)
  - [x] `CatalogView` (precios Detal/Mayor, costo/margen solo admin, IVA, código de barras)
  - [x] `CustomersView` (cédula/RIF `V/E/J/G/P`)
  - [x] `InventoryView` (Kardex, ajustes, traspasos, stock negativo)
  - [x] `ReportsView` (Flujo detallado, Ganancias, exportación CSV)
  - [x] `ExchangeRatesView` (tasa BCV auto vs manual, snapshot histórico)
  - [x] `SettingsView` (identidad comercio, impuestos, IGTF, terminales, usuarios)
- [x] `HLP-06` Incluir pestaña/vista de **Glosario para no contadores** dentro de `HelpDrawer` (IVA general/reducido/exento, base imponible, IGTF 3%, tasa BCV, snapshot inmutable, Detal vs Mayor, Kardex, arqueo vs corte parcial, costo histórico, margen vs recargo, documento fiscal vs no fiscal). *(2026-12-25: 14 términos con búsqueda instantánea y ejemplos en USD/Bs)*
- [x] `HLP-07` Guardar estado de tours completados/omitidos por usuario en `localStorage` (sin bloquear nunca al cajero si cierra el recorrido). *(2026-12-25)*
- [ ] `HLP-08` Verificar accesibilidad, contraste WCAG AA, modo oscuro/claro, atajos (`F1`, `Esc` sin chocar con `F2/F4/F6/F8/F10`) y diseño en `390px`, `1024×768` y `1366×768`. *(Pendiente de prueba visual interactiva en navegador)*

---

## Fase 5 — Quick wins operativos para Venezuela (P1)

**Objetivo:** eliminar fraudes comunes en caja, acelerar el cobro/arqueo y cubrir procesos diarios reales del comercio venezolano.

### Tareas
- [x] `OPE-01` **Control real de Pago Móvil, Zelle y transferencias:** añadir columnas opcionales en `pagos` (`banco_codigo`, `dato_pagador`) y validación de referencia duplicada (por método + fecha + monto). Incluir catálogo de bancos venezolanos. *(2026-12-25: migración `20261225000002_fase5_pagos_y_cierre_ciego.php`, `banksVe.ts`, validación `409 DUPLICATE_PAYMENT_REFERENCE` en `SaleService` y campos opcionales en `PaymentModal`)*
- [x] `OPE-02` **Sugerencia de vuelto óptimo y redondeo práctico en efectivo Bs:** calculadora de combinación sugerida (`$X + Bs Y` según disponibilidad de caja) y regla opcional configurable de redondeo para efectivo Bs. *(2026-12-25: `changeSuggester.ts` exacto con BigInt, chips de 1 toque en `PaymentModal`, respetando USD disponible y `caja.redondeo_efectivo_ves` en `0/1/5/10` Bs)*
- [x] `OPE-03` **Cierre ciego de caja:** opción en `configuraciones` para ocultar los saldos esperados al cajero durante el cierre; las diferencias solo se revelan al supervisor/admin tras confirmar. *(2026-12-25: clave `caja.cierre_ciego`, `maskFlowForBlindClosing` en `CashRegisterService`, UI en `SettingsView`, `CashRegisterView` y modal `F6` de `PosView`)*
- [x] `OPE-04` **Devoluciones parciales y Notas de Crédito / Débito internas:** tablas dedicadas (`notas_credito`, `notas_debito`, sus detalles), reversión exacta por línea en Kardex y ajuste de pagos/vueltos. *(2026-12-26: migración `20261226000005_ope04_notas_credito_debito.php`, módulo REST `CreditNotes`, `devolucion_cliente` en Kardex, reembolso real en `pagos` y modal `NC / ND` en `CashRegisterView`)*
- [x] `OPE-05` **Presupuestos / cotizaciones en 1 clic:** guardar cotización en USD/Bs con vigencia, imprimir/compartir y convertir a venta actualizando la tasa BCV del momento. *(2026-12-26: migración `20261226000004_ope05_presupuestos.php`, módulo `Quotes`, `QuotesView`, botón Cotizar en `PosView`, recálculo BCV en vivo y conversión atómica en `SaleService`)*
- [x] `OPE-06` **Respaldo automático visible y alerta de tasa BCV vencida:** script/tarea de backup de MariaDB + `uploads/` con copia secundaria, indicador de *"último respaldo exitoso"* y alerta no bloqueante si la tasa BCV lleva más de X horas sin actualizarse. *(2026-12-25: `backend/bin/backup.php`, endpoints admin `respaldos/estado` y `respaldos/ejecutar`, tarjeta en pestaña Acerca de, umbral `tasas.alerta_horas_vencimiento=24` y alerta en `TelemetryTopBar` + `ExchangeRatesView`)*
- [x] `OPE-07` **Mejora reglamentaria de `Pos80cReceiptBuilder`:** desglose de base imponible por alícuota de IVA (Exento / 16% / 8%), base imponible e importe de IGTF, hora exacta y leyenda explícita *"DOCUMENTO NO FISCAL"* cuando corresponda. *(2026-12-25: incluye también banco/pagador en pagos digitales, probado con PHPUnit sin truncado en 42 cols)*

---

## Fase 6 — Personalización marca blanca y diferenciación (P2)

**Objetivo:** hacer que cada comercio pueda adaptar Mostra a su rubro e identidad sin tocar código.

### Tareas
- [x] `PER-01` **Perfiles / presets por rubro en onboarding:** plantillas (*Bodegón/Mini-market*, *Ferretería*, *Repuestos*, *Licorería*, *Distribuidora*) que configuran moneda protagonista, fraccionados, stock negativo, garantía/seriales y atajos sugeridos. *(2026-12-26: `BusinessProfiles`, endpoints `perfiles-rubro` y `aplicar-perfil`, UI en pestaña `Perfil e identidad`)*
- [x] `PER-02` **Identidad visual dinámica por comercio:** paleta configurable (`primary` / `accent`) almacenada en `configuraciones` con validación de contraste WCAG AA y soporte de logo térmico en mapa de bits ESC/POS. *(2026-12-26: `BrandThemeValidator` + `brandTheme.ts` + `escposBitmap.ts` + `Pos80cReceiptBuilder::buildEscPosRasterBitmap()` GS v 0)*
- [x] `PER-03` **Constructor visual de comprobantes y etiquetas de anaquel:** bloques activables/reordenables en tickets (logo, ahorro Mayor, vendedor, garantía por categoría, QR a WhatsApp/Instagram) e impresión de habladores con código de barras + precio USD/Bs actualizable con el BCV. *(2026-12-26: `ReceiptBlocks`, `ReceiptBuilderPanel`, `ShelfLabelsPanel`, `barcodeSvg.ts` Code 128B offline, `qrSvg.ts` offline y ESC/POS `GS ( k`)*
- [x] `PER-04` **Preferencias por terminal y usuario:** productos favoritos fijados por turno, vista con/sin foto, densidad táctil/compacta, orden de métodos de pago y moneda protagonista en pantalla. *(2026-12-26: migración `20261226000006`, tabla `preferencias_usuario_terminal`, endpoints `/api/preferencias`, modal y barra de favoritos en `PosView` y orden rápido en `PaymentModal`)*

---

## Fase 7 — Gestión comercial extendida (P2)

**Objetivo:** reemplazar libretas, Excel y procesos manuales fuera del POS.

### Tareas
- [x] `COM-01` **Cuentas por cobrar ("fiado" formalizado) indexadas a USD:** límite de crédito por cliente, vencimientos, abonos parciales en Bs o USD a tasa BCV del día del pago, recibo térmico y estado de cuenta. *(2026-12-26: migración `20261226000007`, `ReceivableCalculator`, módulo REST `Receivables`, `limite_credito_usd`/`dias_credito` en `CustomersView` y vista `ReceivablesView`)*
- [x] `COM-02` **Proveedores y compras:** registro de proveedores, carga de facturas de compra vinculadas a `entrada_compra` en Kardex, actualización de costo USD y recálculo opcional de precios Detal/Mayor en lote. *(2026-12-26: `PurchaseCalculator`, módulo REST `Purchases` con Kardex atómico y vista `PurchasesView`)*
- [x] `COM-03` **Retenciones IVA / ISLR recibidas:** registrar comprobantes de retención (75% / 100%) de contribuyentes especiales al liquidar facturas. *(2026-12-26: tabla `retenciones_recibidas`, endpoints `/api/retenciones` y pestaña en `ReceivablesView`)*
- [x] `COM-04` **Balanzas electrónicas y envío de comprobantes:** decodificador de códigos EAN-13 de peso/precio variable y compartición rápida de ticket (PDF/imagen) por WhatsApp. *(2026-12-26: `ean13Scale.ts` integrado en `PosView` y `ticketImage.ts` PNG + WhatsApp en `ReceiptPreviewModal`)*

---

## Fase 8 — Cumplimiento fiscal SENIAT (P1 / Legal · Meta: antes del 19/04/2027)

**Contexto normativo (actualizado a diciembre 2026):**
- La **Providencia SNAT/2024/000121** (homologación previa de software) fue **derogada** por la **Providencia SNAT/2026/00084** (G.O. N° 43.435, 12/08/2026). No existe certificado ni listado obligatorio de software homologado.
- La **Providencia SNAT/2026/00093** (G.O. N° 43.484, 21/10/2026) sustituye a la SNAT/2011/0071 y **entra en vigencia el 19/04/2027**: habilita libre elección entre **medios digitales / imprentas digitales** y **máquinas fiscales**, y restringe los talonarios físicos **exclusivamente a contingencia**.

> Validar siempre los formatos definitivos de documentos y libros con un contador público o la imprenta digital autorizada antes de habilitar emisión fiscal en clientes reales.

### Tareas
- [x] `FIS-01` **Correlativos fiscales independientes y sin saltos:** series por tipo de documento (`factura`, `nota_credito`, `nota_debito`, `guia_despacho`), campo `numero_control` y separación estricta respecto a `numero_venta`. *(2026-12-26: migración `20261226000008`, `series_fiscales` con bloqueo `FOR UPDATE` y `FiscalDocumentBuilder`)*
- [x] `FIS-02` **Adaptador de Imprenta Digital autorizada** (`SNAT/2024/000102` + `SNAT/2026/00093`): interfaz desacoplada para asignación de número de control, código de validación/QR, estado de transmisión, reintentos y conservación digital. *(2026-12-26: `DigitalPrinterAdapterInterface`, `SandboxDigitalPrinterAdapter`, `HttpDigitalPrinterAdapter`, `transmisiones_fiscales`, huella `SHA-256` y pestaña Imprenta Digital)*
- [x] `FIS-03` **Modo contingencia fiscal:** registro de documentos emitidos manualmente en talonarios físicos autorizados durante cortes eléctricos/de red y cola de transmisión posterior según plazo legal. *(2026-12-26: validación de rango de talonario, endpoints `/api/fiscal/contingencia` y `/api/fiscal/contingencia/transmitir-cola` y pestaña Contingencia)*
- [x] `FIS-04` **Libros Fiscales (Ventas y Compras) + retenciones:** reportes y exportaciones (CSV/XLSX/TXT) con bases por alícuota, anuladas, notas de crédito/débito y retenciones IVA/ISLR. *(2026-12-26: `FiscalLedgerBuilder` en Bs con snapshot histórico + ref. USD opcional, exportaciones CSV anti-fórmulas y TXT, endpoints `/api/fiscal/libros/*` y pestaña `Libros fiscales`)*
- [x] `FIS-05` **`FiscalSink` opcional en `print-agent` (`SNAT/2018/0141`):** implementación real para máquinas fiscales TFHKA / Bixolon (`COM` / SDK), Reporte X, Reporte Z y recuperación ante fallos de hardware. *(2026-12-26: `FiscalSink.cs`, `TfhkaProtocol`, endpoints `/api/fiscal/reporte-x|reporte-z|recuperar` y `FiscalSinkTests.cs`; `dotnet test` 33/33 OK)*
- [x] `FIS-06` **Notas de Crédito, Notas de Débito y Guías de Despacho fiscales:** vinculación obligatoria a factura y número de control de origen. *(2026-12-26: endpoints `/api/fiscal/notas-credito`, `/api/fiscal/notas-debito` y `/api/fiscal/guias-despacho` exigiendo `documento_origen_id` y `numero_control_origen`)*
- [x] `FIS-07` **Archivo histórico fiscal (10 años):** política de retención, exportación verificable y respaldos cifrados para inspección. *(2026-12-26: migración `20261226000009`, `FiscalArchiveCrypto` con `AES-256-GCM` + ZIP + manifiesto `SHA-256`, endpoints `/api/fiscal/archivos-historicos*` y pestaña `Archivo 10 años`)*

---

## Fase 9 — Migración desde uniCenta oPOS y *Shadow Run* (P2)

- [x] `MIG-01` Script idempotente de importación desde MariaDB/uniCenta oPOS (`legacy_id` para categorías, productos, clientes y stock; extracción de imágenes `mediumblob` a archivos WebP/directos en disco). *(2026-12-26: `UnicentaMapper`, `UnicentaImporter` en streaming con `ATTR_USE_BUFFERED_QUERY=false` y `backend/bin/import_unicenta.php`. **Probado en vivo** contra `unicentaopos`: 1 categoría, 293 productos, 254 imágenes extraídas a disco, 267 saldos de stock inicializados, 0 errores)*
- [x] `MIG-02` Pruebas en paralelo (*Shadow Run*) comparando cierres, Kardex y totales USD/VES contra el sistema previo. *(2026-12-26: `ShadowRunComparator` y `backend/bin/shadow_run_compare.php` en modo snapshot JSON o MariaDB en vivo con salida JSON/Markdown y códigos de salida `0`/`2`)*

---

## Fase 10 — Asistente / Chatbot guiado (P3)

**Objetivo:** permitir que el usuario pregunte en lenguaje natural (*"¿cómo cobro una parte en Zelle y otra en bolívares?"*, *"¿qué es el IGTF?"*) y reciba pasos claros o dispare el recorrido guiado correspondiente.

- [-] `BOT-01` Motor de búsqueda/intenciones **100% local (offline)** indexado sobre `frontend/src/shared/help/catalog.ts` (creado en Fase 4). *(Pospuesto para los próximos meses — 2026-12-27)*
- [-] `BOT-02` Interfaz flotante discreta de asistente dentro del `AppShell` con botones de acción directa (*"Abrir pantalla"*, *"Iniciar recorrido guiado"*). *(Pospuesto para los próximos meses — 2026-12-27)*
- [-] `BOT-03` *(Opcional, solo con Internet)* Conector híbrido a LLM con reglas estrictas (no inventar normativa fiscal ni ejecutar operaciones de caja/borrado sin confirmación explícita). *(Pospuesto para los próximos meses — 2026-12-27)*

---

## Fase 11 — Diagnóstico y observabilidad del desarrollador (P1 / DevOps)

**Objetivo:** ofrecer al dueño/desarrollador del software una consola dedicada de errores, estabilidad y mantenimiento **100% offline en LAN**, totalmente separada del rol `admin` del comercio (sin acceso a ventas, costos ni datos privados del negocio).

**Regla de seguridad aprobada:** el rol y usuario **`soporte`** vienen **desactivados por defecto** en producción y se crean/activan/desactivan **exclusivamente mediante un script CLI** (`backend/bin/support_user.php`).

### Tareas
- [x] `DIA-01` **Rol `soporte` aislado + CLI de activación segura:** migración con rol `soporte` y permiso exclusivo `sistema.diagnosticar` (sin permisos comerciales), y script CLI `backend/bin/support_user.php` (`crear`, `activar`, `desactivar`, `rotar-clave`) para habilitar la cuenta únicamente bajo demanda. *(2026-12-26: migración `20261226000010_fase11_diagnostico_soporte.php`, `SupportUserCliManager`, bloqueo `403 SUPPORT_CLI_ONLY` en API HTTP y aislamiento fail-closed en `AuthMiddleware`)*
- [x] `DIA-02` **Captura total en doble capa (archivo JSONL + MariaDB):** registrar excepciones PHP (`ExceptionHandler` + `register_shutdown_function` + `PDO`/`RepositoryException`) en `backend/storage/logs/errores-YYYY-MM-DD.jsonl` (funciona incluso si MariaDB está caída) y en tabla `registros_errores` agrupada por `huella_hash` (`ocurrencias`, `primera_vez`, `ultima_vez`, `estado`: `abierto`/`resuelto`/`ignorado`). Sanitización estricta obligatoria (`clave`, `pin`, `token`, `Authorization`, `API_KEY` → `[OCULTO]`). *(2026-12-26: `ErrorSanitizer`, `ErrorLogWriter` y `ExceptionHandler::handleShutdown()`)*
- [x] `DIA-03` **Captura automática de errores del frontend y periféricos:** `ErrorBoundary` global + `window.onerror` + `unhandledrejection` + errores HTTP (`4xx`/`5xx`) desde `client.ts`, enviados de forma silenciosa y con *rate limit* a `POST /api/sistema/errores-cliente`, más lectura segura del `error.log` de PHP/Apache (si existe), estado de `print-agent` (`/api/estado`), migraciones pendientes, respaldos y cola de errores fiscales (`transmisiones_fiscales`). *(2026-12-26: `errorReporter.ts`, `ErrorBoundary.tsx`, hook en `client.ts` y `printAdapter.ts`)*
- [x] `DIA-04` **Consola visual de Diagnóstico (`SystemDiagnosticsView`):** vista exclusiva del rol `soporte` con métricas de estabilidad (errores por hora/día, top 5 módulos/endpoints, tasa `5xx` vs `4xx`, latencia LAN, extensiones PHP y espacio en disco), filtros, detalle técnico, estado `abierto`/`resuelto`/`ignorado` y botón ***"Copiar reporte para IA / Antigravity"*** en Markdown sanitizado. *(2026-12-26: `frontend/src/modules/diagnostics/SystemDiagnosticsView.tsx`, 0 hexadecimales sueltos)*
- [x] `DIA-05` **Pruebas rápidas de salud (*self-test* seguro):** verificaciones de solo lectura desde la consola (conexión MariaDB, escritura en `uploads/` y `storage/`, extensiones `bcmath`/`openssl`/`zip`/`curl`, conectividad con `print-agent`), sin permitir ejecutar SQL arbitrario desde la UI. *(2026-12-26: `DiagnosticsService::runSelfTest()` con 8 verificaciones no destructivas)*

---

## Fase 12 — Mostra v2: Nuevo Frontend (`/caja` y `/gestion`) (P0 · Foco actual)

**Objetivo:** construir el **producto real v2** en una carpeta limpia **`frontend/`** (`frontend-viejo/` queda como pre-prototipo de solo lectura para reutilizar lógica/API), separando **`/caja`** (POS) de **`/gestion`** (Backoffice), **solo modo claro**, **lenguaje venezolano cotidiano** y las **15 pantallas aprobadas en Stitch** (`docs/disenos-v2/` + `docs/DESIGN_V2.md`).

> **Roles activos en UI v2:** `cajero` (solo `/caja`), `admin` (acceso total + selector de modo) y `soporte` (CLI diagnóstico). **Sin rol `supervisor`.**
> **Atajos definitivos de Caja:** `F2` Buscar/Escáner · `F4` Cliente · `F6` En espera · `F8` Cobrar · `F10` Detal/Mayor · `Esc` Cancelar/Cerrar modal.

### Subfase 12.1 — Base visual, rutas, pulso LAN y acceso
- [x] `V2-01` Endpoint ultraligero `GET /api/sistema/pulso` en `backend/src/Modules/System/` + tests unitarios. *(2026-12-28)*
- [x] `V2-02` Proyecto `frontend/` (React 19 + Vite + Tailwind CSS v4) + `design-system/tokens.css` (solo modo claro, regla 85/12/3) + componentes base (`Button`, `Field`, `StatusBadge`, `StoreMark`, `MetricCard`, `DataTable`, `DataCard`, `Modal`, `Toast`, `StateView`, `ProductThumb`). *(2026-12-28)*
- [x] `V2-03` Enrutador (`/configurar`, `/login`, `/elegir-modo`, `/caja`, `/gestion/*`), guards RBAC, `useLiveSync.ts`, `LoginPage` (`02-`), `ModeSelectorPage` (`03-`) y base de `SetupWizardPage` (`01-`). *(2026-12-28 — verificar pasos 2–5 del asistente al conectar backend)*

### Subfase 12.2 — Flujo completo de Ventas (`/caja`)
- [x] `V2-04` **POS Opción A (`04-pos-caja-principal.png`):** `1366×768` / `1024×768` sin scroll en totales ni CTA, grilla 3×3 con miniaturas `object-contain` sobre `#F1F5F9`, buscador/escáner `F2`, toggle `Detal / Mayor · F10`, pills de categoría, alertas no bloqueantes (`Por agotarse`, `Sin existencia`), ticket derecho fijo y atajos definitivos (`F2`/`F4`/`F6`/`F8`/`F10`/`Esc`). Reutilizar `posMath.ts` y `salesApi.ts` desde `frontend-viejo/`. *(2026-12-28)*
- [x] `V2-05` **Modal Foto de Producto (`05-pos-modal-foto-producto.png`):** apertura con clic derecho (`onContextMenu`) y *long-press* táctil (`450 ms`), foto ampliada, categoría, existencia, precios Detal/Mayor y botón `+ Agregar al ticket`. *(2026-12-28)*
- [x] `V2-06` **Modales auxiliares de Caja:** búsqueda/selección de cliente (`F4`) y tickets en espera (`F6`), reutilizando `customersApi.ts` y `salesApi.ts` desde `frontend-viejo/`. *(2026-12-28)*
- [x] `V2-07` **Modal de Cobro Mixto (`06-pos-modal-cobro-mixto.png`, `F8`):** 7 métodos VE (`Efectivo $`, `Efectivo Bs.`, `Pago Móvil`, `Punto de venta Débito/Crédito`, `Biopago`, `Zelle`), IGTF 3% dinámico solo sobre divisas, referencia bancaria antiduplicado, barra de cobertura 100% y sugerencia de vuelto mixto (reutilizar `changeSuggester.ts`). *(2026-12-28)*
- [x] `V2-08` **Venta Emitida — Pico-Final (`07-pos-venta-emitida.png`):** toast de confirmación, vuelto destacado en 2 monedas, vista previa de ticket térmico `POS-80C` (80 mm), envío a `print-agent` / PDF y `Nueva venta · F2`. *(2026-12-28)*

### Subfase 12.3 — Modo Gestión (`/gestion/*`) + Sincronización en vivo
- [x] `V2-09` **Resumen en vivo (`08-gestion-resumen-en-vivo.png`):** conectado a `useLiveSync`, 4 KPIs, desglose por método de pago, estado de cajas abiertas y tabla de últimas ventas en vivo. *(2026-12-28)*
- [x] `V2-10` **Productos e inventario (`09-gestion-productos.png`):** miniaturas `36×36`, `Costo USD` solo visible para `admin`, precios Detal USD/Bs. y Mayor USD, estados `Por agotarse`/`Sin existencia`, modal crear/editar producto con subida WebP (`imageWebp.ts`). *(2026-12-28)*
- [x] `V2-11` **Cuadre de caja — Corte X / Cierre Z (`10-gestion-cuadre-caja.png`):** conciliación estrictamente **separada** Gaveta `USD` vs Gaveta `VES` + referencias electrónicas aparte (`Zelle`, `Pago Móvil`, `Débito`, `Biopago`), observaciones y cierre atómico. *(2026-12-28)*
- [x] `V2-12` **Movimientos de inventario (`11-gestion-movimientos.png`):** historial sin usar la palabra *"Kardex"*, filtros por tipo/depósito y modal `+ Registrar movimiento` (ajustes/traspasos). *(2026-12-28)*
- [x] `V2-13` **Créditos y abonos (`12-gestion-creditos-abonos.png`):** KPIs, saldos pendientes USD/Bs., vencimientos y modal `Cobrar abono` (mixto a tasa BCV del día). *(2026-12-28)*
- [x] `V2-14` **Compras y proveedores (`13-gestion-compras-proveedores.png`):** facturas de proveedor que suman mercancía y actualizan costos, más gestión de proveedores y pagos. *(2026-12-28)*
- [x] `V2-15` **Tasa BCV e impuestos (`14-gestion-tasa-bcv-impuestos.png`):** consulta automática + respaldo manual offline, historial inmutable y switches IVA / IGTF (3% divisas). *(2026-12-28)*
- [x] `V2-16` **Vistas administrativas restantes:** Ventas/anulaciones, Clientes, Reportes/Libros fiscales SENIAT, Configuración (marca blanca, logo, usuarios, respaldos) y Diagnóstico (`soporte`). *(2026-12-28)*

### Subfase 12.4 — Completar Asistente de primera vez y Piloto real
- [x] `V2-17` Completar y conectar los pasos 2–5 de `SetupWizardPage` (*Tasa BCV e impuestos*, *Admin y caja*, *Impresora opcional*, *Productos CSV/uniCenta/vacío*) + bloqueo permanente al finalizar. *(2026-12-28)*
- [~] `V2-18` Verificación integral de `frontend/` (`npm run build`, pruebas manuales en `1366×768` y `1024×768`, responsive `< 1024px` / `DataCard < 640px`, 0 hexadecimales sueltos, lenguaje VE) y piloto real con escáner e impresora `POS-80C` (al cerrar, retirar o archivar `frontend-viejo/`). *(2026-12-28: `npm run build` OK con code-splitting `React.lazy` y chunk inicial `287 kB`, PHPUnit `168/168` OK, auditoría de tokens/solo claro/lenguaje VE limpia y verificación en navegador OK en `/configurar` `1366×768` / `1024×768` y `/login` `390×844`; pendiente revisión interactiva autenticada en `/caja` y `/gestion/*`, piloto físico con escáner e impresora `POS-80C` y archivo/retiro de `frontend-viejo/`).*

---

## Registro de avances

| Fecha | ID | Resumen | Estado |
| :--- | :--- | :--- | :---: |
| 2026-12-25 | — | Creación de `ROADMAP.md` y priorización de Fase 4 (Ayuda interactiva). | ✅ |
| 2026-12-25 | `HLP-01`–`HLP-07` | Sistema de ayuda en 3 capas (`HelpDrawer`, `HelpTip`, `useGuidedTour` con `driver.js`), glosario de 14 términos, botón `?`/`F1` y anclas `data-tour` en 9 pantallas. `npm run build` OK sin hexadecimales sueltos. | ✅ |
| 2026-12-25 | `OPE-01`, `OPE-03`, `OPE-07` | Migración `20261225000002` (`banco_codigo`, `dato_pagador`, `caja.cierre_ciego`), detección de referencias duplicadas, cierre ciego para rol `cajero` y ticket `POS-80C` con desglose de IVA por alícuota, base IGTF y aviso *DOCUMENTO NO FISCAL*. PHPUnit 97/97 OK. | ✅ |
| 2026-12-25 | `OPE-06`, `OPE-02` | Migración `20261225000003` (`tasas.alerta_horas_vencimiento=24`, `caja.redondeo_efectivo_ves=0`), script CLI `backup.php` + UI en Acerca de, alerta BCV >24h y chips de vuelto óptimo en `PaymentModal`. PHPUnit 100/100 OK. | ✅ |
| 2026-12-26 | `OPE-05` | Migración `20261226000004` (`presupuestos`, `detalle_presupuestos`), módulo REST `Quotes`, `QuotesView` imprimible, carga en caja 1 clic con tasa BCV actualizada y cierre automático en `SaleService`. PHPUnit 103/103 OK. | ✅ |
| 2026-12-26 | `OPE-04` | Migración `20261226000005` (`notas_credito`, `notas_debito`, `devolucion_cliente` en Kardex), módulo REST `CreditNotes`, reembolso real en caja y modal `SaleAdjustmentsModal` (`NC / ND`). **Fase 5 completada (7/7).** PHPUnit 107/107 OK. | ✅ |
| 2026-12-26 | `PER-01`–`PER-04` | Migración `20261226000006` (claves `perfil.*`, `marca.*`, `impresion.*` y tabla `preferencias_usuario_terminal`), `BusinessProfiles`, `BrandThemeValidator` WCAG AA, `ReceiptBlocks`, ESC/POS raster `GS v 0` y QR `GS ( k`, paneles `Perfil e identidad`, `Comprobantes` y `Habladores` offline (`Code 128B`/`QR`), y preferencias por usuario/terminal en `PosView`/`PaymentModal`. **Fase 6 completada (4/4).** PHPUnit `117/117` (`479` assertions) · `npm run build` OK. *(Nota: pendiente ejecutar `phinx migrate` con MariaDB activo en entorno local)* | ✅ |
| 2026-12-26 | `COM-01`–`COM-04` | Migración `20261226000007` (`cuentas_por_cobrar`, `abonos_cuentas_por_cobrar`, `proveedores`, `compras`, `detalle_compras`, `retenciones_recibidas`), módulos REST `Receivables` y `Purchases`, `ReceivablesView`, `PurchasesView`, decodificador EAN-13 de balanzas (`ean13Scale.ts`) y envío WhatsApp/PNG offline (`ticketImage.ts`). **Fase 7 completada (4/4).** PHPUnit `123/123` (`504` assertions) · `npm run build` OK. *(Pendiente `phinx migrate` con MariaDB activo)* | ✅ |
| 2026-12-26 | `FIS-01`, `FIS-02`, `FIS-03`, `FIS-06` | **Fase 8 Bloque A:** migración `20261226000008` (`series_fiscales`, `documentos_fiscales`, `transmisiones_fiscales`), módulo REST `Fiscal` con `DigitalPrinterAdapterInterface` (`SandboxDigitalPrinterAdapter` + `HttpDigitalPrinterAdapter`), contingencia + cola de transmisión, NC/ND/Guías con vínculo obligatorio a factura/control origen y vista `FiscalView`. PHPUnit `130/130` (`534` assertions) · `npm run build` OK. | ✅ |
| 2026-12-26 | `FIS-04`, `FIS-05`, `FIS-07` | **Fase 8 Bloque B:** migración `20261226000009` (`archivos_historicos_fiscales`, `fiscal.retencion_anos=10`), `FiscalLedgerBuilder` (Libros Ventas/Compras en Bs + CSV/TXT + retenciones), `FiscalArchiveCrypto` (`AES-256-GCM` + ZIP + manifiesto `SHA-256` verificable), pestañas `Libros fiscales` y `Archivo 10 años`, y `FiscalSink.cs` + `FiscalSinkTests.cs` en `print-agent`. **Fase 8 completada (7/7).** PHPUnit `133/133` (`552` assertions) · `print-agent` xUnit `33/33` · `npm run build` OK. *(Pendiente `phinx migrate` con MariaDB activo)* | ✅ |
| 2026-12-26 | `DIA-01`–`DIA-05` | Planificada **Fase 11 — Diagnóstico y observabilidad del desarrollador** (rol `soporte` desactivado por defecto, activable solo vía CLI `backend/bin/support_user.php`). Corregido además `downloadBookExport` en `fiscalApi.ts` para usar `API_BASE_URL` y `getAuthToken()` de `client.ts`. | ✅ |
| 2026-12-26 | `MIG-01`, `MIG-02` | **Fase 9 implementada (2/2):** `UnicentaMapper`, `UnicentaImporter` (fix de memoria OOM pasando a *streaming* `iterateLegacy()` con `ATTR_USE_BUFFERED_QUERY=false`), `ShadowRunComparator` y CLIs `import_unicenta.php` / `shadow_run_compare.php`. **Importación real verificada** contra `unicentaopos`: `1` categoría, `293` productos, `254` imágenes extraídas a disco, `267` saldos iniciales en Kardex, `0` colisiones. PHPUnit `143/143` (`615` assertions) OK. *(Pendiente salida de `shadow_run_compare.php` en vivo)* | ✅ |
| 2026-12-26 | `DIA-01`–`DIA-05` | **Fase 11 completada (5/5):** migración `20261226000010` (rol aislado `soporte`, permiso exclusivo `sistema.diagnosticar`, tabla `registros_errores`), CLI `backend/bin/support_user.php`, `ErrorSanitizer`, `ErrorLogWriter` (JSONL + MariaDB), `ExceptionHandler` con `register_shutdown_function`, aislamiento fail-closed en `AuthMiddleware` + bloqueo `403 SUPPORT_CLI_ONLY` en `AuthService`, módulo REST `Diagnostics` (`/api/sistema/*`), captura frontend (`ErrorBoundary`, `errorReporter.ts`, hooks en `client.ts` y `printAdapter.ts`) y `SystemDiagnosticsView`. PHPUnit `154/154` (`682` assertions). | ✅ |
| 2026-12-27 | `DIA-02`–`DIA-04`, `ExchangeRates` | **Pulido de diagnóstico y tasas:** filtrado de `401` esperados en login/sesión, padding/scroll del modal de detalle, visor JSONL legible/formateado, botón `Copiar reporte` enfocado solo al error seleccionado; integración **DolarApi Venezuela** (`USD`/`EUR` oficial) como fuente principal + respaldo `bcv.org.ve`, deduplicación (`sin_cambios`) y rate limit dedicado (`3`/ráfaga, recarga ~30s). **Fase 10 (Chatbot)** pospuesta (`[-]`) para próximos meses. PHPUnit `162/162` (`720` assertions) · `npm run build` OK. | ✅ |
| 2026-12-28 | `V2-01`–`V2-03` | **Subfase 12.1 completada:** endpoint `GET /api/sistema/pulso`, nuevo `frontend/` (React 19 + Vite + Tailwind v4 + fuentes offline), `tokens.css` solo claro, componentes base, `useLiveSync`, `LoginPage` (`02-`), `ModeSelectorPage` (`03-`) y Paso 1 de `SetupWizardPage` (`01-`). PHPUnit `168/168` (`751` assertions) · `npm run build` OK. | ✅ |
| 2026-12-28 | `V2-04`–`V2-08` | **Subfase 12.2 completada (`/caja` POS Opción A):** reutilización de `decimal.ts`, `posMath.ts`, `changeSuggester.ts`, `catalogApi.ts`, `customersApi.ts`, `salesApi.ts`, `cashApi.ts`, `useBarcodeScanner.ts`, `ean13Scale.ts` y `printAdapter.ts`; vistas `PosPage` (`04-`), `ProductPhotoModal` (`05-`), `CustomerModal` (`F4`), `HeldTicketsModal` (`F6`), `OpenCashSessionModal`, `PaymentModal` (`06-`) y `SaleSuccessModal` (`07-`). `npm run build` OK sin hexadecimales sueltos ni tecnicismos prohibidos. | ✅ |
| 2026-12-28 | `V2-09`–`V2-16` | **Subfase 12.3 completada (`/gestion/*` + `/diagnostico`):** formato numérico VE estricto (`punto miles, coma decimal`) corregido en `money.ts` y `localeVe.ts`; vistas `ResumenEnVivoPage` (`08-`), `ProductosPage` (`09-`), `CuadreCajaPage` (`10-`), `MovimientosPage` (`11-`), `CreditosAbonosPage` (`12-`), `ComprasProveedoresPage` (`13-`), `TasaBcvImpuestosPage` (`14-`), `VentasPage`, `ClientesPage`, `ReportesPage`, `ConfiguracionPage` y `DiagnosticoPage` (`soporte`). `npm run build` OK. *(Diagnóstico BD: los 293 productos migrados desde uniCenta quedaron multiplicados por `935.48` por haberse importado como USD estando en VES; pendiente confirmación para corregir en MariaDB).* | ✅ |
| 2026-12-28 | `V2-17`, `V2-18` | **Corrección de precios migrados + Subfase 12.4:** convertidos los `293` productos con `legacy_id IS NOT NULL` en MariaDB (`÷ 935.4800` vía `Decimal::toUsd` dentro de transacción PDO con respaldo JSON previo; promedio actual `$6,05`); completados pasos 2–5 de `SetupWizardPage` con bloqueo al finalizar (`SetupWizardSteps.tsx`), devoluciones parciales (`SaleReturnModal`) y code-splitting `React.lazy`. Ajustes responsivos verificados en navegador (`http://127.0.0.1:5173`): `/configurar` centrado en 2 columnas sin overflow (`1366×768` y `1024×768`) y `/login` compacto sobre el pliegue (`390×844`). PHPUnit `168/168` (`751` assertions) · `npm run build` OK (`1.88s`, chunk inicial `287 kB`). *(Pendiente revisión autenticada en `/caja` y `/gestion/*` y piloto físico con escáner e impresora `POS-80C`).* | ⏳ |
