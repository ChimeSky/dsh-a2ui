import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shared, client } from '../build/shared.mjs'

const { BASIC_CATALOG_ID, LIMITS, estimateExpansion, foldStreaming, resolveSankey, validateToolArguments } = shared
const { layoutSankey } = client['sankey-layout']
const nodes = ['a', 'b', 'middle', 'x', 'y'].map((id) => ({ id, label: id }))
const edges = [
  { from: 'a', to: 'x', value: 70 }, { from: 'a', to: 'middle', value: 30 },
  { from: 'b', to: 'middle', value: 20 }, { from: 'middle', to: 'y', value: 50 },
  { from: 'b', to: 'x', value: 0 },
]
const component = (props = {}) => ({ id: 'root', component: 'SankeyChart', nodes, edges, ...props })
const request = (props = {}, dataModel = {}, catalogId) => ({ messages: [{ version: '1.0', createSurface: {
  surfaceId: 'sankey', components: [component(props)], dataModel, ...(catalogId ? { catalogId } : {}),
} }] })
const context = { dataModel: {}, locale: 'en', now: 0 }
const resolve = (props) => {
  const data = resolveSankey(component(props), context, '/sankey')
  assert.equal(data.kind, 'ready', JSON.stringify(data))
  return data.value
}

test('Sankey validates literal and bound graph data at the same paths', () => {
  assert.equal(validateToolArguments(request()).ok, true)
  const bound = { nodes: { '@path': '/nodes' }, edges: { '@path': '/edges' } }
  const issue = (result, path, message) => {
    assert.equal(result.ok, false)
    assert.match(result.errors[0].path, path)
    if (message) assert.match(result.errors[0].message, message)
  }
  for (const badEdges of [
    [{ from: 'a', to: 'x', value: -1 }],
    [{ from: 'a', to: 'x', value: '7' }],
  ]) {
    issue(validateToolArguments(request({ edges: badEdges })), /edges\/0\/value$/u)
    issue(validateToolArguments(request(bound, { nodes, edges: badEdges })), /edges\/0\/value$/u)
  }
  issue(validateToolArguments(request(bound, { nodes, edges: [{ from: 'apart', to: 'x', value: 1 }] })), /edges\/0\/from$/u)
  issue(validateToolArguments(request({ edges: [{ from: 'a', to: 'apart', value: 1 }] })), /edges\/0\/to$/u)
  issue(validateToolArguments(request({ nodes: [...nodes, nodes[0]] })), /nodes\/5\/id$/u)
  issue(validateToolArguments(request({ edges: [...edges, { from: 'a', to: 'a', value: 1 }] })), /edges\/5\/to$/u, /loop/u)
  issue(validateToolArguments(request({ edges: [...edges, { from: 'y', to: 'a', value: 1 }] })), /edges$/u, /cycle/u)
  issue(validateToolArguments(request({ nodes: Array.from({ length: LIMITS.maxSankeyNodes + 1 }, (_, i) => ({ id: 'n' + i, label: 'node' })), edges: [] })), /nodes$/u)
  issue(validateToolArguments(request({ edges: Array(LIMITS.maxSankeyEdges + 1).fill(edges[0]) })), /edges$/u)
  issue(validateToolArguments(request({}, {}, BASIC_CATALOG_ID)), /component$/u, /extension catalog/u)
})

test('Sankey bindings wait for a complete update and count nodes and edges once', () => {
  const args = request({ nodes: { '@path': '/nodes' }, edges: { '@path': '/flows' } }, { nodes })
  const preview = () => foldStreaming(JSON.stringify(args).slice(0, -1))
  assert.equal(preview().surfaces.length, 1)
  const pending = validateToolArguments(args)
  assert.equal(pending.ok, false)
  assert.match(pending.errors[0].path, /\/edges$/u)
  args.messages.push({ version: '1.0', updateDataModel: { surfaceId: 'sankey', path: '/flows', value: edges } })
  assert.equal(preview().surfaces.length, 1)
  const settled = validateToolArguments(args)
  assert.equal(settled.ok, true)
  assert.equal(estimateExpansion(settled.states.get('sankey')).dataUnits, nodes.length + edges.length)
})

