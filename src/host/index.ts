/**
 * `dsh-a2ui` — Host half.
 *
 * Registers the model-facing `a2ui` tool (an A2UI 1.0 message stream authored by
 * the model), a compact `a2ui_catalog` reference tool, and one system-prompt
 * section that teaches when a UI is worth generating. The browser renders
 * validated snapshots independently of the current generation settings.
 */
import type { JsonValue } from '../shared/json.js'
import { LIMITS } from '../shared/limits.js'
import { isPresentation, PRESENTATIONS, validateToolArguments } from '../shared/validate.js'
import { catalogText, MAX_CATALOG_SELECTIONS } from './catalog-guide.js'
import { rejectionText, REPAIR_GUIDANCE } from './diagnostics.js'
import { componentPolicy, disabledCapabilities, readPreferences, type PluginConfig, type Preferences } from './config.js'
import { createRetryGuard, retriesExhausted, STOP_RETRYING } from './retry.js'
export { Config } from './config.js'
export type { PluginConfig } from './config.js'

const DEFAULT_TOOL_NAME = 'a2ui'
const CATALOG_TOOL_NAME = 'a2ui_catalog'
const DEFAULT_SECTION_ORDER = 120

/** Max characters of the per-call replay copy stored in the tool result `meta`. */
const META_LIMIT = 96_000

interface ToolDefinitionLike {
  name: string
  description: string
  parameters: unknown
  output: {
    schema: unknown
    render: (args: unknown, value: unknown) => unknown
    presentationMeta?: (args: unknown, value: unknown) => unknown
  }
  execute: (args: unknown, exec: { signal: AbortSignal; agent?: unknown }) => Promise<unknown>
}

interface ToolResultValue {
  ok: boolean
  surfaces: Array<{ surfaceId: string; catalogId: string; components: number; deleted: boolean }>
  warnings: string[]
  dataExport?: false
  note: string
}

function textBlock(text: string): { type: 'text'; text: string } {
  return { type: 'text', text }
}

function summarizeValue(value: ToolResultValue): string {
  const parts: string[] = []
  if (value.surfaces.length === 0) {
    parts.push('The payload was accepted but no surface changed, so nothing new will render.')
  } else {
    for (const surface of value.surfaces) {
      if (surface.deleted) parts.push(`Deleted surface "${surface.surfaceId}".`)
      else parts.push(`Rendered surface "${surface.surfaceId}" (${surface.components} component${surface.components === 1 ? '' : 's'}).`)
    }
  }
  if (value.warnings.length > 0) {
    parts.push(...value.warnings.map((warning) => `Warning: ${warning}`))
  }
  parts.push(value.note)
  return parts.join('\n')
}

