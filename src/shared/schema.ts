/**
 * A tiny, side-effect-free validation DSL.
 *
 * It exists instead of a schema library so that the exact same validator runs
 * in the Host process (rejecting a tool call) and in the browser (guarding the
 * renderer), with no build-time dependency and with diagnostics phrased for the
 * model that authored the payload.
 */
import { isJsonValue, isPlainObject } from './json.js'
import { LIMITS, MAX_RESOLVE_DEPTH, limitMessage } from './limits.js'
import { MAX_REGEX_INPUT, regexUnsafeReason } from './regex.js'
import { compileCompute, COMPUTE_FUNCTION, COMPUTE_VARIABLE, MAX_COMPUTE_VARIABLES } from './compute.js'

export interface Violation {
  /** JSON Pointer relative to the validated message, e.g. `/components/0/text`. */
  path: string
  message: string
}

/** A validator adds violations to `out` and never throws. */
export interface CheckContext {
  component?: Record<string, unknown>
  extensions?: boolean
  allowCompute?: boolean
  callDepth?: number
}

export type Check = (value: unknown, path: string, out: Violation[], context?: CheckContext) => void

// Keep documentation on the same validators used for admission.
const checkDescriptions = new WeakMap<Check, () => string>()

export function describeCheck(check: Check): string {
  return checkDescriptions.get(check)?.() ?? 'component-specific value'
}

export function typedCheck(check: Check, description: string | (() => string)): Check {
  checkDescriptions.set(check, typeof description === 'string' ? () => description : description)
  return check
}

function bounded(kind: string, min?: number, max?: number, unit = ''): string {
  if (min !== undefined && max !== undefined) return `${kind} (${min}–${max}${unit})`
  if (min !== undefined) return `${kind} (≥${min}${unit})`
  if (max !== undefined) return `${kind} (≤${max}${unit})`
  return kind
}

export function fail(out: Violation[], path: string, message: string): void {
  out.push({ path, message })
}

function typeName(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

function expectString(value: unknown, path: string, out: Violation[]): string | undefined {
  if (typeof value !== 'string') {
    fail(out, path, `must be a string (got ${typeName(value)})`)
    return undefined
  }
  if (value.length > LIMITS.maxStringLength) {
    fail(out, path, limitMessage('string length', LIMITS.maxStringLength, value.length))
    return undefined
  }
  return value
}

/** A plain string. */
export function str(options: { minLength?: number; maxLength?: number; enum?: readonly string[]; pattern?: RegExp } = {}): Check {
  return typedCheck((value, path, out) => {
    const text = expectString(value, path, out)
    if (text === undefined) return
    if (options.minLength !== undefined && text.length < options.minLength) {
      fail(out, path, `must not be shorter than ${options.minLength} characters`)
    }
    if (options.maxLength !== undefined && text.length > options.maxLength) {
      fail(out, path, `must not be longer than ${options.maxLength} characters`)
    }
    if (options.enum !== undefined && !options.enum.includes(text)) {
      fail(out, path, `must be one of ${options.enum.map((entry) => JSON.stringify(entry)).join(', ')}`)
    }
    if (options.pattern !== undefined && !options.pattern.test(text)) {
      fail(out, path, 'has an invalid format')
    }
  }, () => options.enum?.map((entry) => JSON.stringify(entry)).join(' | ')
    ?? bounded('string', options.minLength, options.maxLength, ' chars'))
}

/** A finite number, optionally bounded or integral. */
export function num(options: { min?: number; max?: number; integer?: boolean } = {}): Check {
  return typedCheck((value, path, out) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      fail(out, path, `must be a finite number (got ${typeName(value)})`)
      return
    }
    if (options.integer === true && !Number.isInteger(value)) fail(out, path, 'must be an integer')
    if (options.min !== undefined && value < options.min) fail(out, path, `must be >= ${options.min}`)
    if (options.max !== undefined && value > options.max) fail(out, path, `must be <= ${options.max}`)
  }, () => bounded(options.integer === true ? 'integer' : 'number', options.min, options.max))
}

/** A boolean. */
export const bool: Check = (value, path, out) => {
  if (typeof value !== 'boolean') fail(out, path, `must be a boolean (got ${typeName(value)})`)
}

