<p align="center">
  <img src="docs/assets/mostra-logo.png" alt="Logotipo de Mostra" width="210" />
</p>

<h1 align="center">Mostra</h1>

<p align="center">
  <strong>Sistema de Punto de Venta (POS) bimonetario y gestión comercial <em>LAN-First</em></strong><br />
  Diseñado para operar con resiliencia local total, precisión financiera exacta y hardware desacoplado.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/PHP-%3E%3D%208.5-0A1136?style=flat-square&logo=php&logoColor=26D3B4" alt="PHP >= 8.5" />
  <img src="https://img.shields.io/badge/React-19-0A1136?style=flat-square&logo=react&logoColor=26D3B4" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.7-0A1136?style=flat-square&logo=typescript&logoColor=26D3B4" alt="TypeScript 5.7" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-v4-0A1136?style=flat-square&logo=tailwindcss&logoColor=26D3B4" alt="Tailwind CSS v4" />
  <img src="https://img.shields.io/badge/MariaDB-InnoDB-0A1136?style=flat-square&logo=mariadb&logoColor=26D3B4" alt="MariaDB InnoDB" />
  <img src="https://img.shields.io/badge/.NET-8_Print_Agent-0A1136?style=flat-square&logo=dotnet&logoColor=26D3B4" alt=".NET 8 Print Agent" />
</p>

<p align="center">
  <a href="#características-principales">Características</a> ·
  <a href="#arquitectura">Arquitectura</a> ·
  <a href="#módulos-del-sistema">Módulos</a> ·
  <a href="#inicio-rápido">Inicio rápido</a> ·
  <a href="#pruebas-automatizadas">Pruebas</a> ·
  <a href="#roadmap">Roadmap</a> ·
  <a href="#documentación">Documentación</a>
</p>

---

## Acerca del proyecto

**Mostra** (nombre de carpeta `pos-core`) es un sistema de Punto de Venta (POS) y gestión comercial **marca blanca** orientado al ecosistema comercial venezolano. Corre íntegramente en la red local (**LAN**) del comercio, permitiendo facturar, cobrar, controlar caja e inventario sin depender de conexión a Internet.

Toda la identidad del negocio —nombre comercial, RIF, dirección fiscal, logotipo, parámetros de IVA/IGTF y encabezados/pies de comprobante— se gestiona de forma dinámica desde la base de datos (`configuraciones`), sin valores fijos en el código fuente.

---

## Características principales

### Operación bimonetaria y fiscal (USD / VES)
- **Precios en USD, cobros en USD y VES:** Conversión en tiempo real anclada a la tasa oficial del **BCV**, con sincronización automática y respaldo de actualización manual cuando no hay Internet.
- **Tarifas Detal y Mayor:** Cambio manual o automático por cantidad mínima desde la misma pantalla de caja.
- **Estructura tributaria preparada:** Soporte para alícuotas de **IVA** (general, reducido, exento) e **IGTF (3%)** configurable, aplicado exclusivamente sobre la porción pagada en divisas.

### Integridad financiera y contable
- **Cero punto flotante para dinero:** Cálculos monetarios con `bcmath` (`Core\Money\Decimal`) en PHP y columnas exactas `DECIMAL(14,2)` para montos, `DECIMAL(14,4)` para precios/costos/tasas y `DECIMAL(12,3)` para cantidades fraccionadas en MariaDB.
- **Separación estricta de monedas:** Los arqueos, cierres de caja y reportes jamás mezclan `VES` con `USD` sin conversión explícita respaldada por tasa registrada.
- **Snapshots inmutables:** Cada venta, línea de detalle, pago y cierre conserva la tasa BCV vigente y el costo unitario del momento (`costo_usd_historico`).
- **Atomicidad garantizada:** Ventas, anulaciones, vueltos, movimientos de Kardex, traspasos y cierres se ejecutan dentro de transacciones explícitas de PDO (`beginTransaction` / `commit` / `rollBack`).

### Caja, cobros mixtos e inventario
- **7 métodos de pago nativos:** `efectivo_ves`, `efectivo_usd`, `debito`, `credito`, `pago_movil`, `biopago` y `zelle`.
- **Pagos y vueltos mixtos en dos monedas:** Registro exacto del flujo real por moneda para cuadrar cada sesión de caja (`sesiones_caja`).
- **Tickets en espera:** Borradores persistidos en backend por terminal para retomar ventas sin bloquear la fila.
- **Kardex inmutable:** Trazabilidad *append-only* en `movimientos_inventario` con balance materializado en `niveles_inventario`, multi-almacén y traspasos atómicos. Permite facturar con stock `≤ 0` dejando alerta visual y bandera de auditoría (`vendido_con_inventario_negativo`).

