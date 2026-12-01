import { arrayOrBinding, resolveArray } from './display-data.js';
import { LIMITS } from './limits.js';
import { arr, bool, obj, str } from './schema.js';
export const DIAGRAM_KINDS = ['start', 'end', 'step', 'decision'];
export const DIAGRAM_MODES = ['flow', 'relationship'];
export const DIAGRAM_DIRECTIONS = ['TB', 'LR'];
const id = str({ minLength: 1, maxLength: 64, pattern: /^[a-zA-Z0-9_-]+$/u });
const nodes = arr(obj({
    id, label: str({ minLength: 1, maxLength: 180, pattern: /\S/u }), kind: str({ enum: DIAGRAM_KINDS }),
}, { required: ['id', 'label'] }), { min: 1, max: LIMITS.maxDiagramNodes });
const edges = arr(obj({
    from: id, to: id, label: str({ maxLength: 100 }), directed: bool,
}, { required: ['from', 'to'] }), { max: LIMITS.maxDiagramEdges });
export const diagramNodeInput = arrayOrBinding(nodes);
export const diagramEdgeInput = arrayOrBinding(edges);
export function resolveDiagram(component, context, path) {
    const vertices = resolveArray(component.nodes, context, nodes, `${path}/nodes`);
    const links = resolveArray(component.edges, context, edges, `${path}/edges`);
    if (vertices.kind === 'invalid')
        return vertices;
    if (links.kind === 'invalid')
        return links;
    const units = vertices.units + links.units;
    const invalid = (at, message) => ({
        kind: 'invalid', units, issue: { path: at, message },
    });
    const ids = new Set();
    if (vertices.kind === 'ready') {
        for (const [index, node] of vertices.value.entries()) {
            if (ids.has(node.id))
                return invalid(`${path}/nodes/${index}/id`, 'duplicate diagram node id');
            ids.add(node.id);
        }
    }
    if (vertices.kind !== 'ready')
        return { ...vertices, units };
    if (links.kind !== 'ready')
        return { ...links, units };
    const pairs = new Map();
    for (const [index, edge] of links.value.entries()) {
        if (!ids.has(edge.from))
            return invalid(`${path}/edges/${index}/from`, 'references an unknown diagram node');
        if (!ids.has(edge.to))
            return invalid(`${path}/edges/${index}/to`, 'references an unknown diagram node');
        const key = diagramPair(edge);
        const count = (pairs.get(key) ?? 0) + 1;
        if (count > LIMITS.maxDiagramParallelEdges)
            return invalid(`${path}/edges/${index}`, 'too many edges between the same diagram nodes');
        pairs.set(key, count);
    }
    return { kind: 'ready', units, value: {
            nodes: vertices.value, edges: links.value,
            mode: component.mode === 'relationship' ? 'relationship' : 'flow',
            direction: component.direction === 'LR' ? 'LR' : 'TB',
        } };
}
export function diagramPair({ from, to }) {
    return from < to ? `${from}/${to}` : `${to}/${from}`;
}
