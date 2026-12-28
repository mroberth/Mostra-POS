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

### 3.3. `ExchangeRates` (Tasas Oficiales BCV — `USD` y `EUR`, inmutables)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/tasas-cambio/vigente` | Autenticado | Devuelve la tasa vigente (`activo = 1`) para `?moneda=USD\|EUR` (defecto `USD`) o `null`. Incluye `horas_sin_actualizar`, `umbral_alerta_horas` y `esta_vencida`. |
| `GET` | `/api/tasas-cambio` | Autenticado | Historial inmutable por `?moneda=USD\|EUR` (`?limite=30`, máx. 200, `?paginado=1`). |
| `POST` | `/api/tasas-cambio` | `tasas_cambio.actualizar` | Registra nueva tasa manual `{ codigo_moneda?: 'USD'\|'EUR', tasa_ves, fecha_vigencia }` sin pisar la otra moneda ni ventas anteriores; audita `tasa.actualizar`. |
| `POST` | `/api/tasas-cambio/sincronizar-bcv` | `tasas_cambio.actualizar` + *rate limit* (`3`/ráfaga, recarga ~30s) | Sincroniza tasa oficial `{ codigo_moneda?: 'USD'\|'EUR' }`: **DolarApi Venezuela** (`https://ve.dolarapi.com/v1/dolares/oficial` o `/euros/oficial`) como fuente principal y `bcv.org.ve` como respaldo automático. Deduplica si ya existe la misma moneda/fecha/tasa (`200`, `sin_cambios: true`); si es nueva responde `201`. Incluye `fuente_api` (`dolarapi` o `bcv_directo`); si ambas fallan responde `503 BCV_FETCH_UNAVAILABLE`. |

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
| `GET` | `/api/ventas/verificar-referencia` | `ventas.crear` | Verifica en tiempo real si ya existe un pago hoy con el mismo `?metodo_pago=&referencia=&monto=` (`{ duplicada: bool }`), evitando falsos `404` en la consola de diagnóstico. |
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
| `GET` | `/api/ventas/{id}/ticket-pos80c` | Autenticado | Devuelve `texto_42_cols` (sin truncar montos largos), `escpos_base64` y `comprobante` JSON estándar con `estado_fiscal`, `desglose_iva`, `base_igtf_ves`, `tasa_igtf`, `banco_codigo` y `dato_pagador`. Compatible con `print-agent` (.NET 8, `http://127.0.0.1:9100`) y `print-agent/server.php`. |

---

## 6. Fase 5 — Quick Wins Operativos VE (Implementado)

### 6.1. Respaldos y Tasa BCV vencida (`Settings` / `ExchangeRates`)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/configuraciones/respaldos/estado` | `configuraciones.gestionar` | Estado del último respaldo local (`al_dia`, `pendiente`, `sin_respaldo`), tamaño, BD e imágenes. |
| `POST` | `/api/configuraciones/respaldos/ejecutar` | `configuraciones.gestionar` | Ejecuta `backend/bin/backup.php` (MariaDB + `uploads/` + copia secundaria opcional) y registra auditoría. |
| `GET` | `/api/tasas-cambio/vigente` | Autenticado | Incluye ahora `horas_sin_actualizar`, `umbral_alerta_horas` (defecto `24`) y `esta_vencida`. |

### 6.2. Control de Pagos Digitales y Cierre Ciego (`Sales` / `CashRegister`)
- `POST /api/ventas`:
  - Acepta campos opcionales `banco_codigo` y `dato_pagador` en `pagos`/`vueltos`, y `presupuesto_id` para marcar un presupuesto como `convertido` en la misma transacción.
  - Valida referencias duplicadas en el mismo día para `pago_movil`, `zelle`, `debito`, `credito` y `biopago` (`409 DUPLICATE_PAYMENT_REFERENCE`).
- `GET /api/caja/sesiones/{id}/flujo` y `POST /api/caja/sesiones/{id}/cerrar`:
  - Cuando `caja.cierre_ciego = true` y el rol es `cajero`, enmascara saldos esperados, `flujo_por_metodo`, totales facturados y diferencias (`cierre_ciego_activo: true`), sin exigir nota de diferencia al cajero.

### 6.3. `Quotes` (`presupuestos`, `detalle_presupuestos`)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/presupuestos` | `ventas.crear` | Lista presupuestos filtrables por `?q=`, `?estado=`, `?limite=`. |
| `POST` | `/api/presupuestos` | `ventas.crear` | Crea cotización bimonetaria (`P-XXXXXXXX`) con snapshot de tasa BCV y `valido_hasta`. |
| `GET` | `/api/presupuestos/{id}` | `ventas.crear` | Detalle + `recalculo_tasa_actual` comparando tasa origen vs vigente. |
| `POST` | `/api/presupuestos/{id}/anular` | `ventas.crear` | Marca presupuesto como `anulado`. |
| `POST` | `/api/presupuestos/{id}/preparar-venta` | `ventas.crear` | Devuelve productos frescos del catálogo y cliente para cargar al carrito POS en 1 clic. |

