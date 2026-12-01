import type { ResolveContext } from './binding.js'
import { arrayOrBinding, resolveArray, type ResolvedDisplayData } from './display-data.js'
import { LIMITS } from './limits.js'
import { arr, bool, obj, str } from './schema.js'

export const DIAGRAM_KINDS = ['start', 'end', 'step', 'decision'] as const
export const DIAGRAM_MODES = ['flow', 'relationship'] as const
export const DIAGRAM_DIRECTIONS = ['TB', 'LR'] as const

export interface DiagramNode {
  id: string
  label: string
  kind?: (typeof DIAGRAM_KINDS)[number]
}

export interface DiagramEdge {
  from: string
  to: string
  label?: string
  directed?: boolean
}

export interface DiagramData {
  nodes: DiagramNode[]
  edges: DiagramEdge[]
  mode: (typeof DIAGRAM_MODES)[number]
  direction: (typeof DIAGRAM_DIRECTIONS)[number]
}

const id = str({ minLength: 1, maxLength: 64, pattern: /^[a-zA-Z0-9_-]+$/u })
const nodes = arr(obj({
  id, label: str({ minLength: 1, maxLength: 180, pattern: /\S/u }), kind: str({ enum: DIAGRAM_KINDS }),
}, { required: ['id', 'label'] }), { min: 1, max: LIMITS.maxDiagramNodes })
const edges = arr(obj({
  from: id, to: id, label: str({ maxLength: 100 }), directed: bool,
}, { required: ['from', 'to'] }), { max: LIMITS.maxDiagramEdges })

export const diagramNodeInput = arrayOrBinding(nodes)
export const diagramEdgeInput = arrayOrBinding(edges)

export function resolveDiagram(component: Record<string, unknown>, context: ResolveContext, path: string): ResolvedDisplayData<DiagramData> {
  const vertices = resolveArray<DiagramNode>(component.nodes, context, nodes, `${path}/nodes`)
  const links = resolveArray<DiagramEdge>(component.edges, context, edges, `${path}/edges`)
  if (vertices.kind === 'invalid') return vertices
  if (links.kind === 'invalid') return links
  const units = vertices.units + links.units
  const invalid = (at: string, message: string): ResolvedDisplayData<never> => ({
    kind: 'invalid', units, issue: { path: at, message },
  })
  const ids = new Set<string>()
  if (vertices.kind === 'ready') {
    for (const [index, node] of vertices.value.entries()) {
      if (ids.has(node.id)) return invalid(`${path}/nodes/${index}/id`, 'duplicate diagram node id')
      ids.add(node.id)
    }
  }
  if (vertices.kind !== 'ready') return { ...vertices, units }
  if (links.kind !== 'ready') return { ...links, units }
  const pairs = new Map<string, number>()
  for (const [index, edge] of links.value.entries()) {
    if (!ids.has(edge.from)) return invalid(`${path}/edges/${index}/from`, 'references an unknown diagram node')
    if (!ids.has(edge.to)) return invalid(`${path}/edges/${index}/to`, 'references an unknown diagram node')
    const key = diagramPair(edge)
    const count = (pairs.get(key) ?? 0) + 1
    if (count > LIMITS.maxDiagramParallelEdges) return invalid(`${path}/edges/${index}`, 'too many edges between the same diagram nodes')
    pairs.set(key, count)
  }
  return { kind: 'ready', units, value: {
    nodes: vertices.value, edges: links.value,
    mode: component.mode === 'relationship' ? 'relationship' : 'flow',
    direction: component.direction === 'LR' ? 'LR' : 'TB',
  } }
}

export function diagramPair({ from, to }: DiagramEdge): string {
  return from < to ? `${from}/${to}` : `${to}/${from}`
}
