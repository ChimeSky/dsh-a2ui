import type { SankeyData, SankeyEdge, SankeyNode } from '../shared/sankey.js'

const NODE_WIDTH = 14
const LABEL_GUTTER = 124
const LABEL_WIDTH = LABEL_GUTTER - 14
export const SANKEY_LABEL_FONT = '600 12px sans-serif'
export const SANKEY_LABEL_LINE_HEIGHT = 16
const COLUMN_GAP = 156
const PADDING = 18
export const SANKEY_LABEL_GAP = 7

interface Point {
  x: number
  y: number
}

interface FlowNode {
  node: SankeyNode
  index: number
  incoming: number
  outgoing: number
  carriedIn: number
  carriedOut: number
  labelLines: string[]
  slot: Slot
}

interface Slot {
  column: number
  weight: number
  minHeight: number
  order: number
  x: number
  y: number
  before: Slot[]
  after: Slot[]
}

interface Route {
  edge: SankeyEdge
  index: number
  weight: number
  slots: Slot[]
}

export interface SankeyLayout {
  width: number
  height: number
  nodes: Array<{
    node: SankeyNode; index: number; column: number; x: number; y: number
    width: number; height: number; radius: number; incoming: string; outgoing: string; labelLines: string[]
  }>
  flows: SankeyBand[]
}

interface SankeyBand {
  edge: SankeyEdge
  index: number
  path: string
  centerline: string
  points: Point[]
  width: number
  anchor: Point
  percentage: string
  label?: Point
}

interface LabelBox {
  left: number
  right: number
  top: number
  bottom: number
}

function nodeCorner(height: number): number {
  return Math.min(5, NODE_WIDTH / 2, height / 2)
}

function slot(column: number, weight = 0): Slot {
  return { column, weight, minHeight: 0, order: 0, x: 0, y: 0, before: [], after: [] }
}

const words = new Intl.Segmenter(undefined, { granularity: 'word' })
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

function estimateTextWidth(text: string): number {
  return [...graphemes.segment(text)].reduce((width, { segment }) => width
    + (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}MWmw@%]/u.test(segment) ? 12 : 8), 0)
}

function wrapLabel(label: string, measure: (text: string) => number): string[] {
  const lines: string[] = []
  for (const paragraph of label.trim().split(/\r\n?|\n/u)) {
    let line = ''
    let separator = ''
    for (const { segment } of words.segment(paragraph)) {
      if (/^\s+$/u.test(segment)) {
        separator = line ? ' ' : ''
        continue
      }
      const candidate = line + separator + segment
      if (measure(candidate) <= LABEL_WIDTH) {
        line = candidate
      } else {
        if (line) lines.push(line)
        line = ''
        // Fall back to grapheme boundaries for a word wider than the whole gutter.
        if (measure(segment) <= LABEL_WIDTH) line = segment
        else for (const { segment: grapheme } of graphemes.segment(segment)) {
          if (line && measure(line + grapheme) > LABEL_WIDTH) {
            lines.push(line)
            line = ''
          }
          line += grapheme
        }
      }
      separator = ''
    }
    lines.push(line)
  }
  return lines
}

function amount(value: number, scaled: number, largest: number): string {
  if (Number.isFinite(value)) return String(Number(value.toPrecision(15)))
  const [mantissa, exponent] = largest.toExponential().split('e')
  const [digits, shift] = (Number(mantissa) * scaled).toExponential(4).split('e')
  return `${digits}e+${Number(exponent) + Number(shift)}`
}

