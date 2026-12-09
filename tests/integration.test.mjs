/**
 * Integration tests: the Host plugin as the registry sees it, and the browser
 * bundle as the module table sees it (loaded in a `vm` with a React stub, so the
 * real wrapper, linker, and `apply()` run without a DOM).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

import * as host from '../index.js'
import { shared } from '../build/shared.mjs'

const { safeMediaUrl, safeExternalUrl, safeSvgPath, validateToolArguments } = shared

function makeHostContext() {
  const tools = new Map()
  const sections = []
  const effects = []
  const volatileListeners = new Set()
  return {
    on(event, callback) {
      assert.equal(event, 'loader/volatile-update')
      volatileListeners.add(callback)
      return () => volatileListeners.delete(callback)
    },
    refresh() {
      for (const callback of volatileListeners) callback()
    },
    tools: {
      register(definition) {
        if (tools.has(definition.name)) throw new Error(`duplicate tool ${definition.name}`)
        tools.set(definition.name, definition)
        return () => tools.delete(definition.name)
      },
    },
    systemPrompt: {
      section(definition) {
        sections.push(definition)
        return () => {
          sections.splice(sections.indexOf(definition), 1)
        }
      },
    },
    effect(factory, label) {
      const cleanup = factory()
      effects.push({ label, cleanup })
      return cleanup
    },
    logger: { debug() {}, warn() {} },
    tools_, sections_, effects_,
  }
  function tools_() {
    return tools
  }
  function sections_() {
    return sections
  }
  function effects_() {
    return effects
  }
}

function mount(config) {
  const ctx = makeHostContext()
  host.apply(ctx, config)
  return ctx
}

test('host exports a Cordis plugin shape', () => {
  assert.equal(typeof host.apply, 'function')
  assert.deepEqual(host.inject, ['tools', 'systemPrompt'])
  assert.equal(host.name, 'dsh-a2ui')
})

test('host registers the two tools and one prompt section', () => {
  const ctx = mount({})
  const tools = ctx.tools_()
  assert.deepEqual([...tools.keys()].sort(), ['a2ui', 'a2ui_catalog'])
  const tool = tools.get('a2ui')
  assert.deepEqual(Object.keys(tool.parameters.properties).sort(), ['messages', 'presentation', 'title'])
  assert.deepEqual(tool.parameters.properties.presentation.enum, ['card', 'compact'])
  assert.deepEqual(tool.parameters.required, ['messages'])
  assert.equal(tool.parameters.additionalProperties, false)
  assert.match(tool.description, /A2UI 1\.0/u)
  assert.match(tool.description, /\[A2UI action\]/u)

  const sections = ctx.sections_()
  assert.equal(sections.length, 1)
  assert.equal(sections[0].name, 'dsh-a2ui:guidance')
  assert.equal(sections[0].order, 120)
  assert.match(sections[0].text, /createSurface/u)
  assert.match(sections[0].text, /rules|Rules/u)

  assert.deepEqual(
    ctx.effects_().map((effect) => effect.label),
    ['dsh-a2ui: tool', 'dsh-a2ui: catalog tool', 'dsh-a2ui: prompt section'],
  )
})

test('mounting can mute the prompt section or the catalog tool', () => {
  const quiet = mount({ muteSection: true, catalogTool: false })
  assert.deepEqual([...quiet.tools_().keys()], ['a2ui'])
  assert.equal(quiet.sections_().length, 0)
})

test('the guidance triggers proactively by default', () => {
  const ctx = mount({})
  const prompt = ctx.sections_()[0].text
  assert.match(prompt, /Proactively use a2ui/u)
  assert.match(prompt, /without an explicit request/u)
  assert.match(prompt, /only the needed components/u)
  assert.match(ctx.tools_().get('a2ui').description, /proactively/u)
  assert.ok(prompt.length < 1_350, 'the always-on guidance must stay small')
  assert.ok(ctx.tools_().get('a2ui').description.length < 420)
})

test('autoRender false switches to on-request guidance only', () => {
  const ctx = mount({ autoRender: false })
  const prompt = ctx.sections_()[0].text
  assert.ok(!prompt.includes('Proactively'))
  assert.match(prompt, /Use a2ui when requested/u)
  assert.ok(!/proactively/u.test(ctx.tools_().get('a2ui').description))
  assert.ok(prompt.length < mount({}).sections_()[0].text.length, 'the opt-out text is shorter')
  const noCatalog = mount({ catalogTool: false })
  assert.doesNotMatch(noCatalog.sections_()[0].text, /a2ui_catalog/u)
  assert.doesNotMatch(noCatalog.tools_().get('a2ui').description, /a2ui_catalog/u)
})

test('the tool executes a valid payload and renders a compact summary', async () => {
  const ctx = mount({})
  const tool = ctx.tools_().get('a2ui')
  const args = {
    title: 'Monthly sales',
    messages: [
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'sales',
          components: [
            { id: 'root', component: 'Column', children: ['chart'] },
            { id: 'chart', component: 'BarChart', categories: ['Jan', 'Feb'], series: [{ label: 'Units', values: [3, 5] }] },
          ],
        },
      },
    ],
  }
  const value = await tool.execute(args, { signal: new AbortController().signal })
  assert.equal(value.ok, true)
  assert.deepEqual(value.surfaces.map((surface) => surface.surfaceId), ['sales'])
  assert.match(value.note, /interface carries the detail/u)

  const content = tool.output.render(args, value)
  assert.equal(content[0].type, 'text')
  assert.match(content[0].text, /Rendered surface "sales" \(2 components\)/u)

  const meta = tool.output.presentationMeta(args, value)
  assert.equal(meta.kind, 'a2ui')
  assert.equal(meta.title, 'Monthly sales')
  assert.equal(meta.messages.length, 1)
  assert.equal(meta.surfaces[0].surfaceId, 'sales')
  assert.equal(meta.messagesOmitted, undefined)
})

test('valid calls with no title return lossless presentation metadata', async () => {
  const tool = mount({}).tools_().get('a2ui')
  const create = {
    version: '1.0',
    createSurface: { surfaceId: 's', components: [{ id: 'root', component: 'Text', text: 'Hello' }] },
  }
  const remove = (surfaceId) => ({ version: '1.0', deleteSurface: { surfaceId } })
  for (const messages of [[create], [remove('s')], [remove('s'), remove('other')]]) {
    const args = { messages }
    const value = await tool.execute(args, { signal: new AbortController().signal })
    assert.equal(value.ok, true)
    const meta = tool.output.presentationMeta(args, value)
    assert.equal(Object.hasOwn(meta, 'title'), false)
    assert.equal(Object.hasOwn(meta, 'presentation'), false)
    assert.deepEqual(meta, JSON.parse(JSON.stringify(meta)))
    assert.deepEqual(meta.messages, messages)
  }
  const compact = { presentation: 'compact', messages: [create] }
  const value = await tool.execute(compact, { signal: new AbortController().signal })
  assert.equal(value.ok, true)
  const meta = tool.output.presentationMeta(compact, value)
  assert.equal(meta.presentation, 'compact')
  assert.deepEqual(meta, JSON.parse(JSON.stringify(meta)))
})

test('the tool rejects an invalid payload with path-qualified reasons', async () => {
  const ctx = mount({})
  const tool = ctx.tools_().get('a2ui')
  await assert.rejects(
    () => tool.execute({ messages: [{ version: '1.0', createSurface: { surfaceId: 's', components: [{ id: 'root', component: 'Nope' }] } }] }, { signal: new AbortController().signal }),
    (error) => {
      assert.match(error.message, /A2UI payload rejected/u)
      assert.match(error.message, /\/messages\/0\/createSurface\/components\/0\/component/u)
      assert.match(error.message, /unknown component "Nope"/u)
      assert.match(error.message, /at most once/u)
      assert.match(error.message, /stop calling/u)
      assert.doesNotMatch(error.message, /Known components/u)
      return true
    },
  )
})

test('repeated envelope errors keep the relevant locations and give a runnable repair example', async () => {
  const tool = mount({}).tools_().get('a2ui')
  const exec = { signal: new AbortController().signal }
  const messages = Array.from({ length: 5 }, () => ({ createSurface: { components: [{ id: 'root', component: 'Text', text: 'Result' }] } }))
  let example
  await assert.rejects(() => tool.execute({ messages }, exec), (error) => {
    assert.match(error.message, /10 problems/u)
    assert.equal(error.message.split('\n').filter((line) => line.startsWith('- ')).length, 2)
    assert.match(error.message, /\/messages\/0\/version, \/messages\/1\/version/u)
    assert.match(error.message, /\/messages\/0\/createSurface\/surfaceId/u)
    assert.match(error.message, /\(\+3 similar\)/u)
    example = JSON.parse(error.message.match(/Minimal create: (.+)/u)[1])
    return true
  })
  assert.equal((await tool.execute(example, exec)).ok, true)
})

test('a broken child reference and malformed component get an actionable diagnosis', async () => {
  const tool = mount({}).tools_().get('a2ui')
  const args = { messages: [{ version: '1.0', createSurface: { surfaceId: 'latency-lab', components: [
    { id: 'root', component: 'Column', children: ['switch', 'formatted'] },
    { id: 'switch', component: 'Conditional', when: true, '{children': [] },
  ] } }] }
  await assert.rejects(() => tool.execute(args, { signal: new AbortController().signal }), (error) => {
    assert.match(error.message, /\/components\/1\/\{children \["Conditional" "switch"\]/u)
    assert.match(error.message, /missing child "formatted"/u)
    assert.match(error.message, /children contains IDs/u)
    return true
  })
  assert.deepEqual(args.messages[0].createSurface.components[1]['{children'], [])
})

test('a payload whose replay copy is too large omits it instead of failing', async () => {
  const ctx = mount({})
  const tool = ctx.tools_().get('a2ui')
  const chunk = 'x'.repeat(6_000)
  const components = [{ id: 'root', component: 'Column', children: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't'] }]
  'abcdefghijklmnopqrst'.split('').forEach((id) => components.push({ id, component: 'Text', text: chunk }))
  const args = { messages: [{ version: '1.0', createSurface: { surfaceId: 'big', components } }] }
  const value = await tool.execute(args, { signal: new AbortController().signal })
  assert.equal(value.ok, true)
  const meta = tool.output.presentationMeta(args, value)
  assert.equal(meta.messagesOmitted, true)
  assert.equal(meta.messages, undefined)
})

test('the catalog tool returns the component reference', async () => {
  const ctx = mount({})
  const tool = ctx.tools_().get('a2ui_catalog')
  const value = await tool.execute({ detail: 'full' }, { signal: new AbortController().signal })
  assert.match(value.text, /Table/u)
  assert.match(value.text, /Plot/u)
  assert.match(value.text, /BarChart/u)
  const brief = await tool.execute({ detail: 'brief' }, { signal: new AbortController().signal })
  assert.ok(brief.text.length < value.text.length)
  assert.equal((await tool.execute()).text, value.text)
  const index = await tool.execute({ detail: 'index' })
  assert.match(index.text, /Recipes:.*slider-plot/u)
  assert.ok(index.text.length < 800)
  assert.equal((await tool.execute({ components: [] })).text, index.text)
})

test('catalog lookups return only selected entries, live schema details and unknown names', async () => {
  const tool = mount({}).tools_().get('a2ui_catalog')
  const { text } = await tool.execute({ components: ['Table', ' table ', 'Grid', 'Conditional', 'MissingThing'], functions: ['compute', 'formatCurrency'] })
  assert.equal((text.match(/^Component Table /gmu) ?? []).length, 1)
  assert.match(text, /search\?: boolean/u)
  assert.match(text, /rowFormat\?: "array"/u)
  assert.match(text, /columns\?: integer \(1–4\)/u)
  assert.match(text, /Condition.*only true|Only true shows/u)
  assert.match(text, /Function compute\(/u)
  assert.match(text, /Unknown component "MissingThing"/u)
  assert.match(text, /Function formatCurrency\(/u)
  assert.doesNotMatch(text, /^Component (Plot|SankeyChart) |^Function regex/gmu)

  const quick = await tool.execute({ detail: 'brief', components: ['Table'] })
  assert.match(quick.text, /Component Table/u)
  assert.doesNotMatch(quick.text, /Example components/u)
  await assert.rejects(() => tool.execute({ components: 'Table' }), /array/u)
  await assert.rejects(() => tool.execute({ components: Array(12).fill('Table'), functions: ['compute'] }), /at most 12/u)
  for (let from = 0; from < shared.COMPONENT_NAMES.length; from += 12) {
    const components = shared.COMPONENT_NAMES.slice(from, from + 12)
    const guide = await tool.execute({ components })
    assert.equal((guide.text.match(/^Example components: /gmu) ?? []).length, components.length)
    assert.doesNotMatch(guide.text, /component-specific value/u)
  }
})

test('every catalog recipe is a complete, locally valid tool call', async () => {
  const tool = mount({}).tools_().get('a2ui_catalog')
  const a2ui = mount({}).tools_().get('a2ui')
  const exec = { signal: new AbortController().signal }
  const { text } = await tool.execute({ recipes: ['overview', 'filter-table', 'slider-plot', 'calculator'] }, exec)
  const examples = [...text.matchAll(/^Example arguments: (.+)$/gmu)].map((match) => JSON.parse(match[1]))
  assert.equal(examples.length, 4)
  for (const args of examples) {
    assert.equal(validateToolArguments(args).ok, true)
    const result = await a2ui.execute(args, exec)
    assert.equal(result.surfaces.length, 1)
    assert.deepEqual(result.warnings, [])
  }
})

const newSurface = (...components) => ({ messages: [{ version: '1.0', createSurface: {
  surfaceId: 'answer', components,
} }] })

test('native settings expose volatile fields and keep legacy defaults', () => {
  const serialized = host.Config.toJSON()
  const schema = serialized.refs[serialized.uid]
  for (const field of ['generationMode', 'charts', 'diagrams', 'calculations', 'forms', 'animation', 'tableFilters', 'dataExport']) {
    assert.equal(serialized.refs[schema.dict[field]].meta.volatile, true, field)
  }
  assert.equal(serialized.refs[schema.dict.autoRender].meta.volatile, undefined)
  const defaults = host.Config({})
  assert.equal(defaults.charts.get(), true)
  assert.equal(defaults.generationMode.get(), 'default')
  assert.throws(() => host.Config({ generationMode: 'invalid' }))
  const economy = mount(host.Config({ autoRender: false }))
  const rich = mount(host.Config({ autoRender: false, generationMode: 'rich' }))
  assert.match(economy.sections_()[0].text, /Prefer Markdown by default/u)
  assert.match(rich.sections_()[0].text, /meaningful visual explanations/u)
})

test('saving preferences updates tools, guidance and catalog together', async () => {
  let charts = true
  let mode = 'balanced'
  const ctx = mount({ charts: { get: () => charts }, generationMode: { get: () => mode } })
  const admitted = ctx.tools_().get('a2ui')
  const args = newSurface({ id: 'root', component: 'Plot', plots: [{ kind: 'scatter', points: [[1, 2]] }] })
  const exec = { signal: new AbortController().signal }
  assert.equal((await ctx.tools_().get('a2ui').execute(args, exec)).ok, true)
  charts = false
  mode = 'economy'
  ctx.refresh()
  assert.equal(ctx.tools_().size, 2)
  assert.equal(ctx.sections_().length, 1)
  assert.match(ctx.sections_()[0].text, /Prefer Markdown.*\nDisabled in plugin settings: charts/u)
  assert.match(ctx.tools_().get('a2ui').description, /Disabled: charts/u)
  await assert.rejects(ctx.tools_().get('a2ui').execute(args, exec), /Plot is disabled/u)
  await assert.rejects(admitted.execute(args, exec), /Plot is disabled/u)
  const catalog = ctx.tools_().get('a2ui_catalog')
  const { text } = await catalog.execute({ components: ['Plot', 'Table'], recipes: ['slider-plot', 'overview'] })
  assert.match(text, /Disabled component "Plot"/u)
  assert.match(text, /Disabled recipe "slider-plot"/u)
  assert.match(text, /Recipe overview/u)
  assert.match(text, /rowFormat/u)
  assert.doesNotMatch((await catalog.execute({ detail: 'index' })).text, /\bPlot\b|slider-plot/u)
  assert.doesNotMatch((await catalog.execute()).text, /^- Plot|^Plot bubbles|^- BarChart/mu)
  charts = true
  mode = 'balanced'
  ctx.refresh()
  assert.equal((await ctx.tools_().get('a2ui').execute(args, exec)).ok, true)
  assert.match((await ctx.tools_().get('a2ui_catalog').execute({ components: ['Plot'] })).text, /^Component Plot/mu)
})

test('generation policy keeps local controls and literal data available', async () => {
  const ctx = mount({ calculations: false, forms: false, tableFilters: false, diagrams: false, animation: false, dataExport: false })
  const tool = ctx.tools_().get('a2ui')
  const exec = { signal: new AbortController().signal }
  const compute = { '@call': 'compute', args: { expression: '2+3' } }
  const cases = [
    [{ id: 'root', component: 'Stat', label: 'Metric', value: { '@call': 'formatNumber', args: { value: compute } } }, /compute is disabled/u],
    [{ id: 'root', component: 'TextField', label: 'Name' }, /TextField is disabled/u],
    [{ id: 'root', component: 'Timeline', events: [] }, /Timeline is disabled/u],
    [{ id: 'root', component: 'FramePlayer', frames: [{ items: [{ value: 1 }] }] }, /FramePlayer is disabled/u],
  ]
  for (const [root, reason] of cases) await assert.rejects(tool.execute(newSurface(root), exec), reason)
  const child = { id: 'label', component: 'Text', text: 'Label' }
  const button = { id: 'root', component: 'Button', child: 'label' }
  await assert.rejects(tool.execute(newSurface({ ...button, action: { event: { name: 'submit' } } }, child), exec), /submissions are disabled/u)
  const local = { ...button, action: { functionCall: { '@call': 'openUrl', args: { url: 'https://example.com/' } } } }
  assert.equal((await tool.execute(newSurface(local, child), exec)).ok, true)

  const table = { id: 'root', component: 'Table', columns: [{ key: 'name', label: 'Name' }], rowFormat: 'array', rows: [[compute]] }
  await assert.rejects(tool.execute(newSurface({ ...table, search: true }), exec), /table search is disabled/u)
  await assert.rejects(tool.execute(newSurface({ ...table, filters: [{ column: 'name', kind: 'category' }] }), exec), /table filters are disabled/u)
  const args = newSurface(table)
  const value = await tool.execute(args, exec)
  assert.equal(value.dataExport, false)
  const meta = tool.output.presentationMeta(args, value)
  assert.equal(meta.dataExport, false)
  assert.deepEqual(meta.messages, args.messages)
  assert.equal(validateToolArguments(args).ok, true, 'historical snapshots still use protocol validation')
  assert.equal((await tool.execute(newSurface({ id: 'root', component: 'Slider', value: 1, min: 0, max: 2 }), exec)).ok, true)
  const catalog = ctx.tools_().get('a2ui_catalog')
  const { text } = await catalog.execute({ components: ['Table', 'Button', 'Conditional'], functions: ['compute'], recipes: ['filter-table', 'calculator'] })
  assert.doesNotMatch(text, /search\?:|filters\?:|"event":|action:.*\bevent\b/u)
  assert.doesNotMatch((await catalog.execute()).text, /\bConditional\b/u)
  for (const name of ['Conditional', 'compute', 'filter-table', 'calculator']) assert.ok(text.includes('"' + name + '" in plugin settings.'))
})

test('failed calls get one repair per running turn, isolated by agent and lifecycle', async () => {
  const ctx = mount({})
  const tool = ctx.tools_().get('a2ui')
  const agent = { phase: { kind: 'running', turn: 3 } }
  const exec = (owner = agent) => ({ agent: owner, signal: new AbortController().signal })
  const valid = newSurface({ id: 'root', component: 'Text', text: 'Summary' })
  const invalid = { messages: [{ createSurface: { components: [] } }] }
  await assert.rejects(tool.execute(invalid, exec()), /retry at most once/u)
  await assert.rejects(tool.execute(invalid, exec()), /Stop calling this tool for this turn/u)
  ctx.refresh()
  await assert.rejects(ctx.tools_().get('a2ui').execute(valid, exec()), /^Error: Two A2UI payloads failed validation/u)
  const another = { phase: { kind: 'running', turn: 3 } }
  assert.equal((await tool.execute(valid, exec(another))).ok, true)
  agent.phase.turn++
  assert.equal((await tool.execute(valid, exec())).ok, true)
  assert.equal((await tool.execute(valid, exec())).ok, true, 'valid follow-up calls can render')
  for (let call = 0; call < 3; call++) {
    await assert.rejects(tool.execute(invalid, exec({ phase: { kind: 'idle', turn: 3 } })), /retry at most once/u)
  }
  const cancelled = new AbortController()
  cancelled.abort()
  await assert.rejects(tool.execute(invalid, { ...exec(), signal: cancelled.signal }), /cancelled/u)
  await assert.rejects(tool.execute(invalid, exec()), /retry at most once/u)
})

test('effect cleanups remove every registration (plugin lifecycle)', () => {
  const ctx = mount({})
  assert.equal(ctx.tools_().size, 2)
  for (const effect of [...ctx.effects_()].reverse()) effect.cleanup?.()
  assert.equal(ctx.tools_().size, 0)
  assert.equal(ctx.sections_().length, 0)
})

/* ------------------------------------------------------------------ */
/* URL admission                                                       */
/* ------------------------------------------------------------------ */

