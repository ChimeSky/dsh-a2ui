import * as React from 'react'
import { h } from './h.js'
import type { A2UIComponent } from '../shared/validate.js'
import { histogramBins, interpolateNumber, resolveBoxSamples, resolveHistogramSamples, summarizeBox, type HistogramBin } from '../shared/distribution.js'
import { axisFraction } from '../shared/plot-data.js'
import { isPlainObject } from '../shared/json.js'
import { accessibilityAttributes, resolveContext, text, type Scope } from './context.js'
import { caption, emptyChart, numericTickLabels, seriesColor, useChartWidth } from './charts.js'
import { ChartTooltip } from './chart-tooltip.js'
import { dataExport } from './data-export.js'

interface ChartProps {
  component: A2UIComponent
  scope: Scope
}

interface Mark {
  graphic: React.ReactNode
  lines: string[]
}

interface Layout {
  grid: React.ReactNode
  marks: Mark[]
}

interface Selection {
  index: number
  anchor: SVGGraphicsElement
  mode: 'hover' | 'touch' | 'keyboard'
  value?: string
}

function DistributionFrame({ scope, component, titleKey, height, layout, footer }: ChartProps & {
  titleKey: string
  height: number
  layout: (width: number) => Layout
  footer: React.ReactNode
}): ReturnType<typeof h> {
  const { t, streaming } = scope.view
  const sideReadout = component.component === 'BoxPlot'
  const ref = React.useRef<HTMLDivElement>(null)
  const width = useChartWidth(ref, true)
  const helpId = React.useId()
  const [selected, setSelected] = React.useState<Selection>()
  const pointer = React.useRef('')
  const { grid, marks } = layout(width)
  React.useEffect(() => {
    const frame = ref.current
    if (selected?.mode !== 'touch' || !frame) return undefined
    const doc = frame.ownerDocument
    const dismiss = (event: PointerEvent): void => {
      if (!frame.contains(event.target as Node)) setSelected(undefined)
    }
    doc.addEventListener('pointerdown', dismiss)
    return () => doc.removeEventListener('pointerdown', dismiss)
  }, [selected])
  const active = selected === undefined ? undefined : marks[selected.index]
  const lines = !active || !selected ? [] : selected.value === undefined
    ? active.lines
    : [active.lines[0], t('boxOutlier') + ': ' + selected.value, ...active.lines.slice(1)]
  const a11y = accessibilityAttributes(scope, component)
  const label = a11y['aria-label'] ?? (text(scope, component.caption) || t(titleKey))
  const selectMark = (index: number): void => {
    const anchor = ref.current?.querySelector<SVGGraphicsElement>(`[data-distribution-index="${index}"]`)
    if (anchor) setSelected({ index, anchor, mode: 'keyboard' })
  }
  const handleKey = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const count = marks.length
    const index = selected?.index
    let next: number
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown': next = index === undefined ? 0 : (index + 1) % count; break
      case 'ArrowLeft':
      case 'ArrowUp': next = index === undefined ? count - 1 : (index - 1 + count) % count; break
      case 'Home': next = 0; break
      case 'End': next = count - 1; break
      case 'Escape':
        if (!selected) return
        event.preventDefault()
        event.stopPropagation()
        setSelected(undefined)
        return
      default: return
    }
    event.preventDefault()
    selectMark(next)
  }
  const point = (target: EventTarget): { anchor?: SVGGraphicsElement; value?: string } => {
    const element = target as Element
    const anchor = element.closest?.<SVGGraphicsElement>('[data-distribution-outlier]') ?? undefined
    return { anchor, value: anchor?.getAttribute('data-distribution-outlier') ?? undefined }
  }

  const plot = h('div', {
      ref, className: 'a2ui-plot-frame',
      ...(streaming ? {} : {
        ...a11y, role: 'group', tabIndex: 0, 'aria-label': label, 'aria-describedby': helpId,
        onFocus: () => selectMark(0), onBlur: () => setSelected(undefined), onKeyDown: handleKey,
        onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => { pointer.current = event.pointerType },
        onPointerCancel: () => { pointer.current = '' },
      }),
    },
    h('svg', {
      viewBox: `0 0 ${width} ${height}`, className: 'a2ui-chart-svg a2ui-axis',
      style: { maxHeight: height }, role: 'img', 'aria-label': label, 'aria-hidden': !streaming || undefined,
    },
    grid,
    ...marks.map(({ graphic }, index) => h('g', {
      key: index, 'data-distribution-index': index,
      className: selected?.index === index ? 'a2ui-distribution-active' : undefined,
      ...(!streaming ? {
        onPointerOver: (event: React.PointerEvent<SVGGElement>) => {
          if (event.pointerType === 'touch') return
          const { anchor, value } = point(event.target)
          setSelected({ index, anchor: anchor ?? event.currentTarget, mode: 'hover', value })
        },
        onPointerLeave: () => setSelected((current) => current?.mode === 'hover' && current.index === index ? undefined : current),
        onClick: (event: React.MouseEvent<SVGGElement>) => {
          if (pointer.current !== 'touch') return
          pointer.current = ''
          const { anchor, value } = point(event.target)
          const target = anchor ?? event.currentTarget
          setSelected((current) => current?.mode === 'touch' && current.anchor === target
            ? undefined : { index, anchor: target, mode: 'touch', value })
        },
      } : {}),
    }, graphic)),
    ),
    streaming ? null : h('span', { className: 'a2ui-visually-hidden', id: helpId }, t('distributionKeyboard')),
    streaming ? null : h('span', { className: 'a2ui-visually-hidden', role: 'status' }, selected?.mode === 'keyboard' ? lines.join(' · ') : ''),
    !sideReadout && selected && lines.length > 0 ? h(ChartTooltip, { anchor: selected.anchor, lines }) : null,
  )
  return h('div', { className: 'a2ui-chart-wrap a2ui-distribution' },
    caption(scope, component),
    sideReadout ? h('div', { className: 'a2ui-box-layout' },
      plot,
      h('div', { className: 'a2ui-box-readout', 'aria-hidden': true },
        ...lines.map((line, index) => h(index === 0 ? 'strong' : 'div', { key: index }, line)),
      ),
    ) : plot,
    footer,
  )
}

