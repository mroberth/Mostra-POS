# DMR Stack — Design System v2 (Mostra)

Especificación visual y de UX oficial para **Mostra v2** (solo **modo claro**), combinando el ADN de **DMR Stack**, el enfoque **Impeccable (Operate Mode)**, las **10 Leyes de UX** y el **lenguaje cotidiano del comercio venezolano**.

* **Proyecto editable en Stitch:** `https://stitch.google.com/projects/2981605341500001345`
* **Pantallas exportadas (PNG `1366×768`):** `docs/disenos-v2/00-kit-core-dmr-v2.png` … `14-gestion-tasa-bcv-impuestos.png`

---

## 1. Decisiones cerradas

* **Solo modo claro (`THEME: light`):** No existe modo oscuro. Máxima legibilidad bajo iluminación fuerte de tiendas y menor complejidad de mantenimiento.
* **Marca blanca real:** Cada tienda configurada muestra su propio **logo** (desde `configuraciones` / disco local; monograma automático de iniciales si aún no se ha cargado) + **nombre comercial** en Login, Selector de modo, Caja, Gestión y tickets. **`Mostra`** aparece como badge discreto (`Mostra · Punto de venta`) y `Desarrollado por DMR Stack` solo en Login, Asistente de primera vez y Acerca de / Diagnóstico.
* **1 Backend, 2 Experiencias:** `/caja` (POS táctil/teclado sin menús administrativos) y `/gestion` (Backoffice ERP). Pueden abrirse simultáneamente en pestañas o equipos distintos sobre la red LAN.
* **Roles activos en UI v2:** `cajero` (solo `/caja`), `admin` (acceso total + selector de modo) y `soporte` (diagnóstico aislado por CLI). Sin rol `supervisor` en el frontend v2.
* **Atajos definitivos de Caja:** `F2` Buscar/Escáner · `F4` Cliente · `F6` En espera · `F8` Cobrar · `F10` Detal/Mayor · `Esc` Cancelar/Cerrar modal (`F1` opcional si se habilita ayuda).
* **Prototipo vs. Producto real:** `frontend-viejo/` se conserva solo como referencia para reutilizar clientes API, `posMath.ts`, `changeSuggester.ts`, `imageWebp.ts` y formateadores. El desarrollo nuevo va en **`frontend/`**.

---

## 2. Tokens visuales (Modo Claro único — Regla 85/12/3)

```css
:root {
  /* Superficies neutras estratificadas (85%) */
  --bg-canvas: #F8F9FA;
  --bg-chrome: #EAEEF4;       /* Sidebar / barras secundarias */
  --bg-surface: #FFFFFF;      /* Tarjetas, tablas, paneles */
  --bg-elevated: #FFFFFF;     /* Modales y toasts */
  --bg-subtle: #F1F5F9;       /* Inputs en reposo, cabeceras de tabla */
  --bg-selected: #E6F7F5;     /* Fila/ítem seleccionado */
  --border-subtle: #E2E8F0;   /* Borde 1px estándar */
  --border-strong: #CBD5E1;   /* Inputs, outline buttons */
  --border-focus: #008BA5;    /* Foco con anillo rgba(0,139,165,0.28) */
  --border-error: #DC2626;

  /* Tinta */
  --text-primary: #0A1136;    /* Prohibido #000000 */
  --text-secondary: #475569;
  --text-muted: #64748B;
  --text-disabled: #94A3B8;

  /* Marca DMR Stack (12% estructura / 3% chispa) */
  --brand-primary: #0A1136;
  --brand-primary-hover: #162052;
  --brand-primary-fg: #FFFFFF;
  --brand-interactive: #008BA5;
  --brand-interactive-hover: #006D82;
  --brand-accent: #26D3B4;
  --brand-accent-fg: #0A1136; /* OBLIGATORIO: nunca texto blanco sobre #26D3B4 */
  --brand-accent-soft: #E6FAF6;

  /* Estados del sistema (invariables) */
  --status-success: #15803D;  --status-success-bg: #DCFCE7;  --status-success-border: #86EFAC;
  --status-warning: #92400E;  --status-warning-bg: #FEF3C7;  --status-warning-border: #FDE68A;
  --status-danger: #B91C1C;   --status-danger-bg: #FEE2E2;   --status-danger-border: #FCA5A5;
  --status-info: #0369A1;     --status-info-bg: #E0F2FE;     --status-info-border: #7DD3FC;

  /* Métricas, radios y elevación (sombra teñida Navy) */
  --control-sm: 32px;
  --control-md: 40px;
  --control-pos: 48px;        /* Ley de Fitts: táctil en Caja */
  --radius-xs: 4px; --radius-sm: 6px; --radius-md: 8px; --radius-lg: 12px; --radius-xl: 16px;
  --shadow-floating: 0 10px 28px -10px rgba(10, 17, 54, 0.16);
  --shadow-modal: 0 20px 40px -12px rgba(10, 17, 54, 0.24);
  --overlay: rgba(10, 17, 54, 0.56);

  /* Tipografía offline empaquetada (@fontsource-variable) */
  --font-sans: "Plus Jakarta Sans", system-ui, -apple-system, sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, monospace;
}
```

