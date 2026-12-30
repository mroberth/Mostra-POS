import type {
  HelpFaqCategory,
  HelpFaqItem,
  HelpGlossaryTerm,
  HelpRole,
  HelpScreenGuide,
  HelpScreenId,
  HelpShortcutItem,
} from './types';

export const FAQ_CATEGORY_LABELS: Record<HelpFaqCategory | 'all', string> = {
  all: 'Todas',
  cobrar: 'Cobrar',
  cuadre: 'Cuadre',
  inventario: 'Inventario',
  creditos: 'Créditos',
  sistema: 'Sistema',
  general: 'General',
};

export function resolveHelpScreenId(pathname: string): HelpScreenId {
  if (pathname === '/login') return 'login';
  if (pathname === '/elegir-modo') return 'elegir-modo';
  if (pathname === '/configurar') return 'configurar';
  if (pathname === '/diagnostico') return 'diagnostico';
  if (pathname === '/caja' || pathname.startsWith('/caja/')) return 'caja';
  if (pathname === '/gestion' || pathname === '/gestion/resumen') return 'resumen';
  if (pathname === '/gestion/cuadre') return 'cuadre';
  if (pathname === '/gestion/ventas') return 'ventas';
  if (pathname === '/gestion/productos') return 'productos';
  if (pathname === '/gestion/movimientos') return 'movimientos';
  if (pathname === '/gestion/compras') return 'compras';
  if (pathname === '/gestion/clientes') return 'clientes';
  if (pathname === '/gestion/creditos') return 'creditos';
  if (pathname === '/gestion/reportes') return 'reportes';
  if (pathname === '/gestion/tasa-bcv') return 'tasa-bcv';
  if (pathname === '/gestion/configuracion') return 'configuracion';
  return 'resumen';
}

