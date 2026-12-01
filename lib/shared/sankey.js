import { arrayOrBinding, resolveArray } from './display-data.js';
import { LIMITS } from './limits.js';
import { arr, num, obj, str } from './schema.js';
const id = str({ minLength: 1, maxLength: 64, pattern: /^[a-zA-Z0-9_-]+$/u });
const nodes = arr(obj({
    id,
    label: str({ minLength: 1, maxLength: 180, pattern: /\S/u }),
    color: str({ pattern: /^#(?:[\da-f]{3}|[\da-f]{6})$/iu }),
}, {
    required: ['id', 'label'],
}), { max: LIMITS.maxSankeyNodes });
const edges = arr(obj({ from: id, to: id, value: num({ min: 0 }) }, {
    required: ['from', 'to', 'value'],
}), { max: LIMITS.maxSankeyEdges });
export const sankeyNodeInput = arrayOrBinding(nodes);
export const sankeyEdgeInput = arrayOrBinding(edges);
export function resolveSankey(component, context, path) {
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
    const ids = new Map();
    if (vertices.kind === 'ready') {
        for (const [index, node] of vertices.value.entries()) {
            if (ids.has(node.id))
                return invalid(`${path}/nodes/${index}/id`, 'duplicate Sankey node id');
            ids.set(node.id, index);
        }
    }
    if (vertices.kind !== 'ready')
        return { ...vertices, units };
    if (links.kind !== 'ready')
        return { ...links, units };
    const outgoing = vertices.value.map(() => []);
    const inDegree = vertices.value.map(() => 0);
    for (const [index, edge] of links.value.entries()) {
        const from = ids.get(edge.from);
        const to = ids.get(edge.to);
        if (from === undefined)
            return invalid(`${path}/edges/${index}/from`, 'references an unknown Sankey node');
        if (to === undefined)
            return invalid(`${path}/edges/${index}/to`, 'references an unknown Sankey node');
        if (from === to)
            return invalid(`${path}/edges/${index}/to`, 'Sankey flows cannot loop back to the same node');
        outgoing[from].push({ to, value: edge.value });
        inDegree[to] += 1;
    }
    const ready = inDegree.flatMap((degree, index) => degree === 0 ? [index] : []);
    const ranks = vertices.value.map(() => 0);
    for (const from of ready) {
        for (const { to, value } of outgoing[from]) {
            if (value > 0)
                ranks[to] = Math.max(ranks[to], ranks[from] + 1);
            inDegree[to] -= 1;
            if (inDegree[to] === 0)
                ready.push(to);
        }
    }
    if (ready.length !== ids.size)
        return invalid(`${path}/edges`, 'Sankey flows must not contain a directed cycle');
    return { kind: 'ready', units, value: { nodes: vertices.value, edges: links.value, ranks } };
}
