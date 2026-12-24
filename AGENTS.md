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
- **Contexto de Mostra:** `MODE: CLIENT` por ser un POS de marca blanca; plataformas `web-app` (gestión) y `pos-kiosk` (caja de 2 columnas fijas en `1024×768`/`1366×768`, con tabs móviles en `< 1024px`) sobre React 19 + Vite + Tailwind CSS v4; `THEME: light` por defecto con soporte dual `dark` opcional vía `[data-theme="dark"]`. Las fuentes `Plus Jakarta Sans` y `JetBrains Mono` están empaquetadas localmente (`@fontsource-variable/*`) para resiliencia LAN offline. No aplicar patrones exclusivos de Expo/React Native (`FloatingActionButton`, `ConfirmBottomSheet`) en escritorio/POS.
- **Marca configurable, no inventada:** La identidad del comercio solo se muestra desde la configuración existente. No asumir ni agregar colores de cliente que el modelo/configuración no provea. Mientras no haya una paleta configurable, usar los tokens de marca DMR como base; si se incorpora una paleta de comercio, sustituir únicamente los tokens de acción y acento indicados por la skill, validar contraste WCAG AA y conservar neutros, tipografía, geometría y estados. Usar `Desarrollado por DMR Stack` solo en superficies apropiadas como Login o Acerca de; tickets y vistas del comercio deben respetar su identidad configurada.
- **Tokens como única fuente visual:** Centralizar colores, tipografía, espaciados, radios y sombras en tokens semánticos CSS/Tailwind, actualmente en `frontend/src/index.css` salvo que el proyecto establezca otro archivo central. Las utilidades Tailwind de composición son válidas, pero sus valores visuales deben resolver a esos tokens; no usar colores predeterminados/arbitrarios ni valores ad-hoc en JSX o estilos inline. Mantener la regla 85/12/3, priorizar bordes sobre sombras y usar sombras teñidas de marca solo en elementos flotantes.
- **Componentes reutilizables y responsive:** Componer pantallas con bloques compartidos del proyecto —`AppShell`, `TelemetryTopBar`, `ScreenHeader` (`compact` / `hero`), `SearchFilterBar`, `MetricCard`, `DataCard` (3 zonas en `< 640px`), `FormModal`, `StateView`, `StatusBadge`, `Toast`— en vez de recrear controles por pantalla. En listados de gestión usar tabla en `>= 640px` y `DataCard` en `< 640px`. Ubicar nuevos componentes transversales en `frontend/src/shared/components/`.
- **Diseño web, caja y estados:** Para gestión, seguir el App Shell web responsive (sidebar fija en `>= 1024px`, drawer en `< 1024px`) con tablas legibles y formularios claros. Para caja (`pos-kiosk`), priorizar 2 columnas fijas en escritorio sin scroll en totales ni CTA, atajos de teclado (`F2`, `F4`, `F6`, `F8`, `F10`, `Esc`), acciones táctiles `>= 44px` y selector táctil `Catálogo`/`Ticket` en `< 1024px`. Las vistas de datos deben resolver `loading`, `empty` y `error`; incluir foco visible (`#26D3B4`) y áreas táctiles utilizables, sin depender de `hover`.
- **Contenido y datos:** Escribir microcopy en español, en tipo oración y con acciones concretas; mostrar errores y estados vacíos con una explicación y una salida útil. Aplicar `tabular-nums` a montos, tasas, fechas y cantidades. Formatear monedas únicamente mediante los helpers compartidos del frontend.
- **Proceso de diseño:** Antes de implementar una pantalla o módulo visual, dejar un plan breve que indique modo, plataforma, tema, arquetipo, jerarquía y acción principal. Antes de entregar, comprobar uso de tokens, contraste, estados completos, consistencia con el flujo de caja y ausencia de elementos decorativos o patrones móviles que no aporten a este producto.
