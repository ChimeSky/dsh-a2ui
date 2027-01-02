/**
 * DOM-level behaviour of the shipped browser bundle.
 *
 * The SSR harness proves structure; these tests prove the interaction contract
 * the review asked for with real events: a double click enqueues once, a rejected
 * send leaves the form editable so it can be retried, an edit made in the process
 * row is still there when the turn tail takes over, and a hidden call never
 * renders.
 *
 * The action path is exercised through the plugin's *own* `sendPrompt`, which
 * looks the Conversation service up through `sessions.scope(id).get(...)`; the
 * harness supplies that service, so a click proves the message would really be
 * queued — not that a test double was called.
 *
 * jsdom is a dev-only dependency; the bundle itself still needs only `react`.
 */
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { JSDOM } from 'jsdom'

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { pretendToBeVisual: true, url: 'http://localhost/' })
const { window } = dom

/** Node's own globals for `window`/`navigator` are read-only accessors. */
function defineGlobal(name, value) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
}

// The DOM globals must exist *before* `react-dom` is imported: it captures
// `document`/`window` while initializing, and with them missing the event system
// never receives a single event (silent, and very confusing).
defineGlobal('window', window)
defineGlobal('document', window.document)
defineGlobal('navigator', window.navigator)
defineGlobal('IS_REACT_ACT_ENVIRONMENT', true)
defineGlobal('HTMLElement', window.HTMLElement)
defineGlobal('HTMLInputElement', window.HTMLInputElement)
defineGlobal('MouseEvent', window.MouseEvent)
defineGlobal('Event', window.Event)

const { createRoot } = await import('react-dom/client')
const { loadView, React, ROOT, sessionEvents, toolDelta } = await import('../tools/lib/render-view.mjs')
const { act } = React

/** Messages the plugin would queue, in order. */
let sent = []
/** When set, the next queued send rejects with this message. */
let sendFailure = null

const feeds = new Map()
const { View, Tail } = loadView({
  eventSource: (sessionId) => feeds.get(sessionId),
  locale: 'en-US',
  // The plugin attaches the modal's Escape/Tab handling to `document`, so the
  // bundle must see the same document the test dispatches into.
  document: window.document,
  onSend: async (text, sessionId) => {
    if (sendFailure !== null) {
      const failure = sendFailure
      sendFailure = null
      throw new Error(failure)
    }
    sent.push({ text, sessionId })
  },
})

function surfaceBlock(messages) {
  return {
    kind: 'tool-result',
    callId: 'call_dom',
    name: 'a2ui',
    call: { name: 'a2ui', argsRaw: JSON.stringify({ messages }) },
    content: [{ type: 'text', text: 'rendered' }],
    isError: false,
    meta: { kind: 'a2ui', messages },
  }
}

function formMessages() {
  return [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 'form',
        dataModel: { name: '' },
        components: [
          { id: 'root', component: 'Column', children: ['field', 'slider', 'submit'] },
          { id: 'field', component: 'TextField', label: 'Name', value: { '@path': '/name' } },
          { id: 'slider', component: 'Slider', label: 'Amount', min: 0, max: 10, value: { '@path': '/amount' } },
          {
            id: 'submit',
            component: 'Button',
            child: 'submitLabel',
            action: { event: { name: 'save', context: { name: { '@path': '/name' }, amount: { '@path': '/amount' } } } },
          },
          { id: 'submitLabel', component: 'Text', text: 'Save' },
        ],
      },
    },
  ]
}

/** Each test gets its own session, so no editable state leaks between cases. */
let sessionSerial = 0

function viewProps(overrides = {}) {
  sessionSerial += 1
  return {
    callId: 'call_dom',
    toolName: 'a2ui',
    sessionId: `session-dom-${sessionSerial}`,
    phase: 'result',
    block: surfaceBlock(formMessages()),
    ...overrides,
  }
}

function tailProps(sessionId, nodes, turn) {
  return {
    turn: { turn, status: 'closed' },
    seq: 1,
    sessionId,
    useChat: (selector) => selector({ order: [...nodes.keys()], nodes, locations: { getTurn: () => [...nodes.keys()] } }),
  }
}

function nodeFor(root, turn, visibility = 'visible') {
  return { kind: 'tool-call', visibility, location: { kind: 'turn', turn: { turn } }, data: { root } }
}

function mount(element) {
  const container = window.document.getElementById('root')
  container.innerHTML = ''
  const root = createRoot(container)
  act(() => root.render(element))
  return {
    container,
    render: (next) => act(() => root.render(next)),
    unmount: () => act(() => root.unmount()),
  }
}

function query(container, selector) {
  const element = container.querySelector(selector)
  assert.ok(element !== null, `expected ${selector} to exist`)
  return element
}

test('compact Section streams inertly and survives history replay from result metadata', () => {
  const messages = [{ version: '1.0', createSurface: { surfaceId: 'summary', components: [
    { id: 'root', component: 'Section', title: 'What changed', description: 'Two points', children: ['body'] },
    { id: 'body', component: 'Text', text: 'Summary content' },
  ] } }]
  const { sessionId, callId } = viewProps()
  const feed = sessionEvents([])
  feeds.set(sessionId, feed)
  const mounted = mount(React.createElement(View, viewProps({
    callId, sessionId, phase: 'preparing',
    block: { phase: 'preparing', callId, name: 'a2ui', subCalls: [] },
  })))
  try {
    const raw = JSON.stringify({ presentation: 'compact', messages })
    act(() => feed.append(toolDelta(1, callId, raw.slice(0, -1), { name: 'a2ui' })))
    assert.equal(query(mounted.container, '.a2ui-compact-body').hasAttribute('inert'), true)
    assert.equal(query(mounted.container, 'section h3').textContent, 'What changed')
    assert.equal(mounted.container.querySelector('.a2ui-card-head'), null)
    const block = surfaceBlock(messages)
    block.meta.presentation = 'compact'
    block.call = undefined
    mounted.render(React.createElement(View, viewProps({ callId, sessionId, block })))
    assert.equal(query(mounted.container, '.a2ui-compact-body').hasAttribute('inert'), false)
    assert.equal(query(mounted.container, 'section h3').textContent, 'What changed')
    assert.equal(mounted.container.querySelector('.a2ui-compact-head'), null)
    assert.equal(mounted.container.querySelector('.a2ui-card-head'), null)
    block.meta = { kind: 'a2ui', messages, presentation: 'compact', title: 'Report' }
    mounted.render(React.createElement(View, viewProps({ block: { ...block } })))
    assert.equal(query(mounted.container, '.a2ui-compact-head').textContent, 'Report')
  } finally {
    mounted.unmount()
    feeds.delete(sessionId)
  }
})

test('scatter displays exact values with hover, keyboard and repeated taps on overlapping points', () => {
  const components = [
    { id: 'root', component: 'Column', children: ['plot', 'score'] },
    {
      id: 'plot', component: 'Plot', xLabel: 'Time (min)', yLabel: 'Score',
      plots: [
        { kind: 'scatter', label: 'Group A', points: { '@path': '/points' } },
        { kind: 'scatter', label: 'Group B', points: [{ x: 0, y: -1.23456789, label: 'Overlap' }] },
      ],
    },
    { id: 'score', component: 'Slider', label: 'Edit score', min: -5, max: 20, value: { '@path': '/points/0/y' } },
  ]
  const dataModel = { points: [{ x: 0, y: -1.23456789, label: 'First' }, { x: 20, y: 12.5, label: 'Last' }] }
  const block = surfaceBlock([{ version: '1.0', createSurface: { surfaceId: 'plot', components, dataModel } }])
  const { container, unmount } = mount(React.createElement(View, viewProps({ block })))
  try {
    const frame = query(container, '.a2ui-plot-frame[tabindex="0"]')
    const svg = query(frame, 'svg')
    const first = query(svg, '[data-plot-point="0"]')
    const overlap = query(svg, '[data-plot-point="2"]')
    assert.equal(first.getAttribute('cx'), overlap.getAttribute('cx'))
    assert.equal(first.getAttribute('cy'), overlap.getAttribute('cy'))
    assert.equal(frame.querySelectorAll('[tabindex]').length, 0, 'only the HTML frame is in the tab order')
    assert.match(container.textContent, /Time \(min\).*Score|Score.*Time \(min\)/u)
    act(() => first.dispatchEvent(new window.Event('pointerover', { bubbles: true })))
    const tooltip = () => query(container, '[role="tooltip"]').textContent
    assert.match(tooltip(), /Group A.*Time \(min\): 0.*Score: -1\.23456789/u)
    act(() => frame.focus())
    assert.equal(window.document.activeElement, frame)
    keyboard(frame, 'End')
    assert.match(tooltip(), /Overlap.*Group B/u)
    keyboard(frame, 'Escape')
    assert.equal(container.querySelector('[role="tooltip"]'), null)
    click(overlap)
    assert.match(tooltip(), /Overlap.*Overlapping point 2\/2/u)
    click(overlap)
    assert.match(tooltip(), /First.*Overlapping point 1\/2/u)
    typeInto(query(container, 'input[type="range"]'), '18')
    assert.ok(!container.querySelector('[role="tooltip"]'), 'a selection cannot point to replaced data')
    click(first)
    assert.match(tooltip(), /First.*Score: 18/u)
    act(() => query(container, 'input[type="range"]').focus())
    assert.ok(!container.querySelector('[role="tooltip"]'), 'focus leaving the plot clears its active mark')
  } finally {
    unmount()
  }
})

test('Plot legends toggle scatter series without moving visible points or leaving stale tooltips', () => {
  const block = surfaceBlock([{ version: '1.0', createSurface: {
    surfaceId: 'scatter-legend',
    components: [{ id: 'root', component: 'Plot', plots: [
      { kind: 'scatter', label: 'Group A', points: [{ x: 0, y: 1, label: 'A point' }] },
      { kind: 'scatter', label: 'Group B', points: [{ x: 9, y: 10, label: 'B point' }] },
    ] }],
  } }])
  const { container, unmount } = mount(React.createElement(View, viewProps({ block })))
  try {
    const [groupA, groupB] = container.querySelectorAll('.a2ui-legend-item')
    const ticks = () => [...container.querySelectorAll('.a2ui-grid text')].map((tick) => tick.textContent)
    const marks = () => [...container.querySelectorAll('[data-plot-point]')]
      .map((mark) => ['cx', 'cy', 'fill'].map((attr) => mark.getAttribute(attr)))
    const initialTicks = ticks()
    const initialMarks = marks()
    const bPoint = query(container, '[data-plot-point="1"]')
    act(() => bPoint.dispatchEvent(new window.Event('pointerover', { bubbles: true })))
    assert.match(query(container, '[role="tooltip"]').textContent, /B point/u)

    click(groupB)
    assert.equal(groupB.getAttribute('aria-pressed'), 'false')
    assert.ok(groupB.classList.contains('a2ui-legend-off'))
    assert.deepEqual(marks(), [initialMarks[0]])
    assert.deepEqual(ticks(), initialTicks)
    assert.ok(!container.querySelector('[role="tooltip"]'))

    click(groupA)
    assert.deepEqual(marks(), [])
    assert.deepEqual(ticks(), initialTicks)
    click(groupB)
    assert.equal(groupB.getAttribute('aria-pressed'), 'true')
    assert.deepEqual(marks(), [initialMarks[1]])
    click(groupA)
    assert.deepEqual(marks(), initialMarks)
  } finally {
    unmount()
  }
})

test('bubbles and linear fits toggle together while radius and axes stay stable', () => {
  const block = surfaceBlock([{ version: '1.0', createSurface: {
    surfaceId: 'bubbles',
    dataModel: { small: [
      { x: 0, y: 0, size: 5, label: 'Small bubble' },
      [1, 2, 20],
      [2, 4, 0],
      [3, 6],
    ] },
    components: [{ id: 'root', component: 'Plot', sizeLabel: 'Samples', plots: [
      { kind: 'scatter', label: 'Small', regression: 'linear', points: { '@path': '/small' } },
      { kind: 'scatter', label: 'Large', regression: 'linear', points: [
        [0, 0, 320], [4, 3, 80],
      ] },
      { kind: 'scatter', label: 'Vertical', regression: 'linear', points: [{ x: 2, y: 0 }, { x: 2, y: 8 }] },
    ] }],
  } }])
  const { container, unmount } = mount(React.createElement(View, viewProps({ block })))
  try {
    const point = (index) => query(container, `[data-plot-point="${index}"]`)
    const coords = () => ['cx', 'cy', 'r'].map((name) => point(0).getAttribute(name))
    const first = coords()
    assert.equal(Number(point(1).getAttribute('r')) / Number(first[2]), 2)
    assert.equal(point(2).getAttribute('fill'), 'transparent')
    assert.equal(point(3).getAttribute('r'), '3.5')
    assert.ok(point(4).compareDocumentPosition(point(0)) & window.Node.DOCUMENT_POSITION_FOLLOWING)
    assert.equal(container.querySelectorAll('[data-plot-regression]').length, 2)
    assert.match(container.textContent, /Small.*Linear fit · R² 1/u)
    assert.match(container.textContent, /Vertical.*requires at least two distinct X values/u)
    act(() => point(0).dispatchEvent(new window.Event('pointerover', { bubbles: true })))
    assert.match(query(container, '[role="tooltip"]').textContent, /Samples: 5/u)
    const ticks = () => [...container.querySelectorAll('.a2ui-grid text')].map((tick) => tick.textContent)
    const initialTicks = ticks()
    click(query(container, '.a2ui-legend-item[title="Large"]'))
    assert.equal(container.querySelector('[data-plot-regression="1"]'), null)
    assert.equal(container.querySelectorAll('[data-plot-regression]').length, 1)
    assert.deepEqual(coords(), first)
    assert.deepEqual(ticks(), initialTicks)
    const frame = query(container, '.a2ui-plot-frame[tabindex="0"]')
    act(() => frame.focus())
    keyboard(frame, 'ArrowRight')
    keyboard(frame, 'ArrowRight')
    assert.match(query(container, '[role="tooltip"]').textContent, /Samples: 0/u)
  } finally {
    unmount()
  }
})

test('a linked function plot keeps its Y axis while the slider crosses zero', () => {
  const block = surfaceBlock([{ version: '1.0', createSurface: {
    surfaceId: 'linked-curve',
    dataModel: { a: 1 },
    components: [
      { id: 'root', component: 'Column', children: ['coefficient', 'plot'] },
      { id: 'coefficient', component: 'Slider', label: 'a', min: -1, max: 2, value: { '@path': '/a' } },
      { id: 'plot', component: 'Plot', xMin: -2, xMax: 2, variables: { a: { '@path': '/a' } },
        plots: [{ expression: 'a*x^2' }] },
    ],
  } }])
  const { container, unmount } = mount(React.createElement(View, viewProps({ block })))
  try {
    const slider = query(container, 'input[type="range"]')
    const axis = () => [...container.querySelectorAll('.a2ui-grid text[text-anchor="end"]')]
      .map((tick) => [tick.textContent, tick.getAttribute('y')])
    const endpoint = () => Number(query(container, 'svg path[stroke-width="2"]').getAttribute('d').match(/^M[^,]+,([\d.]+)/u)[1])
    const ticks = axis()
    assert.ok(ticks.some(([value]) => Number(value) < 0))
    assert.ok(ticks.some(([value]) => Number(value) >= 8))
    let previous = endpoint()
    for (const value of [0.5, 0.031, 0, -0.031, -0.5, -1]) {
      typeInto(slider, String(value))
      assert.deepEqual(axis(), ticks)
      const next = endpoint()
      assert.ok(next > previous, `the y endpoint should move down as a becomes ${value}`)
      previous = next
    }
  } finally {
    unmount()
  }
})

