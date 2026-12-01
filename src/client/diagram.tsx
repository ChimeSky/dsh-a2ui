import * as React from 'react'
import { h } from './h.js'
import type { A2UIComponent } from '../shared/validate.js'
import { resolveDiagram, type DiagramData } from '../shared/diagram.js'
import { accessibilityAttributes, resolveContext, text, type Scope } from './context.js'
import { caption, emptyChart } from './charts.js'
import { jsonExport } from './data-export.js'
import { layoutDiagram, NODE_HEIGHT, NODE_WIDTH, type PlacedNode, type Point } from './diagram-layout.js'

interface DiagramProps {
  scope: Scope
  component: A2UIComponent
}

const MAX_ZOOM = 2

function labelLines(label: string, limit: number, maxLines: number): string[] {
  const lines: string[] = []
  for (const paragraph of label.trim().split(/\r?\n/u)) {
    let line = ''
    let width = 0
    for (const character of paragraph) {
      const weight = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Extended_Pictographic}]/u.test(character) ? 2 : 1
      // Keep closing punctuation with the previous line in short labels.
      const allowance = /[、，。！？；：）】》」』!?.,;:]/u.test(character) ? 1 : 0
      if (width + weight > limit + allowance && line !== '') {
        lines.push(line.trimEnd())
        line = ''
        width = 0
      }
      line += character
      width += weight
    }
    lines.push(line.trimEnd())
  }
  if (lines.length <= maxLines) return lines
  return [...lines.slice(0, maxLines - 1), lines[maxLines - 1].trimEnd() + '…']
}

function pathData(points: Point[]): string {
  return points.map(({ x, y }, index) => (index === 0 ? 'M' : 'L') + `${x} ${y}`).join(' ')
}

function diagramNode({ x, y, node }: PlacedNode): React.ReactNode {
  const halfWidth = NODE_WIDTH / 2, halfHeight = NODE_HEIGHT / 2
  const decision = node.kind === 'decision'
  const terminal = node.kind === 'start' || node.kind === 'end'
  const lines = labelLines(node.label, decision ? 12 : 20, 3)
  const shape = decision
    ? h('polygon', { className: 'a2ui-diagram-shape', points: `0,${-halfHeight} ${halfWidth},0 0,${halfHeight} ${-halfWidth},0` })
    : h('rect', {
      className: 'a2ui-diagram-shape', x: -halfWidth, y: -halfHeight, width: NODE_WIDTH, height: NODE_HEIGHT, rx: terminal ? halfHeight : 9,
    })
  return h('g', { transform: `translate(${x} ${y})` },
    shape,
    h('text', { textAnchor: 'middle', dominantBaseline: 'central', className: 'a2ui-diagram-node-text', pointerEvents: 'none' },
      ...lines.map((line, index) => h('tspan', { key: index, x: 0, y: (index - (lines.length - 1) / 2) * 15 }, line)),
    ),
  )
}