/** Any lossless JSON value. */
export const jsonValue: Check = (value, path, out) => {
  if (!isJsonValue(value)) fail(out, path, 'must be a lossless JSON value')
}

function isBindingValue(value: unknown): value is Record<string, unknown> {
  return isPlainObject(value) && (typeof value['@path'] === 'string' || typeof value.path === 'string')
}

function isCallValue(value: unknown): value is Record<string, unknown> {
  return isPlainObject(value) && (typeof value['@call'] === 'string' || typeof value.call === 'string')
}

/** Registered function names, populated by `catalog.ts`. */
export const knownFunctions = new Set<string>()

function checkBinding(value: Record<string, unknown>, path: string, out: Violation[]): void {
  const pointer = value['@path'] ?? value.path
  if (typeof pointer !== 'string') {
    fail(out, path, `data binding needs a string "@path" (got ${typeName(pointer)})`)
    return
  }
  const extra = Object.keys(value).filter((key) => key !== '@path' && key !== 'path')
  if (extra.length > 0) fail(out, path, `data binding has unexpected properties: ${extra.join(', ')}`)
}

function checkCall(value: Record<string, unknown>, path: string, out: Violation[], context?: CheckContext): void {
  const name = value['@call'] ?? value.call
  if (typeof name !== 'string' || name === '') {
    fail(out, path, 'function call needs a non-empty string "@call"')
    return
  }
  const allowed = new Set(['@call', 'call', 'args', 'catalogId'])
  const extra = Object.keys(value).filter((key) => !allowed.has(key))
  if (extra.length > 0) fail(out, path, `function call has unexpected properties: ${extra.join(', ')}`)
  if (!name.startsWith('@') && knownFunctions.size > 0 && !knownFunctions.has(name)) {
    fail(out, path, `unknown function "${name}" (known: ${[...knownFunctions].sort().join(', ')})`)
  }
  if (name === COMPUTE_FUNCTION) {
    if (context?.extensions === false || (value.catalogId !== undefined && value.catalogId !== 'dsh-a2ui/catalog/v1')) {
      fail(out, path, 'compute belongs to the dsh-a2ui extension catalog')
      return
    }
    if (context?.allowCompute === false) fail(out, path, 'compute is disabled in plugin settings')
    else checkCompute(value.args, `${path}/args`, out, context)
  } else if (Object.hasOwn(value, 'args')) {
    if (!isPlainObject(value.args)) fail(out, `${path}/args`, 'must be an object')
    else if (!isJsonValue(value.args)) fail(out, `${path}/args`, 'must be a lossless JSON value')
    else {
      if (name === 'regex') checkRegexArguments(value.args, `${path}/args`, out)
      checkNestedComputeArgs(value.args, `${path}/args`, out, context)
    }
  }
}

function checkCompute(args: unknown, path: string, out: Violation[], context?: CheckContext): void {
  // Leave a level for the innermost variable to resolve.
  if ((context?.callDepth ?? 0) >= MAX_RESOLVE_DEPTH) { fail(out, path, 'compute calls are nested too deeply'); return }
  if (!isPlainObject(args)) { fail(out, path, 'must provide compute arguments'); return }
  for (const key of Object.keys(args)) {
    if (key !== 'expression' && key !== 'variables') fail(out, `${path}/${key}`, 'is not a compute argument')
  }
  if (typeof args.expression !== 'string') { fail(out, `${path}/expression`, 'must be a literal math expression'); return }
  let names: readonly string[]
  try {
    names = compileCompute(args.expression).variables
  } catch (error) {
    fail(out, `${path}/expression`, error instanceof Error ? error.message : 'invalid math expression')
    return
  }
  const variables = args.variables === undefined ? {} : args.variables
  if (!isPlainObject(variables)) { fail(out, `${path}/variables`, 'must map variable names to numeric values or bindings'); return }
  if (Object.keys(variables).length > MAX_COMPUTE_VARIABLES || names.length > MAX_COMPUTE_VARIABLES) {
    fail(out, `${path}/variables`, `compute supports up to ${MAX_COMPUTE_VARIABLES} variables`)
    return
  }
  for (const name of names) {
    if (!Object.hasOwn(variables, name)) fail(out, `${path}/variables/${name}`, 'is used by the expression and must be declared')
  }
  for (const [name, value] of Object.entries(variables)) {
    const variablePath = `${path}/variables/${name}`
    if (!COMPUTE_VARIABLE.test(name)) fail(out, variablePath, 'must be a math identifier')
    else dynNum(value, variablePath, out, { ...context, callDepth: (context?.callDepth ?? 0) + 1 })
  }
}