export function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const HELP_SCREEN_GUIDES: Record<HelpScreenId, HelpScreenGuide> = {
  login: {
    screenId: 'login',
    title: 'Inicio de sesión',
    summary: 'Accede con tu usuario y contraseña o usa el cambio rápido por PIN en caja.',
    roles: ['cajero', 'admin', 'soporte'],
    steps: [
      'Verifica abajo a la izquierda que el servidor local aparezca en línea y revisa la tasa BCV vigente.',
      'Escribe tu usuario y contraseña para entrar. Si eres administrador, luego elegirás entre Caja y Gestión.',
      'Los cajeros recientes aparecen debajo del formulario para cambiar de turno usando solo su clave o PIN.',
    ],
    tourSteps: [
      {
        id: 'login-form',
        target: '[data-tour="login-form"]',
        title: 'Acceso al sistema',
        description:
          'Ingresa tu usuario y contraseña. Cada turno queda registrado a nombre del operador para que el cuadre sea exacto.',
        side: 'left',
      },
      {
        id: 'login-pin',
        target: '[data-tour="login-pin"]',
        title: 'Cambio rápido de turno',
        description:
          'Cuando un cajero ya inició sesión en este equipo, su chip queda disponible aquí para entrar rápido con su clave o PIN.',
        side: 'top',
      },
      {
        id: 'login-status',
        target: '[data-tour="login-status"]',
        title: 'Estado del servidor y tasa BCV',
        description:
          'Confirma que la red local está activa y muestra la tasa BCV que usarán las ventas de hoy.',
        side: 'top',
      },
    ],
    route: '/login',
  },
  'elegir-modo': {
    screenId: 'elegir-modo',
    title: 'Selector de modo',
    summary: 'Solo para administradores: elige si quieres facturar en Caja o administrar en Gestión.',
    roles: ['admin'],
    steps: [
      'Abre Caja (POS) si vas a vender o cobrar directamente desde este equipo.',
      'Abre Gestión para revisar cuadres, ajustar productos, ver ventas en vivo o cambiar la tasa BCV.',
      'Puedes tener Caja y Gestión abiertos en pestañas distintas al mismo tiempo.',
    ],
    tourSteps: [
      {
        id: 'mode-pos',
        target: '[data-tour="mode-pos"]',
        title: 'Caja (POS)',
        description:
          'Pantalla rápida para escáner, cobro mixto en $ y Bs. e impresión de tickets, sin menús administrativos.',
        side: 'bottom',
      },
      {
        id: 'mode-gestion',
        target: '[data-tour="mode-gestion"]',
        title: 'Gestión',
        description:
          'Panel administrativo completo: resumen en vivo, cuadre de caja, inventario, compras, clientes y configuración.',
        side: 'bottom',
      },
    ],
    route: '/elegir-modo',
  },
  caja: {
    screenId: 'caja',
    title: 'Caja (POS)',
    summary: 'Busca o escanea productos, arma el ticket y cobra en $ o Bs. sin salir de esta pantalla.',
    roles: ['cajero', 'admin'],
    steps: [
      'Escanea el código de barras o presiona F2 para buscar por nombre o código.',
      'Toca un producto para sumarlo al ticket. Con clic derecho (o manteniendo presionado en pantalla táctil) ves su foto y precio Mayor.',
      'Usa F10 si la venta va a precio Mayor, F4 para asignar cliente y F6 para dejar un ticket en espera.',
      'Presiona F8 (o el botón Cobrar) para registrar pagos mixtos, calcular el IGTF si aplica y ver el vuelto sugerido.',
    ],
    tourSteps: [
      {
        id: 'pos-search',
        target: '[data-tour="pos-search"]',
        title: 'Buscar o escanear producto',
        description:
          'Escribe el nombre o usa el lector de código de barras. Presiona <kbd>F2</kbd> en cualquier momento para volver aquí al instante.',
        side: 'bottom',
      },
      {
        id: 'pos-price-mode',
        target: '[data-tour="pos-price-mode"]',
        title: 'Detal o Mayor',
        description:
          'Cambia la tarifa de la venta completa entre precio Detal y Mayor usando <kbd>F10</kbd>.',
        side: 'bottom',
      },
      {
        id: 'pos-grid',
        target: '[data-tour="pos-grid"]',
        title: 'Catálogo rápido',
        description:
          'Toca un producto para agregarlo. Haz clic derecho (o mantén presionado en táctil) para ver la <strong>foto ampliada</strong> y sus precios.',
        side: 'right',
      },
      {
        id: 'pos-customer',
        target: '[data-tour="pos-customer"]',
        title: 'Cliente del ticket',
        description:
          'Por defecto vende a Consumidor final. Pulsa <kbd>F4</kbd> para buscar o crear un cliente por cédula/RIF.',
        side: 'left',
      },
      {
        id: 'pos-bcv',
        target: '[data-tour="pos-bcv"]',
        title: 'Tasa BCV vigente',
        description:
          'Muestra el valor oficial usado para convertir cada monto a bolívares. Si cambia mientras cobras, no altera ventas anteriores.',
        side: 'bottom',
      },
      {
        id: 'pos-totals',
        target: '[data-tour="pos-totals"]',
        title: 'Totales fijos',
        description:
          'Subtotal, IVA y total en $ y Bs. siempre visibles. El <strong>IGTF (3% divisas)</strong> solo se suma al pagar en moneda extranjera.',
        side: 'left',
      },
      {
        id: 'pos-charge',
        target: '[data-tour="pos-charge"]',
        title: 'Cobrar venta',
        description:
          'Pulsa <kbd>F8</kbd> o este botón para abrir el cobro mixto (Efectivo, Pago Móvil, Punto, Zelle, Biopago) y recibir la sugerencia de vuelto.',
        side: 'top',
      },
    ],
    route: '/caja',
  },
  resumen: {
    screenId: 'resumen',
    title: 'Resumen en vivo',
    summary: 'Vista general del día: ventas en $ y Bs., métodos de pago, cajas abiertas y alertas.',
    roles: ['admin'],
    steps: [
      'Revisa el indicador "En vivo" arriba a la derecha para saber hace cuánto se actualizó.',
      'Observa qué cajas están abiertas y cuánto lleva vendido cada turno sin interrumpir a los cajeros.',
      'Desde la barra lateral accede directo a cualquier módulo o abre Caja (POS) en otra pestaña.',
    ],
    tourSteps: [
      {
        id: 'gestion-nav',
        target: '[data-tour="gestion-nav"]',
        title: 'Navegación de Gestión',
        description:
          'Todos los módulos están agrupados en <strong>Operación</strong>, <strong>Inventario</strong>, <strong>Comercial</strong> y <strong>Sistema</strong>.',
        side: 'right',
      },
      {
        id: 'gestion-live',
        target: '[data-tour="gestion-live"]',
        title: 'Sincronización en vivo',
        description:
          'Pulsa aquí si quieres actualizar al instante las ventas, cajas abiertas y tasa BCV desde la red local.',
        side: 'bottom',
      },
      {
        id: 'gestion-bcv',
        target: '[data-tour="gestion-bcv"]',
        title: 'Tasa BCV del día',
        description:
          'Haz clic en este chip para actualizar la tasa BCV, registrar un valor manual sin internet o revisar IVA e IGTF.',
        side: 'bottom',
      },
      {
        id: 'gestion-open-pos',
        target: '[data-tour="gestion-open-pos"]',
        title: 'Abrir Caja en otra pestaña',
        description:
          'Puedes atender una venta en <strong>Caja (POS)</strong> sin perder de vista la pantalla de Gestión.',
        side: 'top',
      },
    ],
    route: '/gestion/resumen',
  },
  cuadre: {
    screenId: 'cuadre',
    title: 'Cuadre de caja (Corte X / Cierre Z)',
    summary: 'Compara el efectivo real en gaveta ($ y Bs. por separado) y las referencias electrónicas.',
    roles: ['admin'],
    steps: [
      'Selecciona la caja o turno que deseas revisar.',
      'Registra ingresos o egresos manuales (ej. pago de hielo o fondo de sencillo) para que el saldo esperado sea real.',
      'Emite un Corte X para revisar a mitad del día sin cerrar, o un Cierre Z al finalizar el turno.',
      'Nunca mezcles dólares y bolívares al contar: cada gaveta se cuadra por separado.',
    ],
    tourSteps: [
      {
        id: 'gestion-main',
        target: '[data-tour="gestion-main"]',
        title: 'Cuadre por gaveta separada',
        description:
          'Aquí ves el saldo esperado en <strong>USD</strong> y en <strong>Bs.</strong> por separado, además del total por Pago Móvil, Punto y Zelle.',
        side: 'top',
      },
      {
        id: 'gestion-nav',
        target: '[data-tour="gestion-nav"]',
        title: 'Ir a Ventas o Reportes',
        description:
          'Si detectas una diferencia, puedes revisar el detalle de tickets en <strong>Ventas</strong> o descargar el resumen en <strong>Reportes</strong>.',
        side: 'right',
      },
    ],
    route: '/gestion/cuadre',
  },
  ventas: {
    screenId: 'ventas',
    title: 'Ventas y devoluciones',
    summary: 'Consulta tickets emitidos, reimprime comprobantes o registra devoluciones y notas de crédito.',
    roles: ['admin'],
    steps: [
      'Filtra por fecha, cajero o estado para ubicar un ticket rápidamente.',
      'Abre una venta para revisar sus líneas, pagos recibidos y la tasa BCV exacta guardada ese día.',
      'Si el cliente devuelve un producto, usa la opción de devolución para regresar la existencia al inventario.',
    ],
    tourSteps: [
      {
        id: 'gestion-main',
        target: '[data-tour="gestion-main"]',
        title: 'Historial inmutable de ventas',
        description:
          'Cada ticket conserva el precio, costo y <strong>tasa BCV del momento</strong> en que se cobró. Cambiar la tasa hoy no altera ventas pasadas.',
        side: 'top',
      },
    ],
    route: '/gestion/ventas',
  },
  productos: {
    screenId: 'productos',
    title: 'Productos e inventario',
    summary: 'Administra códigos, fotos, precios Detal/Mayor, costos y alertas de existencia.',
    roles: ['admin'],
    steps: [
      'Crea productos con su código de barras, categoría, impuesto (IVA) y precios Detal y Mayor en USD.',
      'El costo en USD solo es visible para administradores y permite calcular el margen real.',
      'Sube una foto desde el navegador: Mostra la optimiza automáticamente para que Caja cargue rápido en red local.',
      'Define el mínimo de alerta para ver el aviso "Por agotarse" antes de quedarte sin mercancía.',
    ],
    tourSteps: [
      {
        id: 'gestion-main',
        target: '[data-tour="gestion-main"]',
        title: 'Catálogo de productos',
        description:
          'Aquí controlas precios Detal/Mayor, costos (solo admin), códigos y alertas de <strong>Por agotarse</strong> o <strong>Sin existencia</strong>.',
        side: 'top',
      },
    ],
    route: '/gestion/productos',
  },
  movimientos: {
    screenId: 'movimientos',
    title: 'Movimientos de inventario',
    summary: 'Registro exacto de cada entrada, salida, venta, devolución y ajuste manual de mercancía.',
    roles: ['admin'],
    steps: [
      'Cada vez que vendes o registras una compra, el movimiento se anota automáticamente.',
      'Si necesitas corregir un conteo físico o merma, registra un ajuste indicando el motivo.',
      'Filtra por producto o tipo de movimiento para rastrear cualquier diferencia de existencia.',
    ],
    tourSteps: [
      {
        id: 'gestion-main',
        target: '[data-tour="gestion-main"]',
        title: 'Trazabilidad de existencias',
        description:
          'Revisa quién, cuándo y por qué cambió la existencia de cada producto. Nunca se borra el historial.',
        side: 'top',
      },
    ],
    route: '/gestion/movimientos',
  },
  compras: {
    screenId: 'compras',
    title: 'Compras y proveedores',
    summary: 'Registra facturas de proveedores para sumar mercancía al inventario y actualizar costos.',
    roles: ['admin'],
    steps: [
      'Selecciona o registra el proveedor con su RIF y teléfono.',
      'Agrega los productos recibidos con su cantidad y costo unitario en USD.',
      'Al confirmar la compra, las existencias se suman solas en Movimientos de inventario.',
    ],
    tourSteps: [
      {
        id: 'gestion-main',
        target: '[data-tour="gestion-main"]',
        title: 'Entradas de mercancía',
        description:
          'Registrar tus facturas aquí mantiene actualizados tanto tu <strong>inventario</strong> como los <strong>costos reales</strong> del negocio.',
        side: 'top',
      },
    ],
    route: '/gestion/compras',
  },
  clientes: {
    screenId: 'clientes',
    title: 'Clientes',
    summary: 'Guarda los datos fiscales (cédula/RIF) y teléfonos de tus clientes frecuentes.',
    roles: ['admin'],
    steps: [
      'Elige el tipo de documento (V, E, J, G, P) e ingresa solo los números.',
      'Guarda el teléfono con su operadora (0412, 0414, 0416, 0422, 0424 o 0426) para evitar duplicados.',
      'Una vez registrado, podrás asignarlo en Caja con F4 o darle crédito.',
    ],
    tourSteps: [
      {
        id: 'gestion-main',
        target: '[data-tour="gestion-main"]',
        title: 'Directorio de clientes',
        description:
          'Los clientes guardados aquí aparecen de inmediato en <strong>Caja (<kbd>F4</kbd>)</strong> y en <strong>Créditos y abonos</strong>.',
        side: 'top',
      },
    ],
    route: '/gestion/clientes',
  },
  creditos: {
    screenId: 'creditos',
    title: 'Créditos y abonos',
    summary: 'Controla ventas fiadas en USD y cobra abonos parciales o totales a la tasa BCV del día.',
    roles: ['admin'],
    steps: [
      'Cada saldo pendiente se lleva indexado en USD para proteger el valor del negocio.',
      'Cuando el cliente paga una parte, pulsa "Cobrar abono" y selecciona el método de pago.',
      'El sistema calcula el equivalente en bolívares con la tasa BCV vigente del día del abono.',
    ],
    tourSteps: [
      {
        id: 'gestion-main',
        target: '[data-tour="gestion-main"]',
        title: 'Cuentas pendientes y abonos',
        description:
          'Revisa vencimientos y registra pagos parciales en $ o Bs. sin perder el saldo exacto adeudado.',
        side: 'top',
      },
    ],
    route: '/gestion/creditos',
  },
  reportes: {
    screenId: 'reportes',
    title: 'Reportes',
    summary: 'Consulta resúmenes por período, métodos de pago y ganancias para exportar o imprimir.',
    roles: ['admin'],
    steps: [
      'Elige el rango de fechas que necesitas analizar.',
      'Revisa las ventas separadas por moneda y método de pago.',
      'Exporta los datos si deseas compartirlos con tu contador.',
    ],
    tourSteps: [
      {
        id: 'gestion-main',
        target: '[data-tour="gestion-main"]',
        title: 'Informes del negocio',
        description:
          'Combina ventas, costos y métodos de cobro en un período para tomar decisiones con cifras reales.',
        side: 'top',
      },
    ],
    route: '/gestion/reportes',
  },
  'tasa-bcv': {
    screenId: 'tasa-bcv',
    title: 'Tasa BCV e impuestos',
    summary: 'Actualiza el dólar oficial (automático o manual sin internet) y activa/desactiva IVA e IGTF.',
    roles: ['admin'],
    steps: [
      'Usa "Consultar BCV" cuando tengas internet o ingresa la tasa manualmente si estás offline.',
      'Todas las cajas en la red local reciben la nueva tasa en segundos.',
      'Activa o desactiva el IGTF (3% divisas) según corresponda a tu comercio; solo se cobra sobre pagos en moneda extranjera.',
    ],
    tourSteps: [
      {
        id: 'gestion-bcv',
        target: '[data-tour="gestion-bcv"]',
        title: 'Sincronización automática',
        description:
          'La tasa guardada aquí se actualiza en la barra superior de <strong>Gestión</strong> y en todas las <strong>Cajas</strong> conectadas.',
        side: 'bottom',
      },
      {
        id: 'gestion-main',
        target: '[data-tour="gestion-main"]',
        title: 'Respaldo manual e impuestos',
        description:
          'Si cae internet puedes cargar la tasa del día a mano. También controlas aquí el switch de <strong>IVA</strong> e <strong>IGTF (3% divisas)</strong>.',
        side: 'top',
      },
    ],
    route: '/gestion/tasa-bcv',
  },
  configuracion: {
    screenId: 'configuracion',
    title: 'Configuración',
    summary: 'Personaliza el nombre, logo, RIF, impresora, cajas (terminales) y usuarios.',
    roles: ['admin'],
    steps: [
      'Carga el logo y los datos fiscales de tu comercio para que aparezcan en el login y los tickets.',
      'Administra usuarios y roles: cajero solo entra a Caja; admin tiene acceso completo.',
      'Configura si deseas usar cuadre ciego de caja o redondeo práctico en efectivo Bs.',
    ],
    tourSteps: [
      {
        id: 'gestion-main',
        target: '[data-tour="gestion-main"]',
        title: 'Ajustes de la tienda',
        description:
          'Todo lo propio de tu comercio (logo, RIF, usuarios, terminales e impresora) vive en esta sección.',
        side: 'top',
      },
    ],
    route: '/gestion/configuracion',
  },
  diagnostico: {
    screenId: 'diagnostico',
    title: 'Diagnóstico del sistema',
    summary: 'Consola técnica aislada para revisar estado del servidor y registros de error.',
    roles: ['soporte'],
    steps: [
      'Revisa el estado de conexión con la base de datos y el registro de errores recientes.',
      'Esta cuenta no tiene acceso a ventas, precios ni datos de clientes.',
    ],
    tourSteps: [],
    route: '/diagnostico',
  },
  configurar: {
    screenId: 'configurar',
    title: 'Asistente inicial',
    summary: 'Configuración guiada de primera vez: datos del comercio, tasa BCV, administrador y caja.',
    roles: ['admin', 'cajero', 'soporte'],
    steps: [
      'Completa los 5 pasos en orden. Puedes cargar el logo del negocio ahora o luego en Configuración.',
      'Al terminar, el asistente se bloquea por seguridad para evitar cambios accidentales.',
    ],
    tourSteps: [],
    route: '/configurar',
  },
};

