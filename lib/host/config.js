import z from '@deepseek-ai/schemastery';
import { isPlainObject } from '../shared/json.js';
import { CAPABILITY_LABELS, GENERATION_MODES } from '../shared/preferences.js';
const enabled = (description) => z.boolean().default(true).description(description).volatile();
export const Config = z.object({
    generationMode: z.union([...GENERATION_MODES])
        .default('default').description('Generation mode: default follows autoRender; economy, balanced or rich.').volatile(),
    charts: enabled('Statistical charts, function plots and Sankey diagrams'),
    diagrams: enabled('Flowcharts, relationship diagrams and timelines'),
    calculations: enabled('Computed values and conditional display'),
    forms: enabled('Form inputs and submissions to the agent'),
    animation: enabled('Frame-based animations'),
    tableFilters: enabled('Table search and filters'),
    dataExport: enabled('CSV and JSON downloads for newly generated interfaces'),
    autoRender: z.boolean(),
    toolName: z.string(),
    sectionOrder: z.number(),
    muteSection: z.boolean(),
    catalogTool: z.boolean(),
});
function read(setting) {
    return setting !== null && typeof setting === 'object' && 'get' in setting ? setting.get() : setting;
}
export function readPreferences(config = {}) {
    const mode = read(config.generationMode);
    return {
        mode: mode === 'economy' || mode === 'balanced' || mode === 'rich' ? mode : config.autoRender === false ? 'economy' : 'balanced',
        charts: read(config.charts) !== false,
        diagrams: read(config.diagrams) !== false,
        calculations: read(config.calculations) !== false,
        forms: read(config.forms) !== false,
        animation: read(config.animation) !== false,
        tableFilters: read(config.tableFilters) !== false,
        dataExport: read(config.dataExport) !== false,
    };
}
const componentCaps = {
    BarChart: 'charts', LineChart: 'charts', PieChart: 'charts', Plot: 'charts',
    Heatmap: 'charts', ParetoChart: 'charts', RadarChart: 'charts',
    BoxPlot: 'charts', Histogram: 'charts', SankeyChart: 'charts',
    Diagram: 'diagrams', Timeline: 'diagrams',
    Conditional: 'calculations',
    TextField: 'forms', CheckBox: 'forms', ChoicePicker: 'forms', DateTimeInput: 'forms',
    FramePlayer: 'animation',
};
export function componentEnabled(preferences, name) {
    const capability = Object.hasOwn(componentCaps, name) ? componentCaps[name] : undefined;
    return capability === undefined || preferences[capability];
}
export function propertyEnabled(preferences, name, property) {
    return preferences.tableFilters || name !== 'Table' || (property !== 'search' && property !== 'filters');
}
export function disabledCapabilities(preferences) {
    return Object.keys(CAPABILITY_LABELS)
        .filter((key) => !preferences[key]).map((key) => CAPABILITY_LABELS[key]).join(', ');
}
export function componentPolicy(preferences) {
    return {
        allowCompute: preferences.calculations,
        check(component, path, issues) {
            const name = component.component;
            if (!componentEnabled(preferences, name)) {
                issues.push({ path: path + '/component', message: name + ' is disabled in plugin settings' });
            }
            if (name === 'Table' && !preferences.tableFilters) {
                if (component.search === true)
                    issues.push({ path: path + '/search', message: 'table search is disabled in plugin settings' });
                if (Array.isArray(component.filters) && component.filters.length > 0) {
                    issues.push({ path: path + '/filters', message: 'table filters are disabled in plugin settings' });
                }
            }
            if (!preferences.forms && isPlainObject(component.action) && Object.hasOwn(component.action, 'event')) {
                issues.push({ path: path + '/action/event', message: 'agent submissions are disabled in plugin settings' });
            }
        },
    };
}
