# 📡 docs/api_contract.md — Contrato de API REST (Mostra)

Referencia viva de los endpoints implementados en `backend/public/index.php`.

## 1. Convenciones Generales

- **Base URL local (desarrollo):** `http://127.0.0.1:8000`
- **Autenticación:** Header `Authorization: Bearer <token>` (HMAC-SHA256 emitido por `POST /api/auth/login`, TTL por defecto 12h, validado contra `usuarios.activo = 1` y `rol_permisos` en cada solicitud).
- **Montos y tasas:** Siempre enviados y recibidos como strings decimales exactos (`DECIMAL(14,2)`, `DECIMAL(14,4)`, `DECIMAL(12,3)`), procesados con `Core\Money\Decimal` (`bcmath`).
- **Formato de éxito:**
  ```json
  { "ok": true, "data": {}, "meta": {} }
  ```
- **Formato de error:**
  ```json
  { "ok": false, "error": { "code": "ERROR_CODE", "message": "...", "details": {} } }
  ```

---

## 2. Fase 0 — Salud e Infraestructura

| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Público | Verifica disponibilidad de API PHP 8.5 y conectividad con MariaDB (`SELECT 1`). Devuelve `200` o `503 DATABASE_UNAVAILABLE`. |

---

## 3. Fase 1 — Módulos Base Implementados

### 3.1. `Auth` (Sesión, Usuarios y Roles)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Público | Autentica `{ nombre_usuario, clave }`, audita `auth.login` y devuelve `{ token, expires_in, usuario }`. |
| `GET` | `/api/auth/me` | Autenticado | Devuelve el usuario activo, su rol y lista de códigos en `permisos`. |
| `GET` | `/api/usuarios` | `usuarios.gestionar` | Lista usuarios (nunca expone `clave_hash` ni `pin_hash`). |
| `GET` | `/api/roles` | `usuarios.gestionar` | Lista roles (`admin`, `supervisor`, `cajero`). |
| `POST` | `/api/usuarios` | `usuarios.gestionar` | Crea usuario con hash Argon2id/Bcrypt y audita `usuario.crear`. |
| `PUT` | `/api/usuarios/{id}` | `usuarios.gestionar` | Actualiza rol, nombre, estado activo o nueva clave; audita `usuario.actualizar`. |

### 3.2. `Settings` (Comercio, Parámetros Fiscales e Impuestos)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/configuraciones/publica` | Público | Devuelve solo identidad pública `{ nombre, rif, ruta_logo }` para Login y cabecera. |
| `GET` | `/api/configuraciones` | Autenticado | Devuelve `valores` tipados, `items`, `impuestos`, `terminales` y `almacenes`. |
| `PUT` | `/api/configuraciones` | `configuraciones.gestionar` | Actualiza claves existentes de `configuraciones` validando tipo/RIF/IGTF/columnas; audita `configuracion.actualizar`. |
| `POST` | `/api/configuraciones/logo` | `configuraciones.gestionar` | Subida `multipart/form-data` (`logo`) en WebP hacia `/uploads/comercio/`. |
| `GET` | `/api/impuestos` | Autenticado | Lista alícuotas de IVA (`?solo_activos=1` opcional). |
| `POST` | `/api/impuestos` | `configuraciones.gestionar` | Crea nueva alícuota de IVA en `impuestos`. |
| `PUT` | `/api/impuestos/{id}` | `configuraciones.gestionar` | Actualiza alícuota de IVA y bandera `por_defecto`. |

### 3.3. `ExchangeRates` (Tasa BCV Inmutable)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/tasas-cambio/vigente` | Autenticado | Devuelve la tasa USD/VES vigente (`activo = 1`) o `null`. |
| `GET` | `/api/tasas-cambio` | Autenticado | Historial inmutable (`?limite=30`, máx. 200). |
| `POST` | `/api/tasas-cambio` | `tasas_cambio.actualizar` | Registra nueva tasa manual `{ tasa_ves, fecha_vigencia }` desactivando la anterior en transacción PDO; audita `tasa.actualizar`. |
| `POST` | `/api/tasas-cambio/sincronizar-bcv` | `tasas_cambio.actualizar` | Consulta el portal oficial del BCV (timeout corto); si no hay Internet devuelve `503 BCV_FETCH_UNAVAILABLE` sin bloquear operación manual. |

