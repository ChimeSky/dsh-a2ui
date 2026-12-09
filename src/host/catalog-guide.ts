import { BASIC_FUNCTION_NAMES, COMPONENT_BY_NAME, COMPONENT_NAMES, describeCatalog, type ComponentSpec } from '../shared/catalog.js'
import { isPlainObject } from '../shared/json.js'
import { LIMITS } from '../shared/limits.js'
import { describeCheck } from '../shared/schema.js'
import { CATALOG_RECIPES, componentExample } from './catalog-examples.js'
import { componentEnabled, componentPolicy, disabledCapabilities, propertyEnabled, readPreferences, type Preferences } from './config.js'
import { validateToolArguments } from '../shared/validate.js'

export const MAX_CATALOG_SELECTIONS = 12

type FunctionName = (typeof BASIC_FUNCTION_NAMES)[number] | 'compute'

const FUNCTIONS: Record<FunctionName, string> = {
  required: '(value: JSON) → validation result. Checks that the input is present and nonempty.',
  regex: '(value: string, pattern: string) → validation result. Use a safe, bounded regex pattern.',
  length: '(value: string | array, min?: number, max?: number) → validation result. Tests input length.',
  numeric: '(value: number | numeric string, min?: number, max?: number) → validation result. Tests a finite number and optional bounds.',
  email: '(value: string) → validation result. Checks email syntax.',
  formatString: '(value: string) → string. Interpolate ${/path} or inline function calls.',
  formatNumber: '(value: number, decimals?: 0–6, grouping?: boolean) → locale-formatted string.',
  formatCurrency: '(value: number, currency: 3-letter code, decimals?: 0–6) → locale-formatted price.',
  formatDate: '(value: timestamp in ms | date string, format: string) → string. Example format: yyyy-MM-dd.',
  pluralize: '(value: number, zero?, one?, two?, few?, many?, other: string) → localized plural form.',
  openUrl: '(url: string) → local navigation action. Use in action.functionCall.',
  and: '(values: array) → boolean. True when every input is true or a valid check, with at least one input.',
  or: '(values: array) → boolean. True when any input is true or a valid check.',
  not: '(value: boolean | validation result) → boolean. Negates the result.',
  '@index': '(offset?: number) → the template index plus an optional offset.',
  compute: '(expression: literal math string, variables?: { name: number | @path | @call }) → finite number or unavailable. Extension catalog only. Declared variables can use nested calculations.',
}

const FUNCTION_NAMES = [...BASIC_FUNCTION_NAMES, 'compute'] as const

const COMPONENT_NOTES: Record<string, string> = {
  Table: 'Use objects keyed by column key, or rowFormat:"array" and one cell per declared column in order (null for missing cells). Filters name declared columns. Search and sort cover the first ' + LIMITS.maxTableRows + ' rows.',
  Slider: 'Bind value to a writable @path for updates shared with other components. steps is the count of equal intervals.',
  Plot: 'Function series require xMin < xMax. Scatter-only plots may omit both. Use [x,y], [x,y,size] (size ≥ 0) or {x,y,label?,size?}; points can bind to an array. variables maps math names to numbers, bindings or numeric calls; regression is scatter-only.',
  Conditional: 'when is a boolean, boolean @path, {op: eq/ne/lt/lte/gt/gte/includes, left, right}, {op: not, value}, or {op: and/or, values:[...]}. Only true shows the children.',
  BarChart: 'Use one value or null per category. Supported errorBars match the category count and bound the bar value. Error bars require unstacked vertical bars.',
  LineChart: 'Use one value or null per category. Keep zeros as numeric 0.',
  RadarChart: 'Use one numerical score or null per axis. All axes share the same min and max.',
  Diagram: 'Give both endpoints in nodes. Use mode "flow" for steps or "relationship" for connected entities.',
  SankeyChart: 'Use unique node IDs, declared endpoints, nonnegative flows and no cycles.',
  Heatmap: 'Use a row × column matrix, with null for missing cells. Set min and max together for a fixed scale.',
}

const PROPERTY_TYPES: Record<string, Record<string, string>> = {
  Plot: { variables: 'map of math variables to numbers, @path or @call | @path | @call' },
  Conditional: { when: 'boolean | @path | condition object' },
}

function catalogIndex(components: readonly string[], functions: readonly string[], recipes: readonly string[]): string {
  return [
    'A2UI 1.0 index. Query exact names with components, functions or recipes; detail "full" returns the complete reference.',
    'Components: ' + components.join(', '),
    'Functions: ' + functions.join(', '),
    'Recipes: ' + recipes.join(', '),
  ].join('\n')
}

function selections(value: unknown, field: string): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > MAX_CATALOG_SELECTIONS
    || value.some((item) => typeof item !== 'string' || item.trim() === '' || item.length > 64)) {
    throw new Error(field + ' must be an array of up to ' + MAX_CATALOG_SELECTIONS + ' nonempty names (max 64 characters each).')
  }
  return value.map((name: string) => name.trim())
}

