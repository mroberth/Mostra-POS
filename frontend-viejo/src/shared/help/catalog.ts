import type {
  HelpGlossaryTerm,
  HelpQuickStep,
  HelpScreenGuide,
  HelpScreenId,
  HelpTourStep,
  UserRoleCode,
} from './types';

export const HELP_GLOSSARY: HelpGlossaryTerm[] = [
  {
    id: 'iva',
    term: 'IVA (Impuesto al Valor Agregado)',
    short: 'Porcentaje que se suma al precio de los productos gravados.',
    explanation:
      'Es el impuesto general sobre las ventas. En Venezuela suele ser 16% (general) u 8% (reducido para ciertos alimentos y servicios). Mostra lo calcula automáticamente según la alícuota asignada a cada producto.',
    example: 'Un producto gravado al 16% con precio base de $10,00 suma $1,60 de IVA (total $11,60).',
    keywords: ['iva', 'impuesto', 'alicuota', '16', '8', 'gravado', 'seniat'],
  },
  {
    id: 'exento',
    term: 'Producto exento (E)',
    short: 'Producto que no paga IVA (tasa 0%).',
    explanation:
      'Algunos bienes básicos (por ejemplo ciertos alimentos de la cesta básica o medicinas) están exentos de IVA por ley. En el ticket térmico aparecen marcados con (E).',
    example: 'Si un producto exento vale $5,00, su IVA es $0,00 y el cliente paga $5,00.',
    keywords: ['exento', 'sin iva', '0%', 'alicuota', 'e'],
  },
  {
    id: 'base_imponible',
    term: 'Base imponible',
    short: 'El monto sobre el cual se calcula un impuesto (IVA o IGTF).',
    explanation:
      'Es el subtotal luego de aplicar descuentos y antes de sumar el impuesto. En el caso del IGTF, la base imponible es únicamente la parte pagada en divisas (no todo el ticket).',
    example: 'Si una venta de $20,00 se paga $10,00 en efectivo USD y el resto en Pago Móvil, la base del IGTF es solo $10,00.',
    keywords: ['base', 'imponible', 'subtotal', 'calculo', 'iva', 'igtf'],
  },
  {
    id: 'igtf',
    term: 'IGTF (3% sobre divisas)',
    short: 'Recargo del 3% solo sobre lo que se paga en dólares u otra divisa.',
    explanation:
      'El Impuesto a las Grandes Transacciones Financieras aplica cuando está activado en Configuración. Solo se cobra sobre la porción neta pagada en efectivo USD o Zelle (no sobre bolívares, punto ni Pago Móvil).',
    example: 'Pago en efectivo USD de $20,00 con IGTF activo (3%): el recargo es $0,60 (total $20,60).',
    keywords: ['igtf', '3%', 'divisas', 'dolares', 'zelle', 'efectivo usd', 'impuesto'],
  },
  {
    id: 'tasa_bcv',
    term: 'Tasa BCV',
    short: 'Valor oficial en bolívares por cada dólar publicado por el Banco Central.',
    explanation:
      'Mostra guarda precios de referencia en USD y calcula el equivalente exacto en Bs usando la tasa BCV activa. Si no hay Internet en el local, un encargado puede registrarla manualmente sin detener las ventas.',
    example: 'Con tasa BCV de Bs. 50,0000 por dólar, un producto de $4,00 cuesta Bs. 200,00.',
    keywords: ['bcv', 'tasa', 'dolar', 'bolivares', 'cambio', 'oficial'],
  },
  {
    id: 'snapshot',
    term: 'Snapshot histórico (dato congelado)',
    short: 'Copia exacta de la tasa y costo al momento de emitir una venta.',
    explanation:
      'Cada factura guarda su propia copia de la tasa BCV y del costo unitario vigente en ese instante. Si mañana sube el dólar o cambias el costo del producto, tus ventas y ganancias pasadas no se alteran jamás.',
    example: 'Si ayer vendiste con tasa 48 y hoy la tasa es 50, los reportes de ayer siguen mostrando tasa 48.',
    keywords: ['snapshot', 'historico', 'congelado', 'inmutable', 'costo', 'tasa'],
  },
  {
    id: 'detal_mayor',
    term: 'Tarifa Detal vs. Mayor',
    short: 'Precio normal por unidad (Detal) o precio rebajado por volumen (Mayor).',
    explanation:
      'En modo Auto, Mostra aplica el precio Mayor cuando el cliente lleva la cantidad mínima configurada en el producto. Con F4 puedes forzar manualmente Detal o Mayor para todo el ticket.',
    example: 'Harina: $1,20 Detal / $1,05 Mayor desde 6 unidades. Al marcar 6, baja sola a $1,05.',
    keywords: ['detal', 'mayor', 'tarifa', 'volumen', 'f4', 'precio'],
  },
  {
    id: 'pago_mixto',
    term: 'Pago y vuelto mixto',
    short: 'Combinar varios métodos de pago o dar vuelto en dos monedas.',
    explanation:
      'Permite recibir parte en efectivo USD, parte en Pago Móvil o tarjeta, y devolver el vuelto en bolívares y/o dólares. Mostra separa estrictamente lo que entró y salió en cada moneda para que la caja cuadre.',
    example: 'Cuenta $18,00. Cliente paga $20,00 en efectivo USD y recibe Bs. 100,00 de vuelto (a tasa 50).',
    keywords: ['mixto', 'vuelto', 'pago', 'dos monedas', 'cambio', 'zelle', 'pago movil'],
  },
  {
    id: 'kardex',
    term: 'Kardex de inventario',
    short: 'Historial completo que nunca se borra de cada entrada y salida.',
    explanation:
      'Funciona como el estado de cuenta del almacén: cada venta, anulación, compra, ajuste o traspaso queda registrado con fecha, usuario, cantidad antes/después y motivo. Así siempre sabes por qué cambió un stock.',
    example: 'Stock 10 → Venta -2 (queda 8) → Ajuste conteo físico +1 (queda 9).',
    keywords: ['kardex', 'movimiento', 'inventario', 'historial', 'auditoria', 'stock'],
  },
  {
    id: 'stock_negativo',
    term: 'Venta con stock negativo',
    short: 'Facturar aunque el sistema marque 0 unidades o menos.',
    explanation:
      'Si llegó mercancía pero aún no la cargaste al inventario, el cajero puede seguir vendiendo sin frenar la fila. Mostra muestra un aviso visual y deja marcada la venta para que el encargado reponga el conteo luego.',
    example: 'El producto marca 0 pero está en el mostrador: se vende y queda en -1 con alerta.',
    keywords: ['negativo', 'sin stock', 'cero', 'inventario', 'agotado'],
  },
  {
    id: 'arqueo_cierre',
    term: 'Corte parcial (flujo) vs. Cierre de caja',
    short: 'Consultar cómo va la caja sin cerrarla, o finalizar el turno.',
    explanation:
      'El Flujo (F6) muestra cuánto efectivo en Bs, efectivo en USD y pagos digitales llevas acumulados en el turno sin bloquear la venta. El Cierre finaliza la sesión guardando cuánto contaste físicamente y si sobró o faltó dinero en cada moneda por separado.',
    example: 'Esperado: $100 y Bs. 4.000. Contado: $100 y Bs. 3.950 → Diferencia: $0,00 y -Bs. 50,00.',
    keywords: ['arqueo', 'cierre', 'flujo', 'corte', 'caja', 'diferencia', 'turno', 'sobrante', 'faltante'],
  },
  {
    id: 'costo_historico',
    term: 'Costo histórico',
    short: 'Lo que costaba el producto en USD el día exacto que se vendió.',
    explanation:
      'Solo lo ve el administrador. Se usa en los reportes de ganancias para que la utilidad real no cambie cuando luego actualices el costo del proveedor.',
    example: 'Compraste a $2,00 y vendiste a $3,00 → ganancia $1,00 aunque mañana el costo suba a $2,50.',
    keywords: ['costo', 'historico', 'utilidad', 'ganancia', 'admin'],
  },
  {
    id: 'margen_vs_recargo',
    term: 'Margen de ganancia',
    short: 'Porcentaje de cada dólar vendido que queda como ganancia bruta.',
    explanation:
      'No es lo mismo que sumar un porcentaje al costo. Un margen del 30% significa que de cada $10,00 vendidos, $7,00 cubren el costo y $3,00 son ganancia bruta.',
    example: 'Costo $7,00, venta $10,00 → ganancia $3,00 (margen 30% sobre la venta).',
    keywords: ['margen', 'recargo', 'porcentaje', 'ganancia', 'utilidad', 'precio'],
  },
  {
    id: 'doc_no_fiscal',
    term: 'Comprobante no fiscal vs. factura fiscal',
    short: 'Ticket interno de control frente a factura con validez tributaria.',
    explanation:
      'Un ticket térmico estándar (POS-80C) sirve para control interno y entrega al cliente, pero no sustituye a una factura emitida por máquina fiscal o imprenta digital autorizada por el SENIAT.',
    example: 'Mostra deja lista la estructura para enchufar imprenta digital o máquina fiscal cuando el comercio lo requiera.',
    keywords: ['fiscal', 'no fiscal', 'seniat', 'ticket', 'factura', 'imprenta digital', 'comprobante'],
  },
];

