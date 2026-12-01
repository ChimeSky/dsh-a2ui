import { diagramPair, type DiagramData, type DiagramEdge, type DiagramNode } from '../shared/diagram.js'

export interface Point { x: number; y: number }
export interface PlacedNode extends Point { node: DiagramNode }
export interface PlacedEdge {
  edge: DiagramEdge
  points: Point[]
  label: Point
}

export interface DiagramLayout {
  nodes: PlacedNode[]
  edges: PlacedEdge[]
  width: number
  height: number
}

export const NODE_WIDTH = 160
export const NODE_HEIGHT = 72
const NODE_GAP = 68
const PADDING = 20

interface Axes { primary: number; cross: number }

function connectedGroups(data: DiagramData): DiagramNode[][] {
  const neighbors = new Map(data.nodes.map((node) => [node.id, new Set<string>()]))
  const byId = new Map(data.nodes.map((node) => [node.id, node]))
  for (const { from, to } of data.edges) {
    if (from === to) continue
    neighbors.get(from)?.add(to)
    neighbors.get(to)?.add(from)
  }
  const visited = new Set<string>()
  const groups: DiagramNode[][] = []
  for (const node of data.nodes) {
    if (visited.has(node.id)) continue
    const group = [node]
    visited.add(node.id)
    for (const current of group) {
      for (const id of neighbors.get(current.id) ?? []) {
        const next = byId.get(id)
        if (!next || visited.has(id)) continue
        visited.add(id)
        group.push(next)
      }
    }
    // Preserve authored order for stable placement and keyboard navigation.
    groups.push(group.sort((a, b) => data.nodes.indexOf(a) - data.nodes.indexOf(b)))
  }
  return groups
}

function flowRanks(group: DiagramNode[], edges: DiagramEdge[]): Map<string, number> {
  const outgoing = new Map(group.map(({ id }) => [id, [] as string[]]))
  const incoming = new Set<string>()
  for (const { from, to } of edges) {
    if (from === to) continue
    outgoing.get(from)?.push(to)
    incoming.add(to)
  }
  const visited = new Set<string>()
  const active = new Set<string>()
  const order: string[] = []
  const forward = new Map<string, string[]>()
  const visit = (id: string): void => {
    visited.add(id)
    active.add(id)
    const children: string[] = []
    for (const next of outgoing.get(id) ?? []) {
      // Back edges remain visible but cannot impose a rank constraint.
      if (active.has(next)) continue
      children.push(next)
      if (!visited.has(next)) visit(next)
    }
    forward.set(id, children)
    active.delete(id)
    order.push(id)
  }
  const starting = group.filter((node) => node.kind === 'start' || !incoming.has(node.id))
  for (const node of [...starting, ...group]) if (!visited.has(node.id)) visit(node.id)
  const ranks = new Map(group.map(({ id }) => [id, 0]))
  for (const id of order.reverse()) {
    const nextRank = (ranks.get(id) ?? 0) + 1
    for (const next of forward.get(id) ?? []) ranks.set(next, Math.max(ranks.get(next) ?? 0, nextRank))
  }
  return ranks
}

function relationshipRanks(group: DiagramNode[], edges: DiagramEdge[]): Map<string, number> {
  const neighbors = new Map(group.map(({ id }) => [id, new Set<string>()]))
  for (const { from, to } of edges) {
    if (from === to) continue
    neighbors.get(from)?.add(to)
    neighbors.get(to)?.add(from)
  }
  const center = group.reduce((best, node) =>
    (neighbors.get(node.id)?.size ?? 0) > (neighbors.get(best.id)?.size ?? 0) ? node : best)
  const ranks = new Map([[center.id, 0]])
  const queue = [center.id]
  for (const current of queue) {
    for (const next of neighbors.get(current) ?? []) {
      if (ranks.has(next)) continue
      ranks.set(next, (ranks.get(current) ?? 0) + 1)
      queue.push(next)
    }
  }
  return ranks
}