function DiagramCanvas({ component, scope, data }: DiagramProps & { data: DiagramData }): ReturnType<typeof h> {
  const { t, streaming } = scope.view
  // Bound lists retain their identity when only local zoom or selection changes.
  const { nodes, edges, mode, direction } = data
  const diagram = React.useMemo(() => layoutDiagram({ nodes, edges, mode, direction }), [nodes, edges, mode, direction])
  const markerId = 'a2ui-diagram-' + React.useId().replace(/[^a-zA-Z0-9_-]/gu, '')
  const ref = React.useRef<HTMLDivElement>(null)
  const [available, setAvailable] = React.useState({ width: 640, height: 440 })
  const [manualZoom, setManualZoom] = React.useState<number>()
  const [focused, setFocused] = React.useState(0)
  const [selected, setSelected] = React.useState<string>()
  React.useEffect(() => {
    const viewport = ref.current
    if (!viewport) return undefined
    const browser = viewport.ownerDocument.defaultView
    const measure = (): void => {
      const width = viewport.clientWidth
      if (width <= 24) return
      const style = browser?.getComputedStyle(viewport)
      const maxHeight = Number.parseFloat(style?.maxHeight ?? '')
      const borders = (Number.parseFloat(style?.borderTopWidth ?? '') || 0) + (Number.parseFloat(style?.borderBottomWidth ?? '') || 0)
      const height = Number.isFinite(maxHeight) ? Math.min(440, Math.max(1, Math.floor(maxHeight - borders))) : 440
      setAvailable((last) => last.width === width && last.height === height ? last : { width, height })
    }
    measure()
    browser?.addEventListener('resize', measure)
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    observer?.observe(viewport)
    return () => {
      observer?.disconnect()
      browser?.removeEventListener('resize', measure)
    }
  }, [])
  const fit = Math.min(1, Math.max(1, available.width - 10) / diagram.width, available.height / diagram.height)
  const scale = manualZoom ?? fit
  const active = nodes.find((node) => node.id === selected)
  React.useEffect(() => {
    const viewport = ref.current
    if (streaming || !active || !viewport) return undefined
    const doc = viewport.ownerDocument
    const clearOutside = (event: MouseEvent): void => {
      if (!viewport.contains(event.target as Node | null)) setSelected(undefined)
    }
    doc.addEventListener('click', clearOutside, true)
    return () => doc.removeEventListener('click', clearOutside, true)
  }, [streaming, active])
  const adjacent = new Set<string>()
  if (active) {
    for (const edge of edges) {
      if (edge.from === edge.to) continue
      if (edge.from === active.id) adjacent.add(edge.to)
      if (edge.to === active.id) adjacent.add(edge.from)
    }
  }
  const toggleNode = (id: string): void => setSelected((previous) => previous === id ? undefined : id)
  const onNodeKey = (event: React.KeyboardEvent<SVGGElement>, index: number): void => {
    const count = diagram.nodes.length
    let next: number
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowUp': next = (index - 1 + count) % count; break
      case 'ArrowRight':
      case 'ArrowDown': next = (index + 1) % count; break
      case 'Home': next = 0; break
      case 'End': next = count - 1; break
      case 'Enter':
      case ' ':
        event.preventDefault()
        toggleNode(diagram.nodes[index].node.id)
        return
      case 'Escape':
        if (!active) return
        event.stopPropagation()
        setSelected(undefined)
        return
      default: return
    }
    event.preventDefault()
    const node = ref.current?.querySelector<SVGElement>(`[data-diagram-index="${next}"]`)
    node?.focus()
    node?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }
  const zoomOut = Math.max(Math.min(0.25, fit), scale / 1.3)
  const zoomIn = Math.min(MAX_ZOOM, Math.max(0.5, scale * 1.3))
  const accessibility = accessibilityAttributes(scope, component)
  const label = accessibility['aria-label'] ?? (text(scope, component.caption) || t(mode === 'flow' ? 'diagramFlow' : 'diagramRelationship'))
  const shownFocus = Math.min(focused, nodes.length - 1)
  const connections = active ? t('diagramConnections').replace('{count}', String(adjacent.size)) : ''

  return h('div', { className: 'a2ui-diagram a2ui-chart-wrap' },
    caption(scope, component),
    streaming ? null : h('div', { className: 'a2ui-diagram-toolbar' },
      h('div', { className: 'a2ui-diagram-tools', role: 'group', 'aria-label': t('diagramViewControls') },
        h('button', { className: 'a2ui-export-button', type: 'button', 'aria-label': t('diagramZoomOut'),
          disabled: zoomOut >= scale, onClick: () => setManualZoom(zoomOut) }, '−'),
        h('output', { className: 'a2ui-caption', 'aria-live': 'off' }, `${Math.max(1, Math.round(scale * 100))}%`),
        h('button', { className: 'a2ui-export-button', type: 'button', 'aria-label': t('diagramZoomIn'),
          disabled: zoomIn <= scale, onClick: () => setManualZoom(zoomIn) }, '+'),
        h('button', { className: 'a2ui-export-button', type: 'button', onClick: () => setManualZoom(undefined),
          disabled: manualZoom === undefined }, t('diagramFit')),
      ),
      h('div', { className: 'a2ui-caption a2ui-diagram-details', role: 'status',
        title: active ? `${active.label} · ${connections}` : undefined },
        active ? h(React.Fragment, null, h('strong', null, active.label), ' · ', connections) : null,
      ),
    ),
    h('div', { className: 'a2ui-diagram-viewport', ref, ...accessibility, role: 'group', 'aria-label': label },
      h('div', { className: 'a2ui-diagram-stage' },
        h('svg', { xmlns: 'http://www.w3.org/2000/svg',
          role: streaming ? 'img' : 'group', 'aria-label': label, viewBox: `0 0 ${diagram.width} ${diagram.height}`,
          width: Math.ceil(diagram.width * scale), height: Math.ceil(diagram.height * scale),
        },
        h('defs', null,
          h('marker', { id: markerId, viewBox: '0 0 10 10', refX: 9.5, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' },
            h('path', { d: 'M0 0 L10 5 L0 10 Z', fill: 'context-stroke' }),
          ),
        ),
        ...diagram.edges.map(({ edge, points, label: at }, index) => {
          const incident = active && (edge.from === active.id || edge.to === active.id)
          const edgeLabel = edge.label?.trim()
          return h('g', { key: index, className: 'a2ui-diagram-edge', 'aria-hidden': true,
            'data-highlight': active ? incident ? 'active' : 'dim' : undefined,
          },
          h('path', { d: pathData(points), fill: 'none', className: 'a2ui-diagram-link',
            markerEnd: (edge.directed ?? mode === 'flow') ? `url(#${markerId})` : undefined }),
          edgeLabel ? h('text', { x: at.x, y: at.y - 5, textAnchor: 'middle', className: 'a2ui-diagram-edge-text' },
            h('title', null, edgeLabel),
            labelLines(edgeLabel, 24, 1)[0],
          ) : null,
          )
        }),
        ...diagram.nodes.map((placed, index) => {
          const { node } = placed
          const isSelected = active?.id === node.id
          const connected = adjacent.has(node.id)
          return h('g', {
            key: node.id, className: `a2ui-diagram-node a2ui-diagram-${node.kind ?? 'step'}`,
            'data-diagram-index': index, 'data-highlight': active ? isSelected ? 'active' : connected ? 'connected' : 'dim' : undefined,
            ...(!streaming ? {
              role: 'button', tabIndex: index === shownFocus ? 0 : -1, 'aria-label': node.label, 'aria-pressed': isSelected,
              onClick: () => toggleNode(node.id), onFocus: () => setFocused(index),
              onKeyDown: (event: React.KeyboardEvent<SVGGElement>) => onNodeKey(event, index),
            } : {}),
          }, h('title', null, node.label), diagramNode(placed))
        }),
        ),
      ),
    ),
    jsonExport(scope, component, () => ({
      mode, direction,
      nodes: nodes.map(({ id, label, kind }) => ({ id, label, ...(kind ? { kind } : {}) })),
      edges: edges.map(({ from, to, label, directed }) => ({
        from, to, ...(label === undefined ? {} : { label }), directed: directed ?? mode === 'flow',
      })),
    })),
  )
}

export function DiagramView({ component, scope }: DiagramProps): ReturnType<typeof h> {
  const { streaming, t } = scope.view
  const graph = resolveDiagram(component, resolveContext(scope), '')
  if (graph.kind !== 'ready') {
    return emptyChart(scope, component, t(graph.kind === 'pending' && streaming ? 'displayWaiting' : 'displayInvalid'))
  }
  return h(DiagramCanvas, { scope, component, data: graph.value })
}