function checkNestedComputeArgs(args: Record<string, unknown>, path: string, out: Violation[], context?: CheckContext): void {
  for (const [key, value] of Object.entries(args)) {
    checkNestedCompute(value, `${path}/${key}`, out, { ...context, callDepth: (context?.callDepth ?? 0) + 1 })
  }
}

/** Follow values the binding resolver evaluates, leaving plain JSON records as data. */
export const checkNestedCompute: Check = (value, path, out, context) => {
  const depth = context?.callDepth ?? 0
  if (depth > MAX_RESOLVE_DEPTH + 1) return
  if (isCallValue(value)) {
    if ((value['@call'] ?? value.call) === COMPUTE_FUNCTION) checkCall(value, path, out, context)
    else if (isPlainObject(value.args)) checkNestedComputeArgs(value.args, `${path}/args`, out, context)
  } else if (Array.isArray(value)) {
    value.forEach((entry, index) => checkNestedCompute(entry, `${path}/${index}`, out, { ...context, callDepth: depth + 1 }))
  }
}

export function hasCompute(value: unknown, depth = 0): boolean {
  if (depth > MAX_RESOLVE_DEPTH) return false
  if (isCallValue(value)) return (value['@call'] ?? value.call) === COMPUTE_FUNCTION
    || (isPlainObject(value.args) && Object.values(value.args).some((entry) => hasCompute(entry, depth + 1)))
  return Array.isArray(value) && value.some((entry) => hasCompute(entry, depth + 1))
}

/**
 * A literal `regex` pattern is admitted here so the model gets a path-qualified
 * error instead of a silently failing check. A pattern bound from the data model
 * is admitted again when it is evaluated.
 */
function checkRegexArguments(args: Record<string, unknown>, path: string, out: Violation[]): void {
  const pattern = args.pattern
  if (typeof pattern === 'string') {
    const unsafe = regexUnsafeReason(pattern)
    if (unsafe !== undefined) fail(out, `${path}/pattern`, unsafe)
  } else if (!isBindingValue(pattern) && !isCallValue(pattern) && pattern !== undefined) {
    fail(out, `${path}/pattern`, 'must be a string, a data binding, or a function call')
  }
  const value = args.value
  if (typeof value === 'string' && value.length > MAX_REGEX_INPUT) {
    fail(out, `${path}/value`, `input is longer than ${MAX_REGEX_INPUT} characters`)
  }
}

/** A string, a data binding, or a function call. */
export const dynStr: Check = (value, path, out, context) => {
  if (typeof value === 'string') {
    if (value.length > LIMITS.maxStringLength) fail(out, path, limitMessage('string length', LIMITS.maxStringLength, value.length))
    return
  }
  if (isBindingValue(value)) return checkBinding(value, path, out)
  if (isCallValue(value)) return checkCall(value, path, out, context)
  fail(out, path, `must be a string, a data binding ({"@path": "/..."}), or a function call (got ${typeName(value)})`)
}

/** A number, a data binding, or a function call. */
export const dynNum: Check = (value, path, out, context) => {
  if (typeof value === 'number' && Number.isFinite(value)) return
  if (isBindingValue(value)) return checkBinding(value, path, out)
  if (isCallValue(value)) return checkCall(value, path, out, context)
  fail(out, path, `must be a finite number, a data binding, or a function call (got ${typeName(value)})`)
}

/** A boolean, a data binding, or a function call. */
export const dynBool: Check = (value, path, out, context) => {
  if (typeof value === 'boolean') return
  if (isBindingValue(value)) return checkBinding(value, path, out)
  if (isCallValue(value)) return checkCall(value, path, out, context)
  fail(out, path, `must be a boolean, a data binding, or a function call (got ${typeName(value)})`)
}