function axisTicks(min: number, max: number, count: number): number[] {
  return min === max ? [min] : [...new Set(Array.from({ length: count }, (_, i) => interpolateNumber(min, max, i / (count - 1))))]
}

function xAxis(min: number, max: number, left: number, width: number, top: number, bottom: number, unit: string): Layout['grid'] {
  const ticks = axisTicks(min, max, width < 300 ? 3 : 5)
  const labels = numericTickLabels(ticks)
  const last = ticks.length - 1
  const showLast = last > 0 && (labels[0].length + labels[last].length) * 6.5 + 8 < width
  const lastStart = left + width - (showLast ? labels[last].length * 6.5 + 8 : 0)
  let previousEnd = left
  return h('g', { className: 'a2ui-grid', 'aria-hidden': true },
    ...ticks.map((value, index) => {
      const point = left + width * position(value, min, max)
      const anchor = last === 0 ? 'middle' : index === 0 ? 'start' : index === last ? 'end' : 'middle'
      const labelWidth = labels[index].length * 6.5
      const show = index === 0 || (index === last ? showLast
        : point - labelWidth / 2 >= previousEnd + 8 && point + labelWidth / 2 < lastStart)
      if (show) previousEnd = point + (anchor === 'start' ? labelWidth : labelWidth / 2)
      return h('g', { key: index },
        h('line', { x1: point, x2: point, y1: top, y2: bottom }),
        show ? h('text', { x: point, y: bottom + 16, textAnchor: anchor, fontSize: 11 }, labels[index]) : null,
      )
    }),
    unit === '' ? null : h('text', { x: left + width / 2, y: bottom + 33, textAnchor: 'middle', fontSize: 11 },
      shortLabel(unit, Math.max(2, Math.floor(width / 11)))),
  )
}

function position(value: number, min: number, max: number): number {
  return min === max ? 0.5 : Math.max(0, Math.min(1, axisFraction(value, min, max)))
}

function shortLabel(textValue: string, length: number): string {
  const chars = Array.from(textValue)
  return chars.length <= length ? textValue : chars.slice(0, length - 1).join('') + '…'
}

