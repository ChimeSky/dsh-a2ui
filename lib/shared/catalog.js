/**
 * The A2UI catalogs this plugin understands.
 *
 * `BASIC` mirrors the official v1.0 basic catalog
 * (`https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json`, 18
 * component types); `EXTENSION` adds the data-display components the DeepSeek
 * Harness integration needs and that the basic catalog does not define. Both
 * are ordinary A2UI catalogs addressed by `catalogId`, so a payload stays a
 * protocol payload rather than a private format.
 *
 * Every property below was taken from the official v1.0 schemas shipped in
 * `@a2ui/web_core@0.15.0` (`src/catalogs/basic/v1/components/basic_components.js`
 * and `src/v1_0/schema/common-types.js`), not from prose.
 */
import { action, arr, bindingOrCall, bool, childList, childRef, checkNestedCompute, isDataBinding, isFunctionCall, dynBool, dynNum, dynNumList, dynStr, dynStrList, dynValue, fail, knownFunctions, num, obj, oneOf, str, } from './schema.js';
import { LIMITS } from './limits.js';
import { isPlainObject } from './json.js';
import { plotPoints } from './plot-data.js';
import { checkArrayTableRows, tableRowsInput } from './table-data.js';
import { checkHeatmapScale, HEATMAP_SCALES, heatmapLabelInput, heatmapValueInput, timelineEventInput, errorRangeInput, paretoItemInput, checkRadarScale, radarAxisInput, radarScoreInput } from './display-data.js';
import { distributionSampleInput } from './distribution.js';
import { DIAGRAM_DIRECTIONS, DIAGRAM_MODES, diagramNodeInput, diagramEdgeInput } from './diagram.js';
import { sankeyNodeInput, sankeyEdgeInput } from './sankey.js';
import { COMPUTE_FUNCTION } from './compute.js';
import { checkCondition } from './conditional.js';
/** The official v1.0 basic catalog id. */
export const BASIC_CATALOG_ID = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';
/** This plugin's extension catalog id (basic components plus data display). */
export const EXTENSION_CATALOG_ID = 'dsh-a2ui/catalog/v1';
export const PROTOCOL_VERSION = '1.0';
const weight = num({ min: 0 });
/** `accessibility` block shared by every component. */
export const accessibilityValidator = obj({
    label: dynStr,
    description: dynStr,
    live: str({ enum: ['off', 'polite', 'assertive'] }),
    hidden: dynBool,
});
/** `metadata` block shared by every component. */
export const metadataValidator = obj({ extensions: obj({}, { strict: false }) });
const checks = arr(obj({ condition: bindingOrCall, message: str() }, { required: ['condition'] }), { max: LIMITS.maxChecks });
const justifyEnum = ['start', 'center', 'end', 'stretch', 'spaceAround', 'spaceBetween', 'spaceEvenly'];
const alignEnum = ['start', 'center', 'end', 'stretch'];
const layoutSpaces = ['none', 'sm', 'md', 'lg'];
/* ------------------------------------------------------------------ */
/* Official basic catalog                                              */
/* ------------------------------------------------------------------ */
const BASIC_COMPONENTS = [
    {
        name: 'Text',
        origin: 'basic',
        summary: 'A paragraph or caption. Supports **bold**, *italic* and `code` inline Markdown.',
        properties: {
            text: dynStr,
            variant: str({ enum: ['caption', 'body'] }),
            weight,
        },
        required: ['text'],
        childStyle: 'none',
    },
    {
        name: 'Image',
        origin: 'basic',
        summary: 'An image from an https URL or a data:image URI.',
        properties: {
            url: dynStr,
            description: dynStr,
            fit: str({ enum: ['contain', 'cover', 'fill', 'none', 'scaleDown'] }),
            variant: str({ enum: ['icon', 'avatar', 'smallFeature', 'mediumFeature', 'largeFeature', 'header'] }),
            weight,
        },
        required: ['url'],
        childStyle: 'none',
    },
    {
        name: 'Icon',
        origin: 'basic',
        summary: 'One glyph from the catalog icon set, a named SVG path, or a bound icon object.',
        properties: {
            name: oneOf([str(), obj({ svgPath: dynStr }), dynStr]),
            weight,
        },
        required: ['name'],
        childStyle: 'none',
    },
    {
        name: 'Video',
        origin: 'basic',
        summary: 'A video player for an https URL.',
        properties: { url: dynStr, posterUrl: dynStr, weight },
        required: ['url'],
        childStyle: 'none',
    },
    {
        name: 'AudioPlayer',
        origin: 'basic',
        summary: 'An audio player for an https URL.',
        properties: { url: dynStr, description: dynStr, weight },
        required: ['url'],
        childStyle: 'none',
    },
    {
        name: 'Row',
        origin: 'basic',
        summary: 'Horizontal layout of children.',
        properties: {
            children: childList,
            justify: str({ enum: justifyEnum }),
            align: str({ enum: alignEnum }),
            weight,
        },
        required: ['children'],
        childStyle: 'list',
    },
    {
        name: 'Column',
        origin: 'basic',
        summary: 'Vertical layout of children.',
        properties: {
            children: childList,
            justify: str({ enum: justifyEnum }),
            align: str({ enum: alignEnum }),
            weight,
        },
        required: ['children'],
        childStyle: 'list',
    },
    {
        name: 'List',
        origin: 'basic',
        summary: 'A vertical or horizontal list of children.',
        properties: {
            children: childList,
            direction: str({ enum: ['vertical', 'horizontal'] }),
            align: str({ enum: alignEnum }),
            weight,
        },
        required: ['children'],
        childStyle: 'list',
    },
    {
        name: 'Card',
        origin: 'basic',
        summary: 'A raised container around one child.',
        properties: { child: childRef, weight },
        required: ['child'],
        childStyle: 'single',
    },
    {
        name: 'Tabs',
        origin: 'basic',
        summary: 'Tabbed pages, each with a title and one child.',
        properties: {
            tabs: arr(obj({ title: dynStr, child: childRef }, { required: ['title', 'child'] }), { min: 1, max: LIMITS.maxTabs }),
            weight,
        },
        required: ['tabs'],
        childStyle: 'tabs',
    },
    {
        name: 'Modal',
        origin: 'basic',
        summary: 'A trigger component that opens a dialog containing another component.',
        properties: { trigger: childRef, content: childRef, weight },
        required: ['trigger', 'content'],
        childStyle: 'modal',
    },
    {
        name: 'Divider',
        origin: 'basic',
        summary: 'A horizontal or vertical rule.',
        properties: { axis: str({ enum: ['horizontal', 'vertical'] }), weight },
        required: [],
        childStyle: 'none',
    },
    {
        name: 'Button',
        origin: 'basic',
        summary: 'A labelled button. `action.event` sends an action to the agent; `action.functionCall` runs locally.',
        properties: {
            child: childRef,
            variant: str({ enum: ['default', 'primary', 'borderless'] }),
            action,
            checks,
            weight,
        },
        required: ['child', 'action'],
        childStyle: 'single',
        interactive: true,
    },
    {
        name: 'TextField',
        origin: 'basic',
        summary: 'A single- or multi-line text input, optionally bound to the data model.',
        properties: {
            label: dynStr,
            value: dynStr,
            placeholder: dynStr,
            variant: str({ enum: ['longText', 'number', 'shortText', 'obscured'] }),
            checks,
            weight,
        },
        required: ['label'],
        childStyle: 'none',
        interactive: true,
    },
    {
        name: 'CheckBox',
        origin: 'basic',
        summary: 'A boolean checkbox.',
        properties: { label: dynStr, value: dynBool, checks, weight },
        required: ['label', 'value'],
        childStyle: 'none',
        interactive: true,
    },
    {
        name: 'ChoicePicker',
        origin: 'basic',
        summary: 'A single- or multiple-choice selector; `value` is a string list.',
        properties: {
            label: dynStr,
            variant: str({ enum: ['multipleSelection', 'mutuallyExclusive'] }),
            options: arr(obj({ label: dynStr, value: str() }, { required: ['label', 'value'] }), { min: 1, max: LIMITS.maxOptions }),
            value: dynStrList,
            displayStyle: str({ enum: ['checkbox', 'chips'] }),
            filterable: bool,
            checks,
            weight,
        },
        required: ['options', 'value'],
        childStyle: 'none',
        interactive: true,
    },
    {
        name: 'Slider',
        origin: 'basic',
        summary: 'A numeric slider. Bind `value` to the data model to drive live updates.',
        properties: {
            label: dynStr,
            min: num(),
            max: num(),
            value: dynNum,
            steps: num({ min: 1, integer: true }),
            checks,
            weight,
        },
        required: ['max', 'value'],
        childStyle: 'none',
        interactive: true,
    },
    {
        name: 'DateTimeInput',
        origin: 'basic',
        summary: 'A date and/or time input holding an ISO 8601 string.',
        properties: {
            value: dynStr,
            enableDate: bool,
            enableTime: bool,
            min: dynStr,
            max: dynStr,
            label: dynStr,
            checks,
            weight,
        },
        required: [],
        childStyle: 'none',
        interactive: true,
    },
];
/* ------------------------------------------------------------------ */
/* Extension catalog: data display (not in the basic catalog)          */
/* ------------------------------------------------------------------ */
const colorString = str({ pattern: /^(#[0-9a-fA-F]{3,8}|var\(--[a-zA-Z0-9-]+\)|[a-zA-Z]+)$/ });
const seriesFields = { label: dynStr, values: dynNumList, color: colorString };
const seriesEntry = obj(seriesFields, { required: ['values'] });
const chartCommon = {
    categories: dynStrList,
    series: arr(seriesEntry, { min: 1, max: LIMITS.maxSeries }),
    caption: dynStr,
    valueSuffix: dynStr,
    yMin: num(),
    yMax: num(),
    height: num({ min: 120, max: 520 }),
    showLegend: bool,
    showValues: bool,
    weight,
};
function checkChartYRange(component, path, out, equalMeansAuto = false) {
    const { yMin, yMax } = component;
    if (typeof yMin === 'number' && typeof yMax === 'number' && (yMin > yMax || (!equalMeansAuto && yMin === yMax))) {
        fail(out, `${path}/yMax`, 'must be greater than yMin');
    }
}
const EXTENSION_COMPONENTS = [
    {
        name: 'Heatmap',
        origin: 'extension',
        summary: 'A numeric matrix with rowLabels, columnLabels and values; use null for missing cells and a diverging scale for signed data.',
        properties: {
            rowLabels: heatmapLabelInput,
            columnLabels: heatmapLabelInput,
            values: heatmapValueInput,
            scale: str({ enum: HEATMAP_SCALES }),
            min: num(),
            max: num(),
            unit: dynStr,
            caption: dynStr,
            weight,
        },
        required: ['rowLabels', 'columnLabels', 'values'],
        childStyle: 'none',
        check: checkHeatmapScale,
    },
    {
        name: 'Timeline',
        origin: 'extension',
        summary: 'A vertical sequence of events in input order. Each event has when and title, with optional description and status.',
        properties: { events: timelineEventInput, caption: dynStr, weight },
        required: ['events'],
        childStyle: 'none',
    },
    {
        name: 'Section',
        origin: 'extension',
        summary: 'A lightweight titled section with an optional description and stacked children.',
        properties: { title: dynStr, description: dynStr, children: childList, weight },
        required: ['title', 'children'],
        childStyle: 'list',
    },
    {
        name: 'Box',
        origin: 'extension',
        summary: 'A plain container with optional theme treatments and controlled spacing.',
        properties: {
            children: childList, direction: str({ enum: ['row', 'column'] }), align: str({ enum: alignEnum }),
            justify: str({ enum: ['start', 'center', 'end', 'spaceBetween'] }),
            padding: str({ enum: layoutSpaces }), gap: str({ enum: layoutSpaces }),
            border: bool, radius: str({ enum: ['none', 'sm', 'md'] }),
            background: str({ enum: ['transparent', 'subtle', 'accent', 'success', 'warning', 'danger'] }),
            weight,
        },
        required: ['children'],
        childStyle: 'list',
    },
    {
        name: 'Grid',
        origin: 'extension',
        summary: 'A responsive 1–4 column layout that reduces columns in narrower containers.',
        properties: {
            children: childList, columns: num({ min: 1, max: 4, integer: true }),
            gap: str({ enum: layoutSpaces }), align: str({ enum: alignEnum }), weight,
        },
        required: ['children'],
        childStyle: 'list',
    },
    {
        name: 'Conditional',
        origin: 'extension',
        summary: 'Shows children when a bound boolean or a strict condition is true.',
        properties: { when: checkCondition, children: childList, weight },
        required: ['when', 'children'],
        childStyle: 'list',
    },
    {
        name: 'Table',
        origin: 'extension',
        summary: `A data table with object rows or rowFormat:"array" for compact rows in column order. View the first ${LIMITS.maxTableRows} rows.`,
        properties: {
            columns: arr(obj({
                key: str({ minLength: 1 }),
                label: dynStr,
                align: str({ enum: ['start', 'center', 'end'] }),
                width: num({ min: 24, max: 800 }),
                format: str({ enum: ['text', 'number', 'currency', 'percent', 'date'] }),
                decimals: num({ min: 0, max: 6, integer: true }),
                currency: str(),
            }, { required: ['key', 'label'] }), { min: 1, max: 24 }),
            rows: tableRowsInput,
            rowFormat: str({ enum: ['array'] }),
            search: bool,
            filters: arr(obj({ column: str({ minLength: 1 }), kind: str({ enum: ['category', 'range'] }) }, { required: ['column', 'kind'] }), { max: 6 }),
            caption: dynStr,
            striped: bool,
            emptyText: dynStr,
            height: num({ min: 80, max: 640 }),
            weight,
        },
        required: ['columns', 'rows'],
        childStyle: 'none',
        check: (component, path, out) => {
            if (!Array.isArray(component.columns))
                return;
            const keys = new Set();
            for (const [index, column] of component.columns.entries()) {
                if (!isPlainObject(column))
                    continue;
                if (component.rowFormat === 'array' && keys.has(column.key)) {
                    fail(out, `${path}/columns/${index}/key`, 'must be unique when rowFormat is "array"');
                }
                keys.add(column.key);
            }
            if (component.rowFormat === 'array' && !isDataBinding(component.rows) && !isFunctionCall(component.rows)) {
                const issue = checkArrayTableRows(component.rows, component.columns.length, `${path}/rows`);
                if (issue !== undefined)
                    out.push(issue);
            }
            if (!Array.isArray(component.filters))
                return;
            const seen = new Set();
            for (const [index, filter] of component.filters.entries()) {
                if (!isPlainObject(filter) || typeof filter.column !== 'string')
                    continue;
                const at = `${path}/filters/${index}/column`;
                if (!keys.has(filter.column))
                    fail(out, at, 'must name a declared column key');
                else if (seen.has(filter.column))
                    fail(out, at, 'each column can have only one filter');
                seen.add(filter.column);
            }
        },
    },
    {
        name: 'BarChart',
        origin: 'extension',
        summary: 'A categorical bar chart. Supply one value per category. Vertical non-stacked series may include errorBars with absolute lower and upper bounds.',
        properties: {
            ...chartCommon,
            series: arr(obj({ ...seriesFields, errorBars: errorRangeInput, errorLabel: dynStr }, { required: ['values'] }), { min: 1, max: LIMITS.maxSeries }),
            horizontal: bool,
            stacked: bool,
        },
        required: ['categories', 'series'],
        childStyle: 'none',
        check: (component, path, out) => {
            checkChartYRange(component, path, out, true);
            if ((component.horizontal !== true && component.stacked !== true) || !Array.isArray(component.series))
                return;
            for (const [index, series] of component.series.entries()) {
                if (isPlainObject(series) && series.errorBars !== undefined) {
                    fail(out, `${path}/series/${index}/errorBars`, 'only supported on vertical, non-stacked bars');
                }
            }
        },
    },
    {
        name: 'ParetoChart',
        origin: 'extension',
        summary: 'Rank nonnegative category totals in descending order and plot their cumulative share on a second axis. Pass items:[{label,value}] or bind the array.',
        properties: { items: paretoItemInput, caption: dynStr, valueSuffix: dynStr, height: num({ min: 120, max: 520 }), weight },
        required: ['items'],
        childStyle: 'none',
    },
    {
        name: 'RadarChart',
        origin: 'extension',
        summary: 'Compare profiles on 3–8 named axes with a common numeric scale (0–100 by default). Supply one score or null per axis in each series.',
        properties: {
            axes: radarAxisInput,
            series: arr(obj({ ...seriesFields, values: radarScoreInput }, { required: ['values'] }), { min: 1, max: LIMITS.maxSeries }),
            min: num(),
            max: num(),
            caption: dynStr,
            height: num({ min: 220, max: 520 }),
            weight,
        },
        required: ['axes', 'series'],
        childStyle: 'none',
        check: checkRadarScale,
    },
    {
        name: 'Diagram',
        origin: 'extension',
        summary: 'A flowchart or relationship diagram described as labeled nodes and edges.',
        properties: {
            mode: str({ enum: DIAGRAM_MODES }),
            direction: str({ enum: DIAGRAM_DIRECTIONS }),
            nodes: diagramNodeInput,
            edges: diagramEdgeInput,
            caption: dynStr,
            weight,
        },
        required: ['nodes', 'edges'],
        childStyle: 'none',
    },
    {
        name: 'SankeyChart',
        origin: 'extension',
        summary: 'A left-to-right weighted flow chart. Each edge uses from, to and a nonnegative value.',
        properties: { nodes: sankeyNodeInput, edges: sankeyEdgeInput, unit: dynStr, caption: dynStr, weight },
        required: ['nodes', 'edges'],
        childStyle: 'none',
    },
    {
        name: 'BoxPlot',
        origin: 'extension',
        summary: 'Compare distributions from raw numeric samples. Each series has values and an optional label. Nulls mark missing observations.',
        properties: {
            series: arr(obj({ label: dynStr, values: distributionSampleInput }, { required: ['values'] }), { min: 1, max: LIMITS.maxSeries }),
            caption: dynStr,
            valueSuffix: dynStr,
            weight,
        },
        required: ['series'],
        childStyle: 'none',
    },
    {
        name: 'Histogram',
        origin: 'extension',
        summary: 'Show the frequency distribution of raw numeric observations. An optional bins integer requests that many equal-width intervals.',
        properties: {
            values: distributionSampleInput,
            bins: num({ min: 1, max: LIMITS.maxHistogramBins, integer: true }),
            caption: dynStr,
            valueSuffix: dynStr,
            weight,
        },
        required: ['values'],
        childStyle: 'none',
    },
    {
        name: 'LineChart',
        origin: 'extension',
        summary: 'A line or area chart. Provide one value per category in order.',
        properties: {
            ...chartCommon,
            area: bool,
            showPoints: bool,
            curve: str({ enum: ['linear', 'smooth'] }),
            yLabel: dynStr,
        },
        required: ['categories', 'series'],
        childStyle: 'none',
        check: checkChartYRange,
    },
    {
        name: 'PieChart',
        origin: 'extension',
        summary: 'A pie or donut chart.',
        properties: {
            slices: arr(obj({ label: dynStr, value: dynNum, color: colorString }, { required: ['label', 'value'] }), { min: 1, max: LIMITS.maxSeriesPoints }),
            caption: dynStr,
            donut: bool,
            valueSuffix: dynStr,
            height: num({ min: 140, max: 520 }),
            showLegend: bool,
            weight,
        },
        required: ['slices'],
        childStyle: 'none',
    },
    {
        name: 'Stat',
        origin: 'extension',
        summary: 'A KPI with optional unit and trend; appearance:"plain" fits into an existing group.',
        properties: {
            label: dynStr,
            value: dynValue,
            unit: dynStr,
            appearance: str({ enum: ['tile', 'plain'] }),
            delta: dynStr,
            trend: str({ enum: ['up', 'down', 'flat'] }),
            hint: dynStr,
            weight,
        },
        required: ['label', 'value'],
        childStyle: 'none',
    },
    {
        name: 'Progress',
        origin: 'extension',
        summary: 'A horizontal progress bar.',
        properties: {
            value: dynNum,
            max: num(),
            label: dynStr,
            tone: str({ enum: ['neutral', 'success', 'warning', 'danger'] }),
            showValue: bool,
            weight,
        },
        required: ['value'],
        childStyle: 'none',
    },
    {
        name: 'Plot',
        origin: 'extension',
        summary: 'Numeric X/Y series. Use kind:"scatter" with points:[[x,y],[x,y,size]] or [{x,y,label?,size?}]. Points can bind to a data-model array. Point size adds bubbles; regression:"linear" fits a line per scatter series. Function plots sample safe expressions and may bind variables to sliders.',
        properties: {
            plots: arr(obj({
                label: dynStr,
                expression: str({ pattern: /^[\x20-\x7e]{1,240}$/ }),
                points: plotPoints,
                kind: str({ enum: ['function', 'scatter'] }),
                regression: str({ enum: ['linear'] }),
                color: colorString,
            }, {}), { min: 1, max: LIMITS.maxSeries }),
            variables: (value, path, out, context) => {
                dynValue(value, path, out, context);
                if (isPlainObject(value) && !isDataBinding(value) && !isFunctionCall(value)) {
                    for (const [key, entry] of Object.entries(value))
                        checkNestedCompute(entry, `${path}/${key}`, out, context);
                }
            },
            xMin: num(),
            xMax: num(),
            yMin: num(),
            yMax: num(),
            samples: num({ min: 8, max: 1200, integer: true }),
            xLabel: dynStr,
            yLabel: dynStr,
            sizeLabel: dynStr,
            caption: dynStr,
            height: num({ min: 140, max: 560 }),
            weight,
        },
        required: ['plots'],
        check: (component, path, out) => {
            checkChartYRange(component, path, out);
            if (!Array.isArray(component.plots) || component.plots.length === 0)
                return;
            for (const [index, plot] of component.plots.entries()) {
                if (isPlainObject(plot) && plot.regression !== undefined && plot.kind !== 'scatter') {
                    fail(out, `${path}/plots/${index}/regression`, 'requires kind "scatter"');
                }
            }
            const scatterOnly = component.plots.every((plot) => isPlainObject(plot) && plot.kind === 'scatter');
            const { xMin, xMax } = component;
            if (scatterOnly && xMin === undefined && xMax === undefined)
                return;
            if (xMin === undefined)
                fail(out, `${path}/xMin`, 'is required when xMax is given or a function is plotted');
            if (xMax === undefined)
                fail(out, `${path}/xMax`, 'is required when xMin is given or a function is plotted');
        },
        childStyle: 'none',
    },
    {
        name: 'FramePlayer',
        origin: 'extension',
        summary: 'A step animation player for precomputed frames (for example every step of a sort). Play, pause, step, reset and speed run locally with no model round trip.',
        properties: {
            frames: arr(obj({
                label: dynStr,
                items: arr(obj({
                    label: dynStr,
                    value: num(),
                    state: str({ enum: ['idle', 'active', 'compare', 'sorted', 'done'] }),
                }, { required: ['value'] }), { max: LIMITS.maxFrameItems }),
            }, { required: ['items'] }), { min: 1, max: LIMITS.maxFrames }),
            mode: str({ enum: ['bars', 'list'] }),
            speed: num({ min: 80, max: 3000 }),
            caption: dynStr,
            autoplay: bool,
            weight,
        },
        required: ['frames'],
        childStyle: 'none',
        interactive: true,
    },
];
export const COMPONENTS = [...BASIC_COMPONENTS, ...EXTENSION_COMPONENTS];
export const COMPONENT_BY_NAME = new Map(COMPONENTS.map((spec) => [spec.name, spec]));
/** Names accepted by the extension catalog (it contains both sets). */
export const EXTENSION_COMPONENT_NAMES = new Set(COMPONENTS.filter((spec) => spec.origin === 'extension').map((spec) => spec.name));
export const CATALOG_IDS = new Set([BASIC_CATALOG_ID, EXTENSION_CATALOG_ID]);
/**
 * Resolve the catalog a surface or component declares.
 * @returns the effective catalog id, or `undefined` when it is unknown.
 */
export function resolveCatalogId(surfaceCatalogId, componentCatalogId) {
    const id = componentCatalogId ?? surfaceCatalogId ?? EXTENSION_CATALOG_ID;
    if (id === BASIC_CATALOG_ID)
        return BASIC_CATALOG_ID;
    if (id === EXTENSION_CATALOG_ID)
        return EXTENSION_CATALOG_ID;
    return undefined;
}
/** Whether `name` is defined by `catalogId`. */
export function componentAllowedIn(catalogId, name) {
    const spec = COMPONENT_BY_NAME.get(name);
    if (spec === undefined)
        return false;
    if (catalogId === BASIC_CATALOG_ID)
        return spec.origin === 'basic';
    return true;
}
/* ------------------------------------------------------------------ */
/* Function registry                                                   */
/* ------------------------------------------------------------------ */
/** Function names the official basic catalog declares, plus the `@index` system function. */
export const BASIC_FUNCTION_NAMES = [
    'required',
    'regex',
    'length',
    'numeric',
    'email',
    'formatString',
    'formatNumber',
    'formatCurrency',
    'formatDate',
    'pluralize',
    'openUrl',
    'and',
    'or',
    'not',
    '@index',
];
for (const name of [...BASIC_FUNCTION_NAMES, COMPUTE_FUNCTION])
    knownFunctions.add(name);
/* ------------------------------------------------------------------ */
/* Model-facing documentation                                          */
/* ------------------------------------------------------------------ */
function describeProperties(spec, detail, view) {
    if (detail === 'brief')
        return spec.summary;
    const required = new Set(spec.required);
    const parts = [];
    for (const key of Object.keys(spec.properties)) {
        if (key === 'weight' || view?.property(spec.name, key) === false)
            continue;
        parts.push(`${key}${required.has(key) ? '*' : ''}`);
    }
    return parts.join(', ');
}
/**
 * Compact, model-facing reference for the catalogs.
 * @param detail `brief` lists component names and purpose; `full` adds property names.
 */
export function describeCatalog(detail = 'full', view) {
    const lines = [];
    lines.push('A2UI 1.0 catalogs available to this plugin.');
    lines.push(`Default catalogId: ${EXTENSION_CATALOG_ID} (the official basic catalog ${BASIC_CATALOG_ID} is also accepted; entries marked [extension] belong to this plugin).`);
    lines.push('');
    lines.push('Components (* = required property). Every component needs "id" and "component". The root component id MUST be "root"; createSurface implicitly wraps it in the canonical Surface container.');
    lines.push('');
    for (const spec of COMPONENTS) {
        if (view?.component(spec.name) === false)
            continue;
        const props = detail === 'brief' && spec.name === 'Button' && view?.forms === false
            ? 'A labelled button with a local action.' : describeProperties(spec, detail, view);
        lines.push(`- ${spec.name}${spec.origin === 'extension' ? ' [extension]' : ''}: ${props}`);
    }
    if (detail === 'full') {
        lines.push('');
        lines.push('Dynamic values can be literals, {"@path":"/json/pointer"}, or {"@call":"name","args":{...}}.');
        lines.push(`Functions: ${BASIC_FUNCTION_NAMES.join(', ')}.${view?.compute === false ? '' : ` Extension function: ${COMPUTE_FUNCTION}.`}`);
        if (view?.compute !== false)
            lines.push('compute: {"@call":"compute","args":{"expression":"n * price","variables":{"n":{"@path":"/quantity"},"price":0.03}}}. Use the scalar in numeric properties, formatNumber or formatCurrency.');
        if (view?.compute !== false)
            lines.push('Conditional uses children with when: boolean, @path, {op:"eq|ne|lt|lte|gt|gte|includes",left,right}, {op:"not",value}, or {op:"and|or",values:[...]}. Operands may use compute. Unknown stays hidden.');
        lines.push(`Child references: Card/Button take "child"; Row/Column/List/Section${view?.compute === false ? '' : '/Conditional'}/Box/Grid take "children" (array of ids, or {"componentId","path"} for a data-model list); Tabs take "tabs":[{"title","child"}]; Modal takes "trigger" and "content".`);
        if (view?.forms !== false)
            lines.push('Actions: {"event":{"name":"submit","userMessage":"...","context":{"field":{"@path":"/field"}}}} sends an action to you; {"functionCall":{...}} runs locally.');
        lines.push('Layout: positive "weight" lets siblings share available space in Row, Column or List. Grid columns:1–4 shrink with container width. Box defaults to transparent; padding and gap take none/sm/md/lg. Use Stat appearance:"plain" inside a group.');
        lines.push(`Row/Column "justify" values: ${justifyEnum.join(', ')}. The CSS spellings space-around, space-between and space-evenly are accepted as aliases.`);
        lines.push(`Table rows are keyed objects. With rowFormat:"array", each row has one cell per declared column in order; use null for missing cells. ${view?.property('Table', 'search') === false ? 'Sorting covers' : 'Search, filter and sort cover'} the first ${LIMITS.maxTableRows} rows.`);
        if (view?.property('Table', 'search') !== false)
            lines.push('Opt in with search:true and filters:[{column:"key",kind:"category"|"range"}]. Filtered export includes all matches; complete export keeps source order.');
        if (view?.component('BarChart') !== false)
            lines.push('BarChart/LineChart: categories and series values may bind to data. Supply one value per category in the same order, use null for gaps, and keep real zeros.');
        if (view?.component('BarChart') !== false)
            lines.push('BarChart error bars: vertical ordinary and grouped series accept errorBars:[{lower,upper},null,...] or a bound array, one slot per category. Bounds are absolute and must contain the bar value. Set errorLabel to the known meaning, e.g. "95% CI".');
        if (view?.component('ParetoChart') !== false)
            lines.push('ParetoChart: items:[{label,value}] or a bound array, with nonnegative values and a common unit in valueSuffix. The chart sorts items and calculates cumulative share.');
        if (view?.component('RadarChart') !== false)
            lines.push('RadarChart: axes:["Speed","Quality","Cost"] and series:[{label,values:[72,90,null]}]. Each axis uses one shared scale (min 0, max 100 by default). Score arrays and axes may bind with @path. Use null for missing scores; they leave a gap.');
        if (view?.component('Diagram') !== false)
            lines.push(`Diagram: use mode:"flow" for steps or "relationship" for connected entities. nodes:[{id:"start",label:"Start",kind:"start"},{id:"next",label:"Next"}], edges:[{from:"start",to:"next",label:"Continue"}]; define both endpoints in nodes. Node kinds: start, end, step, decision. Direction TB (default) or LR. Edges may set directed:true/false (default true in flow, false in relationship). Arrays may bind with @path. Limits: ${LIMITS.maxDiagramNodes} nodes, ${LIMITS.maxDiagramEdges} edges, ${LIMITS.maxDiagramParallelEdges} per pair.`);
        if (view?.component('SankeyChart') !== false)
            lines.push(`SankeyChart: nodes:[{id,label,color?}] and edges:[{from,to,value}] accept @path. Use unique node IDs, existing endpoints, no cycles and nonnegative amounts. color is #RGB or #RRGGBB. Optional unit; share is relative to source outflow. Limits: ${LIMITS.maxSankeyNodes} nodes, ${LIMITS.maxSankeyEdges} edges.`);
        if (view?.component('BoxPlot') !== false)
            lines.push(`BoxPlot: series:[{label:"Group A",values:[3,4,4,5,20]}] or use {"@path":"/samples"} for each values array. Quartiles and 1.5×IQR whiskers are computed locally. Use null for missing samples; keep real zeros.`);
        if (view?.component('Histogram') !== false)
            lines.push(`Histogram: values:[0,1,1,2] or bind a raw sample array. An optional integer bins (1–${LIMITS.maxHistogramBins}) sets the requested number of equal-width intervals. Omit bins for an automatic count. Both distribution components accept at most ${LIMITS.maxDistributionSamples} samples per array and may set valueSuffix for units.`);
        if (view?.component('Plot') !== false)
            lines.push('Plot: use [x,y] or [x,y,size] tuples, or {x,y,label?,size?} objects. Only scatter-only plots can omit both xMin and xMax.');
        if (view?.component('Plot') !== false)
            lines.push('Plot bubbles: add a finite nonnegative size to each sized point and set sizeLabel for its metric and units. Omitted size draws a normal dot. Use regression:"linear" on a scatter series to fit its original X/Y data; no formula input is needed.');
        if (view?.component('Heatmap') !== false)
            lines.push(`Heatmap: values match rowLabels × columnLabels (max ${LIMITS.maxHeatmapAxis} on each axis). Arrays may bind with @path. Use numbers or null in cells. scale is "sequential" (default) or "diverging" (centered at zero); provide min and max together for a fixed color scale. unit and caption are optional.`);
        if (view?.component('Timeline') !== false)
            lines.push(`Timeline: events is an array or @path binding (max ${LIMITS.maxTimelineEvents} events). Each event has when and title, with optional description and status: done, current, upcoming, or blocked. Put events in the intended reading order and write when as ready-to-display text.`);
        lines.push('Minimal component examples:');
        lines.push('  Text: {"id":"root","component":"Text","text":"Summary","variant":"body"}');
        lines.push('  Table: {"id":"root","component":"Table","columns":[{"key":"name","label":"Name"}],"rows":[{"name":"Alpha"}]}');
        lines.push('  Weighted Row: [{"id":"root","component":"Row","children":["left","right"]},{"id":"left","component":"Text","text":"Wide","weight":2},{"id":"right","component":"Text","text":"Narrow","weight":1}]');
    }
    return lines.join('\n');
}
/** Every component name, in catalog order. */
export const COMPONENT_NAMES = COMPONENTS.map((spec) => spec.name);
