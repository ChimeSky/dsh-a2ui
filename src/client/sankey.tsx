import * as React from 'react'
import { h } from './h.js'
import type { A2UIComponent } from '../shared/validate.js'
import { resolveSankey, type SankeyData } from '../shared/sankey.js'
import { accessibilityAttributes, resolveContext, text, type Scope } from './context.js'
import { caption, emptyChart, seriesColor } from './charts.js'
import { ChartTooltip } from './chart-tooltip.js'
import { graphExport } from './data-export.js'
import { layoutSankey, SANKEY_LABEL_FONT, SANKEY_LABEL_GAP, SANKEY_LABEL_LINE_HEIGHT, type SankeyLayout } from './sankey-layout.js'

interface SankeyProps {
  scope: Scope
  component: A2UIComponent
}

interface Mark {
  key: string
  anchor: { x: number; y: number }
  lines: string[]
  nodeId?: string
  tooltipSide?: 'left' | 'right'
}

interface Readout {
  key: string
  point?: Mark['anchor']
  input: 'pointer' | 'keyboard' | 'touch'
  node?: { anchor: SVGRectElement; side: 'left' | 'right'; avoid: SVGTextElement }
}

type Flow = SankeyLayout['flows'][number]

const NODE_COLORS = [
  ...Array.from({ length: 8 }, (_, index) => seriesColor(index, undefined)),
  '#9f60d5', '#0b9f8d', '#cc7b32', '#db527c', '#5674e2', '#71a341', '#bd9254', '#8998b3',
  '#6d9fec', '#178346', '#cb9050', '#a64a8d', '#8051bf', '#1f88af', '#c65b48', '#637488',
  '#3879b9', '#4ab38e', '#da9d25', '#c4669f', '#a28ada', '#437b7b', '#e38c78', '#a39c62',
]

function sankeyFooter(scope: Scope, component: A2UIComponent, data: SankeyData, unit: string): ReturnType<typeof h> | null {
  const { nodes, edges } = data
  if (nodes.length === 0 && edges.length === 0) return null
  const labels = new Map(nodes.map(({ id, label }) => [id, label]))
  const columns = ['from_id', 'from', 'to_id', 'to', 'value']
  if (unit !== '') columns.push('unit')
  return graphExport(scope, component, columns, function* () {
    for (const { from, to, value } of edges) yield [from, labels.get(from), to, labels.get(to), value, ...(unit ? [unit] : [])]
  }, () => ({
    ...(unit ? { unit } : {}),
    nodes: nodes.map(({ id, label, color }) => ({ id, label, ...(color === undefined ? {} : { color }) })),
    edges: edges.map(({ from, to, value }) => ({ from, to, value })),
  }))
}