test('scatter handles a single point, extreme coordinates, clipping and an empty data set', () => {
  const args = (points, range = {}) => surfaceBlock([{ version: '1.0', createSurface: {
    surfaceId: 'plot',
    components: [{ id: 'root', component: 'Plot', ...range, plots: [{ kind: 'scatter', points }] }],
  } }])
  const cases = [
    { block: args([{ x: 0, y: 0 }]), marks: 1 },
    { block: args([{ x: -Number.MAX_VALUE, y: -1 }, { x: Number.MAX_VALUE, y: 1 }]), marks: 2 },
    { block: args([{ x: -1, y: 0 }, { x: 1, y: 0 }], { xMin: 0, xMax: 2 }), marks: 1, note: /1 points fall outside/u },
    { block: args([]), marks: 0, note: /no scatter points/u },
  ]
  for (const { block, marks, note } of cases) {
    const { container, unmount } = mount(React.createElement(View, viewProps({ block })))
    try {
      const drawn = [...container.querySelectorAll('[data-plot-point]')]
      assert.equal(drawn.length, marks)
      assert.ok(drawn.every((point) => ['cx', 'cy'].every((axis) => Number.isFinite(Number(point.getAttribute(axis))))))
      if (note) assert.match(container.textContent, note)
    } finally {
      unmount()
    }
  }
})

test('heatmap shows exact zero, missing data, and a clipped color via keyboard and pointer', () => {
  const block = surfaceBlock([{ version: '1.0', createSurface: {
    surfaceId: 'matrix',
    components: [{ id: 'root', component: 'Heatmap', rowLabels: ['Quality'], columnLabels: ['A', 'B', 'C'],
      values: [[null, 0, 2.123456]], min: -1, max: 1, scale: 'diverging', unit: 'pts' }],
  } }])
  const { container, unmount } = mount(React.createElement(View, viewProps({ block })))
  try {
    const cells = [...container.querySelectorAll('td[data-heat-cell]')]
    assert.equal(cells.length, 3)
    assert.equal(container.querySelectorAll('td[tabindex="0"]').length, 1)
    assert.ok(cells[0].classList.contains('a2ui-heat-missing'))
    assert.ok(!cells[1].classList.contains('a2ui-heat-missing'))
    assert.match(cells[1].getAttribute('aria-label'), /Quality · B · 0 pts/u)
    const tip = () => query(container, '[role="tooltip"]').textContent
    act(() => cells[0].focus())
    assert.match(tip(), /Missing/u)
    keyboard(cells[0], 'ArrowRight')
    assert.ok(window.document.activeElement === cells[1])
    assert.match(tip(), /Quality · B.*0 pts/u)
    keyboard(cells[1], 'End')
    assert.ok(window.document.activeElement === cells[2])
    assert.match(tip(), /2\.123456 pts.*Outside the color scale/u)
    keyboard(cells[2], 'Escape')
    assert.ok(!container.querySelector('[role="tooltip"]'))
    act(() => cells[1].dispatchEvent(new window.Event('pointerover', { bubbles: true })))
    assert.match(tip(), /Quality · B.*0 pts/u)
    click(cells[0])
    assert.match(tip(), /Quality · A.*Missing/u)
    const pointer = (cell, type, pointerType, relatedTarget = null) => {
      const event = new window.MouseEvent(type, { bubbles: true, relatedTarget })
      Object.defineProperty(event, 'pointerType', { value: pointerType })
      act(() => cell.dispatchEvent(event))
    }
    pointer(cells[0], 'pointerout', 'mouse', cells[1])
    assert.ok(!container.querySelector('[role="tooltip"]'))
    pointer(cells[1], 'pointerover', 'mouse', cells[0])
    assert.match(tip(), /Quality · B.*0 pts/u)
    pointer(cells[1], 'pointerout', 'mouse', container)
    assert.ok(!container.querySelector('[role="tooltip"]'))

    pointer(cells[0], 'pointerdown', 'touch')
    click(cells[0])
    pointer(cells[0], 'pointerout', 'touch')
    assert.match(tip(), /Quality · A.*Missing/u)
    pointer(cells[1], 'pointerover', 'mouse')
    assert.match(tip(), /Quality · B.*0 pts/u)

    const scroller = query(container, '.a2ui-heatmap-scroll')
    const table = query(scroller, 'table')
    assert.ok(!table.hasAttribute('data-heat-scrolled'))
    scroller.scrollLeft = 24
    scroller.scrollTop = 36
    scroller.dispatchEvent(new window.Event('scroll'))
    assert.equal(table.style.getPropertyValue('--a2ui-heat-scroll-x'), '24px')
    assert.equal(table.style.getPropertyValue('--a2ui-heat-scroll-y'), '36px')
    assert.ok(table.hasAttribute('data-heat-scrolled'))
    assert.ok(table.hasAttribute('data-heat-scrolled-y'))
    scroller.scrollLeft = 0
    scroller.scrollTop = 0
    scroller.dispatchEvent(new window.Event('scroll'))
    assert.ok(!table.hasAttribute('data-heat-scrolled'))
    assert.ok(!table.hasAttribute('data-heat-scrolled-y'))
  } finally {
    unmount()
  }
})

test('Pareto sorts bound items, reports the cumulative share and handles a zero total', () => {
  const component = { id: 'root', component: 'ParetoChart', items: { '@path': '/items' }, valueSuffix: 'cases' }
  const block = (items) => surfaceBlock([{ version: '1.0', createSurface: {
    surfaceId: 'pareto', components: [component], dataModel: { items },
  } }])
  const items = [{ label: 'Network', value: 30 }, { label: 'Other', value: 0 },
    { label: 'Timeout', value: 45 }, { label: 'Storage', value: 25 }]
  const { container, unmount } = mount(React.createElement(View, viewProps({ block: block(items) })))
  try {
    const svg = query(container, '.a2ui-pareto svg')
    const bars = [...svg.querySelectorAll('[data-pareto-bar]')]
    assert.equal(bars.length, 4)
    const heights = bars.map((bar) => Number(bar.getAttribute('height')))
    assert.deepEqual(heights, [...heights].sort((a, b) => b - a))
    assert.deepEqual(heights.slice(0, 3).map((height) => Math.round(height * 100 / 202)), [45, 30, 25])
    const frame = query(container, '.a2ui-pareto [tabindex="0"]')
    act(() => frame.focus())
    assert.match(query(container, '[role="tooltip"]').textContent, /Timeout.*45 cases.*45%/u)
    keyboard(frame, 'ArrowRight')
    assert.match(query(container, '[role="tooltip"]').textContent, /Network.*30 cases.*75%/u)
    keyboard(frame, 'End')
    assert.match(query(container, '[role="tooltip"]').textContent, /Other.*0 cases.*100%/u)
    keyboard(frame, 'Escape')
    assert.equal(container.querySelector('[role="tooltip"]'), null)
  } finally {
    unmount()
  }
  const zero = mount(React.createElement(View, viewProps({ block: block([{ label: 'None', value: 0 }]) })))
  try {
    assert.equal(zero.container.querySelector('[data-pareto-line]'), null)
    assert.match(zero.container.textContent, /All values are zero/u)
  } finally {
    zero.unmount()
  }
})

test('grouped error bars follow their own columns and clip caps outside a fixed domain', () => {
  const block = surfaceBlock([{ version: '1.0', createSurface: {
    surfaceId: 'error-bars',
    dataModel: { categories: ['Run A', 'Run B', 'Run C'], actual: [10, null, 0] },
    components: [{ id: 'root', component: 'BarChart', categories: { '@path': '/categories' },
      yMin: -5, yMax: 15, valueSuffix: 'ms',
      series: [
        { label: 'Observed', values: { '@path': '/actual' }, errorLabel: '95% CI',
          errorBars: [{ lower: 8, upper: 17 }, null, { lower: -1, upper: 2 }] },
        { label: 'Baseline', values: [12, 4, 6], errorBars: [null, { lower: 2, upper: 6 }, null] },
      ],
    }],
  } }])
  const { container, unmount } = mount(React.createElement(View, viewProps({ block })))
  try {
    const bars = [...container.querySelectorAll('.a2ui-bar-plot rect')]
    const intervals = [...container.querySelectorAll('[data-bar-error]')]
    assert.equal(bars.length, 5)
    assert.equal(intervals.length, 3)
    for (const [index, bar] of [bars[0], bars[2], bars[3]].entries()) {
      const d = intervals[index].getAttribute('d')
      const [center, upperY] = [Number(/^M([^,]+)/u.exec(d)[1]), Number(/V([^M]+)/u.exec(d)[1])]
      assert.ok(Math.abs(center - Number(bar.getAttribute('x')) - Number(bar.getAttribute('width')) / 2) < 1e-9)
      assert.equal((d.match(/H/gu) ?? []).length, index === 0 ? 1 : 2)
      if (index === 0) assert.equal(upperY, 18)
    }
    act(() => bars[0].dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true })))
    assert.match(query(container, '[role="tooltip"]').textContent, /Run A.*Observed: 10 ms.*95% CI: 8 – 17 ms/u)
    click(query(container, '.a2ui-legend-item[title="Observed"]'))
    assert.equal(container.querySelectorAll('[data-bar-error]').length, 1)
    assert.equal(container.querySelector('[role="tooltip"]'), null)
  } finally {
    unmount()
  }
})

test('radar keeps gaps, zero, shared scores and legend toggles distinct', () => {
  const block = surfaceBlock([{ version: '1.0', createSurface: {
    surfaceId: 'radar',
    dataModel: { scores: [100, null, 80, 40] },
    components: [{ id: 'root', component: 'RadarChart', axes: ['Speed', 'Accuracy', 'Stability', 'Cost'],
      series: [
        { label: 'Profile A', values: [100, 0, 80, 40] },
        { label: 'Profile B', values: { '@path': '/scores' } },
      ],
    }],
  } }])
  const { container, unmount } = mount(React.createElement(View, viewProps({ block })))
  try {
    const frame = query(container, '.a2ui-radar-frame')
    const one = (index) => query(frame, `[data-radar-label="${index}"]`)
    const tip = () => query(frame, '[role="tooltip"]').textContent
    const point = query(frame, 'circle[data-radar-series="0"][data-radar-axis="1"]')
    const spoke = query(frame, '.a2ui-radar-grid line')
    assert.equal(point.getAttribute('cx'), spoke.getAttribute('x1'))
    assert.equal(point.getAttribute('cy'), spoke.getAttribute('y1'))
    assert.equal(frame.querySelector('circle[data-radar-series="1"][data-radar-axis="1"]'), null)
    const d = query(frame, '[data-radar-gap-path]').getAttribute('d')
    assert.equal(d.match(/M/gu).length, 2)
    assert.equal(frame.querySelectorAll('[data-radar-profile]').length, 1)
    assert.match(container.textContent, /1 missing/u)
    assert.match(container.textContent, /Shared scale 0 to 100/u)
    act(() => frame.focus())
    assert.match(tip(), /Speed.*Profile A: 100.*Profile B: 100/u)
    keyboard(frame, 'ArrowRight')
    assert.match(tip(), /Accuracy.*Profile A: 0.*Profile B: Missing/u)
    keyboard(frame, 'Escape')
    assert.equal(frame.querySelector('[role="tooltip"]'), null)

    click(one(1))
    assert.match(tip(), /Profile A: 0/u)
    act(() => one(1).dispatchEvent(new window.MouseEvent('pointerout', { bubbles: true, relatedTarget: frame })))
    assert.equal(frame.querySelector('[role="tooltip"]'), null)
    const down = new window.Event('pointerdown', { bubbles: true })
    Object.defineProperty(down, 'pointerType', { value: 'touch' })
    act(() => one(1).dispatchEvent(down))
    click(one(1))
    act(() => one(1).dispatchEvent(new window.Event('pointerout', { bubbles: true })))
    assert.match(tip(), /Profile B: Missing/u)
    click(frame)
    assert.equal(frame.querySelector('[role="tooltip"]'), null)

    const [toggleA, toggleB] = container.querySelectorAll('.a2ui-radar-legend button')
    const geometry = query(frame, '[data-radar-profile]').getAttribute('points')
    click(toggleB)
    assert.equal(frame.querySelector('[data-radar-series-group="1"]'), null)
    assert.equal(query(frame, '[data-radar-profile]').getAttribute('points'), geometry)
    click(toggleA)
    assert.match(container.textContent, /All series are hidden/u)
    click(toggleA)
    assert.equal(query(frame, '[data-radar-profile]').getAttribute('points'), geometry)
  } finally {
    unmount()
  }
})

test('timeline renders bound events in input order and preserves date and description text', () => {
  const timestamp = '2026-11-24T23:45:00+08:00'
  const block = surfaceBlock([{ version: '1.0', createSurface: {
    surfaceId: 'release',
    components: [{ id: 'root', component: 'Timeline', events: { '@path': '/events' } }],
    dataModel: { events: [
      { when: timestamp, title: 'Earlier entry', status: 'done' },
      { when: timestamp, title: 'Later entry', status: 'blocked', description: 'Details\nSecond line' },
      { when: '待定', title: 'Follow-up', status: 'upcoming' },
    ] },
  } }])
  const { container, unmount } = mount(React.createElement(View, viewProps({ block })))
  try {
    assert.deepEqual([...container.querySelectorAll('.a2ui-timeline-title')].map((node) => node.textContent),
      ['Earlier entry', 'Later entry', 'Follow-up'])
    assert.deepEqual([...container.querySelectorAll('.a2ui-timeline-when')].map((node) => node.textContent),
      [timestamp, timestamp, '待定'])
    assert.match(query(container, '.a2ui-timeline-blocked').textContent, /Blocked/u)
    assert.equal(query(container, '.a2ui-timeline-description').textContent, 'Details\nSecond line')
  } finally {
    unmount()
  }
})