### Experiencia de caja *Keyboard-First* y táctil
- **Interfaz reactiva de baja latencia:** Carrito gestionado en memoria en el cliente para respuesta instantánea al escaneo y recálculo.
- **Diseño adaptable:** 2 columnas fijas en escritorio (`>= 1024px`, optimizado para `1024×768` y `1366×768`) sin scroll en totales ni CTA de cobro; pestañas táctiles `Catálogo` / `Ticket` en pantallas menores y `DataCard` en listados móviles (`< 640px`).
- **Tema claro y oscuro offline:** Fuentes `Plus Jakarta Sans Variable` y `JetBrains Mono Variable` empaquetadas localmente (`@fontsource-variable/*`), con soporte `tabular-nums` en montos, tasas, fechas y cantidades.
- **Imágenes WebP optimizadas:** Redimensionamiento en cliente vía Canvas (`160px` miniatura y `600px` ficha) almacenadas en disco sin `BLOB` ni dependencia obligatoria de `ext-gd`.

### Seguridad y control de acceso (RBAC)
- **Autenticación LAN sin dependencias externas:** Tokens Bearer firmados con `HMAC-SHA256` (`Core\Security\TokenManager`), contraseñas con hash seguro y protección contra fuerza bruta / *Rate Limit* (Token Bucket por IP).
- **Roles y permisos verificados en backend:** `admin`, `supervisor` y `cajero`. Los datos sensibles (`costo_usd`, `costo_usd_historico`, márgenes y reportes administrativos) se omiten de las respuestas JSON para cualquier rol distinto de `admin`.

### Impresión desacoplada y simulador de hardware
- **Agente local multiplataforma (`print-agent`):** Minimal API en **C# / .NET 8** (Linux y Windows) con patrón `IPrinterSink` desacoplado.
- **Soporte térmico ESC/POS:** Perfiles **80 mm (42 cols)** y **58 mm (32 cols)** sin truncado de montos largos, codificación `cp858`/`latin1`, apertura de cajón RJ11 (`ESC p`) y salida por USB/Serial, Ethernet LAN (`tcp://ip:9100`) o Windows Spooler.
- **Herramientas integradas de desarrollo:** Monitor visual en tiempo real vía WebSocket (`/monitor`, con regla de columnas, volcado Hex y simulación de fallas) y escáner virtual de códigos de barras/QR (`/escaner`).
- **Preparado para impresoras fiscales SENIAT:** El contrato `IPrinterSink` permite incorporar un futuro `FiscalSink` (Bixolon / The Factory HKA) sin alterar el backend ni el frontend.

---

## Arquitectura

Mostra adopta un **monolito modular API REST + SPA** en PHP 8.5 puro (sin frameworks pesados), respetando una estricta separación en capas (**Controladores sin clases → Services → Repositories**):

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                    Caja / Terminal POS (LAN)                            │
│         React 19 + Vite 6 + Tailwind CSS v4 (SPA / Modo Kiosco)         │
└───────────────────┬─────────────────────────────────┬───────────────────┘
                    │ HTTP/JSON (Bearer HMAC)         │ HTTP / WebSocket
                    ▼                                 ▼
┌────────────────────────────────────────┐   ┌────────────────────────────┐
│    Servidor Local (PHP 8.5 Puro)       │   │   print-agent (.NET 8)     │
│  ├── Controladores (funciones HTTP)    │   │  ├── ThermalFormatter      │
│  ├── Middlewares (Auth, RBAC, CORS,    │   │  ├── EscPosBuilder/Decoder │
│  │                RateLimit)           │   │  ├── VirtualSink (/monitor)│
│  ├── Services (reglas + transacciones) │   │  ├── RawSink (USB/TCP/Win) │
│  ├── Repositories (PDO preparado)      │   │  └── IPrinterSink (Fiscal) │
│  └── Core (Money/bcmath, Security,     │   └────────────────────────────┘
│            Audit, Exceptions, Media)   │
└───────────┬──────────────────┬─────────┘
            │                  │
            ▼                  ▼
  ┌──────────────────┐  ┌──────────────────────────┐
  │     MariaDB      │  │       Disco Local        │
  │ InnoDB / DECIMAL │  │ Imágenes WebP (uploads/) │
  │ Kardex inmutable │  │  + respaldos locales     │
  └──────────────────┘  └──────────────────────────┘
