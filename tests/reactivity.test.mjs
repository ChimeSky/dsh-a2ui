import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shared } from '../build/shared.mjs'

const { BASIC_CATALOG_ID, resolveValue, evaluateCondition, validateToolArguments } = shared
const model = (dataModel = {}) => ({ dataModel, locale: 'en-US', now: 0 })
const call = (expression, variables = {}) => ({ '@call': 'compute', args: { expression, variables } })
const path = (value) => ({ '@path': value })
const check = (component, catalogId, others = []) => validateToolArguments({ messages: [{ version: '1.0', createSurface: {
  surfaceId: 'reactive', components: [{ id: 'root', ...component }, ...others], ...(catalogId ? { catalogId } : {}),
} }] })

test('compute is read-only, nestable and treats unresolved or non-finite math as missing', () => {
  const data = { x: 2, count: '3', empty: '' }
  const formula = call('sqrt(x^2) + count', { x: path('/x'), count: path('/count') })
  assert.equal(resolveValue(formula, model(data)), 5)
  assert.equal(resolveValue({ '@call': 'formatNumber', args: { value: formula, decimals: 2 } }, model(data)), '5.00')
  assert.equal(resolveValue({ '@call': 'formatCurrency', args: { value: formula, currency: 'USD' } }, model(data)), '$5.00')
  assert.equal(resolveValue(call('x + 1', { x: formula }), model(data)), 6)
  assert.equal(resolveValue(formula, model({ ...data, x: 7 })), 10)
  assert.deepEqual(data, { x: 2, count: '3', empty: '' })
  for (const expression of ['1/x', '(1/x)^0', 'pow(1/x, 0)', 'sqrt(-1)', '1e308 * 1e308']) {
    assert.equal(resolveValue(call(expression, { x: 0 }), model(data)), undefined)
  }
  assert.equal(resolveValue(call('x+1', { x: path('/empty') }), model(data)), undefined)
})

test('the compute nesting limit agrees with live binding resolution', () => {
  const nested = (length) => Array.from({ length })
    .reduce((value) => call('x+1', { x: value }), path('/start'))
  const stat = (value) => ({ component: 'Stat', label: 'Computed', value })
  assert.equal(check(stat(nested(16))).ok, true)
  assert.equal(resolveValue(nested(16), model({ start: 1 })), 17)
  const over = check(stat(nested(17)))
  assert.equal(over.ok, false)
  assert.ok(over.errors.some(({ message }) => /nested too deeply/u.test(message)))
})

test('computed call diagnostics reach nested arguments and keep the basic catalog isolated', () => {
  const text = (formula) => ({ component: 'Text', text: { '@call': 'formatNumber', args: { value: formula } } })
  assert.equal(check(text(call('x+2', { x: path('/x') }))).ok, true)
  assert.match(check(text(call('x +'))).errors[0].path, /\/text\/args\/value\/args\/expression$/u)
  assert.match(check(text(call('x + 1'))).errors[0].path, /\/variables\/x$/u)
  assert.match(check(text(call('10')), BASIC_CATALOG_ID).errors[0].message, /extension catalog/u)
  assert.equal(check({ component: 'Text', text: 'Plain text' }, BASIC_CATALOG_ID).ok, true)
})

test('conditions retain unknown through negation and only compare matching types for ranges', () => {
  const missing = { op: 'gt', left: call('x/2', { x: path('/x') }), right: 5 }
  assert.equal(evaluateCondition(missing, model()), undefined)
  assert.equal(evaluateCondition({ op: 'not', value: missing }, model()), undefined)
  assert.equal(evaluateCondition(missing, model({ x: 10 })), false)
  assert.equal(evaluateCondition({ op: 'and', values: [missing, false] }, model()), false)
  assert.equal(evaluateCondition({ op: 'or', values: [missing, true] }, model()), true)
  assert.equal(evaluateCondition({ op: 'ne', left: path('/x'), right: 0 }, model()), undefined)
  assert.equal(evaluateCondition({ op: 'includes', left: path('/list'), right: 'A' }, model({ list: ['A'] })), true)
  assert.equal(evaluateCondition(path('/flag'), model({ flag: 'true' })), undefined)
  const invalidChild = check({ component: 'Conditional', when: false, children: ['nowhere'] })
  assert.equal(invalidChild.ok, false)
  const over = Array.from({ length: 9 }).reduce((value) => ({ op: 'not', value }), true)
  assert.match(check({ component: 'Conditional', when: over, children: [] }).errors[0].message, /limit/u)
})

test('new layout primitives and filter metadata use bounded extension-only properties', () => {
  const leaf = { id: 'leaf', component: 'Text', text: 'Child' }
  assert.equal(check({ component: 'Box', background: 'accent', border: true, children: ['leaf'] }, undefined, [leaf]).ok, true)
  assert.match(check({ component: 'Box', background: 'url(https://example.invalid)', children: ['leaf'] }, undefined, [leaf])
    .errors[0].path, /background$/u)
  assert.match(check({ component: 'Grid', columns: 5, children: ['leaf'] }, undefined, [leaf]).errors[0].path, /columns$/u)
  assert.match(check({ component: 'Grid', columns: 2, children: ['leaf'] }, BASIC_CATALOG_ID, [leaf]).errors[0].message, /extension catalog/u)
  const badFilter = check({ component: 'Table', rows: [], columns: [{ key: 'a', label: 'A' }],
    filters: [{ column: 'unknown', kind: 'range' }] })
  assert.match(badFilter.errors[0].path, /filters\/0\/column$/u)
})

test('a hidden conditional branch cannot bypass graph expansion limits', () => {
  const ids = ['n1', 'n2', 'n3', 'n4', 'n5']
  const branches = ids.map((id, index) => ({ id, component: 'Column',
    children: Array(7).fill(ids[index + 1] ?? 'leaf') }))
  const result = check({ component: 'Conditional', when: false, children: ['n1'] }, undefined,
    [...branches, { id: 'leaf', component: 'Text', text: 'Hidden' }])
  assert.equal(result.ok, false)
  assert.ok(result.errors.some(({ message }) => /expands to more than/u.test(message)))
})