function typeInto(element, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  act(() => {
    setter.call(element, value)
    element.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}

function click(element) {
  act(() => {
    element.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  })
}

/** Click and let the send promise settle (the failure path is asynchronous). */
async function clickSettled(element) {
  await act(async () => {
    element.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  })
}

before(() => {
  sent = []
  sendFailure = null
})

// No `after()` closing the jsdom window: with several test files imported into
// one process the hook can fire between them, leaving later renders with a
// closed document. The process exits without it.

test('an edit in the process row survives the hand-over to the turn tail', () => {
  const props = viewProps()
  const row = mount(React.createElement(View, props))
  typeInto(query(row.container, 'input[type="text"]'), 'Ada Lovelace')
  // The row is replaced by the tail copy — a different React tree and a fresh
  // component instance, so a component-local model would reset to `''` here.
  row.unmount()

  const nodes = new Map([['call:dom', nodeFor(surfaceBlock(formMessages()), 1)]])
  const tail = mount(React.createElement(Tail, tailProps(props.sessionId, nodes, 1)))
  assert.equal(query(tail.container, 'input[type="text"]').value, 'Ada Lovelace')
  tail.unmount()
})

test('a double click queues exactly one action', () => {
  sent = []
  const view = mount(React.createElement(View, viewProps()))
  const button = query(view.container, 'button')
  click(button)
  click(button)
  assert.equal(sent.length, 1, `expected one queued message, got ${sent.length}`)
  assert.match(sent[0].text, /^\[A2UI action\]/u)
  view.unmount()
})

test('two mounted copies of a result share one pending submission', () => {
  sent = []
  const props = viewProps({ compact: false })
  const tail = tailProps(props.sessionId, new Map([['call:dom', nodeFor(props.block, 1)]]), 1)
  const { container, unmount } = mount(React.createElement(React.Fragment, null,
    React.createElement('div', { className: 'test-process' }, React.createElement(View, props)),
    React.createElement('div', { className: 'test-tail' }, React.createElement(Tail, tail)),
  ))
  try {
    const rowButton = query(container, '.test-process button')
    const tailButton = query(container, '.test-tail button')
    act(() => {
      rowButton.click()
      tailButton.click()
    })
    assert.equal(sent.length, 1)
  } finally {
    unmount()
  }
})

test('a rejected send leaves the form editable so it can be retried', async () => {
  sent = []
  sendFailure = 'QUEUE_FULL'
  const view = mount(React.createElement(View, viewProps()))
  const button = query(view.container, 'button')
  const input = query(view.container, 'input[type="text"]')
  const slider = query(view.container, 'input[type="range"]')

  await clickSettled(button)
  assert.equal(sent.length, 0)
  assert.equal(input.disabled, false, 'the text field must be editable after a failure')
  assert.equal(slider.disabled, false, 'the slider must be editable after a failure')
  assert.equal(button.disabled, false, 'the button must be clickable again')

  typeInto(input, 'Grace Hopper')
  await clickSettled(button)
  assert.equal(sent.length, 1, 'the retry must queue exactly one message')
  assert.match(sent[0].text, /Grace Hopper/u)
  view.unmount()
})

test('a successful send locks the form', () => {
  sent = []
  const view = mount(React.createElement(View, viewProps()))
  click(query(view.container, 'button'))
  assert.equal(sent.length, 1)
  assert.equal(query(view.container, 'input[type="text"]').disabled, true)
  assert.equal(query(view.container, 'input[type="range"]').disabled, true)
  view.unmount()
})

test('a hidden call never renders at the turn tail', () => {
  const nodes = new Map([['call:hidden', nodeFor(surfaceBlock(formMessages()), 2, 'hidden')]])
  const tail = mount(React.createElement(Tail, tailProps('session-hidden', nodes, 2)))
  assert.equal(tail.container.querySelector('input[type="text"]'), null)
  tail.unmount()
})

test('a renamed tool still renders at the turn tail through its result meta', () => {
  const renamed = surfaceBlock(formMessages())
  renamed.name = 'myui'
  renamed.call = { name: 'myui', argsRaw: '{}' }
  const nodes = new Map([['call:renamed', nodeFor(renamed, 3)]])
  const tail = mount(React.createElement(Tail, tailProps('session-renamed', nodes, 3)))
  assert.ok(tail.container.querySelector('input[type="text"]') !== null, 'the renamed card must render')
  tail.unmount()
})

test('a renamed tool without a2ui meta is not claimed', () => {
  const foreign = { kind: 'tool-result', callId: 'call:foreign', name: 'myui', call: { name: 'myui', argsRaw: '{}' }, content: [], isError: false }
  const nodes = new Map([['call:foreign', nodeFor(foreign, 4)]])
  const tail = mount(React.createElement(Tail, tailProps('session-foreign', nodes, 4)))
  assert.equal(tail.container.innerHTML, '')
  tail.unmount()
})

test('the official incremental example wires each row button to its own row', () => {
  const messages = JSON.parse(fs.readFileSync(`${ROOT}/tests/fixtures/examples/00_incremental.json`, 'utf8')).messages
  sent = []
  const view = mount(React.createElement(View, viewProps({ block: surfaceBlock(messages) })))
  const buttons = [...view.container.querySelectorAll('button')]
  assert.equal(buttons.length, 4, 'one button per restaurant')
  click(buttons[2])
  assert.equal(sent.length, 1)
  assert.match(sent[0].text, /Pizzeria Roma/u)
  view.unmount()
})

/* ------------------------------------------------------------------ */
/* Keyboard behaviour: Tabs arrow keys, Modal focus management          */
/* ------------------------------------------------------------------ */

function keyboard(element, key) {
  act(() => {
    element.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
}

for (const [mode, options, anchor, expectedLeft, expectedTop] of [
  ['grouped', {}, { left: 60, top: 118, width: 20, height: 66 }, 88, 131],
  ['stacked', { stacked: true }, { left: 260, top: 104, width: 24, height: 12 }, 148, 90],
  ['horizontal', { horizontal: true }, { left: 50, top: 163, width: 52, height: 14 }, 110, 150],
]) {
  test(`the ${mode} bar tooltip follows the hovered rectangle and stays within the plot`, () => {
    const category = '末行分类'
    const label = '中文数据系列说明，包含足够长的文字'
    const messages = [{ version: '1.0', createSurface: { surfaceId: 'bar', components: [
      { id: 'root', component: 'BarChart', categories: ['首行', category], series: [
        { label: 'Series 1', values: [100, 64] },
        { label, values: [40, 24] },
      ], valueSuffix: '万元', ...options },
    ] } }]
    const { container, unmount } = mount(React.createElement(View, viewProps({ block: surfaceBlock(messages) })))
    const plot = query(container, '.a2ui-bar-plot')
    const bar = plot.querySelectorAll('rect').item(3)
    const measure = (left, top, width, height) => ({
      left: 150 + left * 2, top: 80 + top * 2, right: 150 + (left + width) * 2, bottom: 80 + (top + height) * 2,
      width: width * 2, height: height * 2,
    })
    Object.defineProperties(plot, { clientWidth: { value: 300 }, clientHeight: { value: 200 } })
    plot.getBoundingClientRect = () => measure(0, 0, 300, 200)
    bar.getBoundingClientRect = () => measure(anchor.left, anchor.top, anchor.width, anchor.height)
    const prototype = window.HTMLElement.prototype
    const original = prototype.getBoundingClientRect
    prototype.getBoundingClientRect = function () {
      return this.matches('.a2ui-bar-tip') ? measure(0, 0, 104, 40) : original.call(this)
    }
    try {
      act(() => bar.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true })))
      const tip = query(plot, '[role=tooltip]')
      assert.deepEqual([...tip.children].map((line) => line.textContent), [category, `${label}: 24 万元`])
      assert.equal(tip.style.left, `${expectedLeft}px`)
      assert.equal(tip.style.top, `${expectedTop}px`)
      act(() => bar.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true })))
      assert.equal(plot.querySelector('[role=tooltip]'), null)
    } finally {
      prototype.getBoundingClientRect = original
      unmount()
    }
  })
}

test('bar charts leave missing categories blank without shifting later bound values', () => {
  for (const options of [{}, { stacked: true }, { horizontal: true }]) {
    const render = (values) => {
      const messages = [{
        version: '1.0',
        createSurface: {
          surfaceId: 'bar-gaps',
          dataModel: { points: [2, null, '0', 4, 999] },
          components: [{
            id: 'root',
            component: 'BarChart',
            categories: ['Alpha', 'Beta', 'Gamma', 'Delta'],
            series: [{ label: 'Series', values }],
            ...options,
          }],
        },
      }]
      const view = mount(React.createElement(View, viewProps({ block: surfaceBlock(messages) })))
      try {
        const svg = query(view.container, '.a2ui-bar-plot svg')
        const bars = [...svg.querySelectorAll('rect[rx="2"]')]
        const position = options.horizontal ? 'y' : 'x'
        const size = options.horizontal ? 'width' : 'height'
        return {
          positions: bars.map((bar) => bar.getAttribute(position)),
          sizes: bars.map((bar) => bar.getAttribute(size)),
          summary: svg.getAttribute('aria-label'),
        }
      } finally {
        view.unmount()
      }
    }
    const full = render([2, 3, 0, 4])
    assert.equal(full.positions.length, 4)
    const short = render([2, 3])
    assert.deepEqual(short.positions, full.positions.slice(0, 2))
    const bound = render({ '@path': '/points' })
    assert.deepEqual(bound.positions, [full.positions[0], full.positions[2], full.positions[3]])
    assert.equal(bound.sizes[1], '0.5', 'an actual zero still has its baseline mark')
    assert.match(bound.summary, /Total 6 \(min 0, max 4\)/u)
  }
})

test('line charts preserve category positions, gaps and zero in bound data', () => {
  const categories = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']
  for (const curve of ['linear', 'smooth']) {
    const messages = [{
      version: '1.0',
      createSurface: {
        surfaceId: 'line-gaps',
        dataModel: { points: [null, 1, 2, 3, null, '0', 4, null] },
        components: [{
          id: 'root',
          component: 'LineChart',
          categories,
          series: [{ label: 'Series', values: { '@path': '/points' } }],
          area: true,
          curve,
        }],
      },
    }]
    const view = mount(React.createElement(View, viewProps({ block: surfaceBlock(messages) })))
    try {
      const svg = query(view.container, '.a2ui-axis')
      const labels = [...svg.querySelectorAll('text[text-anchor="middle"]')]
      assert.deepEqual(labels.map((label) => label.textContent), categories)
      const positions = labels.map((label) => Number(label.getAttribute('x')))
      const points = [...svg.querySelectorAll('circle')]
      assert.deepEqual(points.map((point) => Number(point.getAttribute('cx'))), [1, 2, 3, 5, 6].map((index) => positions[index]))

      const lines = [...svg.querySelectorAll('path[stroke-width="2"]')].map((path) => path.getAttribute('d'))
      const areas = [...svg.querySelectorAll('path[opacity="0.14"]')].map((path) => path.getAttribute('d'))
      assert.equal(lines.length, 2)
      assert.equal(areas.length, 2)
      assert.ok(lines[0].startsWith(`M${positions[1].toFixed(2)},`))
      assert.ok(lines[1].startsWith(`M${positions[5].toFixed(2)},`))
      assert.equal(lines[0].includes(' C'), curve === 'smooth')
      assert.ok(areas.every((path, index) => path.startsWith(lines[index]) && path.endsWith(' Z')))

      const bands = svg.querySelectorAll('rect[fill="transparent"]')
      act(() => bands[4].dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true })))
      assert.equal(view.container.querySelector('[role="tooltip"]'), null)
      act(() => bands[4].dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true })))
      act(() => bands[5].dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true })))
      const tooltip = query(view.container, '[role="tooltip"]')
      assert.deepEqual([...tooltip.children].map((label) => label.textContent), ['F', 'Series: 0'])
      assert.equal(tooltip.style.visibility, 'visible')
    } finally {
      view.unmount()
    }
  }
})

test('function plots leave a gap at a pole on and between sampled positions', () => {
  for (const samples of [9, 240]) {
    for (const expression of ['1/x', '100*x']) {
      const block = surfaceBlock([{ version: '1.0', createSurface: {
        surfaceId: 'plot-pole',
        components: [{ id: 'root', component: 'Plot', xMin: -1, xMax: 1, samples,
          plots: [{ expression }], ...(samples === 9 && expression === '1/x' ? { yMin: -10, yMax: 10 } : {}) }],
      } }])
      const view = mount(React.createElement(View, viewProps({ block })))
      try {
        const paths = view.container.querySelectorAll('.a2ui-chart-svg path')
        assert.equal(paths.length, expression === '1/x' ? 2 : 1)
      } finally {
        view.unmount()
      }
    }
  }
})

test('bar and Pareto ticks label the values at their actual positions', () => {
  for (const [component, expected] of [
    [{ component: 'BarChart', yMin: 0, yMax: 7, categories: ['A'],
      series: [{ values: [4], errorBars: [{ lower: 2, upper: 9 }] }] }, ['0', '2', '4', '6', '7']],
    [{ component: 'ParetoChart', items: [{ label: 'A', value: 0.019 }, { label: 'B', value: 0.011 }] },
      ['0', '0.0075', '0.015', '0.0225', '0.03']],
  ]) {
    const block = surfaceBlock([{ version: '1.0', createSurface: {
      surfaceId: 'chart-ticks', components: [{ id: 'root', ...component }],
    } }])
    const view = mount(React.createElement(View, viewProps({ block })))
    try {
      const ticks = [...view.container.querySelectorAll('.a2ui-grid text')].map((tick) => tick.textContent)
      assert.deepEqual(ticks.filter((label) => !label.endsWith('%')), expected)
    } finally {
      view.unmount()
    }
  }
})

test('a table discloses truncation for both literal and bound rows and still expands', () => {
  const rows = Array.from({ length: 501 }, (_, index) => ({ id: index + 1 }))
  for (const values of [rows, { '@path': '/rows' }, rows.slice(0, 500)]) {
    const messages = [{
      version: '1.0',
      createSurface: {
        surfaceId: 'table-limit',
        dataModel: { rows },
        components: [{ id: 'root', component: 'Table', columns: [{ key: 'id', label: 'ID' }], rows: values }],
      },
    }]
    const view = mount(React.createElement(View, viewProps({ block: surfaceBlock(messages) })))
    try {
      const limited = values === rows || !Array.isArray(values)
      assert.equal(view.container.querySelectorAll('tbody tr').length, 40)
      assert.equal(view.container.textContent.includes('Only the first 500 of 501 rows'), limited)
      assert.match(query(view.container, '.a2ui-btn-borderless').textContent, limited ? /Show available rows \(500\)/u : /Show all \(500\)/u)
      click(query(view.container, '.a2ui-btn-borderless'))
      assert.equal(view.container.querySelectorAll('tbody tr').length, 500)
      assert.equal(query(view.container, 'tbody tr:last-child').textContent, '500')
    } finally {
      view.unmount()
    }
  }
})

test('FramePlayer bars scale proportionally without stretching across the card', () => {
  const messages = [{
    version: '1.0',
    createSurface: {
      surfaceId: 'player-height',
      components: [{
        id: 'root', component: 'FramePlayer', mode: 'bars',
        frames: [{ items: [{ label: 'One', value: 1 }, { label: 'Two', value: 2 }] }],
      }],
    },
  }]
  const view = mount(React.createElement(View, viewProps({ block: surfaceBlock(messages) })))
  try {
    const bars = query(view.container, '.a2ui-bars')
    const marks = [...bars.querySelectorAll('.a2ui-bar')]
    assert.equal(window.getComputedStyle(bars).height, '120px')
    assert.equal(window.getComputedStyle(bars).justifyContent, 'safe center')
    assert.ok(marks.every((bar) => window.getComputedStyle(bar).maxWidth === '64px'))
    assert.deepEqual(marks.map((bar) => bar.style.height), ['50%', '100%'])
    const css = query(window.document, 'style[data-plugin="dsh-a2ui"]').textContent
    const baseBar = css.match(/\.a2ui-bar\{[^}]+\}/u)?.[0] ?? ''
    assert.match(baseBar, /background:color-mix\(in srgb,var\(--dsw-alias-brand-primary/u)
  } finally {
    view.unmount()
  }
})

test('arrow keys move the selected tab and keep focus in the tab strip', () => {
  const messages = [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 'tabs',
        components: [
          { id: 'root', component: 'Tabs', tabs: [{ title: 'One', child: 'p1' }, { title: 'Two', child: 'p2' }, { title: 'Three', child: 'p3' }] },
          { id: 'p1', component: 'Text', text: 'panel one' },
          { id: 'p2', component: 'Text', text: 'panel two' },
          { id: 'p3', component: 'Text', text: 'panel three' },
        ],
      },
    },
  ]
  const view = mount(React.createElement(View, viewProps({ block: surfaceBlock(messages) })))
  const tabs = [...view.container.querySelectorAll('[role="tab"]')]
  assert.equal(tabs.length, 3)
  assert.equal(tabs[0].getAttribute('aria-selected'), 'true')
  assert.equal(tabs[0].getAttribute('tabindex'), '0')
  assert.equal(tabs[1].getAttribute('tabindex'), '-1')

  keyboard(tabs[0], 'ArrowRight')
  assert.equal(tabs[1].getAttribute('aria-selected'), 'true')
  assert.equal(tabs[0].getAttribute('aria-selected'), 'false')
  assert.equal(window.document.activeElement, tabs[1], 'focus follows the selection')

  keyboard(tabs[1], 'End')
  assert.equal(tabs[2].getAttribute('aria-selected'), 'true')

  keyboard(tabs[2], 'ArrowRight')
  assert.equal(tabs[0].getAttribute('aria-selected'), 'true', 'ArrowRight wraps to the first tab')

  keyboard(tabs[0], 'ArrowLeft')
  assert.equal(tabs[2].getAttribute('aria-selected'), 'true', 'ArrowLeft wraps to the last tab')
  view.unmount()
})

