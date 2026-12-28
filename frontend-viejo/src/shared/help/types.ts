export type HelpScreenId =
  | 'login'
  | 'pos'
  | 'quotes'
  | 'cash'
  | 'customers'
  | 'catalog'
  | 'inventory'
  | 'reports'
  | 'rates'
  | 'settings';

export type UserRoleCode = 'admin' | 'supervisor' | 'cajero';

export interface HelpQuickStep {
  id: string;
  title: string;
  steps: string[];
  roles?: UserRoleCode[];
  keywords?: string[];
}

export interface HelpGlossaryTerm {
  id: string;
  term: string;
  short: string;
  explanation: string;
  example?: string;
  keywords: string[];
}

export interface HelpShortcut {
  keys: string;
  description: string;
}

export interface HelpTourStep {
  /** Valor del atributo data-tour="..." en el DOM */
  element: string;
  title: string;
  description: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  roles?: UserRoleCode[];
}

export interface HelpScreenGuide {
  id: HelpScreenId;
  title: string;
  summary: string;
  quickTasks: HelpQuickStep[];
  glossaryIds: string[];
  shortcuts?: HelpShortcut[];
  tourSteps: HelpTourStep[];
}
