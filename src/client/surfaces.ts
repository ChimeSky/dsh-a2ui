/**
 * Transcript lookup used by the turn-tail entry.
 *
 * The turn tail renders in the main conversation column, after the turn's
 * answer, and is therefore never folded with the "process" area. To draw the
 * surfaces a turn produced it needs that turn's `tool-call` nodes, which the
 * slot exposes through the standard `useChat` store (`nodes` map + `order`).
 *
 * Kept as pure functions so the selection logic is unit-testable without a
 * browser: a wrong guess about the store shape must fail a test, not a page.
 */
import { isPlainObject } from '../shared/json.js'

/** The block a `tool.call.toolview` receives (start, preparing, or result). */
export interface ToolBlockLike {
  kind?: string
  phase?: string
  callId?: string
  subCalls?: readonly ToolBlockLike[]
  name?: string
  argsRaw?: string
  call?: { name?: string; argsRaw?: string } | null
  content?: unknown
  isError?: boolean
  error?: unknown
  meta?: Record<string, unknown>
}

export type ToolPhase = 'preparing' | 'start' | 'result'

/** Minimal Chat node shape needed by the lookup (subset of `ChatNode`). */
export interface ChatNodeLike {
  kind?: string
  anchorSeq?: number
  visibility?: string
  location?: { kind?: string; turn?: { turn?: number } }
  data?: { root?: ToolBlockLike }
}

export interface A2uiRootEntry {
  key: string
  root: ToolBlockLike
  phase: ToolPhase
}

/** Node phase, mirroring how the Chat tool node reports its current stage. */
export function toolPhaseOf(root: ToolBlockLike | undefined): ToolPhase {
  if (root === undefined) return 'preparing'
  if (root.kind !== undefined) return 'result'
  return root.phase === 'preparing' ? 'preparing' : 'start'
}

/** The wire tool name of a block, whichever stage it is in. */
export function blockToolName(root: ToolBlockLike | undefined): string | undefined {
  if (root === undefined) return undefined
  return root.name ?? root.call?.name
}

/** Turn number a node belongs to, or `undefined` when it is not turn-scoped. */
export function nodeTurn(node: ChatNodeLike | undefined): number | undefined {
  const location = node?.location
  if (location === undefined) return undefined
  if (location.kind !== 'turn' && location.kind !== 'step') return undefined
  return location.turn?.turn
}

function lookup(nodes: unknown, key: string): ChatNodeLike | undefined {
  if (nodes === null || nodes === undefined) return undefined
  const candidate = nodes as { get?: (key: string) => unknown }
  if (typeof candidate.get === 'function') return candidate.get(key) as ChatNodeLike | undefined
  return (nodes as Record<string, ChatNodeLike>)[key]
}

/**
 * Whether a tool root belongs to this plugin.
 *
 * Matching by wire name covers the default `a2ui` call. The presentation-meta
 * fallback covers a renamed `toolName`: the row view is registered under the
 * default name and so will not exist, but a settled result still carries
 * `meta.kind === 'a2ui'`, and the turn tail can render that card.
 *
 * @param root tool root lifecycle value.
 * @param toolName configured wire name.
 */
export function isA2uiRoot(root: ToolBlockLike | undefined, toolName = 'a2ui'): boolean {
  if (root === undefined) return false
  if (blockToolName(root) === toolName) return true
  const meta = root.meta
  return isPlainObject(meta) && meta.kind === 'a2ui'
}

// DSH projects a single visible Chat node for a whole program invocation.
// Walk its ToolCallBlock tree, never model-authored arguments or result text.
// Match the Host projection depth and keep the first position of each call.
const MAX_CALL_DEPTH = 256
const phaseRank = { preparing: 0, start: 1, result: 2 }

function collector(toolName: string) {
  const entries: A2uiRootEntry[] = []
  const positions = new Map<string, number>()
  const seen = new Set<ToolBlockLike>()

  function visit(root: ToolBlockLike | undefined, nodeKey: string, depth = 0): void {
    if (!root || typeof root !== 'object' || depth > MAX_CALL_DEPTH || seen.has(root)) return
    seen.add(root)
    const id = typeof root.callId === 'string' && root.callId !== '' ? root.callId : undefined
    // Child views share state and claims with the row by the child's own id.
    // An anonymous child cannot safely inherit its parent's identity.
    if ((depth === 0 || id !== undefined) && isA2uiRoot(root, toolName)) {
      const key = depth === 0 ? nodeKey : JSON.stringify([nodeKey, id])
      const phase = toolPhaseOf(root)
      const index = id === undefined ? undefined : positions.get(id)
      if (index === undefined) {
        if (id !== undefined) positions.set(id, entries.length)
        entries.push({ key, root, phase })
      } else if (phaseRank[phase] > phaseRank[entries[index].phase]) {
        entries[index] = { key: entries[index].key, root, phase }
      }
    }
    // A parent may fail after dispatching a successful child, or vice versa.
    if (Array.isArray(root.subCalls)) {
      for (const child of root.subCalls) visit(child, nodeKey, depth + 1)
    }
  }

  return { entries, visit }
}

/** Data-only projection for diagnostics. It cannot decide Chat visibility. */
export function rootsFromToolData(entries: readonly unknown[] | undefined, toolName = 'a2ui'): A2uiRootEntry[] {
  if (!Array.isArray(entries)) return []
  const calls = collector(toolName)
  for (const [index, entry] of entries.entries()) {
    if (!isPlainObject(entry)) continue
    const root = entry.root as ToolBlockLike | undefined
    calls.visit(root, root?.callId ?? 'tool-' + index)
  }
  return calls.entries
}

function visibleCalls(
  turnNumber: number | undefined, keys: readonly string[] | undefined,
  nodes: unknown, toolName: string, indexed: boolean,
): A2uiRootEntry[] {
  if (turnNumber === undefined || !Array.isArray(keys)) return []
  const calls = collector(toolName)
  for (const key of keys) {
    const node = lookup(nodes, key)
    if (node?.kind !== 'tool-call' || node.visibility === 'hidden') continue
    // A per-turn index can supply nodes without locations. A global order cannot.
    const owner = nodeTurn(node)
    if (owner !== turnNumber && !(indexed && owner === undefined)) continue
    calls.visit(node.data?.root, key)
  }
  return calls.entries
}

/** Preferred path: ordered node keys for this turn from locations.getTurn. */
export function rootsFromTurnNodes(
  turnNumber: number | undefined, keys: readonly string[] | undefined, nodes: unknown, toolName = 'a2ui',
): A2uiRootEntry[] {
  return visibleCalls(turnNumber, keys, nodes, toolName, true)
}

/** Legacy path: select the requested turn from global transcript order. */
export function collectA2uiRoots(
  order: readonly string[] | undefined, nodes: unknown, turnNumber: number | undefined, toolName = 'a2ui',
): A2uiRootEntry[] {
  return visibleCalls(turnNumber, order, nodes, toolName, false)
}