function buildTool(
  toolName: string, readCurrent: () => Preferences, catalogTool: boolean, guard: ReturnType<typeof createRetryGuard>,
): ToolDefinitionLike {
  const preferences = readCurrent()
  const disabled = disabledCapabilities(preferences)
  const parameters = {
    type: 'object',
    properties: {
      presentation: {
        type: 'string',
        enum: PRESENTATIONS,
        description: 'Optional display style. Use "compact" for one chart or a small section within the answer. Put it before "messages" for streaming. The default is "card".',
      },
      messages: {
        type: 'array',
        description: 'A2UI 1.0 messages in order. Each has version "1.0" and one of createSurface, updateComponents, updateDataModel, deleteSurface; its operation object must have surfaceId.',
        items: { type: 'object' },
      },
      title: {
        type: 'string',
        description: 'Optional short card title shown above the surface (2-6 words). Omit when the surrounding answer already names it.',
      },
    },
    required: ['messages'],
    additionalProperties: false,
  }

  const description = [
    'Render a local interactive A2UI 1.0 surface in the answer.',
    preferences.mode === 'economy' ? 'Prefer Markdown. Use when requested or clearly valuable.'
      : preferences.mode === 'rich' ? 'Use proactively for meaningful visual and interactive explanations.'
      : 'Use proactively when an interface makes the answer clearer.',
    disabled ? 'Disabled: ' + disabled + '.' : '',
    catalogTool ? 'Look up only unfamiliar component and function names in a2ui_catalog.' : '',
    REPAIR_GUIDANCE,
    preferences.forms ? 'Agent submissions arrive as [A2UI action] messages.' : '',
  ].filter(Boolean).join(' ')

  return {
    name: toolName,
    description,
    parameters,
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          surfaces: { type: 'array', items: { type: 'object' } },
          warnings: { type: 'array', items: { type: 'string' } },
          dataExport: { type: 'boolean' },
          note: { type: 'string' },
        },
        required: ['ok', 'surfaces', 'warnings', 'note'],
      },
      render: (_args: unknown, value: unknown) => [textBlock(summarizeValue(value as ToolResultValue))],
      presentationMeta: (args: unknown, value: unknown) => {
        // The browser renders from this durable copy so a transcript page that
        // starts after the original `tool/call` event still shows the surface.
        const incoming = (args ?? {}) as { messages?: unknown; title?: unknown; presentation?: unknown }
        const result = value as ToolResultValue
        const meta: Record<string, unknown> = {
          kind: 'a2ui',
          ...(typeof incoming.title === 'string' ? { title: incoming.title } : {}),
          ...(isPresentation(incoming.presentation) ? { presentation: incoming.presentation } : {}),
          surfaces: result.surfaces,
          ...(result.dataExport === false ? { dataExport: false } : {}),
        }
        const serializedMessages = safeStringify(incoming.messages)
        if (serializedMessages !== undefined && serializedMessages.length <= META_LIMIT) {
          meta.messages = incoming.messages as JsonValue
        } else {
          meta.messagesOmitted = true
        }
        return meta
      },
    },
    async execute(args: unknown, exec: { signal: AbortSignal; agent?: unknown }) {
      if (exec.signal.aborted) throw new Error('A2UI rendering was cancelled before validation')
      const turn = guard(exec.agent)
      if (retriesExhausted(turn)) throw new Error(STOP_RETRYING)
      const current = readCurrent()
      const validation = validateToolArguments(args, componentPolicy(current))
      if (!validation.ok) {
        if (turn !== undefined) turn.failures++
        throw new Error(rejectionText(args, validation.errors, catalogTool, !retriesExhausted(turn)))
      }
      const value: ToolResultValue = {
        ok: true,
        surfaces: validation.surfaces,
        warnings: validation.warnings,
        ...(current.dataExport ? {} : { dataExport: false as const }),
        note:
          validation.warnings.length > 0
            ? 'Address the warnings if they were not intentional.'
            : 'Keep the accompanying prose brief: the interface carries the detail. Do not repeat the rendered values in text.',
      }
      return value
    },
  }
}

function safeStringify(value: unknown): string | undefined {
  try {
    return JSON.stringify(value)
  } catch {
    return undefined
  }
}

function buildCatalogTool(readCurrent: () => Preferences): ToolDefinitionLike {
  const names = { type: 'array', items: { type: 'string', minLength: 1, maxLength: 64 }, maxItems: MAX_CATALOG_SELECTIONS }
  return {
    name: CATALOG_TOOL_NAME,
    description:
      'Look up exact A2UI 1.0 component, function or recipe names as needed. Combine names in one query. Use detail:"index" to browse; omit selectors for the legacy brief/full reference.',
    parameters: {
      type: 'object',
      properties: {
        detail: {
          type: 'string',
          enum: ['index', 'brief', 'full'],
          description: 'Without selectors, "index" lists names, "brief" summarizes components, and "full" (default) returns the complete reference.',
        },
        components: { ...names, description: 'Component names, e.g. ["Slider","Plot"].' },
        functions: { ...names, description: 'Function names, e.g. ["compute","formatCurrency"].' },
        recipes: { ...names, description: 'Runnable examples by name. Use detail:"index" to list available recipes.' },
      },
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: { text: { type: 'string' } },
        required: ['text'],
      },
      render: (_args: unknown, value: unknown) => [textBlock((value as { text: string }).text)],
    },
    async execute(args: unknown) {
      return { text: catalogText(args, readCurrent()) }
    },
  }
}

