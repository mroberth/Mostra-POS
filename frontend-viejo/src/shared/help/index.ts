export { HelpDrawer, type HelpDrawerProps } from './HelpDrawer';
export { HelpTip, type HelpTipProps } from './HelpTip';
export {
  HELP_GLOSSARY,
  HELP_GUIDES,
  filterQuickTasksByRole,
  filterTourStepsByRole,
  getGlossaryTerm,
  getScreenGuide,
  searchGlossary,
  searchHelpCatalog,
} from './catalog';
export { getSeenTours, hasSeenTour, markTourSeen } from './tourStorage';
export { useGuidedTour, type UseGuidedTourOptions } from './useGuidedTour';
export type {
  HelpGlossaryTerm,
  HelpQuickStep,
  HelpScreenGuide,
  HelpScreenId,
  HelpShortcut,
  HelpTourStep,
  UserRoleCode,
} from './types';
