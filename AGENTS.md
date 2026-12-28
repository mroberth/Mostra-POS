# 🤖 AGENTS.md — Reglas de Comportamiento y Autonomía para Mostra

Este documento define los límites operativos, permisos y directrices estrictas que el agente de IA (**Antigravity**) debe acatar en el repositorio de **Mostra**.

## 1. Reglas Financieras y Contables (Innegociables)

- **Cero punto flotante para dinero:** Queda estrictamente prohibido usar `FLOAT` o `DOUBLE` en MariaDB, así como aritmética nativa imprecisa (`+`, `-`, `*`, `/`) en PHP para totales, impuestos, tasas o costos. Usar siempre `DECIMAL(14,2)` para montos, `DECIMAL(14,4)` para tasas/costos unitarios y **`bcmath`** (o el Value Object `Money`) en PHP.
- **Separación estricta de monedas:** Nunca sumar montos en `VES` con montos en `USD` sin conversión explícita respaldada por una tasa de cambio registrada.
- **Snapshots inmutables:** Toda venta, línea de venta, pago y cierre debe guardar la tasa BCV vigente y el costo unitario del momento (`snapshot`). Cambiar la tasa o el precio de un producto jamás debe alterar registros históricos.
- **Atomicidad obligatoria:** Toda operación que involucre ventas, anulaciones, vueltos, movimientos de inventario o cierres de caja debe ejecutarse dentro de una transacción explícita de PDO (`beginTransaction` / `commit` / `rollBack`).

## 2. Reglas de Arquitectura y Código

- **PHP 8.5 puro sin frameworks pesados:** No instalar Laravel, Symfony, Doctrine ni ORMs pesados. Respetar el patrón **Service-Repository** con **controladores sin clases** (funciones independientes).
- **Separación de responsabilidades estricta:**
  - **Controladores:** Única capa que toca HTTP (leer request, validar formato básico, instanciar Services, devolver JSON estandarizado). Prohibido escribir SQL o reglas de negocio aquí.
  - **Services:** Contienen toda la lógica de negocio, validaciones de dominio, transacciones y coordinación entre repositorios.
  - **Repositories:** Única capa que ejecuta consultas SQL vía `PDO` preparado y mapea errores de BD a excepciones estandarizadas.
- **Seguridad y RBAC en Backend:** Nunca depender solo de ocultar elementos en el frontend. Campos sensibles (`costo_usd`, márgenes, reportes administrativos) no deben incluirse en las respuestas JSON si el rol autenticado no es `admin`.
- **Esquema de BD 100% en español:** Prohibido modificar tablas manualmente sin dejar rastro. Todo cambio de esquema requiere una migración versionada. Toda la capa de base de datos (tablas en plural, columnas, índices, llaves foráneas, constraints y valores `ENUM`) debe estar estrictamente en **español, minúsculas y `snake_case`**, **sin tildes, diéresis ni la letra `ñ`** (conservando siglas estándar como `usd`, `ves`, `bcv`, `iva`, `igtf`, `rif`, `sku`, `legacy_id`), garantizando compatibilidad total entre Linux y Windows.

## 3. Reglas de Verificación y Autonomía

- **Testing obligatorio en núcleo financiero:** Ninguna implementación o cambio en precios, Detal/Mayor, descuentos, IVA, IGTF, vueltos mixtos, kardex o cierres se considera terminado hasta que sus tests automatizados en PHPUnit pasen al 100%.
- **No reabrir decisiones cerradas:** Antes de proponer librerías, cambios de motor de BD o arquitectura, consultar `Memory.md`.
- **Preguntar antes de asumir:** Si una regla fiscal (SENIAT), cálculo de redondeo o contrato de API tiene ambigüedad, detenerse y consultar al desarrollador antes de escribir código.
- **No tocar código fuera de alcance:** Al trabajar en un módulo, no refactorizar archivos de otros módulos sin autorización explícita.

## 4. Reglas UI/UX — DMR Stack