export function BoxPlotView({ component, scope }: ChartProps): ReturnType<typeof h> {
  const { t, streaming } = scope.view
  const data = resolveBoxSamples(component.series, resolveContext(scope), '/series')
  if (data.kind !== 'ready') return emptyChart(scope, component, t(data.kind === 'pending' && streaming ? 'displayWaiting' : 'displayInvalid'))
  const definitions = Array.isArray(component.series) ? component.series : []
  const groups = data.value.map((values, index) => {
    const definition = definitions[index]
    const label = isPlainObject(definition) ? text(scope, definition.label) : ''
    return { label: label || `${t('series')} ${index + 1}`, values, stats: summarizeBox(values) }
  })
  const summaries = groups.flatMap(({ stats }) => stats === undefined ? [] : [stats])
  const unit = text(scope, component.valueSuffix)
  const metadata = unit ? { unit } : undefined
  const footer = h(React.Fragment, null,
    data.units > 0 ? dataExport(scope, component, ['series_index', 'series', 'sample_index', 'value'], function* () {
      for (const [index, group] of groups.entries()) {
        for (const [sample, value] of group.values.entries()) yield [index + 1, group.label, sample + 1, value]
      }
    }, metadata, 'samples') : null,
    summaries.length > 0 ? dataExport(scope, component,
      ['series_index', 'series', 'count', 'missing', 'min', 'q1', 'median', 'q3', 'max', 'whisker_low', 'whisker_high', 'outlier_count', 'outliers'],
      function* () {
        for (const [index, { label, values, stats }] of groups.entries()) {
          yield [index + 1, label, stats?.count ?? 0, stats?.missing ?? values.length, stats?.min, stats?.q1,
            stats?.median, stats?.q3, stats?.max, stats?.whiskerLow, stats?.whiskerHigh, stats?.outliers.length ?? 0, stats?.outliers ?? []]
        }
      }, { ...metadata, quartileMethod: 'R-7', whiskerIqrMultiplier: 1.5 }, 'summary') : null,
  )
  if (summaries.length === 0) return emptyChart(scope, component, t('distributionEmpty'), footer)

  const min = Math.min(...summaries.map((stats) => stats.min))
  const max = Math.max(...summaries.map((stats) => stats.max))
  const rowHeight = Math.max(30, Math.ceil(140 / groups.length))
  const bottom = 16 + rowHeight * groups.length
  const height = bottom + (unit ? 40 : 24)
  const layout = (width: number): Layout => {
    const left = width < 360 ? 75 : 112
    const plotWidth = width - left - 18
    const at = (value: number): number => left + 4 + (plotWidth - 8) * position(value, min, max)
    const marks = groups.map(({ label, values, stats }, index): Mark => {
      const y = 16 + rowHeight * (index + 0.5)
      const color = seriesColor(index, undefined)
      const shape = stats === undefined ? h('text', { x: left + 8, y: y + 4, className: 'a2ui-distribution-missing' }, '–') : h('g', null,
        h('line', { x1: at(stats.whiskerLow), x2: at(stats.whiskerHigh), y1: y, y2: y, stroke: color, strokeWidth: 1.5 }),
        ...[...new Set([stats.whiskerLow, stats.whiskerHigh])].map((end) =>
          h('line', { key: end, x1: at(end), x2: at(end), y1: y - 5, y2: y + 5, stroke: color, strokeWidth: 1.5 })),
        stats.q1 === stats.q3
          ? h('circle', { cx: at(stats.median), cy: y, r: 3.8, fill: color, 'data-box-flat': '' })
          : h(React.Fragment, null,
              h('rect', { x: at(stats.q1), y: y - 9, width: at(stats.q3) - at(stats.q1), height: 18, rx: 2,
                fill: color, fillOpacity: 0.24, stroke: color, strokeWidth: 1.5 }),
              h('line', { x1: at(stats.median), x2: at(stats.median), y1: y - 10, y2: y + 10, className: 'a2ui-box-median' }),
            ),
        ...[...new Set(stats.outliers)].map((value) =>
          h('circle', { key: value, cx: at(value), cy: y, r: 3, fill: color, 'data-distribution-outlier': String(value) })),
      )
      const sampleCount = `${t('distributionCount')}: ${stats?.count ?? 0}`
      const missing = stats?.missing ?? values.length
      const count = missing > 0 ? `${sampleCount} · ${t('distributionMissing')}: ${missing}` : sampleCount
      return {
        graphic: h(React.Fragment, null,
          h('rect', { x: 0, y: y - rowHeight / 2 + 1, width, height: rowHeight - 2, rx: 3, className: 'a2ui-distribution-hit' }),
          h('text', { x: left - 6, y: y + 4, textAnchor: 'end', fontSize: 11 }, shortLabel(label, Math.floor((left - 8) / 11))),
          shape,
        ),
        lines: stats === undefined ? [label, count] : [
          label, count,
          `${t('boxMedian')}: ${stats.median}`,
          `Q1: ${stats.q1} · Q3: ${stats.q3}`,
          `${t('boxWhiskers')}: ${stats.whiskerLow} – ${stats.whiskerHigh}`,
          `${t('boxOutliers')}: ${stats.outliers.length}`,
        ],
      }
    })
    return { grid: xAxis(min, max, left + 4, plotWidth - 8, 14, bottom, unit), marks }
  }
  return h(DistributionFrame, { scope, component, titleKey: 'boxPlot', height, layout, footer })
}