/** Reorder each layer from its neighbours, preserving source order on ties. */
function orderColumns(columns: Slot[][]): void {
  const setOrder = (column: Slot[]): void => {
    for (const [index, entry] of column.entries()) entry.order = (index + 0.5) / column.length
  }
  columns.forEach(setOrder)
  for (const side of ['before', 'after', 'before', 'after'] as const) {
    const sweep = side === 'before' ? columns.slice(1) : columns.slice(0, -1).reverse()
    for (const column of sweep) {
      const scores = new Map(column.map((entry) => {
        const neighbours = entry[side]
        const center = neighbours.length === 0 ? entry.order
          : neighbours.reduce((sum, other) => sum + other.order, 0) / neighbours.length
        return [entry, center]
      }))
      column.sort((a, b) => scores.get(a)! - scores.get(b)! || a.order - b.order)
      setOrder(column)
    }
  }
}

function curve(points: Point[], offset: number, reverse = false): string {
  const steps = reverse ? [...points].reverse() : points
  return steps.slice(1).map((point, index) => {
    const start = steps[index]
    if (start.y === point.y) return `L${point.x},${point.y + offset}`
    const x = (start.x + point.x) / 2
    return `C${x},${start.y + offset} ${x},${point.y + offset} ${point.x},${point.y + offset}`
  }).join('')
}

/** Find the same centerline used to paint the SVG band, at a horizontal coordinate. */
function bandCenterAt(points: Point[], x: number): number {
  const endIndex = points.findIndex((point, i) => i > 0 && point.x >= x)
  if (endIndex < 0) return points[points.length - 1].y
  const start = points[endIndex - 1], end = points[endIndex]
  if (start.y === end.y) return start.y
  const target = (x - start.x) / (end.x - start.x)
  let low = 0, high = 1
  // Both cubic controls are at the midpoint X, so horizontal progress is monotonic.
  for (let i = 0; i < 16; i += 1) {
    const t = (low + high) / 2
    if (1.5 * t * (1 - t) + t ** 3 < target) low = t
    else high = t
  }
  const t = (low + high) / 2
  return Math.min(start.y, end.y) === Math.max(start.y, end.y)
    ? start.y : start.y + (end.y - start.y) * t * t * (3 - 2 * t)
}

function bandRange(points: Point[], left: number, right: number): [number, number] | undefined {
  const start = Math.max(left, points[0].x)
  const end = Math.min(right, points[points.length - 1].x)
  if (start >= end) return undefined
  const values = [bandCenterAt(points, start), bandCenterAt(points, end)]
  for (const point of points) if (point.x > start && point.x < end) values.push(point.y)
  return [Math.min(...values), Math.max(...values)]
}

function placeBandLabels(layout: SankeyLayout, measure: (text: string) => number): void {
  const obstacles: LabelBox[] = layout.nodes.map(({ labelLines, x, y, width, height, column }) => {
    const textWidth = Math.max(...labelLines.map(measure))
    const left = column === 0 ? x - SANKEY_LABEL_GAP - textWidth : x + width + SANKEY_LABEL_GAP
    const center = y + height / 2
    const halfHeight = labelLines.length * SANKEY_LABEL_LINE_HEIGHT / 2
    return { left: left - 2, right: left + textWidth + 2, top: center - halfHeight, bottom: center + halfHeight }
  })
  for (const band of [...layout.flows].sort((a, b) => b.width - a.width || a.index - b.index)) {
    if (band.width < 24) continue
    const [start, end] = band.points
    const halfWidth = measure(band.percentage) / 2 + 5
    for (const fraction of [0.5, 0.7, 0.3]) {
      const x = start.x + (end.x - start.x) * fraction
      const y = bandCenterAt(band.points, x)
      const box = { left: x - halfWidth, right: x + halfWidth, top: y - 8, bottom: y + 8 }
      if (box.left <= start.x + 5 || box.right >= end.x - 5) continue

      const [low, high] = bandRange(band.points, box.left, box.right)!
      if (box.top <= high - band.width / 2 || box.bottom >= low + band.width / 2) continue
      if (obstacles.some((other) => other.left < box.right && box.left < other.right
          && other.top < box.bottom && box.top < other.bottom)) continue
      if (layout.flows.some((other) => {
        if (other === band || other.width === 0) return false
        const limit = bandRange(other.points, box.left, box.right)
        return limit !== undefined && limit[0] - other.width / 2 < box.bottom && limit[1] + other.width / 2 > box.top
      })) continue

      band.label = { x, y }
      obstacles.push(box)
      break
    }
  }
}