### 6.4. `CreditNotes` (`notas_credito`, `notas_debito`)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/ventas/{id}/notas` | `ventas.anular` | Devuelve cantidades vendidas/devueltas/disponibles por línea e historial NC/ND. |
| `POST` | `/api/ventas/{id}/notas-credito` | `ventas.anular` | Emite devolución parcial/total (`NC-XXXXXXXX`) a tasa BCV histórica de la venta, revierte Kardex (`devolucion_cliente`), registra `reembolso` en `pagos` y marca venta `reembolsada` si llega al 100%. |
| `POST` | `/api/ventas/{id}/notas-debito` | `ventas.anular` | Registra cargo adicional interno (`ND-XXXXXXXX`) en USD/Bs. |

---

## 7. Fase 6 — Personalización Marca Blanca y Diferenciación (Implementado)

### 7.1. Perfiles por rubro e identidad visual dinámica (`Settings`)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/configuraciones/publica` | Público | Devuelve ahora `{ nombre, rif, ruta_logo, perfil_rubro, moneda_protagonista, marca }` con tintas calculadas y validadas WCAG AA. |
| `GET` | `/api/configuraciones/perfiles-rubro` | Autenticado | Lista los 5 presets oficiales (`bodegon`, `ferreteria`, `repuestos`, `licoreria`, `distribuidora`). |
| `POST` | `/api/configuraciones/aplicar-perfil` | `configuraciones.gestionar` | Aplica `{ codigo }` de forma atómica en `configuraciones` y audita `configuracion.aplicar_perfil`. |

### 7.2. Preferencias por usuario y terminal (`PER-04`)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/preferencias?terminal_codigo=CAJA-01` | Autenticado | Devuelve preferencias propias del usuario autenticado (`productos_favoritos`, `mostrar_fotos`, `densidad_catalogo`, `orden_metodos_pago`, `moneda_protagonista`). |
| `PUT` | `/api/preferencias` | Autenticado | Actualiza (upsert) únicamente las preferencias propias del usuario autenticado en esa terminal (máx. 24 favoritos). |

### 7.3. Constructor visual de comprobantes (`PER-02` / `PER-03`)
- `PUT /api/configuraciones` valida `marca.color_*` (WCAG AA 4.5:1 para primario/acento y 3.0:1 interactivo), `impresion.bloques_ticket`, `impresion.qr_url`, `impresion.qr_etiqueta`, `impresion.logo_termico_escpos` e `impresion.garantias_categoria`.
- `GET /api/ventas/{id}` y `GET /api/ventas/{id}/ticket-pos80c` incluyen `bloques_ticket`, `vendedor`, `ahorro_mayor_usd/ves`, `garantias_categoria`, `qr` y soporte ESC/POS de mapa de bits raster (`GS v 0`) y QR nativo (`GS ( k`).

---

## 8. Fase 7 — Gestión Comercial Extendida (Implementado)

### 8.1. `Receivables` (`COM-01`, `COM-03`)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/cuentas-por-cobrar` | `cxc.gestionar` | Lista cuentas por cobrar indexadas a USD (`?cliente_id=`, `?estado=`, `?limite=`). |
| `POST` | `/api/cuentas-por-cobrar` | `cxc.gestionar` | Crea cuenta por cobrar (`CXC-XXXXXXXX`) validando `limite_credito_usd` y guardando `tasa_bcv_origen`. |
| `POST` | `/api/cuentas-por-cobrar/{id}/abonos` | `cxc.gestionar` | Registra abono parcial o total (`ABO-XXXXXXXX`) en `VES`/`USD` convertido a la tasa BCV vigente del día y devuelve datos para recibo térmico. |
| `GET` | `/api/cuentas-por-cobrar/cliente/{clienteId}/estado-cuenta` | `cxc.gestionar` | Devuelve estado de cuenta consolidado en USD y equivalente en Bs actual. |
| `GET` | `/api/retenciones` | `retenciones.gestionar` | Lista retenciones recibidas (`?tipo=iva|islr`). |
| `POST` | `/api/retenciones` | `retenciones.gestionar` | Registra comprobante de retención IVA (75% / 100%) o ISLR con cálculo exacto `bcmath`. |