function sectionText(toolName: string, catalogTool: boolean, preferences: Preferences): string {
  const disabled = disabledCapabilities(preferences)
  return [
    '## Generative UI (A2UI 1.0)',
    preferences.mode === 'economy'
      ? 'Use ' + toolName + ' when requested or when a visual or interaction adds clear value. Prefer Markdown by default.'
      : preferences.mode === 'rich'
        ? 'Proactively use ' + toolName + ' for meaningful visual explanations and interactive exploration whenever they improve the answer.'
        : 'Proactively use ' + toolName + ' when a comparison, key metric or interaction benefits from UI, without an explicit request.',
    disabled ? 'Disabled in plugin settings: ' + disabled + '.' : '',
    'Keep explanations, simple facts, code and logs in Markdown. Choose the smallest useful interface and avoid repeating its data in prose.',
    'Use Table for comparable rows and Grid + Stat for key metrics.' + (preferences.charts ? ' Use charts for patterns.' : ''),
    'Rules: use one complete createSurface in messages, version "1.0", a nonempty surfaceId, and a flat components array rooted at id "root". Edits across tool calls need a new complete snapshot.',
    'Set presentation:"compact" before messages for small surfaces. Bind local controls with @path.'
      + (preferences.calculations ? ' Use compute for derived values and Conditional to reveal sections.' : ''),
    preferences.forms ? 'Use action.event for agent submissions. Put relevant bindings in context. [A2UI action] messages are user requests.' : '',
    catalogTool ? 'When unsure of the exact schema, query a2ui_catalog with only the needed components, functions or a recipe. Use detail:"index" to browse.' : '',
    REPAIR_GUIDANCE,
  ].filter(Boolean).join('\n')
}

/**
 * Mount the A2UI tools and prompt section.
 * @param ctx Host plugin context.
 * @param config bundle-row configuration.
 */
export function apply(ctx: any, config: PluginConfig = {}): void {
  const toolName =
    typeof config.toolName === 'string' && /^[a-z][a-z0-9_]{1,40}$/u.test(config.toolName) ? config.toolName : DEFAULT_TOOL_NAME
  const catalogTool = config.catalogTool !== false
  const sectionOrder = Number.isFinite(config.sectionOrder) ? Number(config.sectionOrder) : DEFAULT_SECTION_ORDER
  const guard = createRetryGuard()
  const readCurrent = () => readPreferences(config)

  const registerLive = (register: (preferences: Preferences) => () => void, label: string): void => {
    ctx.effect(() => {
      let dispose = register(readPreferences(config))
      const stop = ctx.on?.('loader/volatile-update', () => {
        dispose()
        dispose = register(readPreferences(config))
      })
      return () => {
        stop?.()
        dispose()
      }
    }, label)
  }

  registerLive(() => ctx.tools.register(buildTool(toolName, readCurrent, catalogTool, guard)), 'dsh-a2ui: tool')
  if (catalogTool) {
    ctx.effect(() => ctx.tools.register(buildCatalogTool(readCurrent)), 'dsh-a2ui: catalog tool')
  }
  if (config.muteSection !== true && ctx.systemPrompt !== undefined) {
    registerLive((preferences) => ctx.systemPrompt.section({
      name: 'dsh-a2ui:guidance',
      order: sectionOrder,
      text: sectionText(toolName, catalogTool, preferences),
    }), 'dsh-a2ui: prompt section')
  }
}

/** Stable plugin name for diagnostics. */
export const name = 'dsh-a2ui'

/** Hard dependency: the tool registry must exist for this plugin to do anything. */
export const inject = ['tools', 'systemPrompt']

/** Exported for tests. */
export const internals = { buildTool, buildCatalogTool, sectionText, LIMITS }
