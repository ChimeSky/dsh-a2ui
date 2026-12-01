import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shared, client } from '../build/shared.mjs'

const { BASIC_CATALOG_ID, LIMITS, foldStreaming, validateToolArguments } = shared
const { layoutDiagram, NODE_WIDTH, NODE_HEIGHT } = client['diagram-layout']
const node = (id, label = id, kind) => ({ id, label, ...(kind ? { kind } : {}) })
const edge = (from, to, label) => ({ from, to, ...(label ? { label } : {}) })
const nodes = [
  node('start', 'Start', 'start'), node('test', 'Review', 'decision'), node('yes'), node('no'), node('end', 'End','end'),
]
const edges = [edge('start','test'), edge('test','yes','Approve'), edge('test','no','Reject'),
  edge('yes','end'), edge('no','end'), edge('no','test','Retry'), edge('no','no','Hold')]
const diagram = (props = {}) => ({ id: 'root', component: 'Diagram', nodes, edges, ...props })
function args(component, dataModel = {}, catalogId) {
  return { messages: [{ version: '1.0', createSurface: {
    surfaceId: 'diagram', components: [component], dataModel, ...(catalogId ? { catalogId } : {}),
  } }] }
}

test('diagram input validates IDs and endpoints for literal and bound lists', () => {
  const valid = validateToolArguments(args(diagram()))
  assert.equal(valid.ok, true, JSON.stringify(valid.errors))
  const invalid = (props, pattern, model) => assert.match(validateToolArguments(args(diagram(props), model)).errors[0].path, pattern)
  invalid({ nodes: [...nodes, node('start')] }, /\/nodes\/5\/id$/u)
  invalid({ edges: [{ from: 'missing', to: 'start' }] }, /\/edges\/0\/from$/u)
  invalid({ edges: { '@path': '/links' } }, /\/edges\/0\/to$/u, { links: [{ from:'start',to:'missing' }] })
  invalid({ nodes: [node('a', '   ')], edges: [] }, /\/nodes\/0\/label$/u)
  invalid({ nodes: [node('a', '字'.repeat(181))], edges: [] }, /\/nodes\/0\/label$/u)
  invalid({ nodes: Array.from({ length: LIMITS.maxDiagramNodes + 1 }, (_, i) => node('n' + i)), edges: [] }, /\/nodes$/u)
  invalid({ edges: Array(LIMITS.maxDiagramParallelEdges + 1).fill(edge('start','test')) }, /\/edges\/4$/u)
  assert.match(validateToolArguments(args(diagram(), {}, BASIC_CATALOG_ID)).errors[0].message, /extension catalog/u)
})

test('diagram bound graph waits during streaming and settles only after both lists arrive', () => {
  const request = args(diagram({ nodes: { '@path':'/nodes' }, edges: { '@path':'/edges' } }), { nodes })
  assert.equal(foldStreaming(JSON.stringify(request).slice(0, -1)).surfaces.length, 1)
  assert.match(validateToolArguments(request).errors[0].path, /\/edges$/u)
  request.messages.push({ version:'1.0', updateDataModel:{ surfaceId:'diagram', path:'/edges', value:edges } })
  assert.equal(foldStreaming(JSON.stringify(request).slice(0, -1)).surfaces.length, 1)
  assert.ok(validateToolArguments(request).ok)
})

function checkGeometry(layout) {
  const inView = (x, y) => {
    assert.ok(Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= layout.width && y >= 0 && y <= layout.height)
  }
  for (const {x,y} of layout.nodes) {
    inView(x-NODE_WIDTH/2,y-NODE_HEIGHT/2)
    inView(x+NODE_WIDTH/2,y+NODE_HEIGHT/2)
  }
  for (const {points,label} of layout.edges) {
    for(const {x,y} of [...points,label]) inView(x,y)
    assert.ok(points.length >= 4)
  }
  for(const [i,a] of layout.nodes.entries()) for(const b of layout.nodes.slice(i+1)) {
    assert.ok(Math.abs(b.x-a.x) >= NODE_WIDTH || Math.abs(b.y-a.y) >= NODE_HEIGHT, 'nodes do not overlap')
  }
}

test('flow diagrams layer branches, joins, feedback and self-loops in both directions', () => {
  for (const direction of ['TB','LR']) {
    const input = { mode:'flow', direction, nodes, edges }
    const layout = layoutDiagram(input)
    checkGeometry(layout)
    const axis = direction === 'TB' ? 'y' : 'x'
    const [start,decision,yes,no,end] = layout.nodes.map((n) => n[axis])
    assert.ok(start < decision && decision < yes && yes === no && no < end)
    assert.equal(layout.edges.find(x => x.edge.label === 'Retry').points.length,6)
    const self=layout.edges.find(x => x.edge.label === 'Hold')
    assert.notDeepEqual(self.points[0],self.points.at(-1))
    assert.deepEqual(layoutDiagram(input),layout)
  }
})

test('relationship diagrams pack disconnected groups and distinguish parallel routes', () => {
  const data = {
    mode:'relationship', direction:'LR',
    nodes:[...nodes,...Array.from({length:20},(_,i)=>node('detached'+i))],
    edges:[...edges, edge('test','yes','Another'), edge('yes','test','Back')],
  }
  const layout = layoutDiagram(data)
  checkGeometry(layout)
  assert.equal(layout.nodes.length,data.nodes.length)
  assert.deepEqual(layout.edges.map(({edge})=>edge),data.edges)
  assert.ok(layout.width <= 1000)
  assert.notDeepEqual(layout.edges.find(x=>x.edge.label==='Approve').points,layout.edges.find(x=>x.edge.label==='Another').points)
})