```

### Convenciones clave del repositorio
- **Backend sin frameworks pesados:** PHP 8.5 puro con Composer, autoload PSR-4 (`PosCore\`), Phinx para migraciones/seeds y PHPUnit para testing unitario.
- **Esquema de BD 100% en español:** Tablas en plural, columnas, índices, llaves foráneas y valores `ENUM` en minúsculas y `snake_case`, sin tildes, diéresis ni `ñ` (conservando siglas estándar: `usd`, `ves`, `bcv`, `iva`, `igtf`, `rif`, `sku`, `legacy_id`).
- **Listo para migración desde uniCenta oPOS:** Las tablas maestras reservan `legacy_id` para importaciones idempotentes futuras.

---

## Módulos del sistema

| Módulo Backend | Módulo Frontend | Responsabilidad |
| :--- | :--- | :--- |
| `Auth` | `auth` | Login, sesión, usuarios, roles (`admin`, `supervisor`, `cajero`), permisos y auditoría |
| `Settings` | `settings` | Identidad comercial marca blanca, RIF, logotipo, alícuotas IVA e IGTF |
| `ExchangeRates` | `settings` | Tasa oficial BCV vigente, historial inmutable, sincronización automática y respaldo manual |
| `Catalog` | `catalog` | Categorías, productos, códigos de barra, precios Detal/Mayor, búsqueda normalizada e imágenes WebP |
| `Customers` | `pos` | Registro y búsqueda rápida de clientes por documento (`V`/`E`/`J`/`G`/`P`) |
| `Sales` | `pos` | Ventas atómicas, descuentos, pagos mixtos, vueltos en dos monedas, tickets en espera y anulaciones |
| `CashRegister` | `cash` | Apertura de caja, ingresos/egresos de efectivo, corte/flujo en vivo y cierre separado `VES`/`USD` |
| `Inventory` | `inventory` | Almacenes, existencias, entradas/salidas/ajustes, traspasos atómicos y Kardex inmutable |
| `Printing` | `pos` | Contrato JSON de comprobante, builder ESC/POS (42 cols) y comunicación con `print-agent` |
| `Reports` | `reports` | Flujo detallado (1 fila por factura), ganancias por producto y exportación CSV UTF-8 *(solo `admin`)* |

---

## Atajos de teclado (Modo Caja)

| Tecla | Acción |
| :---: | :--- |
| `F2` | Enfocar buscador / escáner de código de barras |
| `F4` | Alternar tarifa **Detal / Mayor** |
| `F6` | Abrir **Ver Flujo** de la sesión de caja activa |
| `F8` | Guardar o gestionar **Tickets en espera** |
| `F10` | Abrir pantalla de **Cobro** |
| `Esc` | Cancelar acción / cerrar modal activo |

---

## Stack tecnológico

| Capa | Tecnología |
| :--- | :--- |
| **Backend** | PHP `>= 8.5`, `ext-pdo`, `ext-bcmath`, Composer, Robmorgan Phinx `^0.16` |
| **Frontend** | React 19, TypeScript `~5.7`, Vite 6, Tailwind CSS v4, `@fontsource-variable/*` |
| **Base de datos** | MariaDB (`InnoDB`, `utf8mb4_unicode_ci`) |
| **Agente de impresión** | C# / .NET 8 Minimal API + WebSockets *(+ `server.php` legacy v1)* |
| **Pruebas** | PHPUnit `^11.5 / ^12.0` (backend) · xUnit (print-agent) · `tsc -b && vite build` (frontend) |

---

## Estructura del monorepo

```text
pos-core/
├── docs/
│   ├── assets/
│   │   └── mostra-logo.png          # Logotipo oficial de Mostra
│   ├── api_contract.md              # Contrato de endpoints REST y reglas RBAC
│   └── db_schema.md                 # Esquema relacional MariaDB (ERD y diccionario)
├── backend/
│   ├── database/
│   │   ├── migrations/              # Migraciones versionadas (Phinx)
│   │   └── seeds/                   # Seeder base idempotente (roles, permisos, admin, IVA)
│   ├── public/
│   │   ├── index.php                # Front controller API REST y archivos /uploads/
│   │   └── uploads/                 # Imágenes WebP de productos y logotipo del comercio
│   ├── src/
│   │   ├── Core/                    # Audit, Config, Database, Exceptions, Http, Media, Money, Security, Text
│   │   └── Modules/                 # 10 módulos de dominio (Controladores, Services, Repositories)
│   ├── tests/Unit/                  # Pruebas unitarias PHPUnit (Core y Modules)
│   ├── composer.json
│   ├── phinx.php
│   └── phpunit.xml
├── frontend/
│   ├── src/
│   │   ├── modules/                 # auth, cash, catalog, inventory, pos, reports, settings
│   │   └── shared/                  # Componentes base DMR Stack, utilidades WebP y adaptador de impresión
│   ├── index.html
│   ├── package.json
│   └── vite.config.ts
├── print-agent/
│   ├── PosCore.PrintAgent.sln
│   ├── src/PosCore.PrintAgent/      # Minimal API .NET 8, ESC/POS, Sinks y UI /monitor
│   ├── tests/PosCore.PrintAgent.Tests/
│   ├── server.php                   # Respaldo legacy v1 en PHP
│   └── README.md
├── AGENTS.md                        # Reglas financieras, arquitectónicas y UI/UX
├── Context.md                       # Contexto de negocio y arquitectura técnica
├── Memory.md                        # Decisiones cerradas y estado del roadmap
└── Skills.md                        # Convenciones y guías de implementación
```

---

## Inicio rápido

### Requisitos previos
- **PHP >= 8.5** con extensiones `ext-pdo`, `pdo_mysql` y `ext-bcmath`
- **Composer**
- **MariaDB** (local o accesible por red LAN)
- **Node.js** y **npm**
- **.NET 8 SDK** *(opcional, para ejecutar el agente de impresión y escáner virtual)*

### 1. Backend (API REST)

```bash
cd backend
cp .env.example .env
# Edita .env con tus credenciales de MariaDB y una clave aleatoria en APP_SECRET

composer install
composer migrate
composer seed
```

> El seeder inicial (`BaseInicialSeeder`) es idempotente y crea la configuración base marca blanca, los 3 roles (`admin`, `supervisor`, `cajero`), permisos, alícuotas de IVA, el almacén `PRINCIPAL`, la terminal `CAJA-01` y el usuario administrador definido en `SEED_ADMIN_USER` / `SEED_ADMIN_PASSWORD` dentro de `.env`. **Cambia estas credenciales antes de pasar a producción.**

Levantar el servidor de desarrollo:

```bash
php -S 127.0.0.1:8000 -t public public/index.php
```

Verifica el estado en `GET http://127.0.0.1:8000/api/health`.

### 2. Frontend (SPA / Modo Kiosco)

En una segunda terminal:

```bash
cd frontend
cp .env.example .env
# Ajusta VITE_API_URL y VITE_PRINT_AGENT_URL si ejecutas en otra IP de la LAN

npm install
npm run dev
```

La aplicación quedará disponible en `http://localhost:5173`.

### 3. Agente de impresión y escáner virtual *(opcional)*

En una tercera terminal:

```bash
cd print-agent
PRINTER_MODE=virtual dotnet run --project src/PosCore.PrintAgent
```

- **Monitor virtual de tickets:** `http://127.0.0.1:9100/monitor`
- **Escáner virtual (códigos de barra / QR):** `http://127.0.0.1:9100/escaner`
- Para impresión física (`POS-58` / `POS-80C` por USB, Serial, TCP o Windows Spooler), consulta [`print-agent/README.md`](print-agent/README.md).

---

## Pruebas automatizadas

```bash
# Backend (PHPUnit: Money/Decimal, TokenManager, Sales, CashRegister, Catalog, Kardex, Reports, POS-80C...)
cd backend && composer test

# Agente de impresión (xUnit: formateo térmico 42/32 cols, codificación ESC/POS, decoder, sinks y escáner)
cd print-agent && dotnet test

# Verificación de tipos y compilación del frontend
cd frontend && npm run build
```

---

## Roadmap

- [x] **Fase 0:** Diseño de esquema MariaDB (`docs/db_schema.md`), arquitectura `Core` en PHP 8.5, Phinx, PHPUnit y base del frontend con React 19 + Vite + Tailwind v4.
- [x] **Fase 1:** Módulos base (`Settings`, `Auth`, `ExchangeRates`, `Catalog` con imágenes WebP y búsqueda rápida).
- [x] **Fase 2:** Núcleo de ventas y caja (`Customers`, `Sales`, pagos y vueltos mixtos, `CashRegister`, tickets en espera y pantalla POS conectada a la API).
- [x] **Fase 3:** Inventario (`Kardex` multi-almacén y traspasos), reportes exclusivos `admin` (`Flujo Detallado` y ganancias con exportación CSV) y adaptador de impresión térmica `POS-80C` / `print-agent` .NET 8.
- [ ] **Fase 4:** Script idempotente de migración desde **uniCenta oPOS** (usando `legacy_id` y conversión de imágenes `mediumblob` a WebP) y pruebas en paralelo (*Shadow Run*).

---

## Documentación

- [Contrato de API REST](docs/api_contract.md) — Referencia de rutas, payloads, códigos de error y reglas RBAC.
- [Esquema de Base de Datos](docs/db_schema.md) — Diagrama entidad-relación y diccionario completo en MariaDB.
- [Agente de Impresión (.NET 8)](print-agent/README.md) — Configuración física/virtual, variables de entorno, endpoints y WebSockets.
- [Contexto y Arquitectura](Context.md) — Reglas del dominio comercial venezolano y arquitectura técnica.
- [Decisiones Cerradas](Memory.md) — Registro de acuerdos técnicos y de diseño UI/UX.
- [Directrices del Repositorio](AGENTS.md) — Reglas financieras, arquitectónicas y estándares de interfaz.

---

<p align="center">
  Desarrollado por <strong>DMR Stack</strong> · Software propietario
</p>
