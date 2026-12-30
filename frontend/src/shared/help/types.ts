export type HelpRole = 'cajero' | 'admin' | 'soporte';

export type HelpScreenId =
  | 'login'
  | 'elegir-modo'
  | 'caja'
  | 'resumen'
  | 'cuadre'
  | 'ventas'
  | 'productos'
  | 'movimientos'
  | 'compras'
  | 'clientes'
  | 'creditos'
  | 'reportes'
  | 'tasa-bcv'
  | 'configuracion'
  | 'diagnostico'
  | 'configurar';

export type HelpTabId = 'screen' | 'faq' | 'glossary' | 'shortcuts';

export type HelpFaqCategory = 'general' | 'cobrar' | 'cuadre' | 'inventario' | 'creditos' | 'sistema';

export interface HelpTourStep {
  id: string;
  /** Selector CSS del elemento a resaltar (preferir [data-tour="..."]) */
  target: string;
  title: string;
  /** Texto breve en HTML seguro (solo <strong> y <kbd> propios del catálogo) */
  description: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
}

export interface HelpScreenGuide {
  screenId: HelpScreenId;
  title: string;
  summary: string;
  roles: HelpRole[];
  steps: string[];
  tourSteps: HelpTourStep[];
  /** Ruta principal si el usuario accede desde otra pantalla */
  route?: string;
}

export interface HelpFaqItem {
  id: string;
  question: string;
  answer: string;
  steps?: string[];
  category: HelpFaqCategory;
  synonyms: string[];
  roles: HelpRole[];
  /** Pantalla donde aplica la respuesta (permite botón "Mostrar en pantalla") */
  screenId?: HelpScreenId;
  /** Selector específico para resaltar solo esa zona (si existe) */
  focusTarget?: string;
  /** Ruta destino si está en otra pantalla */
  navigateTo?: string;
  navigateLabel?: string;
  example?: string;
}

export interface HelpGlossaryTerm {
  id: string;
  term: string;
  summary: string;
  example?: string;
  synonyms: string[];
  roles: HelpRole[];
}

export interface HelpShortcutItem {
  keys: string;
  label: string;
  scope: 'Caja (POS)' | 'Global';
  roles: HelpRole[];
}