### 3.4. `Catalog` (Categorías, Productos, Búsqueda Rápida e Imágenes WebP)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/categorias` | `catalogo.consultar` | Lista categorías (`?incluir_inactivas=1` opcional) con conteo de productos activos. |
| `POST` | `/api/categorias` | `catalogo.gestionar` | Crea categoría en `categorias`. |
| `PUT` | `/api/categorias/{id}` | `catalogo.gestionar` | Actualiza categoría. |
| `GET` | `/api/productos` | `catalogo.consultar` | Búsqueda rápida por `?q=`, `?categoria_id=`, `?activo=`, `?limite=`, `?desplazamiento=`. Usa índice `texto_busqueda` y prioriza match exacto de `codigo_barras`/`sku`. Incluye `precio_detal_ves`/`precio_mayor_ves` calculados con tasa BCV y `stock_actual`. |
| `GET` | `/api/productos/buscar-codigo/{codigo}` | `catalogo.consultar` | Búsqueda directa por código de barras o SKU para escáner de caja. |
| `GET` | `/api/productos/{id}` | `catalogo.consultar` | Detalle de producto. |
| `POST` | `/api/productos` | `catalogo.gestionar` | Crea producto, normaliza `texto_busqueda` e inicializa fila en `niveles_inventario` (almacén `PRINCIPAL`). |
| `PUT` | `/api/productos/{id}` | `catalogo.gestionar` | Actualiza producto (solo `admin` puede modificar `costo_usd`). |
| `POST` | `/api/productos/{id}/imagen` | `catalogo.gestionar` | Subida `multipart/form-data` (`thumb` + `large` WebP desde cliente, o `image` si el host tiene `ext-gd`). Guarda en `/uploads/productos/`. |

> **Regla RBAC obligatoria en respuestas de `/api/productos*`:** Los campos `costo_usd` y `margen_detal_porcentaje` se eliminan en el backend para cualquier rol distinto de `admin` (`cajero`, `supervisor`).

---

## 4. Fase 2 — Clientes, Caja, Ventas y Pagos Mixtos

### 4.1. `Customers` (`clientes`)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/clientes` | Autenticado | Lista/busca clientes por `?q=`, `?activo=`, `?limite=`, `?desplazamiento=`. |
| `GET` | `/api/clientes/buscar-documento` | Autenticado | Busca cliente exacto por `?tipo_documento=` (`V`/`E`/`J`/`G`/`P`) y `?numero_documento=`. |
| `GET` | `/api/clientes/{id}` | Autenticado | Detalle del cliente. |
| `POST` | `/api/clientes` | `clientes.gestionar` | Crea cliente validando unicidad `(tipo_documento, numero_documento)`. |
| `PUT` | `/api/clientes/{id}` | `clientes.gestionar` | Actualiza datos del cliente. |

### 4.2. `CashRegister` (`sesiones_caja`, `movimientos_caja`)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/caja/sesiones/activa` | Autenticado | Devuelve la sesión `abierta` de `?terminal_codigo=`/`?terminal_id=` o `null`. |
| `GET` | `/api/caja/sesiones` | `caja.ver_flujo` | Lista historial de sesiones de caja. |
| `POST` | `/api/caja/sesiones/abrir` | `caja.abrir_cerrar` | Abre sesión con `{ terminal_codigo, efectivo_inicial_ves, efectivo_inicial_usd }` (una sola sesión abierta por terminal). |
| `GET` | `/api/caja/sesiones/{id}/flujo` | `caja.ver_flujo` | Devuelve flujo en vivo con `totales_ves` y `totales_usd` estrictamente separados, `flujo_por_metodo`, `movimientos_efectivo` y `resumen_ventas`. |
| `POST` | `/api/caja/sesiones/{id}/movimientos` | `caja.movimientos_efectivo` | Registra `ingreso_efectivo` o `egreso_efectivo` en `VES` o `USD` y devuelve el flujo actualizado. |
| `POST` | `/api/caja/sesiones/{id}/cerrar` | `caja.abrir_cerrar` | Cierra la sesión guardando snapshot de tasa BCV, saldos esperados/contados y diferencias separadas (`diferencia_ves`, `diferencia_usd`). |

