# 📖 Context.md — Contexto y Arquitectura de Mostra

Documento vivo que define la naturaleza del producto, las reglas del dominio comercial venezolano y la arquitectura técnica de **Mostra**.

## 1. Naturaleza del Producto

**Mostra** es un sistema de Punto de Venta (POS) y gestión comercial **reutilizable (marca blanca)** diseñado para operar en red local (LAN) con resiliencia total sin conexión a Internet.

- **Configuración multi-comercio:** Datos de identidad y operación (nombre comercial, RIF, dirección fiscal, logotipo, teléfonos, parámetros de IVA/IGTF, encabezados/pies de ticket) se leen dinámicamente desde la tabla `configuraciones` (sin valores quemados en código).
- **Resiliencia LAN:** El backend y la base de datos corren en el servidor local del comercio. Si cae Internet, el POS sigue facturando al 100% permitiendo actualización manual de la tasa BCV.

## 2. Dominio de Negocio (Ecosistema Venezolano)

- **Operación bimonetaria nativa (USD / VES):**
  - **USD:** Moneda de referencia comercial para precios, costos y reposición.
  - **VES (Bolívares):** Moneda de curso legal y base de declaración fiscal según providencias del SENIAT, anclada a la tasa oficial del **BCV**.
- **Precios y stock:**
  - Soporte nativo para tarifas **Detal** y **Mayor** (por cantidad mínima o cambio manual).
  - Inventario basado en **Kardex inmutable** (`movimientos_inventario`, solo inserción) más balance materializado (`niveles_inventario`).
  - Se permite vender con stock `≤ 0` mostrando alerta visual no bloqueante y registrando bandera de auditoría (`vendido_con_inventario_negativo`).
- **Pagos, vueltos e impuestos:**
  - 7 métodos de pago: `efectivo_ves`, `efectivo_usd`, `debito`, `credito`, `pago_movil`, `biopago`, `zelle`.
  - Soporte para **pagos mixtos** y **vueltos mixtos en dos monedas**, registrando el flujo real por moneda para cuadrar arqueos exactos en `sesiones_caja`.
  - Estructura preparada para **IVA** (general, reducido, exento) e **IGTF (3%)** aplicado exclusivamente sobre la porción pagada en divisas cuando esté habilitado en `configuraciones`.
- **Impresión desacoplada (Adapter Pattern):**
  - El backend/frontend emite un contrato JSON estándar de documento.
  - **v1:** Impresoras térmicas no fiscales **POS-80C (80 mm, 42 columnas, ESC/POS)** + vista previa HTML/PDF, con tests que prohíben el truncado de montos largos.
  - **Agente local (`print-agent/`):** Agente en **C# / .NET 8 Minimal API** para impresoras térmicas `POS-80C`/58 mm (`RawSink`, `VirtualSink` `/monitor`, `/escaner`) e impresoras fiscales SENIAT (`FiscalSink` / TFHKA / Bixolon) con respaldo legacy PHP (`server.php`).

## 3. Arquitectura Técnica

Monolito Modular API REST + SPA en LAN:

```text
[Caja PC: React + Vite + Tailwind (Modo Kiosco/App)]
        │  HTTPS/HTTP JSON (LAN)
        ▼
[Servidor Local: Apache/Nginx + PHP 8.5 Puro (API REST)]
   ├── Controladores (funciones puras HTTP)
   ├── Middlewares (Auth, RBAC, Rate Limit Token Bucket, CORS)
   ├── Services (Reglas de negocio + Transacciones)
   ├── Repositories (PDO Prepared Statements)
   └── Core (Excepciones, Respuestas JSON, Money/bcmath, Validación)
        │
        ├──► [MariaDB: InnoDB, utf8mb4, DECIMAL, Kardex]
        └──► [Disco Local: Imágenes WebP (thumb/large) + Backups]
```

## 4. Módulos del Sistema

- `Settings`: Identidad del comercio, RIF, logo, impuestos, perfiles de rubro, respaldos y configuración general.
- `Auth`: Usuarios, sesiones/tokens (`HMAC-SHA256`), roles activos en v2 (`admin`, `cajero` y `soporte` aislado por CLI; `supervisor` se conserva solo por compatibilidad de BD y no se expone en UI v2) y auditoría.
- `System`: Endpoint ultraligero `GET /api/sistema/pulso` para sincronización en vivo sobre LAN (`useLiveSync`).
- `Catalog`: Productos, categorías, códigos de barra, precios Detal/Mayor, búsqueda normalizada (`texto_busqueda`) e imágenes WebP en disco.
- `Customers`: Clientes con `tipo_documento` (`V`/`E`/`J`/`G`/`P`) + `numero_documento`, búsqueda rápida y límites de crédito.
- `ExchangeRates`: Tasa BCV vigente, historial inmutable deduplicado, consulta automática (`DolarApi` + respaldo `bcv.org.ve`) y respaldo manual.
- `Sales`: Creación atómica de ventas, carrito, descuentos, tickets en espera y anulaciones.
- `Quotes`: Presupuestos/cotizaciones convertibles a venta en 1 clic con tasa BCV actualizada.
- `CreditNotes`: Devoluciones parciales y Notas de Crédito / Débito internas.
- `Payments`: Registro de pagos mixtos y vueltos separados por moneda (`VES` / `USD`), catálogo de bancos VE y detección antiduplicado de referencia.
- `CashRegister`: Apertura de caja, corte parcial, _Cuadre de caja_ en vivo, cierre ciego opcional y cierre atómico (`VES` y `USD` estrictamente separados).
- `Inventory`: Almacenes, entradas, salidas, traspasos, ajustes y movimientos de inventario (`movimientos_inventario` inmutable).
- `Receivables`: Créditos y abonos indexados a USD + retenciones IVA/ISLR recibidas.
- `Purchases`: Proveedores (`tipo_documento` + `numero_documento`) y compras vinculadas a entradas de inventario.
- `Fiscal`: Series sin saltos, Imprenta Digital, contingencia, libros fiscales, NC/ND/Guías y archivo histórico 10 años (`AES-256-GCM`).
- `Printing`: Contrato JSON de ticket, builders ESC/POS (42 cols) y adaptador hacia `print-agent` .NET 8.
- `Reports`: Flujo detallado (1 fila/factura, solo Admin), ganancias y exportación CSV/TXT.
- `Diagnostics`: Consola y captura de errores en doble capa (JSONL + MariaDB) exclusiva del rol `soporte`.

## 5. Compatibilidad de Migración Futura

La base de datos usa **MariaDB** para facilitar la importación futura de catálogos, stock y clientes provenientes de instalaciones existentes de **uniCenta oPOS** (incluyendo extracción de imágenes `mediumblob` hacia archivos WebP en disco).