const HISTOGRAM_TOP = 26
const HISTOGRAM_BOTTOM = 202

function histogramLayout(bins: HistogramBin[], width: number, unit: string, t: (key: string) => string): Layout {
  const start = bins[0].lower
  const end = bins[bins.length - 1].upper
  const max = Math.max(...bins.map((bin) => bin.count))
  const step = Math.max(1, Math.ceil(max / 4))
  const countTicks = Array.from({ length: Math.ceil(max / step) + 1 }, (_, index) => index * step)
  const left = 42, right = 18
  const plotWidth = width - left - right
  const plotHeight = HISTOGRAM_BOTTOM - HISTOGRAM_TOP
  const x = (value: number): number => left + plotWidth * position(value, start, end)
  const y = (value: number): number => HISTOGRAM_BOTTOM - plotHeight * value / countTicks[countTicks.length - 1]
  const grid = h(React.Fragment, null,
    h('g', { className: 'a2ui-grid', 'aria-hidden': true },
      h('text', { x: left, y: 14, fontSize: 11 }, t('histogramFrequency')),
      ...countTicks.map((value) => h('g', { key: value },
        h('line', { x1: left, x2: width - right, y1: y(value), y2: y(value) }),
        h('text', { x: left - 7, y: y(value) + 4, textAnchor: 'end', fontSize: 11 }, String(value)),
      )),
    ),
    xAxis(start, end, left, plotWidth, HISTOGRAM_TOP, HISTOGRAM_BOTTOM, unit),
  )
  return { grid, marks: bins.map((bin) => {
    const lo = start === end ? left + plotWidth * 0.3 : x(bin.lower)
    const hi = start === end ? left + plotWidth * 0.7 : x(bin.upper)
    const gap = Math.min(1.5, (hi - lo) / 5)
    const interval = bin.lower === bin.upper ? String(bin.lower) : `[${bin.lower}, ${bin.upper}${bin.upperInclusive ? ']' : ')'}`
    return {
      graphic: h(React.Fragment, null,
        h('rect', { x: lo, y: HISTOGRAM_TOP, width: hi - lo, height: plotHeight, className: 'a2ui-distribution-hit' }),
        h('rect', { x: lo + gap / 2, y: y(bin.count), width: Math.max(0, hi - lo - gap), height: HISTOGRAM_BOTTOM - y(bin.count),
          className: 'a2ui-histogram-bar', fill: seriesColor(0, undefined), 'data-histogram-count': bin.count }),
      ),
      lines: [`${unit ? `${interval} ${unit}` : interval}`, `${t('histogramFrequency')}: ${bin.count}`],
    }
  }) }
}

export function HistogramView({ component, scope }: ChartProps): ReturnType<typeof h> {
  const { streaming, t } = scope.view
  const data = resolveHistogramSamples(component.values, resolveContext(scope), '/values')
  if (data.kind !== 'ready') return emptyChart(scope, component, t(data.kind === 'pending' && streaming ? 'displayWaiting' : 'displayInvalid'))
  const requested = typeof component.bins === 'number' ? component.bins : undefined
  const bins = histogramBins(data.value, requested)
  const unit = text(scope, component.valueSuffix)
  const metadata = unit ? { unit } : undefined
  const footer = h(React.Fragment, null,
    data.units > 0 ? dataExport(scope, component, ['sample_index', 'value'], function* () {
      for (const [index, sample] of data.value.entries()) yield [index + 1, sample]
    }, metadata, 'samples') : null,
    bins.length > 0 ? dataExport(scope, component, ['lower', 'upper', 'count', 'upper_inclusive'], function* () {
      for (const bin of bins) yield [bin.lower, bin.upper, bin.count, bin.upperInclusive]
    }, { ...metadata, rule: requested === undefined ? 'sturges' : 'equal_width', requestedBins: requested ?? null }, 'summary') : null,
  )
  if (bins.length === 0) return emptyChart(scope, component, t('distributionEmpty'), footer)
  return h(DistributionFrame, {
    scope, component, titleKey: 'histogram', height: HISTOGRAM_BOTTOM + (unit ? 40 : 24),
    layout: (width: number) => histogramLayout(bins, width, unit, t), footer,
  })
}