test('a modal traps focus, closes on Escape and returns focus to its trigger', () => {
  const messages = [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 'modal',
        components: [
          { id: 'root', component: 'Modal', trigger: 'open', content: 'body' },
          // A local `functionCall` keeps the trigger a real, enabled button: an
          // `action.event` would disable it after the send, and a disabled button
          // cannot take focus back when the dialog closes.
          {
            id: 'open',
            component: 'Button',
            child: 'openLabel',
            action: { functionCall: { '@call': 'formatString', args: { value: 'open' } } },
          },
          { id: 'openLabel', component: 'Text', text: 'Open details' },
          { id: 'body', component: 'Text', text: 'Inside the dialog' },
        ],
      },
    },
  ]
  const view = mount(React.createElement(View, viewProps({ block: surfaceBlock(messages) })))
  const trigger = query(view.container, '.a2ui-modal-trigger button')
  click(trigger)

  const dialog = query(view.container, '[role="dialog"]')
  assert.equal(dialog.getAttribute('aria-modal'), 'true')
  const focusables = [...dialog.querySelectorAll('button')]
  assert.ok(focusables.length > 0)
  assert.ok(dialog.contains(window.document.activeElement), 'focus starts inside the dialog')

  keyboard(focusables[focusables.length - 1], 'Tab')
  assert.ok(dialog.contains(window.document.activeElement), 'Tab keeps focus inside the dialog')

  keyboard(dialog, 'Escape')
  assert.equal(view.container.querySelector('[role="dialog"]'), null, 'Escape closes the dialog')
  // The trigger element is re-created when the dialog closes, so focus is checked
  // against the current one rather than the reference captured before opening.
  const restored = query(view.container, '.a2ui-modal-trigger button')
  assert.equal(window.document.activeElement, restored, 'focus returns to the trigger')
  view.unmount()
})

/**
 * The generating preview must be genuinely read-only.
 *
 * jsdom does not implement `inert` semantics, so the DOM assertion is the
 * attribute React actually produced (the browser is what makes it block Tab and
 * clicks); the behavioural half is asserted separately: a click on a preview
 * button queues nothing, and the same call once settled is a normal card again.
 */
test('a failed call keeps expandable diagnostics in its process row', () => {
  const block = {
    ...surfaceBlock(formMessages()),
    isError: true,
    content: [{ type: 'text', text: '\nRejected input\r\n- /messages/0: invalid' }],
  }
  const props = viewProps({ block })
  const view = mount(React.createElement(View, props))
  try {
    const disclosure = query(view.container, 'details')
    const summary = query(disclosure, 'summary')
    assert.match(summary.textContent, /Rejected input.*Call failed/u)
    assert.doesNotMatch(summary.textContent, /\/messages\/0/u)
    assert.equal(disclosure.open, false)
    assert.equal(view.container.querySelector('.a2ui-notice-error'), null)
    assert.equal(view.container.querySelector('input'), null, 'failed results never revive their replay payload')
    click(summary)
    assert.equal(disclosure.open, true)
    assert.match(query(disclosure, 'pre').textContent, /\/messages\/0: invalid/u)

    view.render(React.createElement(View, { ...props, block: { ...block, content: [] } }))
    assert.match(query(view.container, 'pre').textContent, /This call failed/u)
  } finally {
    view.unmount()
  }
})

test('the turn tail keeps successful cards and omits failed-only containers', () => {
  const messages = [{
    version: '1.0',
    createSurface: {
      surfaceId: 'successful',
      components: [{ id: 'root', component: 'Text', text: 'Successful retry' }],
    },
  }]
  const success = surfaceBlock(messages)
  const failed = {
    ...surfaceBlock(formMessages()),
    callId: 'failed-call',
    isError: true,
    content: [{ type: 'text', text: 'Rejected input' }],
  }
  const failedNodes = new Map([['failed', nodeFor(failed, 1)]])
  const mixedNodes = new Map([...failedNodes, ['success', nodeFor(success, 1)]])
  for (const withLocations of [true, false]) {
    const props = (nodes) => {
      const result = tailProps('session-failure-tail', nodes, 1)
      if (!withLocations) result.useChat = (select) => select({ order: [...nodes.keys()], nodes })
      return result
    }
    const view = mount(React.createElement(Tail, props(mixedNodes)))
    try {
      assert.equal(view.container.querySelectorAll('.a2ui-card').length, 1)
      assert.match(view.container.textContent, /Successful retry/u)
      assert.doesNotMatch(view.container.textContent, /Rejected input|Call failed/u)

      view.render(React.createElement(Tail, props(failedNodes)))
      assert.equal(view.container.querySelector('.a2ui-tail'), null)
    } finally {
      view.unmount()
    }
  }
})

function nestedProgram(...subCalls) {
  return { kind: 'tool-result', name: 'run_code', callId: 'program', call: { name: 'run_code' }, subCalls }
}

test('nested cards keep independent models, step aside on claim and recover on tail unmount', async () => {
  sent = []
  const props = viewProps()
  const sibling = { ...props.block, callId: 'sibling' }
  const nodes = new Map([['outer', nodeFor(nestedProgram(props.block, sibling), 1)]])
  const row = React.createElement(View, props)
  const render = (tail) => React.createElement(React.Fragment, null, row,
    tail ? React.createElement(Tail, tailProps(props.sessionId, nodes, 1)) : null)
  const view = mount(render(false))
  const { container } = view
  try {
    typeInto(query(container, 'input[type=text]'), 'before')
    view.render(render(true))
    assert.equal(container.querySelectorAll('.a2ui-pointer').length, 1)
    const fields = container.querySelectorAll('.a2ui-tail input[type=text]')
    assert.deepEqual([...fields].map(el => el.value), ['before', ''])
    typeInto(fields[0], 'after')
    await clickSettled(query(container, '.a2ui-tail button'))
    assert.equal(sent.length, 1)
    assert.match(sent[0].text, /after/u)
    assert.equal(fields[1].disabled, false)
    view.render(render(false))
    assert.equal(query(container, 'input[type=text]').value, 'after')
    assert.equal(query(container, 'input[type=text]').disabled, true)
    assert.equal(container.querySelector('.a2ui-pointer'), null)
  } finally { view.unmount() }
})

test('program failure preserves successful children, never interrupted, rejected or hidden calls', () => {
  const props = viewProps()
  const ok = { ...props.block, name: 'renamed', call: null }
  const failed = { ...props.block, callId: 'rejected', isError: true }
  const aborted = { ...failed, callId: 'aborted', error: { code: 'interrupted' } }
  const root = { ...nestedProgram(failed, ok, aborted), isError: true }
  const nodes = new Map([['p', nodeFor(root, 1)]])
  const tail = () => React.createElement(Tail, tailProps(props.sessionId, nodes, 1))
  const view = mount(tail())
  try {
    assert.equal(view.container.querySelectorAll('.a2ui-tail button').length, 1)
    nodes.set('p', nodeFor(root, 1, 'hidden'))
    view.render(tail())
    assert.equal(view.container.innerHTML, '')
    nodes.set('p', nodeFor(nestedProgram(failed, aborted), 1))
    view.render(tail())
    assert.equal(view.container.innerHTML, '')
  } finally { view.unmount() }
})

test('nested history falls back to raw arguments with compact layout and saved export policy', () => {
  const messages = exportMessages([{ id: 'root', component: 'Table', columns: [{ key: 'x', label: 'X' }], rowFormat: 'array', rows: [[7]] }])
  const block = { ...surfaceBlock(messages), call: { name: 'a2ui', argsRaw: JSON.stringify({ messages, presentation: 'compact' }) } }
  for (const meta of [undefined, { kind: 'a2ui', messagesOmitted: true, dataExport: false }]) {
    const nodes = new Map([['p', nodeFor(nestedProgram({ ...block, meta }), 1)]])
    const view = mount(React.createElement(Tail, tailProps(viewProps().sessionId, nodes, 1)))
    try {
      assert.equal(query(view.container, '.a2ui-compact tbody td').textContent, '7')
      assert.equal(view.container.querySelector('.a2ui-export-button') === null, meta?.dataExport === false)
    } finally { view.unmount() }
  }
})

test('stable turn keys follow newly attached and settled subcalls through the Host observable', () => {
  const props = viewProps()
  const keys = ['outer']
  const nodes = new Map([['outer', nodeFor(nestedProgram(), 1)]])
  const listeners = new Set()
  let data = [nodes.get('outer').data]
  nodes.turnDataSource = () => ({
    getSnapshot: () => data,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  })
  const snapshot = { nodes, order: keys, locations: { getTurn: () => keys } }
  const view = mount(React.createElement(Tail, {
    turn: { turn: 1 }, sessionId: props.sessionId, useChat: select => select(snapshot),
  }))
  const update = (child) => act(() => {
    nodes.set('outer', nodeFor(nestedProgram(child), 1))
    data = [nodes.get('outer').data]
    for (const notify of listeners) notify()
  })
  try {
    assert.equal(view.container.innerHTML, '')
    update({ phase: 'start', callId: props.callId, ...props.block.call })
    query(view.container, '.a2ui-tail [inert]')
    update(props.block)
    assert.equal(query(view.container, '.a2ui-tail button').disabled, false)
    assert.equal(view.container.querySelector('[inert]'), null)
  } finally { view.unmount() }
  assert.equal(listeners.size, 0)
})

test('legacy snapshots refresh a changed call tree even when the store and order keep their identities', () => {
  const props = viewProps()
  const nodes = new Map([['p', nodeFor(nestedProgram(), 1)]])
  const snapshot = { nodes, order: ['p'] }
  const render = () => React.createElement(Tail, {
    turn: { turn: 1 }, sessionId: props.sessionId, useChat: select => select(snapshot),
  })
  const view = mount(render())
  try {
    assert.equal(view.container.innerHTML, '')
    nodes.set('p', nodeFor(nestedProgram(props.block), 1))
    view.render(render())
    query(view.container, '.a2ui-tail input[type=text]')
    nodes.set('p', nodeFor(nestedProgram(props.block), 1, 'hidden'))
    view.render(render())
    assert.equal(view.container.innerHTML, '')
  } finally { view.unmount() }
})

test('damaged argument records never crash adjacent nested cards', () => {
  const damaged = { kind: 'tool-result', name: 'a2ui', callId: 'bad', call: { name: 'a2ui', argsRaw: {} } }
  const nodes = new Map([['p', nodeFor(nestedProgram(damaged, surfaceBlock(formMessages())), 1)]])
  const view = mount(React.createElement(Tail, tailProps(viewProps().sessionId, nodes, 1)))
  try {
    assert.equal(view.container.querySelectorAll('.a2ui-tail input[type=text]').length, 1)
  } finally { view.unmount() }
})

test('the generating preview body is inert and hands over to an interactive card', () => {
  const sessionId = 'session-stream-dom'
  const callId = 'call_stream_dom'
  const feed = sessionEvents()
  feeds.set(sessionId, feed)
  const components = [
    { id: 'root', component: 'Tabs', tabs: [{ title: 'One', child: 'panel' }] },
    { id: 'panel', component: 'Column', children: ['text', 'button'] },
    { id: 'text', component: 'Text', text: 'streamed text' },
    { id: 'button', component: 'Button', child: 'label', action: { event: { name: 'go' } } },
    { id: 'label', component: 'Text', text: 'Send it' },
  ]
  const messages = [{ version: '1.0', createSurface: { surfaceId: 'live', catalogId: 'dsh-a2ui/catalog/v1', components } }]
  const text = JSON.stringify({ messages })
  const cut = text.indexOf('streamed text')

  sent = []
  const preparing = mount(
    React.createElement(View, {
      callId,
      toolName: 'a2ui',
      sessionId,
      phase: 'preparing',
      block: { phase: 'preparing', callId, name: 'a2ui', subCalls: [] },
    }),
  )
  assert.equal(feed.subscriberCount(), 1)
  assert.ok(preparing.container.querySelector('.a2ui-skel'))
  act(() => feed.append(toolDelta(1, callId, text.slice(0, cut), { name: 'a2ui' })))
  assert.doesNotMatch(preparing.container.textContent, /streamed text/u)
  act(() => feed.append(toolDelta(2, callId, text.slice(cut))))
  assert.match(preparing.container.textContent, /streamed text/u)
  const body = query(preparing.container, '.a2ui-card-streaming .a2ui-card-body')
  assert.equal(body.getAttribute('inert'), '', 'the preview body carries the inert attribute')
  assert.equal(preparing.container.querySelectorAll('.a2ui-card-streaming').length, 1)
  // The content is still drawn — inert blocks input, it does not hide the card.
  assert.ok(query(preparing.container, '[role="tab"]') !== null)
  assert.equal(query(preparing.container, '.a2ui-card-title').textContent, 'Building interface…')
  assert.equal(query(preparing.container, '.a2ui-card-state').textContent, 'generating')

  // The submit path is a stub during the preview, so even a synthetic click queues
  // nothing (this is the guard that does not depend on `inert`).
  click(query(preparing.container, '.a2ui-btn'))
  assert.deepEqual(sent, [], 'a preview click must not send an action')
  act(() => feed.settle('attempt'))
  assert.doesNotMatch(preparing.container.textContent, /streamed text/u)
  act(() => feed.replace([toolDelta(3, callId, text, { name: 'a2ui', attemptId: 'retry' })]))
  assert.match(preparing.container.textContent, /streamed text/u)
  act(() => feed.replace([]))
  assert.doesNotMatch(preparing.container.textContent, /streamed text/u)

  // The same mounted card hands off to the normal interactive result.
  preparing.render(React.createElement(View, viewProps({ callId, sessionId, block: surfaceBlock(messages) })))
  assert.equal(feed.subscriberCount(), 0)
  const settled = preparing
  assert.equal(settled.container.querySelector('.a2ui-card-streaming'), null)
  const settledBody = query(settled.container, '.a2ui-card-body')
  assert.equal(settledBody.hasAttribute('inert'), false, 'the settled card is not inert')
  const tab = query(settled.container, '[role="tab"]')
  assert.equal(tab.getAttribute('tabindex'), '0', 'the settled card is back in the tab order')
  click(query(settled.container, '.a2ui-btn'))
  assert.equal(sent.length, 1, 'the settled card still sends its action')
  settled.unmount()
  feeds.delete(sessionId)
})

test('full arguments at tool start remain a read-only preview until the result arrives', () => {
  const messages = formMessages()
  const payload = messages[0].createSurface
  payload.components[0].children.push('table')
  payload.components.push({ id: 'table', component: 'Table', columns: [{ key: 'label', label: 'Label' }], rows: [{ label: 'One' }] })
  const props = viewProps({ phase: 'start', block: { phase: 'start', name: 'a2ui', argsRaw: JSON.stringify({ messages }) } })
  sent = []
  const result = mount(React.createElement(View, props))
  try {
    assert.equal(query(result.container, 'td').textContent, 'One')
    click(query(result.container, '.a2ui-btn'))
    assert.deepEqual(sent, [])
    assert.equal(result.container.querySelector('.a2ui-export'), null)
    assert.equal(query(result.container, '.a2ui-card-body').getAttribute('inert'), '')
    result.render(React.createElement(View, { ...props, phase: 'result', block: surfaceBlock(messages) }))
    assert.ok(result.container.querySelector('.a2ui-export'))
    click(query(result.container, '.a2ui-btn'))
    assert.equal(sent.length, 1)
  } finally {
    result.unmount()
  }
})