export const HELP_GUIDES: Record<HelpScreenId, HelpScreenGuide> = {
  login: {
    id: 'login',
    title: 'Inicio de sesión',
    summary: 'Accede con tu usuario asignado para abrir turno en esta terminal.',
    quickTasks: [
      {
        id: 'login-enter',
        title: 'Cómo iniciar turno',
        steps: [
          'Verifica que la insignia superior indique «En línea» (si no, pulsa Comprobar).',
          'Escribe tu usuario y contraseña respetando mayúsculas.',
          'Pulsa «Iniciar sesión» para ir directo a la pantalla de caja.',
        ],
        keywords: ['entrar', 'login', 'usuario', 'clave', 'acceso'],
      },
      {
        id: 'login-offline',
        title: 'Qué hacer si aparece «Sin conexión»',
        steps: [
          'Confirma que el servidor local del negocio esté encendido y conectado a la misma red LAN.',
          'Usa el botón de reintentar estado antes de reiniciar la terminal.',
        ],
        keywords: ['sin conexion', 'error', 'servidor', 'lan'],
      },
    ],
    glossaryIds: ['tasa_bcv', 'arqueo_cierre'],
    tourSteps: [
      {
        element: '[data-tour="login-status"]',
        title: 'Estado del servidor local',
        description:
          'Antes de iniciar turno verifica aquí si esta caja está conectada al servidor del negocio.',
        side: 'bottom',
      },
      {
        element: '[data-tour="login-form"]',
        title: 'Tus credenciales',
        description:
          'Ingresa tu usuario y contraseña. Cada rol (cajero, supervisor o admin) ve únicamente las opciones que le corresponden.',
        side: 'left',
      },
    ],
  },

  pos: {
    id: 'pos',
    title: 'Ventas (POS)',
    summary:
      'Pantalla rápida para escanear, ajustar cantidades, aplicar tarifa Detal/Mayor y cobrar en bolívares y/o dólares.',
    shortcuts: [
      { keys: 'F1', description: 'Abrir / cerrar esta ayuda' },
      { keys: 'F2', description: 'Enfocar escáner o buscador' },
      { keys: 'F4', description: 'Cambiar tarifa Auto / Mayor / Detal' },
      { keys: 'F6', description: 'Ver flujo de caja en vivo' },
      { keys: 'F8', description: 'Tickets en espera' },
      { keys: 'F10', description: 'Abrir cobro' },
      { keys: 'Esc', description: 'Cerrar modal o cancelar' },
    ],
    quickTasks: [
      {
        id: 'pos-sell',
        title: 'Cómo hacer una venta rápida',
        steps: [
          'Escanea el código de barras o escribe parte del nombre (atajo F2).',
          'Revisa cantidades en el ticket derecho; usa + / - o edita el número.',
          'Pulsa «Cobrar (F10)», elige el o los métodos de pago y confirma.',
        ],
        keywords: ['vender', 'venta', 'facturar', 'cobrar', 'escanear'],
      },
      {
        id: 'pos-hold',
        title: 'Pausar un cliente sin perder el carrito',
        steps: [
          'Pulsa «Espera (F8)» para guardar el ticket actual.',
          'Atiende al siguiente cliente y luego retoma el ticket desde el mismo botón.',
        ],
        keywords: ['espera', 'pausar', 'guardar', 'ticket', 'f8'],
      },
      {
        id: 'pos-mixed',
        title: 'Cobrar parte en USD y parte en Bolívares',
        steps: [
          'En el modal de cobro (F10), agrega el primer método (ej. Efectivo USD) con el monto exacto.',
          'Agrega el segundo método (ej. Pago Móvil o Débito) por el saldo restante.',
          'Si el cliente paga de más, indica en qué moneda y método entregarás el vuelto.',
        ],
        keywords: ['mixto', 'vuelto', 'pago movil', 'zelle', 'dolares', 'bolivares'],
      },
    ],
    glossaryIds: ['detal_mayor', 'pago_mixto', 'igtf', 'iva', 'stock_negativo', 'tasa_bcv'],
    tourSteps: [
      {
        element: '[data-tour="pos-scanner"]',
        title: 'Escáner y buscador (F2)',
        description:
          'Escanea un código de barras o escribe parte del nombre. Al terminar cualquier acción el cursor vuelve aquí automáticamente.',
        side: 'bottom',
      },
      {
        element: '[data-tour="pos-held"]',
        title: 'Tickets en espera (F8)',
        description:
          'Si un cliente olvidó algo o va a buscar dinero, guarda su carrito aquí y sigue atendiendo la fila sin perder los productos.',
        side: 'bottom',
      },
      {
        element: '[data-tour="pos-flow"]',
        title: 'Ver flujo en vivo (F6)',
        description:
          'Consulta en cualquier momento cuánto efectivo en USD y Bs tienes acumulado en tu turno sin cerrar la caja.',
        side: 'bottom',
        roles: ['admin', 'supervisor', 'cajero'],
      },
      {
        element: '[data-tour="pos-customer"]',
        title: 'Asignar cliente',
        description:
          'Por defecto vende como Consumidor final. Pulsa aquí para buscar o registrar un cliente por cédula o RIF (V/E/J/G/P).',
        side: 'left',
      },
      {
        element: '[data-tour="pos-rate-mode"]',
        title: 'Tarifa Detal / Mayor (F4)',
        description:
          'En modo Auto cambia a Mayor cuando se alcanza la cantidad mínima. Con F4 puedes forzar Mayor o Detal manualmente.',
        side: 'left',
      },
      {
        element: '[data-tour="pos-totals"]',
        title: 'Totales bimonetarios',
        description:
          'Muestra subtotal, IVA y el total exacto tanto en USD como en Bolívares usando la tasa BCV activa. El IGTF se calcula al elegir pagos en divisas.',
        side: 'top',
      },
      {
        element: '[data-tour="pos-charge"]',
        title: 'Cobrar (F10)',
        description:
          'Abre el cobro mixto para registrar uno o varios métodos de pago, vueltos en dos monedas e imprimir el ticket.',
        side: 'top',
      },
    ],
  },

  quotes: {
    id: 'quotes',
    title: 'Presupuestos',
    summary: 'Emite cotizaciones en USD y bolívares con vigencia y conviértelas en venta en 1 clic.',
    quickTasks: [
      {
        id: 'quote-convert',
        title: 'Convertir un presupuesto en venta',
        steps: [
          'Pulsa «Cargar en caja» en el presupuesto deseado.',
          'Mostra actualiza automáticamente el equivalente en bolívares a la tasa BCV vigente.',
          'Elige el método de pago y confirma la venta.',
        ],
        keywords: ['presupuesto', 'cotizacion', 'convertir', 'venta', 'bcv'],
      },
    ],
    glossaryIds: ['tasa_bcv', 'snapshot', 'detal_mayor', 'iva'],
    tourSteps: [
      {
        element: '[data-tour="quotes-header"]',
        title: 'Gestión de presupuestos',
        description:
          'Filtra por estado (vigentes, vencidos o convertidos), imprime cotizaciones o cárgalas en caja con 1 clic.',
        side: 'bottom',
      },
    ],
  },

  cash: {
    id: 'cash',
    title: 'Caja y arqueo',
    summary:
      'Abre el turno con el efectivo inicial, registra entradas o salidas de caja, consulta el flujo y cierra cuadrando USD y Bs por separado.',
    quickTasks: [
      {
        id: 'cash-open',
        title: 'Cómo abrir la caja al iniciar el día',
        steps: [
          'Indica cuánto efectivo en bolívares y cuánto en dólares tienes de fondo (sencillo para vueltos).',
          'Pulsa abrir sesión. Solo puede haber una sesión abierta por terminal.',
        ],
        roles: ['admin', 'supervisor', 'cajero'],
        keywords: ['abrir', 'turno', 'fondo', 'inicial'],
      },
      {
        id: 'cash-move',
        title: 'Registrar un gasto o ingreso de efectivo',
        steps: [
          'Usa el registro de movimientos de efectivo indicando si es ingreso o egreso.',
          'Elige la moneda (VES o USD), monto exacto y un motivo claro.',
          'El flujo esperado se actualiza automáticamente para el cierre.',
        ],
        roles: ['admin', 'supervisor'],
        keywords: ['ingreso', 'egreso', 'gasto', 'retiro', 'efectivo'],
      },
      {
        id: 'cash-close',
        title: 'Cerrar el turno sin mezclar monedas',
        steps: [
          'Cuenta físicamente el efectivo en Bs y el efectivo en USD por separado.',
          'Ingresa ambos conteos; el sistema calcula la diferencia de cada moneda de forma independiente.',
        ],
        roles: ['admin', 'supervisor', 'cajero'],
        keywords: ['cerrar', 'arqueo', 'cuadrar', 'diferencia', 'sobrante', 'faltante'],
      },
    ],
    glossaryIds: ['arqueo_cierre', 'pago_mixto', 'tasa_bcv'],
    tourSteps: [
      {
        element: '[data-tour="cash-header"]',
        title: 'Control de turno',
        description:
          'Desde aquí abres o cierras la sesión de caja de esta terminal y revisas el historial de turnos anteriores.',
        side: 'bottom',
      },
      {
        element: '[data-tour="cash-content"]',
        title: 'Saldos separados por moneda',
        description:
          'Los bolívares y los dólares nunca se suman entre sí. Revisa efectivo esperado, pagos digitales y cualquier diferencia por separado.',
        side: 'top',
      },
    ],
  },

  customers: {
    id: 'customers',
    title: 'Clientes',
    summary: 'Directorio de clientes por cédula o RIF para facturación y trazabilidad.',
    quickTasks: [
      {
        id: 'cust-create',
        title: 'Cómo registrar un cliente nuevo',
        steps: [
          'Selecciona el tipo de documento: V (venezolano), E (extranjero), J (empresa), G (gobierno) o P (pasaporte).',
          'Escribe el número sin espacios ni guiones innecesarios y completa el nombre o razón social.',
        ],
        keywords: ['cliente', 'rif', 'cedula', 'registrar', 'crear'],
      },
    ],
    glossaryIds: ['doc_no_fiscal', 'iva'],
    tourSteps: [
      {
        element: '[data-tour="customers-header"]',
        title: 'Directorio de clientes',
        description:
          'Busca por nombre, cédula o RIF. Un cliente no puede duplicarse con el mismo tipo y número de documento.',
        side: 'bottom',
      },
    ],
  },

  catalog: {
    id: 'catalog',
    title: 'Catálogo de productos',
    summary:
      'Administra productos, categorías, códigos de barra, impuestos, precios Detal/Mayor e imágenes ligeras en WebP.',
    quickTasks: [
      {
        id: 'cat-pricing',
        title: 'Cómo definir precios Detal y Mayor',
        steps: [
          'Ingresa el precio Detal en USD (referencia comercial).',
          'Si vendes al mayor, configura el precio Mayor en USD y la cantidad mínima para activarlo.',
          'Mostra convierte automáticamente ambos precios a Bs según la tasa BCV activa.',
        ],
        roles: ['admin', 'supervisor'],
        keywords: ['precio', 'detal', 'mayor', 'producto', 'usd'],
      },
      {
        id: 'cat-tax',
        title: 'Elegir si un producto lleva IVA o es exento',
        steps: [
          'Al crear o editar un producto, selecciona su alícuota de impuesto (General 16%, Reducido 8% o Exento).',
          'Los productos exentos aparecerán marcados con (E) en el ticket.',
        ],
        roles: ['admin', 'supervisor'],
        keywords: ['iva', 'exento', 'impuesto', 'alicuota'],
      },
    ],
    glossaryIds: ['detal_mayor', 'iva', 'exento', 'margen_vs_recargo', 'tasa_bcv'],
    tourSteps: [
      {
        element: '[data-tour="catalog-header"]',
        title: 'Gestión de catálogo',
        description:
          'Cambia entre la lista de productos y las categorías. Los costos y márgenes solo son visibles para administradores.',
        side: 'bottom',
      },
    ],
  },

  inventory: {
    id: 'inventory',
    title: 'Inventario y Kardex',
    summary:
      'Controla existencias por almacén, entradas de mercancía, ajustes, traspasos y el historial inmutable de movimientos.',
    quickTasks: [
      {
        id: 'inv-adjust',
        title: 'Cómo corregir el stock tras un conteo físico',
        steps: [
          'Abre el ajuste de inventario para el producto y almacén.',
          'Indica la nueva cantidad contada físicamente y escribe el motivo (ej. «Conteo mensual»).',
          'El Kardex guarda la diferencia sin borrar el historial anterior.',
        ],
        roles: ['admin', 'supervisor'],
        keywords: ['ajuste', 'conteo', 'corregir', 'stock', 'inventario'],
      },
      {
        id: 'inv-transfer',
        title: 'Mover mercancía entre almacenes',
        steps: [
          'Usa la opción de traspaso, elige almacén origen y destino.',
          'La salida y la entrada se ejecutan juntas: o se guardan ambas o ninguna.',
        ],
        roles: ['admin', 'supervisor'],
        keywords: ['traspaso', 'almacen', 'deposito', 'mover'],
      },
    ],
    glossaryIds: ['kardex', 'stock_negativo', 'costo_historico'],
    tourSteps: [
      {
        element: '[data-tour="inventory-header"]',
        title: 'Existencias y Kardex',
        description:
          'Alterna entre existencias actuales (con alertas de bajo mínimo o negativos) y el Kardex completo de movimientos.',
        side: 'bottom',
      },
    ],
  },

  reports: {
    id: 'reports',
    title: 'Reportes gerenciales',
    summary:
      'Analiza cada factura (Flujo detallado) y las ganancias reales por producto usando el costo histórico en USD.',
    quickTasks: [
      {
        id: 'rep-export',
        title: 'Exportar a Excel / hoja de cálculo',
        steps: [
          'Elige el rango de fechas deseado y filtra por estado o terminal si lo necesitas.',
          'Pulsa exportar CSV: el archivo viene en UTF-8 compatible con Excel y protege contra fórmulas inseguras.',
        ],
        roles: ['admin'],
        keywords: ['exportar', 'csv', 'excel', 'reporte', 'descargar'],
      },
    ],
    glossaryIds: ['costo_historico', 'margen_vs_recargo', 'snapshot', 'base_imponible', 'igtf'],
    tourSteps: [
      {
        element: '[data-tour="reports-header"]',
        title: 'Reportes exclusivos de administración',
        description:
          'Cambia entre Flujo detallado (1 fila por factura con métodos separados) y Ganancias por producto. Todo se calcula con datos históricos congelados.',
        side: 'bottom',
      },
    ],
  },

  rates: {
    id: 'rates',
    title: 'Tasa BCV',
    summary:
      'Consulta la tasa oficial vigente USD/VES, sincronízala desde Internet o regístrala manualmente si estás offline.',
    quickTasks: [
      {
        id: 'rate-manual',
        title: 'Actualizar la tasa si no hay Internet',
        steps: [
          'Ingresa la tasa oficial del día con sus 4 decimales y la fecha de vigencia.',
          'Guarda el cambio: las ventas nuevas usarán esta tasa; las anteriores conservan su snapshot histórico.',
        ],
        roles: ['admin', 'supervisor'],
        keywords: ['tasa', 'bcv', 'manual', 'offline', 'sin internet', 'actualizar'],
      },
    ],
    glossaryIds: ['tasa_bcv', 'snapshot'],
    tourSteps: [
      {
        element: '[data-tour="rates-header"]',
        title: 'Historial inmutable de tasas',
        description:
          'Cada cambio desactiva la tasa anterior sin borrarla. Así siempre puedes auditar qué tasa rigió cada día.',
        side: 'bottom',
      },
    ],
  },

  settings: {
    id: 'settings',
    title: 'Configuración del negocio',
    summary:
      'Personaliza la identidad del comercio, parámetros fiscales (IVA e IGTF), terminales, usuarios y roles.',
    quickTasks: [
      {
        id: 'set-igtf',
        title: 'Cuándo activar el IGTF (3%)',
        steps: [
          'Activa el interruptor solo si tu comercio debe percibir IGTF sobre pagos en divisas.',
          'Verifica el porcentaje (por defecto 3,00%) y guarda. No afecta las ventas ya emitidas.',
        ],
        roles: ['admin'],
        keywords: ['igtf', 'activar', '3%', 'divisas', 'configurar'],
      },
      {
        id: 'set-users',
        title: 'Crear un cajero o supervisor',
        steps: [
          'Abre la pestaña Usuarios y asigna el rol correcto.',
          'Los cajeros no ven costos, márgenes ni reportes administrativos.',
        ],
        roles: ['admin'],
        keywords: ['usuario', 'cajero', 'supervisor', 'rol', 'permisos'],
      },
    ],
    glossaryIds: ['igtf', 'iva', 'exento', 'doc_no_fiscal'],
    tourSteps: [
      {
        element: '[data-tour="settings-header"]',
        title: 'Configuración marca blanca',
        description:
          'Ajusta datos del comercio, logotipo, impuestos, terminales y usuarios desde estas pestañas. Todo se lee dinámicamente desde la base de datos.',
        side: 'bottom',
      },
    ],
  },
};