test('Sankey reserves a passage across an intermediate column and keeps one scale', () => {
  const data = resolve()
  const snapshot = structuredClone(data)
  const layout = layoutSankey(data, 320)
  assert.ok(layout.width > 320)
  assert.deepEqual(layoutSankey(data, 320), layout)
  assert.deepEqual(data, snapshot)
  const [a, , middle, end] = layout.nodes
  assert.ok(a.x < middle.x && middle.x < end.x)
  assert.deepEqual([middle.incoming, middle.outgoing], ['50', '50'])
  assert.equal(layout.flows.length, 4)
  const [direct, branch, second, combined] = layout.flows
  assert.ok(Math.abs(direct.width / branch.width - 70 / 30) < 1e-12)
  assert.ok(Math.abs(combined.width - branch.width - second.width) < 1e-10)
  const relay = direct.centerline.split(/[MCL]/u).slice(1)
    .map((segment) => segment.trim().split(/\s+/u).at(-1).split(',').map(Number))
    .find(([x]) => x === middle.x)
  assert.ok(relay, 'direct flow crosses the intermediate column')
  const [, y] = relay
  assert.ok(y + direct.width / 2 < middle.y || y - direct.width / 2 > middle.y + middle.height,
    'the complete band clears the intermediate node')
  assert.equal(layoutSankey(data, 900).width, 900)
})

test('Sankey paints band ends beneath rounded nodes without shifting the flow', () => {
  const layout = layoutSankey(resolve(), 640)
  const direct = layout.flows[0]
  const fromNode = layout.nodes.find(({ node }) => node.id === direct.edge.from)
  const toNode = layout.nodes.find(({ node }) => node.id === direct.edge.to)
  const start = direct.points[0]
  const end = direct.points.at(-1)
  assert.equal(start.x, fromNode.x + fromNode.width)
  assert.equal(end.x, toNode.x)
  assert.equal(fromNode.radius, 5)
  assert.equal(toNode.radius, 5)
  const sourceTangent = start.x - fromNode.radius
  const targetTangent = end.x + toNode.radius
  const sourceTop = start.y - direct.width / 2
  const targetTop = end.y - direct.width / 2
  assert.ok(direct.path.startsWith(`M${sourceTangent},${sourceTop}L${start.x},${sourceTop}`))
  assert.ok(direct.path.includes(`L${targetTangent},${targetTop}L${targetTangent},${end.y + direct.width / 2}`))
  assert.ok(Math.abs(direct.width / layout.flows[1].width - 7 / 3) < 1e-12)
})

test('unbalanced, parallel and extreme weights keep finite geometry and original values', () => {
  const max = Number.MAX_VALUE
  const flows = [
    { from: 'a', to: 'middle', value: max }, { from: 'a', to: 'middle', value: max },
    { from: 'middle', to: 'y', value: max }, { from: 'b', to: 'x', value: Number.MIN_VALUE },
  ]
  const layout = layoutSankey(resolve({ edges: flows }), 640)
  assert.deepEqual(layout.flows.map(({ edge }) => edge), flows)
  assert.notEqual(layout.flows[0].centerline, layout.flows[1].centerline)
  assert.equal(layout.flows[0].width, layout.flows[2].width)
  for (const { path, width } of layout.flows) {
    assert.doesNotMatch(path, /NaN|Infinity/u)
    assert.ok(Number.isFinite(width))
  }
  const middle = layout.nodes.find(({ node }) => node.id === 'middle')
  assert.match(middle.incoming, /e\+308/u)
  assert.notEqual(middle.incoming, middle.outgoing)
  assert.deepEqual(layoutSankey(resolve({ edges: [{ ...edges[0], value: 0 }] }), 640).flows, [])
})