export const HELP_FAQS: HelpFaqItem[] = [
  {
    id: 'faq-cobro-mixto',
    question: '¿Cómo cobro si el cliente paga una parte en $ y otra en Bs.?',
    answer:
      'En Caja puedes combinar varios métodos de pago en la misma venta (por ejemplo, efectivo USD + Pago Móvil o Punto de venta).',
    steps: [
      'Con productos en el ticket, presiona F8 o toca "Cobrar".',
      'Elige el primer método (ej. Efectivo USD), escribe el monto recibido y agrégalo.',
      'El sistema te muestra cuánto falta en $ y Bs. Elige el segundo método (ej. Pago Móvil), agrega el resto y confirma.',
    ],
    category: 'cobrar',
    synonyms: ['mixto', 'dos metodos', 'dolares y bolivares', 'pago movil', 'divisas', 'zelle', 'punto', 'cobrar', 'pagar'],
    roles: ['cajero', 'admin'],
    screenId: 'caja',
    focusTarget: '[data-tour="pos-charge"]',
    navigateTo: '/caja',
    navigateLabel: 'Ir a Caja',
    example: 'Total $10,00 → Recibes $5,00 en efectivo + el resto en Pago Móvil Bs. a tasa BCV.',
  },
  {
    id: 'faq-vuelto',
    question: '¿Cómo sé cuánto vuelto dar en dólares y bolívares?',
    answer:
      'Al registrar un pago mayor al total, el modal de cobro calcula el exceso y te sugiere combinaciones prácticas de vuelto según el efectivo disponible en caja.',
    steps: [
      'Ingresa el billete real que entregó el cliente (ej. $20,00).',
      'Mira el bloque verde "Vuelto a entregar" y toca una de las sugerencias.',
      'Verifica físicamente lo entregado antes de confirmar la venta.',
    ],
    category: 'cobrar',
    synonyms: ['vuelto', 'cambio', 'sobra', 'billete grande', 'redondeo', 'efectivo'],
    roles: ['cajero', 'admin'],
    screenId: 'caja',
    focusTarget: '[data-tour="pos-totals"]',
    navigateTo: '/caja',
    navigateLabel: 'Ir a Caja',
    example: 'Total $13,50 y te pagan con $20,00 → Vuelto $6,50 (ej. $5,00 + equivalente de $1,50 en Bs.).',
  },
  {
    id: 'faq-igtf',
    question: '¿Cuándo se cobra el IGTF (3% divisas)?',
    answer:
      'El IGTF solo se calcula sobre la porción pagada en moneda extranjera (Efectivo USD, Zelle u otra divisa) cuando la tienda tiene el impuesto activado. Los pagos en bolívares no pagan IGTF.',
    category: 'cobrar',
    synonyms: ['igtf', '3%', 'impuesto divisas', 'dolares', 'zelle', 'exento'],
    roles: ['cajero', 'admin'],
    screenId: 'tasa-bcv',
    navigateTo: '/gestion/tasa-bcv',
    navigateLabel: 'Ver Tasa e impuestos',
    example: 'Si el cliente paga $10,00 en efectivo USD, el 3% es $0,30 (total $10,30). Si paga en Bs., el IGTF es $0,00.',
  },
  {
    id: 'faq-detal-mayor',
    question: '¿Cómo cambio entre precio Detal y Mayor?',
    answer:
      'Puedes cambiar todo el ticket con el botón Detal / Mayor o presionando la tecla F10 desde Caja.',
    steps: [
      'Presiona F10 o toca "Mayor · F10" junto al buscador.',
      'Los precios de los productos que tengan tarifa al mayor se actualizan al instante.',
      'Antes de agregar un producto también puedes ver ambos precios abriendo su foto (clic derecho o mantener presionado).',
    ],
    category: 'cobrar',
    synonyms: ['detal', 'mayor', 'mayorista', 'tarifa', 'precio', 'descuento', 'f10'],
    roles: ['cajero', 'admin'],
    screenId: 'caja',
    focusTarget: '[data-tour="pos-price-mode"]',
    navigateTo: '/caja',
    navigateLabel: 'Ir a Caja',
  },
  {
    id: 'faq-ticket-espera',
    question: 'Un cliente fue a buscar más cosas, ¿cómo no pierdo su ticket?',
    answer:
      'Usa "En espera (F6)" para guardar temporalmente el carrito actual y seguir atendiendo al siguiente cliente en la fila.',
    steps: [
      'Presiona F6 o toca "Espera · F6".',
      'Guarda el ticket actual para dejar la pantalla limpia.',
      'Cuando regrese el cliente, vuelve a pulsar F6 y recupéralo con un clic.',
    ],
    category: 'cobrar',
    synonyms: ['espera', 'pausar', 'guardar ticket', 'cola', 'fila', 'f6', 'retomar'],
    roles: ['cajero', 'admin'],
    screenId: 'caja',
    focusTarget: '[data-tour="pos-held"]',
    navigateTo: '/caja',
    navigateLabel: 'Ir a Caja',
  },
  {
    id: 'faq-foto-producto',
    question: '¿Cómo veo la foto grande y los detalles de un producto en Caja?',
    answer:
      'Haz clic derecho sobre la tarjeta del producto, toca el ícono de lupa en la esquina o mantén presionado en pantalla táctil para abrir su ficha ampliada.',
    category: 'cobrar',
    synonyms: ['foto', 'imagen', 'zoom', 'ampliar', 'favorito', 'estrella', 'detalles', 'existencia'],
    roles: ['cajero', 'admin'],
    screenId: 'caja',
    focusTarget: '[data-tour="pos-grid"]',
    navigateTo: '/caja',
    navigateLabel: 'Ir a Caja',
  },
  {
    id: 'faq-tasa-bcv',
    question: '¿Qué pasa si se cae internet y necesito cambiar la tasa BCV?',
    answer:
      'Mostra sigue funcionando completo en red local. El administrador puede ingresar la tasa BCV manualmente en Gestión → Tasa BCV y se reflejará en todas las cajas al instante.',
    steps: [
      'Entra a Gestión → Tasa BCV.',
      'Ingresa el valor oficial del día en el bloque de respaldo manual y guarda.',
      'Las ventas ya emitidas no cambian porque guardaron la tasa de su momento.',
    ],
    category: 'sistema',
    synonyms: ['bcv', 'tasa', 'dolar', 'sin internet', 'offline', 'manual', 'cambio del dia'],
    roles: ['admin'],
    screenId: 'tasa-bcv',
    focusTarget: '[data-tour="gestion-bcv"]',
    navigateTo: '/gestion/tasa-bcv',
    navigateLabel: 'Ir a Tasa BCV',
  },
  {
    id: 'faq-sin-internet-caja',
    question: '¿Puedo seguir vendiendo si se va internet?',
    answer:
      'Sí. Mostra opera en tu red local (LAN). Mientras el servidor local y la caja estén encendidos en la misma red, puedes escanear, cobrar e imprimir sin internet.',
    category: 'sistema',
    synonyms: ['internet', 'offline', 'sin conexion', 'red local', 'lan', 'caido', 'servidor'],
    roles: ['cajero', 'admin'],
    screenId: 'caja',
    focusTarget: '[data-tour="pos-bcv"]',
  },
  {
    id: 'faq-cuadre-diferencia',
    question: '¿Qué hago si hay un faltante o sobrante en el cuadre de caja?',
    answer:
      'Verifica primero que no falte registrar un egreso (ej. pago en efectivo de un servicio o delivery), que no hayas mezclado billetes en $ con Bs. y revisa las referencias electrónicas.',
    steps: [
      'Abre Gestión → Cuadre de caja y separa el conteo de la gaveta USD y la gaveta Bs.',
      'Revisa los movimientos manuales del turno (ingresos y egresos).',
      'Compara Pago Móvil, Punto y Zelle contra el comprobante o cierre de lote del banco.',
    ],
    category: 'cuadre',
    synonyms: ['faltante', 'sobrante', 'diferencia', 'cuadre', 'arqueo', 'corte x', 'cierre z', 'gaveta'],
    roles: ['admin'],
    screenId: 'cuadre',
    navigateTo: '/gestion/cuadre',
    navigateLabel: 'Ir a Cuadre de caja',
  },
  {
    id: 'faq-corte-x-vs-z',
    question: '¿Cuál es la diferencia entre Corte X y Cierre Z?',
    answer:
      'El Corte X es una revisión parcial a mitad del turno: te muestra cuánto deberías tener sin cerrar la caja. El Cierre Z cierra definitivamente el turno y deja el reporte final guardado.',
    category: 'cuadre',
    synonyms: ['corte x', 'cierre z', 'parcial', 'final', 'cerrar turno', 'cerrar caja'],
    roles: ['admin'],
    screenId: 'cuadre',
    navigateTo: '/gestion/cuadre',
    navigateLabel: 'Ir a Cuadre de caja',
  },
  {
    id: 'faq-creditos-fiado',
    question: '¿Cómo registro una venta a crédito o cobro un abono?',
    answer:
      'Asigna primero el cliente (no puede ser Consumidor final). Cuando el cliente pague después, entra a Créditos y abonos y registra su pago parcial o total.',
    steps: [
      'En Gestión → Créditos y abonos ubica al cliente con saldo pendiente.',
      'Pulsa "Cobrar abono", indica el método y monto.',
      'El sistema descuenta el equivalente exacto en USD a la tasa BCV vigente ese día.',
    ],
    category: 'creditos',
    synonyms: ['fiado', 'credito', 'abono', 'deuda', 'pendiente', 'cuentas por cobrar', 'pagar despues'],
    roles: ['admin'],
    screenId: 'creditos',
    navigateTo: '/gestion/creditos',
    navigateLabel: 'Ir a Créditos y abonos',
  },
  {
    id: 'faq-inventario-sumar',
    question: 'Llegó mercancía nueva, ¿cómo la sumo al inventario?',
    answer:
      'Registra la factura del proveedor en Gestión → Compras. Esto suma las cantidades automáticamente y actualiza el historial en Movimientos de inventario.',
    steps: [
      'Ve a Gestión → Compras y elige el proveedor.',
      'Agrega cada producto con la cantidad recibida y su costo unitario en USD.',
      'Confirma la compra para que la existencia se refleje al instante en Caja.',
    ],
    category: 'inventario',
    synonyms: ['mercancia', 'compra', 'proveedor', 'sumar stock', 'entrada', 'reposicion', 'inventario'],
    roles: ['admin'],
    screenId: 'compras',
    navigateTo: '/gestion/compras',
    navigateLabel: 'Ir a Compras',
  },
  {
    id: 'faq-stock-bajo',
    question: '¿Por qué un producto aparece "Por agotarse" o "Sin existencia"?',
    answer:
      'Es una alerta preventiva cuando las unidades disponibles llegaron al mínimo configurado (Por agotarse) o a cero (Sin existencia). No bloquea una venta en caja si el producto realmente está en el mostrador.',
    category: 'inventario',
    synonyms: ['por agotarse', 'sin existencia', 'stock bajo', 'cero', 'alerta', 'negativo', 'vender igual'],
    roles: ['cajero', 'admin'],
    screenId: 'productos',
    navigateTo: '/gestion/productos',
    navigateLabel: 'Ir a Productos',
  },
  {
    id: 'faq-devolucion',
    question: '¿Cómo devuelvo o anulo un producto de una venta ya hecha?',
    answer:
      'Desde Gestión → Ventas abre el ticket original y ejecuta una devolución parcial o total. El sistema devuelve las unidades al inventario y deja constancia del movimiento.',
    category: 'cuadre',
    synonyms: ['devolucion', 'anular', 'nota de credito', 'equivocado', 'reembolso', 'reversar'],
    roles: ['admin'],
    screenId: 'ventas',
    navigateTo: '/gestion/ventas',
    navigateLabel: 'Ir a Ventas',
  },
];