export function layoutSankey(data: SankeyData, available: number, measure = estimateTextWidth): SankeyLayout {
  const byId = new Map(data.nodes.map((node, index): [string, FlowNode] => [node.id, {
    node, index, incoming: 0, outgoing: 0, carriedIn: 0, carriedOut: 0, labelLines: [], slot: slot(data.ranks[index]),
  }]))
  const largest = Math.max(0, ...data.edges.map((edge) => edge.value))
  const positive = data.edges.flatMap((edge, index) => edge.value > 0 ? [{ edge, index }] : [])
  if (positive.length === 0) return { width: available, height: 0, nodes: [], flows: [] }

  for (const { edge } of positive) {
    const from = byId.get(edge.from)!
    const to = byId.get(edge.to)!
    const weight = edge.value / largest
    from.outgoing += edge.value
    to.incoming += edge.value
    from.carriedOut += weight
    to.carriedIn += weight
  }
  const nodes = [...byId.values()].filter(({ incoming, outgoing }) => incoming > 0 || outgoing > 0)
  const last = Math.max(...nodes.map((entry) => entry.slot.column))
  const columns = Array.from({ length: last + 1 }, (): Slot[] => [])
  for (const entry of nodes) {
    if (entry.outgoing === 0) entry.slot.column = last
    entry.slot.weight = Math.max(entry.carriedIn, entry.carriedOut)
    entry.labelLines = wrapLabel(entry.node.label, measure)
    entry.slot.minHeight = entry.labelLines.length * SANKEY_LABEL_LINE_HEIGHT
    columns[entry.slot.column].push(entry.slot)
  }
  const routes: Route[] = positive.map(({ edge, index }) => {
    const from = byId.get(edge.from)!.slot
    const to = byId.get(edge.to)!.slot
    const weight = edge.value / largest
    const slots = [from]
    // Reserve a passage in every skipped column so a direct flow cannot run through another node.
    for (let layer = from.column + 1; layer < to.column; layer += 1) {
      const relay = slot(layer, weight)
      columns[layer].push(relay)
      slots.push(relay)
    }
    slots.push(to)
    for (let i = 1; i < slots.length; i += 1) {
      slots[i - 1].after.push(slots[i])
      slots[i].before.push(slots[i - 1])
    }
    return { edge, index, weight, slots }
  })
  orderColumns(columns)

  const width = Math.max(available, 2 * LABEL_GUTTER + NODE_WIDTH + last * COLUMN_GAP)
  const mostSlots = Math.max(...columns.map((column) => column.length))
  const gap = mostSlots > 16 ? 4 : 12
  const spans = columns.map((column) => column.reduce((sum, entry) => sum + entry.weight, 0))
  const gapSpace = columns.map((column) => Math.max(0, column.length - 1) * gap)
  const slotHeight = (entry: Slot, scale: number): number => Math.max(entry.minHeight, entry.weight * scale)
  const columnHeight = (index: number, scale: number): number =>
    columns[index].reduce((sum, entry) => sum + slotHeight(entry, scale), gapSpace[index])
  const height = 2 * PADDING + Math.max(272, mostSlots * (gap + 6), ...columns.map((_, index) => columnHeight(index, 0) + 80))
  const fits = (scale: number): boolean => columns.every((_, index) => columnHeight(index, scale) <= height - 2 * PADDING + 1e-9)
  let scale = Math.min(...spans.flatMap((sum, index) => sum > 0 ? [(height - 2 * PADDING - gapSpace[index]) / sum] : []))
  if (!fits(scale)) {
    // Reserve label space around small nodes, then fit all bands using one common scale.
    let low = 0
    let high = scale
    for (let i = 0; i < 24; i += 1) {
      const trial = (low + high) / 2
      if (fits(trial)) low = trial
      else high = trial
    }
    scale = low
  }
  for (const [index, column] of columns.entries()) {
    const x = LABEL_GUTTER + index * (width - 2 * LABEL_GUTTER - NODE_WIDTH) / last
    let y = (height - columnHeight(index, scale)) / 2
    for (const entry of column) {
      const reserved = slotHeight(entry, scale)
      entry.x = x
      entry.y = y + (reserved - entry.weight * scale) / 2
      y += reserved + gap
    }
  }

  const sourceOffsets = new Map<Route, number>()
  const targetOffsets = new Map<Route, number>()
  for (const entry of nodes) {
    // Keep the incoming and outgoing ends independently stacked. An unbalanced
    // node can have unused space, while every band retains its true thickness.
    const placeEnds = (side: 'from' | 'to', offsets: Map<Route, number>, total: number): void => {
      const neighbour = (route: Route): Slot => side === 'from' ? route.slots[1] : route.slots[route.slots.length - 2]
      const ordered = routes.filter(({ edge }) => edge[side] === entry.node.id)
        .sort((a, b) => neighbour(a).order - neighbour(b).order || a.index - b.index)
      let top = entry.slot.y + (entry.slot.weight - total) * scale / 2
      for (const route of ordered) {
        const thickness = route.weight * scale
        offsets.set(route, top + thickness / 2)
        top += thickness
      }
    }
    placeEnds('from', sourceOffsets, entry.carriedOut)
    placeEnds('to', targetOffsets, entry.carriedIn)
  }

  const layout: SankeyLayout = {
    width, height,
    nodes: nodes.map((entry) => ({
      node: entry.node, index: entry.index, column: entry.slot.column, x: entry.slot.x, y: entry.slot.y,
      width: NODE_WIDTH, height: entry.slot.weight * scale, radius: nodeCorner(entry.slot.weight * scale), labelLines: entry.labelLines,
      incoming: amount(entry.incoming, entry.carriedIn, largest),
      outgoing: amount(entry.outgoing, entry.carriedOut, largest),
    })),
    flows: routes.map((route) => {
      const { slots, edge, index } = route
      const width = route.weight * scale
      const points = [{ x: slots[0].x + NODE_WIDTH, y: sourceOffsets.get(route)! }]
      for (const relay of slots.slice(1, -1)) {
        const y = relay.y + width / 2
        points.push({ x: relay.x, y }, { x: relay.x + NODE_WIDTH, y })
      }
      points.push({ x: slots[slots.length - 1].x, y: targetOffsets.get(route)! })
      const first = points[0]
      const lastPoint = points[points.length - 1]
      const anchor = { x: (first.x + points[1].x) / 2, y: (first.y + points[1].y) / 2 }
      // Continue each flat end under its node to the rounded corner's tangent.
      // Keep the original points for the gradient and percentage positions.
      const fromOverlap = Math.max(1, nodeCorner(slots[0].weight * scale))
      const toOverlap = Math.max(1, nodeCorner(slots[slots.length - 1].weight * scale))
      const from = { x: first.x - fromOverlap, y: first.y }
      const to = { x: lastPoint.x + toOverlap, y: lastPoint.y }
      const painted = [from, ...points, to]
      const source = byId.get(edge.from)!
      const share = Number.isFinite(source.outgoing) ? edge.value / source.outgoing : route.weight / source.carriedOut
      const percentage = share < 0.001 ? '<0.1%' : `${Math.round(share * 1000) / 10}%`
      return {
        edge, index, width, anchor, points, percentage,
        centerline: `M${from.x},${from.y}${curve(painted, 0)}`,
        path: `M${from.x},${from.y - width / 2}${curve(painted, -width / 2)}`
          + `L${to.x},${to.y + width / 2}${curve(painted, width / 2, true)}Z`,
      }
    }),
  }
  placeBandLabels(layout, measure)
  return layout
}