/** A value: literal, data binding, or function call. */
export const dynValue: Check = (value, path, out, context) => {
  if (isBindingValue(value)) return checkBinding(value, path, out)
  if (isCallValue(value)) return checkCall(value, path, out, context)
  if (!isJsonValue(value)) fail(out, path, 'must be a lossless JSON value')
  else if (Array.isArray(value)) checkNestedCompute(value, path, out, context)
}

/** A string list, a data binding, or a function call. */
export const dynStrList: Check = (value, path, out, context) => {
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) str()(value[index], `${path}/${index}`, out)
    return
  }
  if (isBindingValue(value)) return checkBinding(value, path, out)
  if (isCallValue(value)) return checkCall(value, path, out, context)
  fail(out, path, 'must be an array of strings, a data binding, or a function call')
}

/** Numeric series with null gaps, a data binding, or a function call. */
export const dynNumList: Check = (value, path, out, context) => {
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      if (value[index] !== null) num()(value[index], `${path}/${index}`, out)
      if (index >= LIMITS.maxSeriesPoints) {
        fail(out, path, limitMessage('series length', LIMITS.maxSeriesPoints, value.length))
        return
      }
    }
    return
  }
  if (isBindingValue(value)) return checkBinding(value, path, out)
  if (isCallValue(value)) return checkCall(value, path, out, context)
  fail(out, path, 'must be an array of numbers or nulls, a data binding, or a function call')
}

/** A data binding or a function call (no literal allowed). */
export const bindingOrCall: Check = (value, path, out, context) => {
  if (isBindingValue(value)) return checkBinding(value, path, out)
  if (isCallValue(value)) return checkCall(value, path, out, context)
  fail(out, path, 'must be a data binding ({"@path": "/..."}) or a function call ({"@call": "..."})')
}

/** A component id reference. */
export const childRef: Check = str({ minLength: 1 })

/** A static child-id list or a `{componentId, path}` template. */
export const childList: Check = (value, path, out) => {
  if (Array.isArray(value)) {
    if (value.length > LIMITS.maxComponentsPerSurface) {
      fail(out, path, limitMessage('child count', LIMITS.maxComponentsPerSurface, value.length))
    }
    for (let index = 0; index < value.length; index += 1) childRef(value[index], `${path}/${index}`, out)
    return
  }
  if (isPlainObject(value)) {
    const allowed = new Set(['componentId', 'path'])
    for (const key of Object.keys(value)) if (!allowed.has(key)) fail(out, path, `has unexpected property "${key}"`)
    childRef(value.componentId, `${path}/componentId`, out)
    str({ minLength: 1 })(value.path, `${path}/path`, out)
    return
  }
  fail(out, path, 'must be an array of component ids or a {componentId, path} template')
}

/** `Action`: an agent event or a local renderer function call. */
export const action: Check = (value, path, out, context) => {
  if (!isPlainObject(value)) {
    fail(out, path, 'must be an object with "event" or "functionCall"')
    return
  }
  const keys = Object.keys(value)
  if (keys.length !== 1) {
    fail(out, path, 'must have exactly one of "event" or "functionCall"')
    return
  }
  if (keys[0] === 'event') {
    const event = value.event
    if (!isPlainObject(event)) {
      fail(out, `${path}/event`, 'must be an object')
      return
    }
    for (const key of Object.keys(event)) {
      if (key !== 'name' && key !== 'userMessage' && key !== 'context') {
        fail(out, `${path}/event`, `has unexpected property "${key}"`)
      }
    }
    str({ minLength: 1 })(event.name, `${path}/event/name`, out)
    if (Object.prototype.hasOwnProperty.call(event, 'userMessage')) dynStr(event.userMessage, `${path}/event/userMessage`, out, context)
    if (Object.prototype.hasOwnProperty.call(event, 'context')) {
      const actionContext = event.context
      if (!isPlainObject(actionContext)) fail(out, `${path}/event/context`, 'must be an object')
      else {
        for (const [key, entry] of Object.entries(actionContext)) dynValue(entry, `${path}/event/context/${key}`, out, context)
      }
    }
    return
  }
  if (keys[0] === 'functionCall') {
    if (!isPlainObject(value.functionCall)) fail(out, `${path}/functionCall`, 'must be a function call object')
    else checkCall(value.functionCall, `${path}/functionCall`, out, context)
    return
  }
  fail(out, path, 'must have exactly one of "event" or "functionCall"')
}