export const HELP_GLOSSARY: HelpGlossaryTerm[] = [
  {
    id: 'gl-tasa-bcv',
    term: 'Tasa BCV',
    summary:
      'Valor oficial de referencia del dólar en bolívares. Cada venta guarda la tasa exacta del momento en que se cobró (cambiarla después no altera tickets pasados).',
    example: '$10,00 × Bs. 40,00 = Bs. 400,00',
    synonyms: ['bcv', 'dolar', 'cambio', 'oficial', 'snapshot'],
    roles: ['cajero', 'admin'],
  },
  {
    id: 'gl-igtf',
    term: 'IGTF (3% divisas)',
    summary:
      'Impuesto a las Grandes Transacciones Financieras. Si está activo, se suma únicamente al monto pagado en moneda extranjera (efectivo USD, Zelle, etc.), nunca sobre bolívares.',
    example: 'Pago $20,00 USD → IGTF 3% = $0,60 → Total $20,60',
    synonyms: ['igtf', '3%', 'divisas', 'impuesto'],
    roles: ['cajero', 'admin'],
  },
  {
    id: 'gl-base-imponible',
    term: 'Base imponible',
    summary: 'Monto de los productos sobre el cual se calcula el IVA antes de sumar el impuesto.',
    example: 'Producto $10,00 + IVA 16% ($1,60) → Base imponible: $10,00',
    synonyms: ['base', 'subtotal', 'iva', 'gravado'],
    roles: ['cajero', 'admin'],
  },
  {
    id: 'gl-iva',
    term: 'IVA (General / Exento)',
    summary:
      'Impuesto al Valor Agregado. Algunos productos llevan tasa general (16%), otros reducida y productos básicos suelen estar exentos (0%).',
    synonyms: ['iva', '16%', 'exento', 'reducido', 'impuesto'],
    roles: ['cajero', 'admin'],
  },
  {
    id: 'gl-detal-mayor',
    term: 'Detal / Mayor',
    summary:
      'Detal es el precio normal por unidad. Mayor es la tarifa preferencial para compras por volumen o clientes mayoristas.',
    synonyms: ['detal', 'mayor', 'tarifa', 'volumen'],
    roles: ['cajero', 'admin'],
  },
  {
    id: 'gl-movimientos',
    term: 'Movimientos de inventario',
    summary:
      'Historial cronológico de todo lo que entra y sale del depósito o tienda (ventas, compras, devoluciones y ajustes).',
    synonyms: ['kardex', 'movimientos', 'entradas', 'salidas', 'historial'],
    roles: ['admin'],
  },
  {
    id: 'gl-existencia',
    term: 'Por agotarse / Sin existencia',
    summary:
      'Avisos automáticos cuando un producto llega a su mínimo configurado o queda en cero. El sistema avisa sin trancar la atención en caja.',
    synonyms: ['stock bajo', 'agotado', 'minimo', 'negativo'],
    roles: ['cajero', 'admin'],
  },
  {
    id: 'gl-cuadre',
    term: 'Cuadre de caja (Corte X / Cierre Z)',
    summary:
      'Conteo físico del dinero y referencias al medio día (Corte X, sin cerrar) o al final del turno (Cierre Z, definitivo). Las gavetas USD y Bs. siempre se cuentan por separado.',
    synonyms: ['arqueo', 'corte x', 'cierre z', 'cuadre', 'gaveta'],
    roles: ['admin'],
  },
  {
    id: 'gl-cuadre-ciego',
    term: 'Cuadre ciego',
    summary:
      'Opción de control donde el cajero cuenta e ingresa lo que tiene en gaveta sin ver primero cuánto esperaba el sistema. Las diferencias se muestran al confirmar.',
    synonyms: ['ciego', 'ocultar esperado', 'seguridad'],
    roles: ['admin'],
  },
  {
    id: 'gl-creditos',
    term: 'Créditos y abonos',
    summary:
      'Ventas pendientes por cobrar (fiado). Se llevan en USD para mantener el valor y reciben abonos parciales en $ o Bs. a la tasa BCV del día.',
    synonyms: ['cuentas por cobrar', 'fiado', 'deuda', 'abonos'],
    roles: ['admin'],
  },
  {
    id: 'gl-costo-usd',
    term: 'Costo USD (solo admin)',
    summary:
      'Lo que te costó comprar una unidad al proveedor. Se oculta por seguridad a los cajeros y sirve para calcular tu ganancia real.',
    synonyms: ['costo', 'margen', 'ganancia', 'proveedor'],
    roles: ['admin'],
  },
  {
    id: 'gl-no-fiscal',
    term: 'Documento no fiscal',
    summary:
      'Comprobante interno o ticket térmico POS-80C de control de venta. Sirve de respaldo al cliente mientras no se conecte una impresora fiscal SENIAT.',
    synonyms: ['ticket', 'no fiscal', 'pos-80c', 'factura', 'seniat'],
    roles: ['cajero', 'admin'],
  },
];