test('URL admission blocks script and local-file schemes', () => {
  for (const bad of ['javascript:alert(1)', 'file:///C:/Windows/win.ini', 'data:text/html,<script>', 'vbscript:x', '  ', 'https://a b c']) {
    assert.equal(safeMediaUrl(bad, true), undefined, bad)
  }
  assert.equal(safeMediaUrl('https://example.com/a.png', true), 'https://example.com/a.png')
  assert.equal(safeMediaUrl('http://example.com/a.png', false), 'http://example.com/a.png')
  assert.equal(safeMediaUrl('data:image/png;base64,iVBORw0KGgo=', true), 'data:image/png;base64,iVBORw0KGgo=')
  assert.equal(safeMediaUrl('data:image/png;base64,iVBORw0KGgo=', false), undefined)
  assert.equal(safeExternalUrl('https://example.com'), 'https://example.com')
  assert.equal(safeExternalUrl('javascript:alert(1)'), undefined)
})

test('SVG path admission accepts path grammar and rejects markup', () => {
  assert.equal(safeSvgPath('M4 12l5 5L20 6z'), 'M4 12l5 5L20 6z')
  assert.equal(safeSvgPath('M0 0h10v10H0z'), 'M0 0h10v10H0z')
  assert.equal(safeSvgPath('"/><script>alert(1)</script>'), undefined)
  assert.equal(safeSvgPath('M0 0 onclick=alert(1)'), undefined)
})