**Reglas tipográficas obligatorias:**
* `font-variant-numeric: tabular-nums` en montos USD/Bs., tasas BCV, cantidades, códigos y fechas.
* Miniaturas de producto en Caja POS siempre con **`object-contain`** sobre `#F1F5F9` para no recortar empaques altos.

---

## 3. Las 10 Leyes de UX aplicadas

1. **Jakob:** Sidebar fija izquierda en Gestión, búsqueda superior, tablas con acciones a la derecha y atajos estándar.
2. **Hick:** Separar `/caja` (solo venta/cobro) de `/gestion` (administración agrupada en 4 categorías).
3. **Fitts:** Botones táctiles `48px` (`--control-pos`) en Caja y CTA `Cobrar · F8` fijo sin scroll.
4. **Miller:** Máximo 4 KPIs por fila, tablas de 5–7 columnas clave y formularios divididos en bloques cortos.
5. **Proximidad y región común:** Capas `--bg-canvas` / `--bg-chrome` / `--bg-surface` y bloque único para `Total a pagar` (`USD` + `Bs.`).
6. **Von Restorff:** Un único botón primario dominante (`#0A1136`) por pantalla.
7. **Doherty (< 400 ms):** Respuesta inmediata en hover/focus/active, skeletons de carga y validación en tiempo real.
8. **Tesler:** Cálculo automático de BCV, IVA, IGTF 3% solo en divisas y sugerencia de vuelto mixto.
9. **Estético-usabilidad:** Alineación estricta en `4px`, bordes `1px`, sombras Navy y cero decoración gratuita.
10. **Pico-final:** Cierre de venta memorable (toast + vuelto destacado + vista previa `POS-80C` + `Nueva venta · F2`) y cierre exitoso del asistente de primera vez.

---

## 4. Glosario oficial venezolano (UI)

| BD / Técnico (sin cambiar) | Texto visible al usuario |
| :--- | :--- |
| `movimientos_inventario` / Kardex | **Movimientos de inventario** (`Movimientos`) |
| `cuentas_por_cobrar` | **Créditos y abonos** |
| `stock_bajo` / `stock <= 0` | **Por agotarse** / **Sin existencia** |
| `arqueo` / `sesiones_caja` | **Cuadre de caja (Corte X / Cierre Z)** |
| `sku` | **Código** |
| `debito` / `credito` | **Punto de venta (Débito / Crédito)** |
| `igtf` | **IGTF (3% divisas)** |
| `almacen` | **Depósito / Tienda** |
| `detal` / `mayor` | **Detal** / **Mayor** |

---

## 5. Mapa de pantallas aprobadas (`docs/disenos-v2/`)

* `00-kit-core-dmr-v2.png` — Botones, inputs, badges, KPIs, tabla bimoneda, modal y toast
* `01-asistente-primera-vez.png` — Wizard inicial de 5 pasos + carga de logo + preview en vivo
* `02-login.png` — Split screen tienda + badge discreto `Mostra · Punto de venta` + PIN + `Desarrollado por DMR Stack`
* `03-selector-modo.png` — Solo `admin`: `Abrir Caja (POS)` (o en otra pestaña) vs `Ir a Gestión`
* `04-pos-caja-principal.png` — Opción A: grilla 3×3 con miniaturas, pista `Clic derecho o mantener: ver foto`, ticket fijo `1366×768`
* `05-pos-modal-foto-producto.png` — Foto ampliada, categoría, existencia, precios Detal/Mayor
* `06-pos-modal-cobro-mixto.png` — 7 métodos VE, IGTF 3% dinámico, cobertura 100%, sugerencia de vuelto mixto
* `07-pos-venta-emitida.png` — Confirmación + vuelto + preview `POS-80C` (80 mm)
* `08-gestion-resumen-en-vivo.png` — 4 KPIs, desglose métodos de pago, cajas abiertas y últimas ventas en vivo
* `09-gestion-productos.png` — Miniaturas `36×36`, `Costo USD (Admin)`, Detal/Mayor, alertas
* `10-gestion-cuadre-caja.png` — Gaveta `USD` y Gaveta `VES` estrictamente separadas + referencias electrónicas
* `11-gestion-movimientos.png` — Historial sin la palabra "Kardex"
* `12-gestion-creditos-abonos.png` — Deudas, vencimientos y `Cobrar abono`
* `13-gestion-compras-proveedores.png` — Facturas de proveedor que suman mercancía y actualizan costos
* `14-gestion-tasa-bcv-impuestos.png` — Respaldo manual offline, historial y switches IVA / IGTF