export const HELP_SHORTCUTS: HelpShortcutItem[] = [
  { keys: 'F1', label: 'Abrir o cerrar este panel de ayuda', scope: 'Global', roles: ['cajero', 'admin', 'soporte'] },
  { keys: 'Esc', label: 'Cerrar ventana, ayuda o recorrido activo', scope: 'Global', roles: ['cajero', 'admin', 'soporte'] },
  { keys: 'F2', label: 'Buscar producto o enfocar lector de barras', scope: 'Caja (POS)', roles: ['cajero', 'admin'] },
  { keys: 'F4', label: 'Seleccionar o crear cliente', scope: 'Caja (POS)', roles: ['cajero', 'admin'] },
  { keys: 'F6', label: 'Ver o guardar tickets en espera', scope: 'Caja (POS)', roles: ['cajero', 'admin'] },
  { keys: 'F8', label: 'Abrir cobro mixto / confirmar venta', scope: 'Caja (POS)', roles: ['cajero', 'admin'] },
  { keys: 'F10', label: 'Alternar entre precio Detal y Mayor', scope: 'Caja (POS)', roles: ['cajero', 'admin'] },
];

export function filterByRole<T extends { roles: HelpRole[] }>(
  items: T[],
  role: HelpRole,
): T[] {
  return items.filter((item) => item.roles.includes(role));
}