/* ------------------------------------------------------------------ */
/* Browser bundle                                                      */
/* ------------------------------------------------------------------ */

async function loadClientBundle() {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const loaded = {}
  const document = {
    head: { appendChild() {} },
    querySelector() {
      return null
    },
    createElement() {
      return { dataset: {}, textContent: '', remove() {} }
    },
    addEventListener() {},
    removeEventListener() {},
  }
  const sandbox = { window: { __ModuleLoader__: { load: (definition) => (loaded[definition.id] = definition) } }, document, console }
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  return { source, loaded }
}

const reactStub = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  Fragment: Symbol.for('react.fragment'),
  // The real React exposes a base class; the preview error boundary needs it at
  // render time, not at module load.
  Component: class {
    constructor(props) {
      this.props = props
      this.state = {}
    }
    setState(next) {
      this.state = { ...this.state, ...next }
    }
  },
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useEffect: () => {},
  useMemo: (factory) => factory(),
  useRef: (value) => ({ current: value }),
  useCallback: (callback) => callback,
}

test('the browser bundle loads through the module table and registers the tool view', async () => {
  const { source, loaded } = await loadClientBundle()
  assert.ok(source.includes('window.__ModuleLoader__.load'))
  assert.ok(!/\beval\s*\(/u.test(source), 'the bundle must not call eval')
  assert.ok(!/new\s+Function\s*\(/u.test(source), 'the bundle must not construct functions from strings')
  assert.ok(!/dangerouslySetInnerHTML\s*:/u.test(source.replace(/^.*?\/\*.*?\*\/.*$/gmu, '')), 'the bundle must not inject HTML')

  const definition = loaded['dsh-a2ui']
  assert.ok(definition !== undefined, 'the bundle registers under the package name')
  const clientModule = definition.factory((specifier) => {
    if (specifier === 'react') return reactStub
    throw new Error(`unexpected external import: ${specifier}`)
  })
  assert.equal(typeof clientModule.apply, 'function')
  assert.deepEqual([...clientModule.inject], ['slots', 'locale', 'sessions'])

  const registrations = []
  const locales = []
  const injections = []
  const ctx = {
    effect(factory) {
      factory()
    },
    slots: {
      inject(key, callback) {
        injections.push(key)
        callback()
      },
      register(options) {
        registrations.push(options)
        return () => {}
      },
    },
    locale: {
      register(namespace) {
        locales.push(namespace)
        return () => {}
      },
      bind() {
        return (key) => key
      },
      getLocale() {
        return { id: 'zh-CN' }
      },
    },
    sessions: { scope: () => undefined },
  }
  clientModule.apply(ctx)
  assert.deepEqual(locales, ['dsh-a2ui'])
  assert.deepEqual(injections, ['tool.call.toolview', 'conversation.chat.turnTail'])
  assert.equal(registrations.length, 2)
  const toolRow = registrations.find((options) => options.name === 'tool.call.toolview')
  const turnTail = registrations.find((options) => options.name === 'conversation.chat.turnTail')
  assert.equal(toolRow.key, 'a2ui')
  assert.equal(turnTail.id, 'dsh-a2ui-surfaces')
})

test('client preferences register only in the installed bundle detail while the native form is served', async () => {
  const { loaded } = await loadClientBundle()
  const client = loaded['dsh-a2ui'].factory(() => reactStub)
  const registered = new Map()
  let serve
  let stop
  const ctx = {
    effect(factory) { factory() },
    inject(services, callback) {
      assert.deepEqual([...services], ['slots', 'configForms'])
      callback(this)
    },
    slots: {
      inject(_slot, callback) { return callback() },
      register(options) {
        registered.set(options.name, options.key)
        return () => { registered.delete(options.name) }
      },
    },
    locale: { register() {}, bind: () => () => '', getLocale: () => ({ id: 'en-US' }) },
    sessions: {},
    configForms: {
      whileServed(names, callback) {
        assert.deepEqual([...names], ['dsh-a2ui'])
        serve = () => { stop = callback() }
        return () => stop?.()
      },
    },
  }
  client.apply(ctx)
  assert.equal(registered.has('plugins.bundle.config'), false)
  serve()
  assert.equal(registered.get('plugins.bundle.config'), 'dsh-a2ui')
  assert.equal(registered.has('plugins.item'), false)
  assert.equal(registered.has('plugins.detail.actions'), true)
  stop()
  assert.equal(registered.has('plugins.detail.actions'), false)
  assert.equal(registered.has('plugins.bundle.config'), false)
  assert.equal(registered.has('tool.call.toolview'), true)
})

test('the bundle exposes no Host-only modules to the browser', async () => {
  const { loaded } = await loadClientBundle()
  const requested = []
  loaded['dsh-a2ui'].factory((specifier) => {
    requested.push(specifier)
    if (specifier === 'react') return reactStub
    throw new Error(`unexpected external import: ${specifier}`)
  })
  assert.deepEqual([...new Set(requested)], ['react'], 'react must be the only external module')
})