test('calendar dates in tables do not roll back in a negative time zone', () => {
  const timezone = process.env.TZ
  process.env.TZ = 'Etc/GMT+8'
  try {
    const { container, unmount } = exportView([{
      id: 'root', component: 'Table', columns: [{ key: 'date', label: 'Date', format: 'date' }],
      rows: [{ date: '2026-11-13' }, { date: '2026-11-13T00:00:00Z' }],
    }])
    try {
      assert.deepEqual([...container.querySelectorAll('td')].map((cell) => cell.textContent), ['Nov 13, 2026', 'Nov 12, 2026'])
    } finally {
      unmount()
    }
  } finally {
    if (timezone === undefined) delete process.env.TZ
    else process.env.TZ = timezone
  }
})

/** Capture the Blob and link created by the shipped client without a filesystem download. */
function captureExports(t) {
  const blobs = new Map()
  const downloads = []
  const cleanup = []
  const revoke = []
  window.URL.createObjectURL = (blob) => {
    const url = 'blob:test-' + blobs.size
    blobs.set(url, blob)
    return url
  }
  window.URL.revokeObjectURL = (url) => revoke.push(url)
  t.mock.method(window, 'setTimeout', (callback, delay) => {
    assert.equal(delay, 1000)
    cleanup.push(callback)
    return cleanup.length
  })
  t.mock.method(window.HTMLAnchorElement.prototype, 'click', function () {
    assert.equal(this.isConnected, true)
    downloads.push({ href: this.href, filename: this.download, blob: blobs.get(this.href) })
  })
  t.after(() => {
    delete window.URL.createObjectURL
    delete window.URL.revokeObjectURL
  })
  return { downloads, cleanup, revoke }
}

function exportText(blob) {
  return new Promise((resolve, reject) => {
    const reader = new window.FileReader()
    reader.onload = () => resolve(Buffer.from(reader.result).toString('utf8'))
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(blob)
  })
}

function exportMessages(components, dataModel = {}) {
  return [{ version: '1.0', createSurface: { surfaceId: 'export', components, dataModel } }]
}

function exportView(components, dataModel) {
  return mount(React.createElement(View, viewProps({ block: surfaceBlock(exportMessages(components, dataModel)) })))
}

async function downloadExport(container, capture, format = 'json') {
  const previous = capture.downloads.length
  click(query(container, '.a2ui-export-button[data-format="' + format + '"]'))
  assert.equal(capture.downloads.length, previous + 1)
  const file = capture.downloads.at(-1)
  const text = await exportText(file.blob)
  return format === 'json' ? JSON.parse(text) : text
}

test('the installed plugin settings save through the native form and restore only editable overrides', async () => {
  const writes = []
  const listeners = new Set()
  let snapshot = { status: 'ready', writable: true, revision: 1, value: { charts: true, generationMode: 'default' }, user: {} }
  let fail = false
  const form = {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async mutate(operations, revision) {
      assert.equal(revision, snapshot.revision)
      writes.push(JSON.parse(JSON.stringify(operations)))
      if (fail) return false
      const user = { ...snapshot.user }
      for (const { op, path: [key], value } of operations) {
        if (op === 'set') user[key] = value
        else delete user[key]
      }
      snapshot = { ...snapshot, user, revision: revision + 1, value: { charts: true, generationMode: 'default', ...user } }
      listeners.forEach((listener) => listener())
      return true
    },
  }
  const { registrations } = loadView({ document: window.document, configForms: {
    get: () => form,
    whileServed: (_names, register) => register(),
  } })
  const registration = registrations.find((entry) => entry.options.name === 'plugins.bundle.config')
  const action = registrations.find((entry) => entry.options.name === 'plugins.detail.actions')
  const subject = (name) => ({ kind: 'bundle', pkg: { installed: true, name } })
  const { container, unmount } = mount(React.createElement(React.Fragment, null,
    React.createElement(action.component, { subject: subject('other-plugin') }),
    React.createElement(action.component, { subject: subject('dsh-a2ui') }),
    React.createElement(registration.component)))
  try {
    assert.equal(container.querySelectorAll('input[role=switch]').length, 7)
    const charts = query(container, 'input[role=switch]')
    const economy = query(container, 'input[value=economy]')
    const restore = query(container, '.a2ui-preferences-footer button')
    const panel = query(container, '.a2ui-preferences')
    let jumped = false
    panel.scrollIntoView = () => { jumped = true }
    const jumps = container.querySelectorAll('.a2ui-preferences-jump')
    assert.equal(jumps.length, 1)
    click(jumps[0])
    assert.equal(window.document.activeElement, panel)
    assert.equal(jumped, true)
    assert.equal(charts.checked, true)
    assert.equal(restore.disabled, true)
    await act(async () => charts.click())
    assert.equal(charts.checked, false)
    await act(async () => economy.click())
    assert.equal(economy.checked, true)
    assert.match(query(container, '[role=status]').textContent, /Saved/u)
    fail = true
    await act(async () => charts.click())
    assert.equal(charts.checked, false)
    assert.match(query(container, '[role=alert]').textContent, /could not be saved/u)
    fail = false
    await act(async () => restore.click())
    assert.equal(charts.checked, true)
    assert.equal(query(container, 'input[value=default]').checked, true)
    assert.equal(restore.disabled, true)
    assert.deepEqual(writes, [
      [{ op: 'set', path: ['charts'], value: false }],
      [{ op: 'set', path: ['generationMode'], value: 'economy' }],
      [{ op: 'set', path: ['charts'], value: true }],
      [{ op: 'unset', path: ['generationMode'] }, { op: 'unset', path: ['charts'] }],
    ])
  } finally {
    unmount()
  }
  assert.equal(listeners.size, 0)
})

test('export availability belongs to each saved snapshot', () => {
  const block = surfaceBlock(exportMessages([{
    id: 'root', component: 'Table', columns: [{ key: 'a', label: 'A' }], rows: [{ a: 4 }],
  }]))
  for (const metadata of [block.meta, { ...block.meta, dataExport: false }, { kind: 'a2ui', messagesOmitted: true, dataExport: false }]) {
    const { container, unmount } = mount(React.createElement(View, viewProps({ block: { ...block, meta: metadata } })))
    try {
      assert.match(query(container, 'tbody td').textContent, /^4$/u)
      assert.equal(container.querySelector('.a2ui-export-button') === null, metadata.dataExport === false)
    } finally {
      unmount()
    }
  }
})

test('table downloads original bound cells, full source order and safe UTF-8 CSV', async (t) => {
  const capture = captureExports(t)
  const rows = [
    { label: '=1+1', value: -2.3456789, hidden: 'not exported' },
    { label: '数据,"引号"\n换行', value: 0 },
    { label: '＋3', value: null },
    ...Array.from({ length: 498 }, (_, index) => ({ label: 'row ' + index, value: index })),
    { label: 'last' },
  ]
  const { container, unmount } = exportView([{
    id: 'root', component: 'Table', caption: '中文/报告.',
    columns: [{ key: 'label', label: '名称' }, { key: 'value', label: '测量值', format: 'currency', currency: 'CNY' }],
    rows: { '@path': '/rows' },
  }], { rows, privateNotes: 'not exported' })
  const queued = sent.length
  try {
    assert.equal(container.querySelectorAll('tbody tr').length, 40)
    click(query(container, 'thead th:nth-child(2) button'))
    const json = await downloadExport(container, capture)
    assert.deepEqual(json.columns, ['名称', '测量值'])
    assert.deepEqual(json.columnKeys, ['label', 'value'])
    assert.equal(json.rows.length, 502)
    assert.deepEqual(json.rows.slice(0, 3), [['=1+1', -2.3456789], ['数据,"引号"\n换行', 0], ['＋3', null]])
    assert.deepEqual(json.rows.at(-1), ['last', null])
    assert.equal(JSON.stringify(json).includes('not exported'), false)
    assert.equal(capture.downloads[0].filename, 'a2ui-中文-报告.json')
    assert.equal(capture.downloads[0].blob.type, 'application/json')

    const csv = await downloadExport(container, capture, 'csv')
    assert.match(csv, /^\ufeff"名称","测量值"\r\n"\t=1\+1",-2\.3456789\r\n"数据,""引号""\n换行",0\r\n"\t＋3",\r\n/u)
    assert.match(csv, /"last",\r\n$/u)
    assert.equal(capture.downloads[1].blob.type, 'text/csv;charset=utf-8')
    assert.equal(capture.downloads[1].filename, 'a2ui-中文-报告.csv')
    assert.equal(window.document.querySelector('a[download]'), null)
    assert.equal(sent.length, queued)
    for (const callback of capture.cleanup) callback()
    assert.deepEqual(capture.revoke, capture.downloads.map((file) => file.href))
  } finally {
    unmount()
  }
})

test('column and line exports retain positional gaps, hidden series and bar error bounds', async (t) => {
  const capture = captureExports(t)
  for (const component of ['BarChart', 'LineChart']) {
    const errorRanges = component === 'BarChart'
      ? { errorBars: { '@path': '/errors' }, errorLabel: '95% CI' }
      : {}
    const { container, unmount } = exportView([{
      id: 'root', component, categories: ['Same', 'Gap', 'Same'],
      series: [
        { label: 'Observed', values: { '@path': '/series' }, ...errorRanges },
        { label: 'Control', values: [2, 3] },
      ],
    }], { series: [0, null, 12.3456789], errors: [{ lower: -1, upper: 1 }, null, { lower: 10, upper: 15 }] })
    try {
      const legend = query(container, '.a2ui-legend button')
      click(legend)
      assert.equal(legend.getAttribute('aria-pressed'), 'false')
      const exported = await downloadExport(container, capture)
      const expected = [
        [1, 'Observed', 1, 'Same', 0], [1, 'Observed', 2, 'Gap', null], [1, 'Observed', 3, 'Same', 12.3456789],
        [2, 'Control', 1, 'Same', 2], [2, 'Control', 2, 'Gap', 3], [2, 'Control', 3, 'Same', null],
      ]
      assert.deepEqual(exported.rows.map((row) => row.slice(0, 5)), expected)
      if (component === 'BarChart') {
        assert.deepEqual(exported.columns.slice(-3), ['error_lower', 'error_upper', 'error_label'])
        assert.deepEqual(exported.rows[0].slice(-3), [-1, 1, '95% CI'])
        assert.deepEqual(exported.rows[1].slice(-3), [null, null, null])
        assert.deepEqual(exported.rows[2].slice(-3), [10, 15, '95% CI'])
      }
    } finally {
      unmount()
    }
  }
})

test('bound category labels and literal nulls agree between the rendered chart and exported source', async (t) => {
  const capture = captureExports(t)
  for (const component of ['BarChart', 'LineChart']) {
    const { container, unmount } = exportView([{
      id: 'root', component, categories: { '@path': '/months' }, showLegend: false,
      series: [{ label: 'Observed', values: [1, null, 0] }, { label: 'Control', values: [2, 3, 4] }],
    }], { months: ['January', 'February', 'March'] })
    try {
      const svg = query(container, 'svg.a2ui-chart-svg')
      assert.ok([...svg.querySelectorAll('text')].some((label) => label.textContent === 'February'))
      assert.equal(container.querySelector('.a2ui-legend'), null)
      const exported = await downloadExport(container, capture)
      assert.deepEqual(exported.rows.slice(0, 3).map((row) => row.slice(3)), [
        ['January', 1], ['February', null], ['March', 0],
      ])
    } finally {
      unmount()
    }
  }
})

test('line marks respect explicit limits without truncating exports or hiding category labels', async (t) => {
  const capture = captureExports(t)
  const { container, unmount } = exportView([{
    id: 'root', component: 'LineChart', categories: ['A', 'B', 'C'], area: true,
    yMin: 0, yMax: 10, series: [{ values: [1, 50, 2] }],
  }])
  try {
    const svg = query(container, 'svg.a2ui-chart-svg')
    const clip = query(svg, 'clipPath')
    const marks = query(svg, 'g[clip-path]')
    assert.equal(marks.getAttribute('clip-path'), `url(#${clip.id})`)
    assert.equal(marks.querySelectorAll('path').length, 2)
    assert.equal(marks.querySelectorAll('text').length, 0)
    assert.ok([...svg.querySelectorAll('text')].some((label) => label.textContent === 'C'))
    const exported = await downloadExport(container, capture)
    assert.equal(exported.rows[1][4], 50)
  } finally {
    unmount()
  }
})

test('extreme finite values retain valid curve geometry, pie shares, and original exports', async (t) => {
  const capture = captureExports(t)
  const max = Number.MAX_VALUE
  const charts = [
    [{ component: 'LineChart', categories: ['A', 'B', 'C'], series: [{ values: [-max, 0, max] }] },
      (svg, exported) => {
        assert.deepEqual(exported.rows.map((row) => row[4]), [-max, 0, max])
        assert.equal(svg.querySelectorAll('circle').length, 3)
      }],
    [{ component: 'Plot', xMin: -max, xMax: max, samples: 9, plots: [{ expression: 'x' }] },
      (svg, exported) => {
        assert.equal(exported.rows.length, 9)
        assert.ok(exported.rows.every((row) => Number.isFinite(row[3]) && row[3] === row[4]))
        assert.deepEqual([0, 4, 8].map((index) => exported.rows[index][3]), [-max, 0, max])
      }],
    [{ component: 'PieChart', donut: true, slices: [{ label: 'A', value: max }, { label: 'B', value: max }] },
      (svg, exported) => {
        assert.equal(svg.querySelectorAll('path').length, 2)
        assert.equal(svg.textContent.match(/50%/gu)?.length, 2)
        assert.deepEqual(exported.rows, [['A', max], ['B', max]])
      }],
  ]
  for (const [chart, check] of charts) {
    const { container, unmount } = exportView([{ id: 'root', ...chart }])
    try {
      const svg = query(container, 'svg.a2ui-chart-svg')
      assert.doesNotMatch(svg.outerHTML, /NaN|Infinity/u)
      assert.ok(svg.querySelector('path[d]'))
      check(svg, await downloadExport(container, capture))
    } finally {
      unmount()
    }
  }
})

test('mixed Plot exports all original bubble points and current function samples', async (t) => {
  const capture = captureExports(t)
  const { container, unmount } = exportView([
    { id: 'root', component: 'Column', children: ['slider', 'plot'] },
    { id: 'slider', component: 'Slider', label: 'Slope', min: 0, max: 5, value: { '@path': '/slope' } },
    {
      id: 'plot', component: 'Plot', xMin: 0, xMax: 7, samples: 8, sizeLabel: 'Area',
      variables: { a: { '@path': '/slope' } },
      plots: [
        { kind: 'function', label: 'Curve', expression: 'a*x' },
        { kind: 'scatter', label: 'Raw', points: { '@path': '/points' }, regression: 'linear' },
      ],
    },
  ], { slope: 1, points: [{ x: 2, y: 0, label: 'Zero', size: 0 }, { x: 19, y: 1.23456789, size: 4 }] })
  try {
    const initial = await downloadExport(container, capture)
    assert.deepEqual(initial.rows[7], ['function_sample', 1, 'Curve', 7, 7, null, null])
    typeInto(query(container, 'input[type=range]'), '3')
    const updated = await downloadExport(container, capture)
    assert.equal(updated.sizeLabel, 'Area')
    assert.equal(updated.rows.length, 10)
    assert.deepEqual(updated.rows.slice(7), [
      ['function_sample', 1, 'Curve', 7, 21, null, null],
      ['point', 2, 'Raw', 2, 0, 'Zero', 0],
      ['point', 2, 'Raw', 19, 1.23456789, null, 4],
    ])
  } finally {
    unmount()
  }
})

