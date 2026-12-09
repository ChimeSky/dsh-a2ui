export const A2UI_SETTINGS_NAMESPACE = 'dsh-a2ui'
export const GENERATION_MODES = ['default', 'economy', 'balanced', 'rich'] as const
export type GenerationMode = (typeof GENERATION_MODES)[number]

export const CAPABILITY_LABELS = {
  charts: 'charts',
  diagrams: 'diagrams and timelines',
  calculations: 'computed fields and conditional display',
  forms: 'forms and agent submissions',
  animation: 'animation',
  tableFilters: 'table search and filters',
} as const

export const PREFERENCE_SWITCHES = [
  'charts', 'diagrams', 'calculations', 'forms', 'animation', 'tableFilters', 'dataExport',
] as const