### 4.3. `Sales` + `Payments` (`ventas`, `detalle_ventas`, `pagos`, `tickets_en_espera`)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/ventas` | `ventas.crear` | Crea venta atómica con snapshot de tasa BCV y `costo_usd_historico`, valida `expected_exchange_rate` (`409 EXCHANGE_RATE_CHANGED`), calcula IVA/IGTF (sobre divisa neta), registra `pagos` y `vueltos` en `VES`/`USD`, descuenta `niveles_inventario` y escribe en `movimientos_inventario`. Opcionalmente elimina `ticket_en_espera_id`. |
| `GET` | `/api/ventas` | Autenticado | Lista ventas filtrables por `?sesion_caja_id=`, `?estado=`, `?limite=`. |
| `GET` | `/api/ventas/{id}` | Autenticado | Detalle completo de venta, líneas, pagos y bloque `comprobante` listo para `POS-80C` (filtra `costo_usd_historico` si el rol no es `admin`). |
| `POST` | `/api/ventas/{id}/anular` | `ventas.anular` | Anula venta completada con `motivo_anulacion`, revierte inventario en Kardex (`anulacion_venta`) y excluye sus pagos del arqueo. |
| `GET` | `/api/tickets-en-espera` | `ventas.crear` | Lista borradores persistidos de la terminal (`?terminal_codigo=`). |
| `POST` | `/api/tickets-en-espera` | `ventas.crear` | Guarda un carrito en espera (`{ terminal_codigo, etiqueta, datos_carrito }`). |
| `DELETE` | `/api/tickets-en-espera/{id}` | `ventas.crear` | Elimina un ticket en espera al retomarlo o descartarlo. |

> **Regla RBAC obligatoria en `/api/ventas*`:** `costo_usd_historico` solo se incluye cuando el rol autenticado es `admin`. Descuentos manuales (`descuento_usd > 0`) requieren el permiso `ventas.descuento_manual`.

---

## 5. Fase 3 — Inventario (Kardex), Reportes Admin e Impresión POS-80C

### 5.1. `Inventory` (`almacenes`, `niveles_inventario`, `movimientos_inventario`)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/inventario/almacenes` | `inventario.consultar` | Lista almacenes (`?incluir_inactivos=1` opcional). |
| `POST` | `/api/inventario/almacenes` | `configuraciones.gestionar` | Crea almacén. |
| `PUT` | `/api/inventario/almacenes/{id}` | `configuraciones.gestionar` | Actualiza almacén y bandera `por_defecto`. |
| `GET` | `/api/inventario/existencias` | `inventario.consultar` | Existencias por almacén con filtros `?q=`, `?almacen_id=`, `?solo_bajo_minimo=1`, `?solo_negativos=1`. Oculta `costo_usd` y `valor_inventario_usd` si el rol no es `admin`. |
| `GET` | `/api/inventario/kardex` | `inventario.consultar` | Historial inmutable (`movimientos_inventario`) filtrable por `?producto_id=`, `?almacen_id=`, `?tipo_movimiento=`, `?desde=`, `?hasta=`. Oculta `costo_unitario_usd` a no-admin. |
| `POST` | `/api/inventario/movimientos` | `inventario.ajustar` | Registra `entrada_compra`, `entrada_manual`, `salida_manual` o `ajuste` (por variación o `cantidad_contada`) en transacción PDO. |
| `POST` | `/api/inventario/traspasos` | `inventario.ajustar` | Traspaso atómico entre dos almacenes (`salida_traspaso` + `entrada_traspaso`) con bloqueo ordenado para evitar deadlocks. |

### 5.2. `Reports` (Exclusivo `admin`)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/reportes/flujo-detallado` | Rol `admin` + `reportes.flujo_detallado` | 1 fila por factura (`?desde=YYYY-MM-DD&hasta=YYYY-MM-DD&estado=&terminal_id=`) con métodos separados `VES`/`USD`, costos históricos y utilidad. |
| `GET` | `/api/reportes/flujo-detallado/exportar-csv` | Rol `admin` + `reportes.flujo_detallado` | Exporta Flujo Detallado en CSV UTF-8 con BOM y protección contra inyección de fórmulas. |
| `GET` | `/api/reportes/ganancias` | Rol `admin` + `reportes.ganancias` | Ganancias y margen bruto por producto usando `costo_usd_historico`. |
| `GET` | `/api/reportes/ganancias/exportar-csv` | Rol `admin` + `reportes.ganancias` | Exporta Ganancias en CSV UTF-8 con BOM. |

### 5.3. `Printing` (`POS-80C`, 42 columnas)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/ventas/{id}/ticket-pos80c` | Autenticado | Devuelve `texto_42_cols` (sin truncar montos largos), `escpos_base64` y `comprobante` JSON estándar. Compatible con `print-agent/server.php` (`http://127.0.0.1:9100`). |

---

## 6. Próximo Bloque — Fase 4 (Pendiente)
- Script idempotente de migración desde **uniCenta oPOS** (`legacy_id` + extracción de `mediumblob` a WebP en disco) y pruebas en paralelo (*Shadow Run*).