test('compact and object points render and export the same scatter and bubbles', async (t) => {
  const capture = captureExports(t)
  const objectPoints = [{ x: -1, y: 0, size: 0 }, { x: 2, y: 3.1415926535, size: 400 }, { x: 5, y: 8 }]
  const tuplePoints = [[-1, 0, 0], [2, 3.1415926535, 400], [5, 8]]
  const read = async (points, dataModel) => {
    const { container, unmount } = exportView([{
      id: 'root', component: 'Plot', sizeLabel: 'Sample count',
      plots: [{ kind: 'scatter', points, regression: 'linear' }],
    }], dataModel)
    try {
      const marks = [...container.querySelectorAll('[data-plot-point]')]
      assert.equal(marks.length, 3)
      const geometry = marks.map((node) => ['cx', 'cy', 'r', 'fill'].map((attr) => node.getAttribute(attr)))
      const regression = query(container, '[data-plot-regression]').outerHTML
      const json = await downloadExport(container, capture)
      const csv = await downloadExport(container, capture, 'csv')
      return { geometry, regression, json, csv }
    } finally {
      unmount()
    }
  }
  const original = await read(objectPoints)
  assert.deepEqual(await read(tuplePoints), original)
  assert.deepEqual(await read({ '@path': '/points' }, { points: tuplePoints }), original)
})

test('pie, Pareto, radar, heatmap, timeline and animation export their component data', async (t) => {
  const capture = captureExports(t)
  const slices = Array.from({ length: 42 }, (_, index) => ({ label: 'Slice ' + index, value: index }))
  const samples = [
    [{ component: 'PieChart', slices }, slices.map(({ label, value }) => [label, value])],
    [{ component: 'ParetoChart', items: [{ label: 'Zero', value: 0 }, { label: 'High', value: 12 }] }, [['Zero', 0], ['High', 12]]],
    [{ component: 'ParetoChart', items: [{ label: 'Zero', value: 0 }] }, [['Zero', 0]]],
    [{ component: 'RadarChart', axes: ['A', 'B', 'C'], series: [{ label: 'Set', values: [0, null, 3] }] },
      [[1, 'Set', 1, 'A', 0], [1, 'Set', 2, 'B', null], [1, 'Set', 3, 'C', 3]]],
    [{ component: 'Heatmap', rowLabels: ['Row'], columnLabels: ['A', 'B'], values: { '@path': '/matrix' } },
      [[1, 'Row', 1, 'A', 0], [1, 'Row', 2, 'B', null]]],
    [{ component: 'Timeline', events: [{ when: 'Today', title: 'Release', status: 'done' }] }, [['Today', 'Release', null, 'done']]],
    [{ component: 'FramePlayer', frames: [{ label: 'First', items: [{ value: 0 }] }, { label: 'Empty', items: [] }, { label: 'Final', items: [{ value: 1, state: 'done' }] }] },
      [[1, 'First', 1, '1', 0, 'idle'], [2, 'Empty', null, null, null, null], [3, 'Final', 1, '1', 1, 'done']]],
  ]
  for (const [component, expected] of samples) {
    const { container, unmount } = exportView([{ id: 'root', ...component }], { matrix: [[0, null]] })
    try {
      assert.ok(container.querySelector('.a2ui-export'), component.component + ' should allow export')
      const exported = await downloadExport(container, capture)
      assert.equal(exported.component, component.component)
      assert.deepEqual(exported.rows, expected)
    } finally {
      unmount()
    }
  }
})

test('preview and failed calls omit export; compact history can export from metadata alone', async (t) => {
  const capture = captureExports(t)
  const messages = exportMessages([{ id: 'root', component: 'BarChart', categories: ['A'], series: [{ label: 'Count', values: [0] }] }])
  const { callId, sessionId } = viewProps()
  const feed = sessionEvents()
  feeds.set(sessionId, feed)
  const view = mount(React.createElement(View, viewProps({
    callId, sessionId, phase: 'preparing',
    block: { phase: 'preparing', callId, name: 'a2ui', subCalls: [] },
  })))
  try {
    const raw = JSON.stringify({ presentation: 'compact', messages })
    act(() => feed.append(toolDelta(1, callId, raw.slice(0, -1), { name: 'a2ui' })))
    assert.ok(view.container.querySelector('.a2ui-chart-svg'))
    assert.equal(view.container.querySelector('.a2ui-export'), null)

    const block = { ...surfaceBlock(messages), call: undefined }
    block.meta.presentation = 'compact'
    view.render(React.createElement(View, viewProps({ callId, sessionId, block: { ...block, isError: true } })))
    assert.equal(view.container.querySelector('.a2ui-export'), null)

    view.render(React.createElement(View, viewProps({ callId, sessionId, block })))
    assert.ok(view.container.querySelector('.a2ui-compact'))
    const exported = await downloadExport(view.container, capture)
    assert.deepEqual(exported.rows, [[1, 'Count', 1, 'A', 0]])
  } finally {
    view.unmount()
    feeds.delete(sessionId)
  }
})

test('oversize exports fail visibly without creating a partial file', (t) => {
  const capture = captureExports(t)
  const { container, unmount } = exportView([{
    id: 'root', component: 'Table',
    columns: Array.from({ length: 24 }, (_, index) => ({ key: 'value', label: String(index) })),
    rows: { '@path': '/rows' },
  }], { rows: Array.from({ length: 12 }, () => ({ value: '字'.repeat(16_000) })) })
  try {
    click(query(container, '.a2ui-export-button[data-format=csv]'))
    assert.match(query(container, '.a2ui-export-error').textContent, /too large/u)
    assert.equal(capture.downloads.length, 0)
    assert.equal(container.querySelectorAll('tbody tr').length, 12)
  } finally {
    unmount()
  }
})

test('BoxPlot supports group and outlier reads while downloads separate observations from statistics', async (t) => {
  const capture = captureExports(t)
  const { container, unmount } = exportView([{
    id: 'root', component: 'BoxPlot', caption: 'Outlier review', valueSuffix: 'ms',
    series: [{ label: 'Baseline', values: { '@path': '/baseline' } }, { label: 'Constant', values: [0, 0] },
      { label: 'No values', values: [null] }],
  }], { baseline: [100, 1, 2, null, 3, 4, 5] })
  const keyboard = (element, key) => act(() => element.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true })))
  const queued = sent.length
  try {
    const frame = query(container, '.a2ui-distribution .a2ui-plot-frame')
    const point = query(frame, 'circle[data-distribution-outlier="100"]')
    const panel = query(container, '.a2ui-box-readout')
    assert.equal(frame.nextElementSibling, panel)
    assert.equal(panel.textContent, '')
    assert.ok(frame.querySelector('[data-distribution-index="1"] [data-box-flat]'))
    act(() => point.dispatchEvent(new window.Event('pointerover', { bubbles: true })))
    assert.match(panel.textContent, /Outlier: 100/u)
    assert.equal(frame.querySelector('[role=tooltip]'), null)
    act(() => point.dispatchEvent(new window.Event('pointerout', { bubbles: true })))
    assert.equal(panel.textContent, '')
    keyboard(frame, 'Home')
    assert.match(panel.textContent, /Baseline.*Median: 3.5/u)
    assert.match(query(frame, '[role=status]').textContent, /Baseline.*Median: 3.5/u)
    keyboard(frame, 'End')
    assert.equal(query(container, '.a2ui-box-readout'), panel)
    assert.match(panel.textContent, /No values.*Valid samples: 0/u)
    keyboard(frame, 'Escape')
    assert.equal(panel.textContent, '')

    const raw = await downloadExport(query(container, '[data-dataset=samples]'), capture)
    const stats = await downloadExport(query(container, '[data-dataset=summary]'), capture)
    const csv = await downloadExport(query(container, '[data-dataset=summary]'), capture, 'csv')
    assert.equal(raw.dataset, 'samples')
    assert.deepEqual(raw.rows.slice(0, 4), [[1,'Baseline',1,100],[1,'Baseline',2,1],[1,'Baseline',3,2],[1,'Baseline',4,null]])
    assert.equal(stats.quartileMethod, 'R-7')
    assert.deepEqual(stats.rows[0], [1,'Baseline',6,1,1,2.25,3.5,4.75,100,1,5,1,[100]])
    assert.deepEqual(stats.rows[2].slice(2, 7), [0,1,null,null,null])
    assert.match(csv, /1,"Baseline",6,1,1,2\.25,3\.5,4\.75,100,1,5,1,"\[100\]"/u)
    assert.deepEqual(capture.downloads.map((file) => file.filename), [
      'a2ui-Outlier review-samples.json', 'a2ui-Outlier review-summary.json', 'a2ui-Outlier review-summary.csv',
    ])
    assert.equal(sent.length, queued)
  } finally {
    unmount()
  }
})

test('Histogram exposes empty bins and downloads interval bounds separately from samples', async (t) => {
  const capture = captureExports(t)
  const { container, unmount } = exportView([{
    id: 'root', component: 'Histogram', caption: 'Distribution', bins: 4, values: { '@path': '/values' }, valueSuffix: 'ms',
  }], { values: [0, 4, 4, 8, null] })
  try {
    const frame = query(container, '.a2ui-distribution .a2ui-plot-frame')
    assert.deepEqual([...frame.querySelectorAll('[data-histogram-count]')].map((bar) => Number(bar.dataset.histogramCount)), [1, 0, 2, 1])
    act(() => frame.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'End', bubbles: true })))
    assert.match(query(frame, '[role=status]').textContent, /\[6, 8\] ms.*Frequency: 1/u)
    assert.match(query(frame, '[role=tooltip]').textContent, /\[6, 8\] ms.*Frequency: 1/u)
    assert.equal(container.querySelector('.a2ui-box-readout'), null)
    const raw = await downloadExport(query(container, '[data-dataset=samples]'), capture, 'csv')
    const stats = await downloadExport(query(container, '[data-dataset=summary]'), capture)
    assert.match(raw, /1,0\r\n2,4\r\n3,4\r\n4,8\r\n5,\r\n$/u)
    assert.deepEqual(stats.rows, [[0,2,1,false],[2,4,0,false],[4,6,2,false],[6,8,1,true]])
    assert.equal(stats.unit, 'ms')
    assert.equal(stats.requestedBins, 4)
  } finally {
    unmount()
  }
})

test('Diagram supports authored arrow direction, highlights neighbors, zooms and exports complete graph JSON', async (t) => {
  const capture = captureExports(t)
  const nodes = [
    { id:'a', label:'数据中台及它负责协调的后续服务', kind:'decision' },
    { id:'b', label:'Data' }, { id:'c', label:'API' }, { id:'d', label:'Detached <b>text</b>' },
  ]
  const edges = [{ from:'a', to:'b', label:'Shares' }, { from:'a', to:'c', directed:true, label:'Creates' }]
  const {container,unmount} = exportView([{
    id:'root', component:'Diagram', mode:'relationship', direction:'LR', caption:'Service links',
    nodes:{ '@path':'/nodes' }, edges:{ '@path':'/links' },
  }], { nodes, links:edges })
  const queued=sent.length
  try {
    const graph=query(container,'.a2ui-diagram')
    const svg=query(graph,'svg')
    const details=query(graph,'.a2ui-diagram-toolbar .a2ui-diagram-details')
    assert.equal(details.textContent,'')
    const [a,b,c,d]=[...svg.querySelectorAll('[data-diagram-index]')]
    assert.ok(a.querySelector('polygon'))
    assert.ok(a.querySelectorAll('tspan').length > 1)
    assert.equal(d.getAttribute('aria-label'),nodes[3].label)
    assert.equal(d.querySelector('b'),null)
    const links=[...svg.querySelectorAll('.a2ui-diagram-link')]
    assert.equal(links[0].getAttribute('marker-end'),null)
    assert.match(links[1].getAttribute('marker-end'),/^url\(#a2ui-diagram-/u)
    click(a)
    assert.deepEqual([a,b,c,d].map(n=>n.dataset.highlight),['active','connected','connected','dim'])
    assert.equal(a.getAttribute('aria-pressed'),'true')
    assert.match(details.textContent,/2 adjacent nodes/u)
    click(svg)
    assert.equal(a.getAttribute('aria-pressed'),'true')
    click(query(graph,'.a2ui-caption'))
    assert.equal(a.getAttribute('aria-pressed'),'false')
    assert.equal(details.textContent,'')
    assert.ok(!c.hasAttribute('data-highlight'))
    assert.equal(query(graph,'.a2ui-diagram-toolbar .a2ui-diagram-details'),details)
    click(a)
    click(window.document.body)
    assert.equal(a.getAttribute('aria-pressed'),'false')
    act(()=>a.focus())
    act(()=>a.dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true})))
    assert.equal(window.document.activeElement,b)
    assert.equal(b.getAttribute('tabindex'),'0')
    act(()=>b.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true})))
    assert.equal(b.getAttribute('aria-pressed'),'true')
    assert.equal(c.dataset.highlight,'dim')
    act(()=>b.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true})))
    assert.equal(b.getAttribute('aria-pressed'),'false')
    assert.ok(!c.hasAttribute('data-highlight'))

    const width=Number(svg.getAttribute('width'))
    const zoom=query(graph,'button[aria-label="Zoom in"]')
    click(zoom)
    assert.ok(Number(svg.getAttribute('width'))>width)
    const fit=[...graph.querySelectorAll('button')].find(button=>button.textContent==='Fit view')
    assert.ok(fit)
    click(fit)
    assert.equal(Number(svg.getAttribute('width')),width)
    assert.equal(graph.querySelector('[data-format=csv]'),null)
    const json=await downloadExport(graph,capture)
    assert.deepEqual(json.nodes,nodes)
    assert.deepEqual(json.edges,[{...edges[0],directed:false},edges[1]])
    assert.equal(json.mode,'relationship')
    assert.equal(json.direction,'LR')
    assert.equal(sent.length,queued)
  } finally {
    unmount()
  }
})

test('Diagram flow previews are inert and render arrowheads after history replay', () => {
  const messages=exportMessages([{
    id:'root',component:'Diagram',nodes:[{id:'a',label:'Start',kind:'start'},{id:'b',label:'End',kind:'end'}],
    edges:[{from:'a',to:'b',label:'Next'}],
  }])
  const {callId,sessionId}=viewProps()
  const feed=sessionEvents()
  feeds.set(sessionId,feed)
  const view=mount(React.createElement(View,viewProps({callId,sessionId,phase:'preparing',
    block:{phase:'preparing',callId,name:'a2ui',subCalls:[]}})))
  try {
    const raw=JSON.stringify({presentation:'compact',messages})
    act(()=>feed.append(toolDelta(1,callId,raw.slice(0,-1),{name:'a2ui'})))
    assert.ok(view.container.querySelector('.a2ui-diagram-link[marker-end]'))
    assert.equal(view.container.querySelector('.a2ui-diagram-node[role=button]'),null)
    assert.equal(view.container.querySelector('.a2ui-diagram-tools'),null)
    assert.equal(view.container.querySelector('.a2ui-export'),null)
    const block={...surfaceBlock(messages),call:undefined}
    view.render(React.createElement(View,viewProps({callId,sessionId,block})))
    assert.ok(view.container.querySelector('.a2ui-diagram-node[role=button]'))
    assert.ok(view.container.querySelector('.a2ui-export [data-format=json]'))
  } finally {
    view.unmount()
    feeds.delete(sessionId)
  }
})