- **Fuente visual obligatoria:** Consultar la skill global `dmr-stack-design` y sus referencias `brand-tokens.md` y `platform-patterns.md` antes de diseñar, implementar o revisar pantallas. Esta sección adapta sus reglas al producto; no las sustituye.
- **Contexto de Mostra v2:** `MODE: CLIENT` por ser un POS de marca blanca; plataformas `web-app` (`/gestion`) y `pos-kiosk` (`/caja` fija en `1366×768`/`1024×768` sin scroll en totales ni CTA, con tabs móviles en `< 1024px`) sobre React 19 + Vite + Tailwind CSS v4; **SOLO `THEME: light`** (decisión cerrada: no implementar modo oscuro). Las fuentes `Plus Jakarta Sans` y `JetBrains Mono` deben empaquetarse localmente (`@fontsource-variable/*`) para resiliencia LAN offline. No aplicar patrones exclusivos de Expo/React Native (`FloatingActionButton`, `ConfirmBottomSheet`) en escritorio/POS.
- **Identidad del comercio + Mostra + DMR Stack:** Cada tienda configurada muestra su propio **logo** (desde `configuraciones` / disco local; si no existe, monograma automático con sus iniciales) y **nombre comercial** en Login, Selector de modo, Caja, Gestión y tickets. **`Mostra`** aparece como badge discreto del software (`Mostra · Punto de venta`). `Desarrollado por DMR Stack` solo va en Login, Asistente de primera vez y Acerca de / Diagnóstico.
- **Roles activos en UI v2:** `cajero` (acceso exclusivo a `/caja`, sin ver `costo_usd` ni márgenes), `admin` (acceso total a `/caja` y `/gestion` + selector de modo) y `soporte` (usuario aislado desactivado por defecto, activado por CLI para diagnóstico). **No exponer el rol `supervisor` en el frontend v2.**
- **Referencia visual y prototipo:** Las 15 pantallas aprobadas en Stitch viven en `docs/disenos-v2/` (`00-` a `14-`) junto con los tokens y reglas en `docs/DESIGN_V2.md`. La carpeta `frontend-viejo/` conserva el pre-prototipo únicamente como referencia para reutilizar clientes API, `posMath.ts`, `changeSuggester.ts`, `imageWebp.ts` y formateadores; **todo el desarrollo nuevo va en `frontend/`**.
- **Tokens como única fuente visual:** Centralizar colores, tipografía, espaciados, radios y sombras en tokens semánticos CSS/Tailwind en `frontend/src/design-system/tokens.css` (o `frontend/src/index.css`). Mantener la regla 85/12/3 (`--bg-canvas: #F8F9FA`, `--bg-chrome: #EAEEF4`, `--bg-surface: #FFFFFF`, `#0A1136`, `#008BA5`, `#26D3B4` con tinta `#0A1136`), priorizar bordes `1px` sobre sombras y usar sombras teñidas `#0A1136` solo en flotantes.
- **Componentes reutilizables y responsive:** Componer pantallas con bloques compartidos (`Button` SM `32px` / MD `40px` / POS `48px`, `Field`, `StatusBadge`, `MetricCard`, `DataTable`, `DataCard` en `< 640px`, `Modal`, `Toast`, `StateView`, `ProductThumb` con `object-contain`).
- **Diseño web, caja y atajos definitivos:** Para `/gestion`, sidebar fija `#EAEEF4` en `>= 1024px` (drawer en `< 1024px`) con indicador `En vivo` + tasa `BCV`. Para `/caja`, **Opción A** (grilla 3×3 con miniaturas `object-contain` + clic derecho / *long-press* táctil para modal de foto ampliada) y ticket derecho con totales fijos sin scroll. **Atajos definitivos de Caja:** `F2` Buscar/Escáner, `F4` Cliente, `F6` En espera, `F8` Cobrar, `F10` Detal/Mayor, `Esc` Cancelar/Cerrar modal (`F1` opcional si se incluye ayuda contextual). Las vistas de datos resuelven `loading`, `empty` y `error`; foco visible (`#008BA5` / `#26D3B4`) y áreas táctiles `>= 44px` (`48px` en controles clave de caja).
- **Lenguaje venezolano cotidiano:** Microcopy en español, tipo oración y con verbos concretos. **Evitar tecnicismos contables intimidantes en la UI** (la BD conserva sus nombres técnicos): usar **Movimientos de inventario** (no *"Kardex"*), **Créditos y abonos** (no *"Cuentas por cobrar"*), **Por agotarse** / **Sin existencia** (no *"Stock bajo/negativo"*), **Cuadre de caja (Corte X / Cierre Z)** (no *"Arqueo"*), **Código** (no *"SKU"* solo), **Detal / Mayor**, **Punto de venta (Débito/Crédito)**, **Pago Móvil**, **Biopago**, **Zelle**, **Tasa BCV** e **IGTF (3% divisas)**. Aplicar `tabular-nums` a montos, tasas, fechas y cantidades.
- **Proceso de diseño:** Antes de implementar un módulo nuevo, validar contra `docs/DESIGN_V2.md` y su PNG en `docs/disenos-v2/`. Antes de entregar, comprobar solo modo claro, tokens, contraste WCAG AA, estados completos y lenguaje VE.