### 8.2. `Purchases` (`COM-02`)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/proveedores` | `proveedores.gestionar` | Lista/busca proveedores (`?q=`, `?solo_activos=1`). |
| `POST` | `/api/proveedores` | `proveedores.gestionar` | Crea proveedor validando unicidad `(tipo_documento, numero_documento)`. |
| `PUT` | `/api/proveedores/{id}` | `proveedores.gestionar` | Actualiza proveedor. |
| `GET` | `/api/compras` | `compras.gestionar` | Lista facturas de compra registradas. |
| `GET` | `/api/compras/{id}` | `compras.gestionar` | Detalle de compra y líneas. |
| `POST` | `/api/compras` | `compras.gestionar` | Registra factura (`CMP-XXXXXXXX`) en transacción PDO: genera `entrada_compra` en Kardex, actualiza `costo_usd` y recalcula opcionalmente `precio_detal_usd` / `precio_mayor_usd` por recargo %. |

---

## 9. Fase 8 — Cumplimiento Fiscal SENIAT (`FIS-01` a `FIS-07`)

Normativa de referencia: **SNAT/2024/000102** (Imprenta Digital), **SNAT/2026/00084** (deroga homologación previa), **SNAT/2026/00093** (vigente 19/04/2027) y **SNAT/2018/0141** (máquinas fiscales opcionales).

### 9.1. Correlativos, Imprenta Digital, Contingencia y Documentos (`FIS-01`, `FIS-02`, `FIS-03`, `FIS-06`)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/fiscal/series` | `fiscal.consultar` | Lista series fiscales independientes (`factura`, `nota_credito`, `nota_debito`, `guia_despacho`) y talonarios de contingencia. |
| `POST` | `/api/fiscal/series` | `fiscal.configurar` | Crea serie fiscal o talonario físico autorizado de contingencia (con rango `rango_control_desde`..`rango_control_hasta`). |
| `GET` | `/api/fiscal/documentos` | `fiscal.consultar` | Lista documentos fiscales filtrables por `?tipo_documento=`, `?estado_transmision=`, `?desde=`, `?hasta=`, `?limite=`. |
| `GET` | `/api/fiscal/documentos/{id}` | `fiscal.consultar` | Detalle completo de documento fiscal, snapshot de conservación digital, `hash_sha256` e historial en `transmisiones_fiscales`. |
| `POST` | `/api/fiscal/facturas` | `fiscal.emitir` | Emite factura fiscal sin saltos vinculada a `venta_id` (separada de `numero_venta`), asigna `numero_control` vía Imprenta Digital (`sandbox_local` o `http_generico`) y actualiza `ventas.estado_fiscal`. |
| `POST` | `/api/fiscal/notas-credito` | `fiscal.emitir` | Emite Nota de Crédito fiscal (`FIS-06`) exigiendo `documento_origen_id` (factura fiscal emitida) con snapshot de `numero_documento_origen` y `numero_control_origen`. |
| `POST` | `/api/fiscal/notas-debito` | `fiscal.emitir` | Emite Nota de Débito fiscal (`FIS-06`) exigiendo `documento_origen_id` (factura fiscal emitida) con snapshot de `numero_documento_origen` y `numero_control_origen`. |
| `POST` | `/api/fiscal/guias-despacho` | `fiscal.emitir` | Emite Guía de Despacho fiscal (`FIS-06`) con datos de origen, destino, transportista, placa y vínculo opcional a factura origen. |
| `POST` | `/api/fiscal/contingencia` | `fiscal.emitir` | Registra documento emitido manualmente en talonario físico autorizado durante contingencia (`FIS-03`), validando rango de `numero_control` y encolándolo en `contingencia_pendiente`. |
| `POST` | `/api/fiscal/documentos/{id}/reintentar` | `fiscal.emitir` | Reintenta transmisión de un documento en estado `error` o `contingencia_pendiente` hacia el adaptador de Imprenta Digital. |
| `POST` | `/api/fiscal/contingencia/transmitir-cola` | `fiscal.emitir` | Transmite en lote todos los documentos en `contingencia_pendiente` / `error` hacia la Imprenta Digital. |