function SankeyCanvas({ scope, component, data, unit }: SankeyProps & { data: SankeyData; unit: string }): ReturnType<typeof h> {
  const { t, streaming } = scope.view
  const viewport = React.useRef<HTMLDivElement>(null)
  const svg = React.useRef<SVGSVGElement>(null)
  const anchor = React.useRef<SVGCircleElement>(null)
  const hintId = React.useId()
  const gradientId = (index: number): string => `a2ui-sankey-${hintId.replace(/[^a-zA-Z0-9_-]/gu, '')}-${index}`
  const [width, setWidth] = React.useState(640)
  const [measureLabel, setMeasureLabel] = React.useState<(text: string) => number>()
  const [selected, setSelected] = React.useState<string>()
  const [focused, setFocused] = React.useState<string>()
  const [readout, setReadout] = React.useState<Readout>()
  React.useEffect(() => {
    const element = viewport.current
    if (!element) return undefined
    const measure = (): void => {
      if (element.clientWidth > 0) setWidth(element.clientWidth)
    }
    measure()
    const browser = element.ownerDocument.defaultView
    const context = browser?.CanvasRenderingContext2D
      ? element.ownerDocument.createElement('canvas').getContext('2d') : null
    if (context) {
      context.font = SANKEY_LABEL_FONT
      setMeasureLabel(() => (text: string) => context.measureText(text).width)
    }
    browser?.addEventListener('resize', measure)
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    observer?.observe(element)
    return () => {
      observer?.disconnect()
      browser?.removeEventListener('resize', measure)
    }
  }, [])

  const layout = React.useMemo(() => layoutSankey(data, width, measureLabel), [data, width, measureLabel])
  const orderedNodes = [...layout.nodes].sort((a, b) => a.column - b.column || a.y - b.y || a.index - b.index)
  const labelById = new Map(data.nodes.map(({ id, label }) => [id, label]))
  const colorById = new Map(data.nodes.map(({ id, color }, index) => [id, color ?? NODE_COLORS[index]]))
  const withUnit = (value: number | string): string => unit ? `${value} ${unit}` : String(value)
  const nodeMarks: Mark[] = orderedNodes.map(({ node, column, x, y, width, height, incoming, outgoing }) => ({
    key: 'node-' + node.id, nodeId: node.id, anchor: { x: x + width / 2, y: y + height / 2 },
    tooltipSide: column === 0 ? 'right' : 'left',
    lines: [node.label, `${t('sankeyIn')} ${withUnit(incoming)}`, `${t('sankeyOut')} ${withUnit(outgoing)}`],
  }))
  const flowMark = (flow: Flow): Mark => ({
    key: 'flow-' + flow.index, anchor: flow.anchor,
    lines: [
      `${labelById.get(flow.edge.from)} → ${labelById.get(flow.edge.to)}`,
      withUnit(flow.edge.value), `${t('sankeyOutflowShare')} ${flow.percentage}`,
    ],
  })
  const flowMarks = layout.flows.map(flowMark)
  const marks = [...nodeMarks, ...flowMarks]
  const active = nodeMarks.find((mark) => mark.nodeId === selected)?.nodeId
  const cursor = marks.find((mark) => mark.key === focused)?.key ?? marks[0]?.key
  const tip = readout ? marks.find((mark) => mark.key === readout.key) : undefined
  const point = readout?.node ? undefined : readout?.point ?? tip?.anchor

  const clear = (): void => {
    setSelected(undefined)
    setReadout(undefined)
  }

  const hasOutsideDismissal = active !== undefined || readout?.input === 'touch'
  React.useEffect(() => {
    const element = viewport.current
    if (streaming || !hasOutsideDismissal || !element) return undefined
    const doc = element.ownerDocument
    const check = (event: MouseEvent): void => {
      if (!element.contains(event.target as Node | null)) clear()
    }
    doc.addEventListener('click', check, true)
    return () => doc.removeEventListener('click', check, true)
  }, [streaming, hasOutsideDismissal])

  React.useEffect(() => {
    if (readout?.input === 'keyboard') (readout.node?.avoid ?? anchor.current)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [readout])

  const select = (id: string): void => setSelected((last) => last === id ? undefined : id)
  const showReadout = (mark: Mark, element: SVGGElement, input: Readout['input'], point?: Mark['anchor']): void => {
    const side = mark.tooltipSide
    const rect = side && element.querySelector<SVGRectElement>('.a2ui-sankey-node')
    const label = side && element.querySelector<SVGTextElement>('.a2ui-sankey-label')
    const node = side && rect && label ? { anchor: rect, avoid: label, side } : undefined
    setReadout({ key: mark.key, point, input, node })
  }
  const showPointer = (mark: Mark, event: React.PointerEvent<SVGGElement>, input: 'pointer' | 'touch'): void => {
    const bounds = svg.current?.getBoundingClientRect()
    const point = bounds && bounds.width > 0 && bounds.height > 0 ? {
      x: (event.clientX - bounds.left) * layout.width / bounds.width,
      y: (event.clientY - bounds.top) * layout.height / bounds.height,
    } : undefined
    showReadout(mark, event.currentTarget, input, point)
  }

  const onKeyDown = (event: React.KeyboardEvent<SVGGElement>, mark: Mark): void => {
    const index = marks.indexOf(mark)
    let next: number
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowUp': next = (index - 1 + marks.length) % marks.length; break
      case 'ArrowRight':
      case 'ArrowDown': next = (index + 1) % marks.length; break
      case 'Home': next = 0; break
      case 'End': next = marks.length - 1; break
      case 'Enter':
      case ' ':
        event.preventDefault()
        if (mark.nodeId !== undefined) select(mark.nodeId)
        showReadout(mark, event.currentTarget, 'keyboard')
        return
      case 'Escape':
        if (active === undefined && !tip) return
        event.stopPropagation()
        clear()
        return
      default: return
    }
    event.preventDefault()
    const target = marks[next]
    const element = svg.current?.querySelector<SVGGElement>(`[data-sankey-mark="${target.key}"]`)
    if (element) {
      element.focus({ preventScroll: true })
      showReadout(target, element, 'keyboard')
    }
  }

  const interaction = (mark: Mark): React.SVGProps<SVGGElement> => {
    if (streaming) return {}
    return {
      role: mark.nodeId === undefined ? 'img' : 'button',
      tabIndex: cursor === mark.key ? 0 : -1,
      'aria-label': mark.lines.join(' · '),
      'aria-pressed': mark.nodeId === undefined ? undefined : active === mark.nodeId,
      onPointerEnter: (event) => { if (event.pointerType !== 'touch') showPointer(mark, event, 'pointer') },
      onPointerLeave: () => setReadout((current) => current?.key === mark.key && current.input === 'pointer' ? undefined : current),
      onPointerUp: (event) => { if (event.pointerType === 'touch') showPointer(mark, event, 'touch') },
      onFocus: (event) => {
        setFocused(mark.key)
        if (event.currentTarget.matches(':focus-visible')) showReadout(mark, event.currentTarget, 'keyboard')
      },
      onBlur: () => setReadout((current) => current?.key === mark.key && current.input === 'keyboard' ? undefined : current),
      onClick: mark.nodeId === undefined ? undefined : () => select(mark.nodeId!),
      onKeyDown: (event) => onKeyDown(event, mark),
    }
  }

  const highlighted = new Set<string>()
  if (active !== undefined) {
    for (const { edge } of layout.flows) {
      if (edge.from === active) highlighted.add(edge.to)
      if (edge.to === active) highlighted.add(edge.from)
    }
  }
  const drawFlows = layout.flows.map((flow, index) => ({ flow, mark: flowMarks[index] }))
    .sort((a, b) => b.flow.width - a.flow.width || a.flow.index - b.flow.index)
  const label = accessibilityAttributes(scope, component)['aria-label'] ?? (text(scope, component.caption) || t('sankey'))
  const lastColumn = Math.max(...orderedNodes.map((item) => item.column))
  const showsShares = layout.flows.some((flow) => flow.label !== undefined)
  return h('div', { className: 'a2ui-chart-wrap a2ui-sankey' },
    caption(scope, component),
    streaming ? null : h('span', { className: 'a2ui-visually-hidden', id: hintId }, t('sankeyKeyboard')),
    h('div', { className: 'a2ui-sankey-plot' },
      h('div', { className: 'a2ui-sankey-viewport', ref: viewport,
        onScroll: () => setReadout((current) => current?.input === 'pointer' ? undefined : current),
        onClick: (event: React.MouseEvent<HTMLDivElement>) => {
          if (!(event.target as Element).closest?.('[data-sankey-mark]')) clear()
        },
      },
        h('svg', { ref: svg, width: layout.width, height: layout.height, viewBox: `0 0 ${layout.width} ${layout.height}`,
          role: streaming ? 'img' : 'group', 'aria-label': label, 'aria-describedby': streaming ? undefined : hintId,
        },
          h('defs', null, ...layout.flows.map((flow) => h('linearGradient', {
            key: flow.index, id: gradientId(flow.index), gradientUnits: 'userSpaceOnUse',
            x1: flow.points[0].x, x2: flow.points[flow.points.length - 1].x, y1: 0, y2: 0,
          },
          h('stop', { offset: '0%', stopColor: colorById.get(flow.edge.from) }),
          h('stop', { offset: '100%', stopColor: colorById.get(flow.edge.to) }),
          ))),
          ...drawFlows.map(({ flow, mark }) => {
            const { edge } = flow
            const related = active === edge.from || active === edge.to
            return h('g', { key: mark.key, 'data-sankey-mark': mark.key, 'data-highlight': tip?.key === mark.key || related ? 'active' : active ? 'dim' : undefined,
              ...interaction(mark),
            },
            h('path', {
              className: 'a2ui-sankey-band', d: flow.path, fill: `url(#${gradientId(flow.index)})`,
              stroke: flow.width >= 3 ? `url(#${gradientId(flow.index)})` : undefined,
              'data-separator': flow.width >= 3 ? '' : undefined,
            }),
            !streaming && flow.width < 8 ? h('path', { d: flow.centerline, fill: 'none', stroke: 'transparent', strokeWidth: 8,
              'aria-hidden': true }) : null)
          }),
          ...drawFlows.flatMap(({ flow, mark }) => flow.label ? [h('text', {
            key: `share-${flow.index}`, className: 'a2ui-sankey-share',
            x: flow.label.x, y: flow.label.y, textAnchor: 'middle', dominantBaseline: 'central',
            'data-highlight': active && active !== flow.edge.from && active !== flow.edge.to && tip?.key !== mark.key ? 'dim' : undefined,
            'aria-hidden': true, pointerEvents: 'none',
          }, flow.percentage)] : []),
          ...orderedNodes.map(({ node, column, x, y, width, height, radius, labelLines }, i) => {
            const mark = nodeMarks[i]
            const labelX = column === 0 ? x - SANKEY_LABEL_GAP : x + width + SANKEY_LABEL_GAP
            const firstLineY = y + height / 2 - (labelLines.length - 1) * SANKEY_LABEL_LINE_HEIGHT / 2
            return h('g', { key: mark.key, 'data-sankey-mark': mark.key, 'data-sankey-node': node.id,
              'data-highlight': active ? (active === node.id ? 'active' : highlighted.has(node.id) ? 'related' : 'dim') : undefined,
              ...interaction(mark),
            },
            h('rect', {
              className: 'a2ui-sankey-node', x, y, width, height,
              rx: radius, fill: colorById.get(node.id),
            }),
            h('text', {
              className: column === lastColumn || column === 0 ? 'a2ui-sankey-label' : 'a2ui-sankey-label a2ui-sankey-label-interior',
              textAnchor: column === 0 ? 'end' : 'start', dominantBaseline: 'central',
            }, ...labelLines.map((line, index) => h('tspan', {
              key: index, x: labelX, y: firstLineY + index * SANKEY_LABEL_LINE_HEIGHT,
            }, line))))
          }),
          point ? h('circle', { ref: anchor, cx: point.x, cy: point.y, r: 1, opacity: 0, pointerEvents: 'none', 'aria-hidden': true }) : null,
        ),
      ),
      tip && !streaming ? h(ChartTooltip, {
        anchor: readout?.node?.anchor ?? anchor, lines: tip.lines,
        viewport: viewport.current ?? undefined, placement: readout?.node,
      }) : null,
    ),
    streaming ? null : h('div', { className: 'a2ui-sankey-footer' },
      sankeyFooter(scope, component, data, unit),
      showsShares ? h('span', { className: 'a2ui-caption' }, t('sankeyShareNote')) : null,
    ),
  )
}

export function SankeyView({ scope, component }: SankeyProps): ReturnType<typeof h> {
  const { streaming, t } = scope.view
  const graph = resolveSankey(component, resolveContext(scope), '')
  if (graph.kind !== 'ready') {
    return emptyChart(scope, component, t(graph.kind === 'pending' && streaming ? 'displayWaiting' : 'displayInvalid'))
  }
  const unit = text(scope, component.unit)
  if (!graph.value.edges.some((edge) => edge.value > 0)) {
    return emptyChart(scope, component, t('sankeyEmpty'), sankeyFooter(scope, component, graph.value, unit))
  }
  return h(SankeyCanvas, { scope, component, data: graph.value, unit })
}