function componentDetails(spec: ComponentSpec, brief: boolean, preferences: Preferences): string {
  const summary = spec.name === 'Button' && !preferences.forms ? 'A labelled button with a local action.' : spec.summary
  const header = 'Component ' + spec.name + ' [' + spec.origin + '] — ' + summary
  if (brief) return header
  const required = new Set(spec.required)
  const overrides = spec.name === 'Button' && !preferences.forms ? { action: '{ functionCall: @call }' } : PROPERTY_TYPES[spec.name]
  const props = Object.entries(spec.properties)
    .filter(([name]) => propertyEnabled(preferences, spec.name, name))
    .map(([name, check]) => '  ' + name + (required.has(name) ? '' : '?') + ': ' + (overrides?.[name] ?? describeCheck(check)))
  const notes = spec.name === 'Table' && !preferences.tableFilters
    ? 'Compact arrays follow declared column order. Use null for missing cells.'
    : COMPONENT_NOTES[spec.name]
  const example = componentExample(spec)
  if (spec.name === 'Button' && !preferences.forms) {
    example[0].action = { functionCall: { '@call': 'openUrl', args: { url: 'https://example.com/' } } }
  }
  return [header, ...props, ...(notes ? [notes] : []), 'Example components: ' + JSON.stringify(example)].join('\n')
}

function collect<T extends string>(
  requested: string[], known: readonly T[], available: readonly T[], describe: (name: T) => string, kind: string,
): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const query of requested) {
    const lower = query.toLowerCase()
    if (seen.has(lower)) continue
    seen.add(lower)
    const name = known.find((candidate) => candidate.toLowerCase() === lower)
    if (name === undefined) result.push('Unknown ' + kind + ' ' + JSON.stringify(query) + '.')
    else if (!available.includes(name)) result.push('Disabled ' + kind + ' ' + JSON.stringify(name) + ' in plugin settings.')
    else result.push(describe(name))
  }
  return result
}

export function catalogText(args: unknown, preferences = readPreferences()): string {
  const input = args ?? {}
  if (!isPlainObject(input)) throw new Error('Catalog query must be an object.')
  const { detail } = input
  if (detail !== undefined && detail !== 'index' && detail !== 'brief' && detail !== 'full') {
    throw new Error('Catalog detail must be "index", "brief" or "full".')
  }
  const components = selections(input.components, 'components')
  const functions = selections(input.functions, 'functions')
  const recipes = selections(input.recipes, 'recipes')
  const selected = components.length + functions.length + recipes.length
  if (selected > MAX_CATALOG_SELECTIONS) throw new Error('Query at most ' + MAX_CATALOG_SELECTIONS + ' catalog names at a time.')
  const enabledComponents = COMPONENT_NAMES.filter((name) => componentEnabled(preferences, name))
  const enabledFunctions = preferences.calculations ? FUNCTION_NAMES : BASIC_FUNCTION_NAMES
  const recipeNames = Object.keys(CATALOG_RECIPES)
  const policy = componentPolicy(preferences)
  const enabledRecipes = disabledCapabilities(preferences)
    ? recipeNames.filter((name) => validateToolArguments(CATALOG_RECIPES[name].args, policy).ok) : recipeNames
  if (selected === 0) {
    const hasSelectors = input.components !== undefined || input.functions !== undefined || input.recipes !== undefined
    return detail === 'index' || (hasSelectors && detail === undefined)
      ? catalogIndex(enabledComponents, enabledFunctions, enabledRecipes)
      : describeCatalog(detail === 'brief' ? 'brief' : 'full', {
        component: (name) => componentEnabled(preferences, name),
        property: (component, name) => propertyEnabled(preferences, component, name),
        compute: preferences.calculations,
        forms: preferences.forms,
      })
  }

  return [
    'A2UI 1.0 reference for selected names. Components are flat; supply id and component. ? marks optional fields.',
    ...(functions.length ? ['Call functions with {"@call":"name","args":{...}}.'] : []),
    ...collect(components, COMPONENT_NAMES, enabledComponents,
      (name) => componentDetails(COMPONENT_BY_NAME.get(name)!, detail === 'brief', preferences), 'component'),
    ...collect(functions, FUNCTION_NAMES, enabledFunctions, (name) => 'Function ' + name + FUNCTIONS[name], 'function'),
    ...collect(recipes, recipeNames, enabledRecipes, (name) => {
      const recipe = CATALOG_RECIPES[name]
      return 'Recipe ' + name + ' — ' + recipe.summary + '\nExample arguments: ' + JSON.stringify(recipe.args)
    }, 'recipe'),
  ].join('\n\n')
}