### 9.2. Libros Fiscales y Archivo Histórico 10 Años (`FIS-04`, `FIS-07`)
| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/fiscal/libros/ventas` | `fiscal.consultar` | Libro de Ventas SENIAT en **Bolívares** (snapshot BCV histórico) por `?desde=&hasta=&incluir_ref_usd=1`: bases por alícuota, NC/ND, anuladas, IGTF y retenciones IVA/ISLR recibidas. |
| `GET` | `/api/fiscal/libros/ventas/exportar` | `fiscal.consultar` | Exporta Libro de Ventas en `?formato=csv` (UTF-8 BOM anti-fórmulas) o `?formato=txt`. |
| `GET` | `/api/fiscal/libros/compras` | `fiscal.consultar` | Libro de Compras SENIAT en **Bolívares** por `?desde=&hasta=&incluir_ref_usd=1` con RIF proveedor, factura, control, base e IVA. |
| `GET` | `/api/fiscal/libros/compras/exportar` | `fiscal.consultar` | Exporta Libro de Compras en `?formato=csv` o `?formato=txt`. |
| `GET` | `/api/fiscal/archivos-historicos` | `fiscal.consultar` | Lista paquetes de archivo histórico fiscal (retención legal 10 años). |
| `POST` | `/api/fiscal/archivos-historicos` | `fiscal.configurar` | Genera paquete ZIP con libros, documentos JSON y manifiesto `SHA-256`, opcionalmente cifrado en `AES-256-GCM` (`FISCAL_ARCHIVE_KEY`). |
| `POST` | `/api/fiscal/archivos-historicos/{id}/verificar` | `fiscal.consultar` | Verifica integridad en disco (`SHA-256` + etiqueta de autenticación `AES-256-GCM`) para auditoría o inspección SENIAT. |

### 9.3. `print-agent` (`FIS-05` — `FiscalSink` opcional `SNAT/2018/0141`)
- `PRINTER_MODE=fiscal` (puerto serial `COMx`/`/dev/ttyUSB0` o TCP) con protocolo `TFHKA` / `Bixolon` (`STX ... ETX LRC`), endpoints locales `POST /api/fiscal/reporte-x` y `POST /api/fiscal/reporte-z`, y recuperación ante fallos de hardware.

---

## 10. Fase 11 — Diagnóstico y Observabilidad del Desarrollador (`DIA-01` a `DIA-05`)

> **Aislamiento estricto:** el rol `soporte` posee únicamente el permiso `sistema.diagnosticar`, permanece desactivado por defecto y se crea/activa/desactiva/rota clave **exclusivamente** vía CLI (`php backend/bin/support_user.php`). `AuthMiddleware` bloquea cualquier endpoint comercial para `soporte` y `AuthService` bloquea la creación o edición de cuentas `soporte` por HTTP (`403 SUPPORT_CLI_ONLY`).

| Método | Ruta | Auth / Permiso | Descripción |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/sistema/errores-cliente` | Público (auth opcional + *rate limit*) | Ingesta silenciosa y sanitizada de errores `frontend` / `periferico` (`ErrorBoundary`, `window.onerror`, `unhandledrejection`, HTTP `4xx`/`5xx`, `print-agent`). Impide *spoofing* de `origen`. |
| `GET` | `/api/sistema/diagnostico/resumen` | Rol `soporte` + `sistema.diagnosticar` | Métricas de estabilidad (24h/7d, top 5 módulos/rutas, `5xx` vs `4xx`), disco, extensiones PHP, migraciones pendientes, respaldo, cola fiscal, `print-agent` y *tail* sanitizado de `error.log`. |
| `GET` | `/api/sistema/diagnostico/errores` | Rol `soporte` + `sistema.diagnosticar` | Lista paginada de `registros_errores` agrupados por `huella_hash` con filtros (`estado`, `origen`, `severidad`, `modulo`, `q`). |
| `GET` | `/api/sistema/diagnostico/errores/{id}` | Rol `soporte` + `sistema.diagnosticar` | Detalle técnico completo (traza y contexto sanitizados). |
| `PATCH` | `/api/sistema/diagnostico/errores/{id}/estado` | Rol `soporte` + `sistema.diagnosticar` | Cambia estado (`abierto`, `resuelto`, `ignorado`) con nota técnica opcional. |
| `GET` | `/api/sistema/diagnostico/logs-jsonl` | Rol `soporte` + `sistema.diagnosticar` | Lee archivos diarios `backend/storage/logs/errores-YYYY-MM-DD.jsonl` (operativo incluso si MariaDB está caída). |
| `POST` | `/api/sistema/diagnostico/self-test` | Rol `soporte` + `sistema.diagnosticar` | Ejecuta verificaciones de salud 100% de solo lectura (MariaDB, extensiones, directorios, disco, migraciones, respaldo, `print-agent`, higiene `.env`). |
| `POST` | `/api/sistema/diagnostico/reporte-ia` | Rol `soporte` + `sistema.diagnosticar` | Genera reporte técnico en Markdown sanitizado listo para copiar a IA / Antigravity. |

## 11. Próximos Bloques
Ver [`ROADMAP.md`](../ROADMAP.md): **Fase 10** (Chatbot guiado) y cierre de `HLP-08`.