test('Sankey highlights the appropriate flows and exports bound weights in both formats', async (t) => {
  const capture = captureExports(t)
  const nodes = [
    { id: 'a', label: '线上渠道（用于验收截断与完整标签的名称）' }, { id: 'b', label: '代理商' },
    { id: 'm', label: '中转' }, { id: 'x', label: '交付' }, { id: 'y', label: '库存' },
  ]
  const edges = [
    { from: 'a', to: 'x', value: 70 }, { from: 'a', to: 'm', value: 30 },
    { from: 'b', to: 'm', value: 20 }, { from: 'm', to: 'y', value: 40 }, { from: 'b', to: 'x', value: 0 },
  ]
  const { container, unmount } = exportView([{
    id: 'root', component: 'SankeyChart', caption: '出货流向', unit: '件',
    nodes: { '@path': '/nodes' }, edges: { '@path': '/flows' },
  }], { nodes, flows: edges })
  try {
    const graph = query(container, '.a2ui-sankey')
    const a = query(graph, '[data-sankey-node=a]')
    const b = query(graph, '[data-sankey-node=b]')
    const m = query(graph, '[data-sankey-node=m]')
    const flow = query(graph, '[data-sankey-mark=flow-0]')
    assert.equal(graph.querySelectorAll('.a2ui-sankey-band').length, 4)
    const wrapped = [...a.querySelectorAll('text tspan')].map((line) => line.textContent)
    assert.ok(wrapped.length > 1)
    assert.equal(wrapped.join(''), nodes[0].label)
    assert.ok(a.getAttribute('aria-label').includes(nodes[0].label))
    assert.match(m.getAttribute('aria-label'), /Inflow 50 件 · Outflow 40 件/u)
    click(a)
    assert.equal(a.getAttribute('aria-pressed'), 'true')
    assert.equal(m.dataset.highlight, 'related')
    assert.equal(b.dataset.highlight, 'dim')
    assert.equal(flow.dataset.highlight, 'active')
    assert.equal(query(graph, '[data-sankey-mark=flow-2]').dataset.highlight, 'dim')
    click(query(graph, '.a2ui-caption'))
    assert.equal(a.getAttribute('aria-pressed'), 'false')
    act(() => flow.dispatchEvent(new window.MouseEvent('pointerover', { bubbles: true })))
    assert.match(query(graph, '[role=tooltip]').textContent, /交付70 件Share of source outflow 70%/u)
    act(() => flow.dispatchEvent(new window.MouseEvent('pointerout', { bubbles: true })))
    assert.equal(graph.querySelector('[role=tooltip]'), null)
    act(() => a.focus())
    keyboard(a, 'End')
    assert.equal(window.document.activeElement, query(graph, '[data-sankey-mark=flow-3]'))
    assert.match(query(graph, '[role=tooltip]').textContent, /中转 → 库存40 件/u)
    keyboard(window.document.activeElement, 'Escape')
    assert.equal(graph.querySelector('[role=tooltip]'), null)

    const json = await downloadExport(graph, capture)
    assert.deepEqual(json.nodes, nodes)
    assert.deepEqual(json.edges, edges)
    assert.equal(json.unit, '件')
    const csv = await downloadExport(graph, capture, 'csv')
    assert.match(csv, /"from_id","from","to_id","to","value","unit"/u)
    assert.ok(csv.includes('"b","代理商","x","交付",0,"件"'))
  } finally {
    unmount()
  }
})

test('Sankey preview waits for both bindings and replay restores the chart', () => {
  const nodes = [{ id: 'a', label: 'Input' }, { id: 'b', label: 'Output' }]
  const messages = exportMessages([{
    id: 'root', component: 'SankeyChart', nodes: { '@path': '/nodes' }, edges: { '@path': '/flows' },
  }], { nodes })
  const { callId, sessionId } = viewProps()
  const feed = sessionEvents()
  feeds.set(sessionId, feed)
  const view = mount(React.createElement(View, viewProps({
    callId, sessionId, phase: 'preparing', block: { phase: 'preparing', callId, name: 'a2ui', subCalls: [] },
  })))
  try {
    const prefix = JSON.stringify({ messages }).slice(0, -2)
    act(() => feed.append(toolDelta(1, callId, prefix, { name: 'a2ui' })))
    assert.equal(view.container.querySelector('.a2ui-sankey-band'), null)
    const update = { version: '1.0', updateDataModel: { surfaceId: 'export', path: '/flows', value: [{ from: 'a', to: 'b', value: 1 }] } }
    act(() => feed.append(toolDelta(2, callId, ',' + JSON.stringify(update))))
    assert.ok(view.container.querySelector('.a2ui-sankey-band'))
    assert.equal(view.container.querySelector('[data-sankey-mark][tabindex]'), null)
    assert.equal(view.container.querySelector('.a2ui-export'), null)
    const block = { ...surfaceBlock([...messages, update]), call: undefined }
    view.render(React.createElement(View, viewProps({ callId, sessionId, block })))
    assert.ok(view.container.querySelector('[data-sankey-mark][tabindex="0"]'))
    assert.equal(view.container.querySelectorAll('.a2ui-export-button').length, 2)
  } finally {
    view.unmount()
    feeds.delete(sessionId)
  }
})

test('a zero-only Sankey keeps the source flow available for export', async (t) => {
  const capture = captureExports(t)
  const { container, unmount } = exportView([{
    id: 'root', component: 'SankeyChart',
    nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b', value: 0 }],
  }])
  try {
    assert.match(container.textContent, /No positive flows/u)
    assert.equal(container.querySelector('.a2ui-sankey-band'), null)
    assert.deepEqual((await downloadExport(container, capture)).edges, [{ from: 'a', to: 'b', value: 0 }])
  } finally {
    unmount()
  }
})

test('Sankey node tooltips stay on the side opposite the label', () => {
  const { container, unmount } = exportView([{
    id: 'root', component: 'SankeyChart', nodes: [
      { id: 'a', label: 'Source with a long name' }, { id: 'm', label: 'Middle' }, { id: 'z', label: 'End' },
    ],
    edges: [{ from: 'a', to: 'm', value: 4 }, { from: 'm', to: 'z', value: 4 }],
  }])
  const prototype = window.HTMLElement.prototype
  const original = prototype.getBoundingClientRect
  const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height })
  prototype.getBoundingClientRect = function () {
    return this.matches('.a2ui-bar-tip') ? box(0, 0, 104, 60) : original.call(this)
  }
  try {
    const plot = query(container, '.a2ui-sankey-plot')
    const viewport = query(plot, '.a2ui-sankey-viewport')
    Object.defineProperties(plot, { clientWidth: { value: 640 }, clientHeight: { value: 308 } })
    plot.getBoundingClientRect = () => box(0, 0, 640, 308)
    viewport.getBoundingClientRect = plot.getBoundingClientRect
    for (const [id, x, side, expected] of [
      ['a', 124, 'right', 146], ['m', 313, 'left', 201], ['z', 502, 'left', 390],
    ]) {
      const group = query(plot, '[data-sankey-node=' + id + ']')
      const label = query(group, 'text')
      query(group, 'rect').getBoundingClientRect = () => box(x, 21, 14, 266)
      label.getBoundingClientRect = () => box(side === 'right' ? x - 100 : x + 21, 138, 93, 32)
      act(() => label.dispatchEvent(new window.MouseEvent('pointerover', { bubbles: true, clientX: 83, clientY: 150 })))
      const tip = query(plot, '[role=tooltip]')
      assert.equal(tip.style.left, expected + 'px')
      assert.equal(tip.style.top, '124px')
      act(() => label.dispatchEvent(new window.MouseEvent('pointerout', { bubbles: true })))
    }

    const middle = query(plot, '[data-sankey-node=m]')
    query(middle, 'rect').getBoundingClientRect = () => box(35, 21, 14, 266)
    const label = query(middle, 'text')
    label.getBoundingClientRect = () => box(56, 138, 93, 32)
    act(() => label.dispatchEvent(new window.MouseEvent('pointerover', { bubbles: true })))
    const tip = query(plot, '[role=tooltip]')
    assert.equal(tip.style.top, '70px', 'with no space on its preferred side, the tip moves above the visible label')
  } finally {
    prototype.getBoundingClientRect = original
    unmount()
  }
})

test('Sankey paints and exports authored colors and assigns unique gradients per chart', async (t) => {
  const capture = captureExports(t)
  const N = 32
  const nodes = Array.from({ length: N }, (_, index) => ({
    id: 'n' + index, label: 'Stage ' + index, ...(index === 0 ? { color: '#af76dc' } : {}),
  }))
  const edges = nodes.slice(1).map(({ id }, index) => ({ from: nodes[index].id, to: id, value: 1 }))
  const chart = (id) => ({ id, component: 'SankeyChart', nodes, edges })
  const { container, unmount } = exportView([
    { id: 'root', component: 'Column', children: ['left', 'right'] }, chart('left'), chart('right'),
  ])
  try {
    const graphs = [...container.querySelectorAll('.a2ui-sankey')]
    assert.equal(graphs.length, 2)
    const gradients = [...container.querySelectorAll('linearGradient')]
    assert.equal(gradients.length, 2 * (N - 1))
    assert.equal(new Set(gradients.map(({ id }) => id)).size, gradients.length)
    const graph = graphs[0]
    const nodeColors = [...graph.querySelectorAll('.a2ui-sankey-node')].map((rect) => rect.getAttribute('fill'))
    assert.equal(new Set(nodeColors).size, N)
    const path = query(graph, '[data-sankey-mark=flow-0] .a2ui-sankey-band')
    const id = path.getAttribute('fill').slice(5, -1)
    const used = query(graph, 'linearGradient[id="' + id + '"]')
    assert.deepEqual([...used.querySelectorAll('stop')].map((stop) => stop.getAttribute('stop-color')), nodeColors.slice(0, 2))
    assert.equal(query(graph, '[data-sankey-node=n0] rect').getAttribute('rx'), '5')
    assert.match(query(graph, '.a2ui-sankey-share').textContent, /100%/u)
    assert.deepEqual((await downloadExport(graph, capture)).nodes, nodes)
  } finally {
    unmount()
  }
})

function scalarCompute(expression, variables) {
  return { '@call': 'compute', args: { expression, variables } }
}

test('a single compute input updates Text, Stat, Progress, Plot and Conditional in both presentations', () => {
  const cost = scalarCompute('count * 3', { count: { '@path': '/count' } })
  const missing = scalarCompute('1/count', { count: { '@path': '/count' } })
  for (const presentation of ['card', 'compact']) {
    const messages = exportMessages([
      { id: 'root', component: 'Column', children: ['count', 'text', 'stat', 'progress', 'plot', 'condition', 'reciprocal'] },
      { id: 'count', component: 'Slider', min: 0, max: 10, value: { '@path': '/count' } },
      { id: 'text', component: 'Text', text: { '@call': 'formatCurrency', args: { value: cost, currency: 'USD' } } },
      { id: 'stat', component: 'Stat', label: 'Cost amount', value: cost },
      { id: 'progress', component: 'Progress', value: cost, max: 20 },
      { id: 'plot', component: 'Plot', variables: { a: cost }, xMin: -1, xMax: 1, yMin: -30, yMax: 30, plots: [{ expression: 'a*x^2' }] },
      { id: 'condition', component: 'Conditional', when: { op: 'gt', left: cost, right: 10 }, children: ['warning'] },
      { id: 'warning', component: 'Text', text: 'Budget exceeded' },
      { id: 'reciprocal', component: 'Progress', value: missing, max: 1 },
    ], { count: 1 })
    const block = surfaceBlock(messages)
    block.meta.presentation = presentation
    const { container, unmount } = mount(React.createElement(View, viewProps({ block })))
    try {
      assert.match(container.textContent, /\$3\.00/u)
      assert.doesNotMatch(container.textContent, /Budget exceeded/u)
      const plot = query(container, '.a2ui-chart-svg path[stroke]')
      const before = plot.getAttribute('d')
      const slider = query(container, 'input[type=range]')
      typeInto(slider, '5')
      assert.match(container.textContent, /\$15\.00/u)
      assert.match(query(container, '.a2ui-stat-value').textContent, /^15$/u)
      assert.equal(query(container, '[role=progressbar]').getAttribute('aria-valuenow'), '15')
      assert.match(container.textContent, /Budget exceeded/u)
      assert.notEqual(query(container, '.a2ui-chart-svg path[stroke]').getAttribute('d'), before)
      typeInto(slider, '10')
      assert.match(container.textContent, /\$30\.00/u)
      assert.equal(query(container, '[role=progressbar]').getAttribute('aria-valuenow'), '20')
      typeInto(slider, '0')
      assert.match(container.textContent, /Waiting for valid input/u)
      assert.equal(container.querySelectorAll('[role=progressbar]').length, 1)
      assert.doesNotMatch(container.textContent, /Budget exceeded/u)
    } finally {
      unmount()
    }
  }
})

test('Conditional unmounts the hidden subtree and preserves data-bound form edits', () => {
  const { container, unmount } = exportView([
    { id: 'root', component: 'Column', children: ['check', 'conditional'] },
    { id: 'check', component: 'CheckBox', label: 'Advanced settings', value: { '@path': '/advanced' } },
    { id: 'conditional', component: 'Conditional', when: { '@path': '/advanced' }, children: ['settings'] },
    { id: 'settings', component: 'TextField', label: 'Custom tag', value: { '@path': '/tag' } },
  ], { advanced: false, tag: '' })
  try {
    const check = query(container, 'input[type=checkbox]')
    assert.equal(container.querySelector('input[type=text]'), null)
    click(check)
    typeInto(query(container, 'input[type=text]'), 'kept')
    click(check)
    assert.equal(container.querySelector('input[type=text]'), null)
    click(check)
    assert.equal(query(container, 'input[type=text]').value, 'kept')
  } finally {
    unmount()
  }
})

test('a streamed unresolved negated condition stays hidden until its model value arrives', () => {
  const { callId, sessionId } = viewProps()
  const feed = sessionEvents()
  feeds.set(sessionId, feed)
  const messages = exportMessages([
    { id: 'root', component: 'Conditional', when: { op: 'not', value: { '@path': '/ready' } }, children: ['child'] },
    { id: 'child', component: 'Text', text: 'Awaiting readiness' },
  ])
  const view = mount(React.createElement(View, viewProps({
    callId, sessionId, phase: 'preparing', block: { phase: 'preparing', callId, name: 'a2ui', subCalls: [] },
  })))
  try {
    act(() => feed.append(toolDelta(1, callId, JSON.stringify({ messages }).slice(0, -2), { name: 'a2ui' })))
    assert.doesNotMatch(view.container.textContent, /Awaiting readiness/u)
    const update = { version: '1.0', updateDataModel: { surfaceId: 'export', path: '/ready', value: false } }
    act(() => feed.append(toolDelta(2, callId, ',' + JSON.stringify(update))))
    assert.match(view.container.textContent, /Awaiting readiness/u)
    const block = { ...surfaceBlock([...messages, update]), call: undefined }
    view.render(React.createElement(View, viewProps({ callId, sessionId, block })))
    assert.match(view.container.textContent, /Awaiting readiness/u)
  } finally {
    view.unmount()
    feeds.delete(sessionId)
  }
})

function filterTable(rows, options = {}) {
  return exportMessages([{
    id: 'root', component: 'Table', columns: [
      { key: 'label', label: 'Model' }, { key: 'group', label: 'Group' },
      { key: 'score', label: 'Score', format: 'number' },
    ],
    rows: { '@path': '/rows' }, search: true,
    filters: [{ column: 'group', kind: 'category' }, { column: 'score', kind: 'range' }], ...options,
  }], { rows })
}