export function searchFaqs(
  query: string,
  role: HelpRole,
  category: HelpFaqCategory | 'all',
): HelpFaqItem[] {
  const byRole = filterByRole(HELP_FAQS, role);
  const byCategory =
    category === 'all' ? byRole : byRole.filter((item) => item.category === category);

  const normalized = normalizeSearchText(query);
  if (!normalized) return byCategory;

  const tokens = normalized.split(' ').filter(Boolean);

  return byCategory
    .map((item) => {
      const haystackQuestion = normalizeSearchText(item.question);
      const haystackSynonyms = normalizeSearchText(item.synonyms.join(' '));
      const haystackBody = normalizeSearchText(
        `${item.answer} ${(item.steps ?? []).join(' ')} ${item.example ?? ''}`,
      );

      let score = 0;
      for (const token of tokens) {
        if (haystackQuestion.includes(token)) score += 4;
        else if (haystackSynonyms.includes(token)) score += 3;
        else if (haystackBody.includes(token)) score += 1;
        else return { item, score: -1 };
      }
      return { item, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
}

export function searchGlossary(query: string, role: HelpRole): HelpGlossaryTerm[] {
  const byRole = filterByRole(HELP_GLOSSARY, role);
  const normalized = normalizeSearchText(query);
  if (!normalized) return byRole;

  const tokens = normalized.split(' ').filter(Boolean);
  return byRole.filter((term) => {
    const haystack = normalizeSearchText(
      `${term.term} ${term.summary} ${term.example ?? ''} ${term.synonyms.join(' ')}`,
    );
    return tokens.every((token) => haystack.includes(token));
  });
}