function layersOf(group: DiagramNode[], edges: DiagramEdge[], ranks: Map<string, number>): DiagramNode[][] {
  const layers: DiagramNode[][] = Array.from({ length: Math.max(...ranks.values()) + 1 }, () => [])
  for (const node of group) layers[ranks.get(node.id) ?? 0].push(node)
  for (let rank = 1; rank < layers.length; rank += 1) {
    const previous = new Map(layers[rank - 1].map(({ id }, index) => [id, index]))
    const score = (id: string): number => {
      const related = edges.flatMap(({ from, to }) => {
        const neighbor = from === id ? to : to === id ? from : ''
        const position = previous.get(neighbor)
        return position === undefined ? [] : [position]
      })
      return related.length === 0 ? (previous.size - 1) / 2 : related.reduce((sum, x) => sum + x, 0) / related.length
    }
    const scored = layers[rank].map((node) => ({ node, score: score(node.id) }))
    layers[rank] = scored.sort((a, b) => a.score - b.score).map(({ node }) => node)
  }
  return layers
}

function groupLayout(data: DiagramData, group: DiagramNode[]): DiagramLayout {
  const ids = new Set(group.map(({ id }) => id))
  const edges = data.edges.filter(({ from }) => ids.has(from))
  const ranks = data.mode === 'relationship' ? relationshipRanks(group, edges) : flowRanks(group, edges)
  const layers = layersOf(group, edges, ranks)
  const horizontal = data.direction === 'LR'
  const layerGap = horizontal ? 106 : 76
  const primarySize = horizontal ? NODE_WIDTH : NODE_HEIGHT
  const crossSize = horizontal ? NODE_HEIGHT : NODE_WIDTH
  const stride = crossSize + NODE_GAP
  const crossExtent = (Math.max(...layers.map((layer) => layer.length)) - 1) * stride
  const coordinates = new Map<string, Axes>()
  layers.forEach((layer, rank) => layer.forEach(({ id }, index) => {
    coordinates.set(id, {
      primary: rank * (primarySize + layerGap),
      cross: (crossExtent - (layer.length - 1) * stride) / 2 + index * stride,
    })
  }))
  const byId = new Map(group.map((node) => [node.id, node]))
  const physical = (p: number, c: number): Point => horizontal ? { x: p, y: c } : { x: c, y: p }
  const port = (id: string, offset: number): number => {
    const kind = byId.get(id)?.kind
    const half = primarySize / 2
    if (kind === 'decision') return half * (1 - Math.abs(offset) * 2 / crossSize)
    if (horizontal && (kind === 'start' || kind === 'end')) {
      const radius = NODE_HEIGHT / 2
      return half - radius + Math.sqrt(radius * radius - offset * offset)
    }
    return half
  }

  const outgoing = new Map(group.map(({ id }) => [id, [] as DiagramEdge[]]))
  const incoming = new Map(group.map(({ id }) => [id, [] as DiagramEdge[]]))
  for (const edge of edges) {
    outgoing.get(edge.from)?.push(edge)
    incoming.get(edge.to)?.push(edge)
  }
  const offsetOf = (edge: DiagramEdge, peers: DiagramEdge[]): number =>
    peers.length < 2 ? 0 : (peers.indexOf(edge) / (peers.length - 1) - 0.5) * Math.min(42, (peers.length - 1) * 14)

  const seenPairs = new Map<string, number>()
  const counts = new Map<string, number>()
  for (const edge of edges) {
    const key = diagramPair(edge)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const lanes: [number, number][][] = [[], []]
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  const include = ({ x, y }: Point, halfWidth = 0, halfHeight = 0): void => {
    minX = Math.min(minX, x - halfWidth)
    minY = Math.min(minY, y - halfHeight)
    maxX = Math.max(maxX, x + halfWidth)
    maxY = Math.max(maxY, y + halfHeight)
  }
  const placedNodes = group.map((node): PlacedNode => {
    const at = coordinates.get(node.id)!
    const center = physical(at.primary, at.cross)
    include(center, NODE_WIDTH / 2, NODE_HEIGHT / 2)
    return { node, ...center }
  })
  const placedEdges = edges.map((edge): PlacedEdge => {
    const { from, to } = edge
    const start = coordinates.get(from)!
    const end = coordinates.get(to)!
    const key = diagramPair(edge)
    const slot = seenPairs.get(key) ?? 0
    seenPairs.set(key, slot + 1)
    const parallel = (slot - ((counts.get(key) ?? 1) - 1) / 2) * 10
    const short = end.primary - start.primary === primarySize + layerGap
    const fromOffset = offsetOf(edge, outgoing.get(from) ?? [])
    const toOffset = offsetOf(edge, incoming.get(to) ?? [])
    const a = start.primary + port(from, fromOffset)
    const b = end.primary - port(to, toOffset)
    const startCross = start.cross + fromOffset
    const endCross = end.cross + toOffset
    let points: Point[]
    let label: Point
    if (short) {
      const trunk = (a + b) / 2 + parallel
      points = [physical(a, startCross), physical(trunk, startCross), physical(trunk, endCross), physical(b, endCross)]
      label = physical(trunk, (startCross + endCross) / 2)
    } else {
      // Cycles, same-layer edges and links spanning ranks travel outside the
      // node grid. Reuse a lane when its previous route ends before this one.
      const before = b - 30 - parallel / 2
      const after = a + 30 + parallel / 2
      const side = (start.cross + end.cross) / 2 <= crossExtent / 2 ? 0 : 1
      const first = Math.min(before, after), last = Math.max(before, after)
      const used = lanes[side]
      let lane = used.findIndex(([lo, hi]) => last + 20 < lo || first - 20 > hi)
      if (lane < 0) lane = used.length
      const existing = used[lane]
      used[lane] = existing ? [Math.min(first, existing[0]), Math.max(last, existing[1])] : [first, last]
      const outside = crossSize / 2 + 46 + lane * 22
      const cross = side === 0 ? -outside : crossExtent + outside
      points = [physical(a, startCross), physical(after, startCross), physical(after, cross),
        physical(before, cross), physical(before, endCross), physical(b, endCross)]
      label = physical((before + after) / 2, cross)
    }
    points.forEach((point) => include(point, 4, 4))
    if (edge.label?.trim()) include(label, 91, 20)
    return { edge, points, label }
  })
  const move = ({ x, y }: Point): Point => ({ x: x - minX + PADDING, y: y - minY + PADDING })
  return {
    width: Math.ceil(maxX - minX + 2 * PADDING), height: Math.ceil(maxY - minY + 2 * PADDING),
    nodes: placedNodes.map((node) => ({ ...node, ...move(node) })),
    edges: placedEdges.map(({ edge, points, label }) => ({ edge, points: points.map(move), label: move(label) })),
  }
}

export function layoutDiagram(data: DiagramData): DiagramLayout {
  const groups = connectedGroups(data).map((group) => groupLayout(data, group))
  const shelf = Math.max(720, ...groups.map(({ width }) => width))
  let x = 0, y = 0, rowHeight = 0, width = 0
  const nodes: PlacedNode[] = [], edges: PlacedEdge[] = []
  for (const group of groups) {
    if (x > 0 && x + group.width > shelf) {
      x = 0
      y += rowHeight + 16
      rowHeight = 0
    }
    const move = (point: Point): Point => ({ x: point.x + x, y: point.y + y })
    nodes.push(...group.nodes.map((node) => ({ ...node, ...move(node) })))
    edges.push(...group.edges.map(({ edge, points, label }) => ({ edge, points: points.map(move), label: move(label) })))
    width = Math.max(width, x + group.width)
    rowHeight = Math.max(rowHeight, group.height)
    x += group.width + 16
  }
  return {
    width, height: y + rowHeight,
    nodes: nodes.sort((a, b) => data.nodes.indexOf(a.node) - data.nodes.indexOf(b.node)),
    edges: edges.sort((a, b) => data.edges.indexOf(a.edge) - data.edges.indexOf(b.edge)),
  }
}
