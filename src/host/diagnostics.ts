import { isPlainObject } from '../shared/json.js'
import type { Violation } from '../shared/schema.js'
import { STOP_RETRYING } from './retry.js'

const MAX_LINES = 6
const MAX_PATH = 160
const MAX_MESSAGE = 210

export const REPAIR_GUIDANCE = 'Repair the reported paths and retry at most once. If the error persists, stop calling this tool and answer in text.'

const CREATE_EXAMPLE = '{"messages":[{"version":"1.0","createSurface":{"surfaceId":"answer","components":[{"id":"root","component":"Text","text":"Summary"}]}}]}'

function clip(text: string, limit: number): string {
  const singleLine = text.replace(/[\u0000-\u001f\u007f]/gu, ' ')
  return singleLine.length <= limit ? singleLine : singleLine.slice(0, limit - 1) + '…'
}

function componentContext(args: unknown, path: string): string {
  const match = /^\/messages\/(\d+)\/(createSurface|updateComponents)\/components\/(\d+)(?:\/|$)/u.exec(path)
  if (!match || !isPlainObject(args) || !Array.isArray(args.messages)) return ''
  const message: unknown = args.messages[Number(match[1])]
  if (!isPlainObject(message)) return ''
  const surface = message[match[2]]
  if (!isPlainObject(surface) || !Array.isArray(surface.components)) return ''
  const component: unknown = surface.components[Number(match[3])]
  if (!isPlainObject(component)) return ''
  const labels = [component.component, component.id]
    .filter((label): label is string => typeof label === 'string' && label !== '')
    .map((label) => JSON.stringify(clip(label, 40)))
  return labels.length ? ' [' + labels.join(' ') + ']' : ''
}

function envelopeIssue(path: string): string | undefined {
  if (path === '/messages') return path
  return /^\/messages\/\d+\/(version|(?:createSurface|updateComponents|updateDataModel|deleteSurface)\/surfaceId)$/u.exec(path)?.[1]
}

function repairHint(errors: readonly Violation[], catalogTool: boolean): string | undefined {
  if (errors.some(({ path }) => envelopeIssue(path) !== undefined)) {
    return 'Each message needs version "1.0" and its own operation object with surfaceId. Minimal create: ' + CREATE_EXAMPLE
  }
  if (errors.some(({ path, message }) => /\/\{(?:component|children)(?:\/|$)/u.test(path) || message.includes('references missing child'))) {
    return 'Keep component objects flat. Declare every referenced child id in components; children contains IDs, not component objects.'
  }
  if (catalogTool && errors.some(({ message }) => /unknown component|unknown function|is not a property/u.test(message))) {
    return 'Use a2ui_catalog with the specific component or function name to check its spelling and supported fields.'
  }
  return undefined
}

export function rejectionText(args: unknown, errors: readonly Violation[], catalogTool: boolean, canRetry = true): string {
  const grouped = new Map<string, { paths: string[]; count: number; message: string; context: string }>()
  for (const error of errors) {
    const path = error.path || 'arguments'
    const message = clip(error.message.replace(/\. Known components:.*$| \(known: .*\)$/u, ''), MAX_MESSAGE)
    const envelope = envelopeIssue(path)
    const key = (envelope ?? path) + '\0' + message
    const previous = grouped.get(key)
    if (previous) {
      previous.count += 1
      if (previous.paths.length < 2 && !previous.paths.includes(path)) previous.paths.push(path)
      continue
    }
    grouped.set(key, { paths: [path], count: 1, message, context: componentContext(args, path) })
  }
  const items = [...grouped.values()]
  const lines = items.slice(0, MAX_LINES).map(({ paths, count, message, context }) =>
    '- ' + paths.map((path) => clip(path, MAX_PATH)).join(', ') + context + ': ' + message
    + (count > paths.length ? ' (+' + (count - paths.length) + ' similar)' : ''))
  if (items.length > MAX_LINES) lines.push('- …' + (items.length - MAX_LINES) + ' more issue groups.')
  const hint = canRetry ? repairHint(errors, catalogTool) : undefined
  return [
    'A2UI payload rejected (' + errors.length + (errors.length === 1 ? ' problem):' : ' problems):'),
    ...lines,
    ...(hint ? [hint] : []),
    canRetry ? REPAIR_GUIDANCE : STOP_RETRYING,
  ].join('\n')
}