function pickTableCategory(container, name) {
  click(query(container, '[role=combobox]'))
  click([...container.querySelectorAll('[role=option]')].find((option) => option.textContent === name))
}

test('an empty weighted Conditional leaves no flex wrapper beside visible content', () => {
  const { container, unmount } = exportView([
    { id: 'root', component: 'Row', children: ['outer', 'sibling'] },
    { id: 'outer', component: 'Conditional', when: true, weight: 1, children: ['inner'] },
    { id: 'inner', component: 'Conditional', when: false, children: ['hidden'] },
    { id: 'hidden', component: 'Text', text: 'Hidden' },
    { id: 'sibling', component: 'Text', text: 'Visible', weight: 1 },
  ])
  try {
    const conditional = query(container, '.a2ui-conditional')
    assert.equal(conditional.childElementCount, 0)
    assert.ok(conditional.parentElement.classList.contains('a2ui-row'))
    assert.equal(conditional.style.flexGrow, '1')
  } finally {
    unmount()
  }
})

test('table combines search, category and range filters with sorting, collapse and both exports', async (t) => {
  const capture = captureExports(t)
  const rows = [
    { label: 'Alpha Zero', group: 'A', score: 0, hidden: 'private' },
    { label: 'Alpha Missing', group: 'A', score: null },
    { label: 'Alpha Other', group: 'B', score: 44 },
    ...Array.from({ length: 497 }, (_, score) => ({ label: 'Alpha ' + score, group: 'A', score })),
    { label: 'Alpha Beyond Scope', group: 'A', score: 500 },
  ]
  const block = surfaceBlock(filterTable(rows.map(({ label, group, score }) => [label, group, score]), { rowFormat: 'array' }))
  block.meta.presentation = 'compact'
  const { container, unmount } = mount(React.createElement(View, viewProps({ block })))
  try {
    const scoreHeader = query(container, 'thead th:nth-child(3) button')
    typeInto(query(container, 'input[type=search]'), 'ＡＬＰＨＡ')
    pickTableCategory(container, 'A')
    typeInto(query(container, 'input[aria-label="Score — Minimum"]'), '0')
    typeInto(query(container, 'input[aria-label="Score — Maximum"]'), '80')
    assert.match(container.textContent, /500 matches · 500 available to filter · 501 total/u)
    const originalResult = await downloadExport(query(container, '.a2ui-export[data-dataset=filtered]'), capture)
    assert.equal(originalResult.rows.length, 500)
    click(query(container, '.a2ui-table-search'))
    click(scoreHeader)
    click(scoreHeader)
    assert.match(container.textContent, /82 matches · 500 available to filter · 501 total/u)
    assert.equal(container.querySelectorAll('tbody tr').length, 40)
    assert.match(query(container, 'tbody tr').textContent, /Alpha 80/u)
    const full = await downloadExport(query(container, '.a2ui-export:not([data-dataset])'), capture)
    const filtered = await downloadExport(query(container, '.a2ui-export[data-dataset=filtered]'), capture)
    const filteredCsv = await downloadExport(query(container, '.a2ui-export[data-dataset=filtered]'), capture, 'csv')
    assert.equal(full.rows.length, 501)
    assert.deepEqual(full.rows.at(-1), ['Alpha Beyond Scope', 'A', 500])
    assert.deepEqual(filtered.rows[0], ['Alpha 80', 'A', 80])
    assert.equal(filtered.rows.length, 82)
    assert.ok(filtered.rows.some(([label, , score]) => label === 'Alpha Zero' && score === 0))
    assert.ok(filtered.rows.every(([, , score]) => typeof score === 'number' && score <= 80))
    assert.match(filteredCsv, /"Alpha 80","A",80/u)
    typeInto(query(container, 'input[aria-label="Score — Minimum"]'), '81')
    assert.equal(container.querySelector('[role=alert]'), null)
    click(query(container, '.a2ui-table-search'))
    assert.match(query(container, '[role=alert]').textContent, /Enter a valid range/u)
    assert.match(query(container, 'tbody tr').textContent, /Alpha 80/u)
    assert.deepEqual((await downloadExport(query(container, '.a2ui-export[data-dataset=filtered]'), capture)).rows, filtered.rows)
    click([...container.querySelectorAll('button')].find((button) => button.textContent === 'Reset search and filters'))
    assert.match(container.textContent, /500 matches/u)
    const search = query(container, 'input[type=search]')
    typeInto(search, 'Beyond Scope')
    act(() => search.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })))
    assert.match(container.textContent, /500 matches/u)
    keyboard(search, 'Enter')
    assert.match(container.textContent, /No matching rows/u)
    assert.equal(container.querySelector('tbody tr'), null)
    assert.deepEqual((await downloadExport(query(container, '.a2ui-export[data-dataset=filtered]'), capture)).rows, [])
  } finally {
    unmount()
  }
})

test('compact Table preserves JSON cell values and export order across literal and bound rows', async (t) => {
  const capture = captureExports(t)
  const rows = [
    ['C', 0, false],
    ['A', null, { '@path': '/literal' }],
    ['B', 1.23456789, ['detail', 2]],
  ]
  const columns = [{ key: 'name', label: 'Name' }, { key: 'score', label: 'Score' },
    { key: 'constructor', label: 'Extra' }]
  const read = async (options, dataModel) => {
    const { container, unmount } = exportView([{ id: 'root', component: 'Table', columns, ...options }], dataModel)
    try {
      const shown = () => [...container.querySelectorAll('tbody tr')].map((row) => row.textContent)
      assert.match(shown()[0], /C0false/u)
      assert.match(shown()[1], /"@path":"\/literal"/u)
      click(query(container, 'thead th:first-child button'))
      assert.match(shown()[0], /^A/u)
      const json = await downloadExport(container, capture)
      const csv = await downloadExport(container, capture, 'csv')
      assert.deepEqual(json.rows, rows)
      return { json, csv }
    } finally {
      unmount()
    }
  }
  const objectRows = rows.map(([name, score, extra]) => ({ name, score, constructor: extra }))
  const legacy = await read({ rows: objectRows }, { literal: 'replacement' })
  assert.deepEqual(await read({ rowFormat: 'array', rows }, { literal: 'replacement' }), legacy)
  assert.deepEqual(await read({ rowFormat: 'array', rows: { '@path': '/rows' } }, { rows, literal: 'replacement' }), legacy)
})

test('table sorts mixed values consistently and shows only source cells', async (t) => {
  const capture = captureExports(t)
  const { container, unmount } = exportView([{
    id: 'root', component: 'Table', search: true, columns: [
      { key: 'label', label: 'Label' }, { key: 'score', label: 'Score', format: 'number' },
      { key: 'constructor', label: 'Source value' },
    ],
    rows: [
      { label: 'Missing', score: null }, { label: 'Ten', score: 10 }, { label: 'Fallback', score: '1x' },
      { label: 'Metadata', score: { toString: 'normal metadata' } },
      { label: 'Two', score: '2' }, { label: 'Zero', score: 0 }, { label: 'Empty', score: '' },
    ],
  }])
  try {
    const labels = () => [...container.querySelectorAll('tbody td:first-child')].map((cell) => cell.textContent)
    const heading = query(container, 'thead th:nth-child(2) button')
    const sourceCells = [...container.querySelectorAll('tbody td:nth-child(3)')]
    assert.ok(sourceCells.every((cell) => cell.textContent === ''))
    click(heading)
    assert.deepEqual(labels().slice(0, 3), ['Zero', 'Two', 'Ten'])
    assert.deepEqual(labels().slice(-2), ['Missing', 'Empty'])
    click(heading)
    assert.deepEqual(labels().slice(0, 3), ['Ten', 'Two', 'Zero'])
    assert.deepEqual(labels().slice(-2), ['Missing', 'Empty'])
    const filtered = await downloadExport(query(container, '.a2ui-export[data-dataset=filtered]'), capture)
    assert.deepEqual(filtered.rows.map(([label]) => label), labels())
    assert.ok(filtered.rows.every(([, , source]) => source === null))
  } finally {
    unmount()
  }
})

test('an expanded table stays expanded when moved from the process row to the turn tail', () => {
  const messages = filterTable(Array.from({ length: 45 }, (_, score) => ({ label: 'Model ' + score, score })))
  const props = viewProps({ block: surfaceBlock(messages) })
  const row = mount(React.createElement(View, props))
  click([...row.container.querySelectorAll('button')].find((button) => /Show all/u.test(button.textContent)))
  assert.equal(row.container.querySelectorAll('tbody tr').length, 45)
  row.unmount()

  const nodes = new Map([['call:dom', nodeFor(surfaceBlock(messages), 1)]])
  const tail = mount(React.createElement(Tail, tailProps(props.sessionId, nodes, 1)))
  try {
    assert.equal(tail.container.querySelectorAll('tbody tr').length, 45)
  } finally {
    tail.unmount()
  }
})

test('table filter and sort controls survive the process-row handover and stay isolated by session', () => {
  const messages = filterTable([
    { label: 'Alpha', group: 'A', score: 2 }, { label: 'Beta', group: 'A', score: 1 }, { label: 'Other', group: 'B', score: 3 },
  ])
  const props = viewProps({ block: surfaceBlock(messages) })
  const row = mount(React.createElement(View, props))
  typeInto(query(row.container, 'input[type=search]'), 'Alpha')
  pickTableCategory(row.container, 'A')
  typeInto(query(row.container, 'input[aria-label="Score — Minimum"]'), '1')
  click(query(row.container, '.a2ui-table-search'))
  click(query(row.container, 'thead th:nth-child(3) button'))
  typeInto(query(row.container, 'input[type=search]'), 'Beta')
  row.unmount()

  const nodes = new Map([['call:dom', nodeFor(surfaceBlock(messages), 1)]])
  const tail = mount(React.createElement(Tail, tailProps(props.sessionId, nodes, 1)))
  try {
    assert.equal(query(tail.container, 'input[type=search]').value, 'Beta')
    assert.equal(query(tail.container, '[role=combobox]').textContent, 'A')
    assert.equal(query(tail.container, 'input[aria-label="Score — Minimum"]').value, '1')
    assert.equal(query(tail.container, 'thead th:nth-child(3)').getAttribute('aria-sort'), 'ascending')
    assert.equal(tail.container.querySelectorAll('tbody tr').length, 1)
    assert.match(query(tail.container, 'tbody tr').textContent, /Alpha/u)
    click(query(tail.container, '.a2ui-table-search'))
    assert.match(query(tail.container, 'tbody tr').textContent, /Beta/u)
    tail.render(React.createElement(Tail, tailProps(props.sessionId + '-other', nodes, 1)))
    assert.equal(query(tail.container, 'input[type=search]').value, '')
    assert.equal(query(tail.container, 'thead th:nth-child(3)').getAttribute('aria-sort'), 'none')
  } finally {
    tail.unmount()
  }
})

test('table category dropdown supports keyboard draft selection and outside dismissal', () => {
  const block = surfaceBlock(filterTable([
    { label: 'Alpha', group: 'A', score: 2 }, { label: 'Beta', group: 'B', score: 1 },
  ]))
  const { container, unmount } = mount(React.createElement(View, viewProps({ block })))
  try {
    const trigger = query(container, '[role=combobox]')
    trigger.focus()
    keyboard(trigger, 'ArrowDown')
    assert.equal(trigger.getAttribute('aria-expanded'), 'true')
    keyboard(trigger, 'End')
    assert.equal(document.getElementById(trigger.getAttribute('aria-activedescendant')).textContent, 'B')
    keyboard(trigger, 'Escape')
    assert.equal(trigger.getAttribute('aria-expanded'), 'false')
    assert.equal(document.activeElement, trigger)
    assert.equal(trigger.textContent, 'All values')
    click(trigger)
    keyboard(trigger, 'End')
    keyboard(trigger, 'Enter')
    assert.equal(trigger.textContent, 'B')
    assert.equal(container.querySelectorAll('tbody tr').length, 2)
    click(trigger)
    act(() => query(container, 'table').dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true })))
    assert.equal(trigger.getAttribute('aria-expanded'), 'false')
    click(query(container, '.a2ui-table-search'))
    assert.match(query(container, 'tbody tr').textContent, /Beta/u)
  } finally {
    unmount()
  }
})

test('Box and Grid render controlled layout and plain indicators in Card and Compact', () => {
  const messages = exportMessages([
    { id: 'root', component: 'Box', padding: 'lg', gap: 'sm', direction: 'column', align: 'stretch',
      border: true, radius: 'md', background: 'subtle', children: ['grid'] },
    { id: 'grid', component: 'Grid', columns: 4, align: 'start', gap: 'lg', children: ['a', 'b'] },
    { id: 'a', component: 'Stat', label: 'Channel share', value: 42, appearance: 'plain' },
    { id: 'b', component: 'Text', text: 'Focus on the largest channel.' },
  ])
  for (const presentation of ['card', 'compact']) {
    const block = surfaceBlock(messages)
    block.meta.presentation = presentation
    const { container, unmount } = mount(React.createElement(View, viewProps({ block })))
    try {
      const box = query(container, '.a2ui-box')
      assert.equal(box.dataset.background, 'subtle')
      assert.ok(box.hasAttribute('data-border'))
      assert.equal(box.style.padding, 'var(--a2ui-panel-padding)')
      assert.equal(box.style.flexDirection, 'column')
      const grid = query(box, '.a2ui-grid-layout')
      assert.equal(grid.style.getPropertyValue('--a2ui-grid-full'), '4')
      assert.equal(grid.style.getPropertyValue('--a2ui-grid-medium'), '2')
      assert.equal(grid.style.alignItems, 'start')
      assert.match(query(grid, '.a2ui-stat-plain').textContent, /Channel share42/u)
      assert.match(grid.textContent, /Focus on the largest channel/u)
    } finally {
      unmount()
    }
  }
})

test('normal distribution controls update the density and its computed peak together', () => {
  const mean = { '@path': '/mu' }, width = { '@path': '/sigma' }
  const peak = scalarCompute('1/(sqrt(2*pi)*sigma)', { sigma: width })
  const { container, unmount } = exportView([
    { id: 'root', component: 'Box', children: ['inputs', 'peak', 'curve'] },
    { id: 'inputs', component: 'Grid', columns: 2, children: ['mean', 'width'] },
    { id: 'mean', component: 'Slider', label: 'Mean', min: -2, max: 2, value: mean },
    { id: 'width', component: 'Slider', label: 'Sigma', min: 1, max: 3, value: width },
    { id: 'peak', component: 'Stat', label: 'Peak density', value: peak, appearance: 'plain' },
    { id: 'curve', component: 'Plot', xMin: -6, xMax: 6, yMin: 0, yMax: 0.5, variables: { mu: mean, sigma: width, peak },
      plots: [{ expression: 'peak*exp(-((x-mu)/sigma)^2/2)' }] },
  ], { mu: 0, sigma: 1 })
  try {
    const path = () => query(container, '.a2ui-chart-svg path[stroke]').getAttribute('d')
    assert.match(query(container, '.a2ui-stat-value').textContent, /0\.3989/u)
    const oldPath = path()
    const sliders = container.querySelectorAll('input[type=range]')
    typeInto(sliders[1], '2')
    assert.match(query(container, '.a2ui-stat-value').textContent, /0\.1995/u)
    assert.notEqual(path(), oldPath)
    const wider = path()
    typeInto(sliders[0], '1')
    assert.notEqual(path(), wider)
    assert.match(query(container, '.a2ui-stat-value').textContent, /0\.1995/u)
  } finally {
    unmount()
  }
})
