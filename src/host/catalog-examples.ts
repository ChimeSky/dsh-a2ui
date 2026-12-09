import type { ComponentSpec } from '../shared/catalog.js'
import type { JsonValue } from '../shared/json.js'
import type { A2UIComponent } from '../shared/validate.js'

const SAMPLES: Record<string, Record<string, JsonValue>> = {
  Text: { text: 'hi' },
  Image: { url: 'https://example.com/a.png' },
  Icon: { name: 'check' },
  Video: { url: 'https://example.com/a.mp4' },
  AudioPlayer: { url: 'https://example.com/a.mp3' },
  Row: { children: ['leaf'] },
  Column: { children: ['leaf'] },
  List: { children: ['leaf'] },
  Card: { child: 'leaf' },
  Tabs: { tabs: [{ title: 'One', child: 'leaf' }] },
  Modal: { trigger: 'leaf', content: 'leaf' },
  Divider: {},
  Button: { child: 'leaf', action: { event: { name: 'go' } } },
  TextField: { label: 'Name' },
  CheckBox: { label: 'Agree', value: true },
  ChoicePicker: { options: [{ label: 'A', value: 'a' }], value: ['a'] },
  Slider: { label: 'Amount', min: 0, max: 10, value: 5 },
  DateTimeInput: { value: '', enableDate: true },
  Table: { columns: [{ key: 'a', label: 'A' }], rowFormat: 'array', rows: [[1], [null]] },
  BarChart: { categories: ['Q1'], series: [{ label: 'S', values: [1] }] },
  ParetoChart: { items: [{ label: 'A', value: 1 }] },
  RadarChart: { axes: ['Speed', 'Quality', 'Stability'], series: [{ values: [80, 90, 70] }] },
  Diagram: { nodes: [{ id: 'a', label: 'Start' }], edges: [] },
  Conditional: { when: true, children: ['leaf'] },
  Box: { children: ['leaf'], direction: 'column' },
  Grid: { children: ['leaf'], columns: 4 },
  SankeyChart: { nodes: [{ id: 'a', label: 'Source' }, { id: 'b', label: 'Destination' }], edges: [{ from: 'a', to: 'b', value: 1 }] },
  BoxPlot: { series: [{ values: [0, 2, 3, 10] }] },
  Histogram: { values: [0, 1, 1, 2], bins: 2 },
  LineChart: { categories: ['Q1'], series: [{ label: 'S', values: [1] }] },
  PieChart: { slices: [{ label: 'A', value: 1 }] },
  Stat: { label: 'Revenue', value: 100 },
  Progress: { value: 40 },
  Plot: { plots: [{ kind: 'scatter', points: [[0, 1], [1, 2, 3]] }] },
  Section: { title: 'Details', children: ['leaf'] },
  Heatmap: { rowLabels: ['Row'], columnLabels: ['Column'], values: [[0]] },
  Timeline: { events: [{ when: 'Today', title: 'Release' }] },
  FramePlayer: { frames: [{ items: [{ value: 1 }] }] },
}

export function componentExample(spec: ComponentSpec): A2UIComponent[] {
  const sample = SAMPLES[spec.name]
  if (!sample) throw new Error('Missing example for ' + spec.name)
  const root = { id: 'root', component: spec.name, ...sample }
  return spec.childStyle === 'none' ? [root] : [root, { id: 'leaf', component: 'Text', text: 'Example' }]
}

function recipe(summary: string, surfaceId: string, components: A2UIComponent[], dataModel: JsonValue = {}) {
  return { summary, args: { presentation: 'compact', messages: [{ version: '1.0', createSurface: { surfaceId, components, dataModel } }] } }
}

const cost = { '@call': 'compute', args: { expression: 'count * 2', variables: { count: { '@path': '/count' } } } }

export const CATALOG_RECIPES: Readonly<Record<string, ReturnType<typeof recipe>>> = {
  overview: recipe('Compare key metrics in a responsive grid.', 'metrics', [
    { id: 'root', component: 'Grid', columns: 2, children: ['revenue', 'orders'] },
    { id: 'revenue', component: 'Stat', label: 'Revenue', value: 1200, unit: 'USD', appearance: 'plain' },
    { id: 'orders', component: 'Stat', label: 'Orders', value: 24, appearance: 'plain' },
  ]),
  'filter-table': recipe('Compare options with local search and a score filter.', 'comparison', [
    { id: 'root', component: 'Table', columns: [{ key: 'name', label: 'Plan' }, { key: 'score', label: 'Score', format: 'number' }],
      rowFormat: 'array', rows: [['Basic', 75], ['Plus', 90]],
      search: true, filters: [{ column: 'score', kind: 'range' }] },
  ]),
  'slider-plot': recipe('Change a function parameter locally with a bound slider.', 'plot-lab', [
    { id: 'root', component: 'Column', children: ['coefficient', 'curve'] },
    { id: 'coefficient', component: 'Slider', label: 'Scale', min: 0.5, max: 2, value: { '@path': '/a' } },
    { id: 'curve', component: 'Plot', plots: [{ expression: 'a*x^2' }], variables: { a: { '@path': '/a' } }, xMin: -2, xMax: 2, yMin: 0, yMax: 8 },
  ], { a: 1 }),
  calculator: recipe('Calculate a budget total and show a conditional warning.', 'calculator', [
    { id: 'root', component: 'Column', children: ['count', 'cost', 'over'] },
    { id: 'count', component: 'Slider', label: 'Units', min: 0, max: 10, steps: 10, value: { '@path': '/count' } },
    { id: 'cost', component: 'Stat', label: 'Cost', value: cost, unit: 'USD' },
    { id: 'over', component: 'Conditional', when: { op: 'gt', left: cost, right: 10 }, children: ['warning'] },
    { id: 'warning', component: 'Text', text: 'Over budget' },
  ], { count: 3 }),
}