/** An array of a validated item type. */
export function arr(item: Check, options: { min?: number; max?: number } = {}): Check {
  return typedCheck((value, path, out, context) => {
    if (!Array.isArray(value)) {
      fail(out, path, `must be an array (got ${typeName(value)})`)
      return
    }
    if (options.min !== undefined && value.length < options.min) fail(out, path, `must contain at least ${options.min} item(s)`)
    if (options.max !== undefined && value.length > options.max) {
      fail(out, path, limitMessage('array length', options.max, value.length))
      return
    }
    for (let index = 0; index < value.length; index += 1) item(value[index], `${path}/${index}`, out, context)
  }, () => bounded(`array of ${describeCheck(item)}`, options.min, options.max, ' items'))
}

/** A closed object with a fixed property set. */
export function obj(
  properties: Record<string, Check>,
  options: { required?: readonly string[]; strict?: boolean } = {},
): Check {
  const required = new Set(options.required ?? [])
  const strict = options.strict !== false
  return typedCheck((value, path, out, context) => {
    if (!isPlainObject(value)) {
      fail(out, path, `must be an object (got ${typeName(value)})`)
      return
    }
    if (strict) {
      for (const key of Object.keys(value)) {
        if (!Object.prototype.hasOwnProperty.call(properties, key)) {
          fail(out, path, `has unexpected property "${key}"`)
        }
      }
    }
    for (const key of required) {
      if (!Object.prototype.hasOwnProperty.call(value, key) || value[key] === undefined) {
        fail(out, path, `is missing required property "${key}"`)
      }
    }
    for (const [key, check] of Object.entries(properties)) {
      if (!Object.prototype.hasOwnProperty.call(value, key) || value[key] === undefined) continue
      check(value[key], `${path}/${key}`, out, context)
    }
  }, () => {
    const fields = Object.entries(properties).map(([name, check]) => `${name}${required.has(name) ? '' : '?'}: ${describeCheck(check)}`)
    return fields.length === 0 ? 'object' : `{ ${fields.join(', ')} }`
  })
}

/** Accepts the first branch that produces no violations. */
export function oneOf(branches: readonly Check[]): Check {
  return typedCheck((value, path, out, context) => {
    let best: Violation[] | undefined
    for (const branch of branches) {
      const attempt: Violation[] = []
      branch(value, path, attempt, context)
      if (attempt.length === 0) return
      if (best === undefined || attempt.length < best.length) best = attempt
    }
    out.push(...(best ?? [{ path, message: 'does not match any allowed shape' }]))
  }, () => branches.map(describeCheck).join(' | '))
}

typedCheck(bool, 'boolean')
typedCheck(jsonValue, 'JSON')
typedCheck(dynStr, 'string | @path | @call')
typedCheck(dynNum, 'number | @path | @call')
typedCheck(dynBool, 'boolean | @path | @call')
typedCheck(dynValue, 'JSON | @path | @call')
typedCheck(dynStrList, 'string array | @path | @call')
typedCheck(dynNumList, '(number | null) array | @path | @call')
typedCheck(bindingOrCall, '@path | @call')
typedCheck(childRef, 'component id')
typedCheck(childList, 'component id array | { componentId, path }')
typedCheck(action, '{ event: { name, userMessage?, context? } } | { functionCall: @call }')

/** Rejects a value that is present but `undefined`-like; used for optional fields. */
export function optional(check: Check): Check {
  return (value, path, out, context) => {
    if (value === undefined) return
    check(value, path, out, context)
  }
}

export function isDataBinding(value: unknown): value is { '@path'?: string; path?: string } {
  return isBindingValue(value)
}

export function isFunctionCall(value: unknown): value is Record<string, unknown> {
  return isCallValue(value)
}