test('Sankey wraps complete labels and reserves space for small neighboring nodes', () => {
  const labels = [
    'Enterprise partners',
    '中转节点名称较长，应保留全部中文和标点',
    'first line\nsecond line',
    'anunusuallylongidentifierwithoutspaces',
  ]
  const inputs = labels.map((label, i) => ({ id: 'src' + i, label }))
  const model = resolve({
    nodes: [...inputs, { id: 'end', label: 'End' }],
    edges: inputs.map(({ id }, index) => ({ from: id, to: 'end', value: [90, 9, 1, 0.1][index] })),
  })
  const measure = (value) => Array.from(value).length * 10
  const layout = layoutSankey(model, 640, measure)
  const sources = layout.nodes.filter(({ column }) => column === 0)
  assert.deepEqual(sources[0].labelLines, ['Enterprise', 'partners'])
  assert.equal(sources[1].labelLines.join(''), labels[1])
  assert.deepEqual(sources[2].labelLines, ['first line', 'second line'])
  assert.equal(sources[3].labelLines.join(''), labels[3])
  for (const { labelLines } of sources) {
    assert.ok(labelLines.every((line) => measure(line) <= 110))
  }
  const boxes = sources.map(({ y, height, labelLines }) => {
    const center = y + height / 2
    const halfLabel = labelLines.length * 8
    return { top: center - halfLabel, bottom: center + halfLabel }
  }).sort((a, b) => a.top - b.top)
  for (const [index, box] of boxes.entries()) {
    assert.ok(box.top >= 0 && box.bottom <= layout.height)
    assert.ok(index === 0 || boxes[index - 1].bottom <= box.top)
  }
  assert.ok(Math.abs(layout.flows[0].width / layout.flows[1].width - 10) < 1e-10)
})

test('Sankey places shares on wide clear bands and retains readouts for narrow bands', () => {
  const data = resolve({
    nodes: [
      { id: 'a', label: 'A', color: '#38d' },
      { id: 'b', label: 'B' },
      { id: 'c', label: 'C' },
    ],
    edges: [{ from: 'a', to: 'b', value: 99.9 }, { from: 'a', to: 'c', value: 0.1 }],
  })
  const layout = layoutSankey(data, 900)
  assert.deepEqual(layout.flows.map(({ percentage }) => percentage), ['99.9%', '0.1%'])
  assert.ok(layout.flows[0].label)
  assert.equal(layout.flows[1].label, undefined)
  assert.equal(layout.nodes[0].node.color, '#38d')

  const invalid = request({ nodes: [{ id: 'a', label: 'A', color: 'url(#unrelated)' }], edges: [] })
  assert.match(validateToolArguments(invalid).errors[0].path, /\/nodes\/0\/color$/u)
})

test('Sankey supports the full depth of the node limit and computes shares with large totals', () => {
  const nodes = Array.from({ length: LIMITS.maxSankeyNodes }, (_, index) => ({ id: 'n' + index, label: 'Stage ' + index }))
  const chain = nodes.slice(1).map(({ id }, index) => ({ from: nodes[index].id, to: id, value: Number.MAX_VALUE }))
  const routes = [...chain, { from: 'n0', to: nodes[nodes.length - 1].id, value: Number.MAX_VALUE }]
  const layout = layoutSankey(resolve({ nodes, edges: routes }), 360)
  assert.equal(new Set(layout.nodes.map(({ column }) => column)).size, LIMITS.maxSankeyNodes)
  assert.ok(layout.width > 4_000)
  assert.equal(layout.flows[0].percentage, '50%')
  assert.equal(layout.flows.at(-1).percentage, '50%')
  assert.ok(layout.flows.every(({ path }) => !/NaN|Infinity/u.test(path)))
})