export function getGlossaryTerm(id: string): HelpGlossaryTerm | undefined {
  return HELP_GLOSSARY.find((term) => term.id === id);
}

export function getScreenGuide(screenId: HelpScreenId): HelpScreenGuide {
  return HELP_GUIDES[screenId];
}

export function filterQuickTasksByRole(
  tasks: HelpQuickStep[],
  roleCode: UserRoleCode,
): HelpQuickStep[] {
  return tasks.filter((task) => !task.roles || task.roles.includes(roleCode));
}

export function filterTourStepsByRole(
  steps: HelpTourStep[],
  roleCode: UserRoleCode,
): HelpTourStep[] {
  return steps.filter((step) => !step.roles || step.roles.includes(roleCode));
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function searchGlossary(query: string): HelpGlossaryTerm[] {
  const q = normalize(query);
  if (!q) return HELP_GLOSSARY;
  return HELP_GLOSSARY.filter((entry) => {
    const haystack = normalize(
      `${entry.term} ${entry.short} ${entry.explanation} ${entry.example ?? ''} ${entry.keywords.join(' ')}`,
    );
    return haystack.includes(q);
  });
}

/**
 * Índice de búsqueda local reutilizable para el futuro asistente / chatbot (Fase 10).
 */
export function searchHelpCatalog(
  query: string,
  roleCode: UserRoleCode,
): {
  glossary: HelpGlossaryTerm[];
  tasks: Array<{ screenId: HelpScreenId; screenTitle: string; task: HelpQuickStep }>;
} {
  const q = normalize(query);
  const glossary = searchGlossary(q);
  const tasks: Array<{ screenId: HelpScreenId; screenTitle: string; task: HelpQuickStep }> = [];

  if (!q) return { glossary, tasks };

  for (const guide of Object.values(HELP_GUIDES)) {
    for (const task of filterQuickTasksByRole(guide.quickTasks, roleCode)) {
      const haystack = normalize(
        `${guide.title} ${task.title} ${task.steps.join(' ')} ${(task.keywords ?? []).join(' ')}`,
      );
      if (haystack.includes(q)) {
        tasks.push({ screenId: guide.id, screenTitle: guide.title, task });
      }
    }
  }

  return { glossary, tasks };
}
