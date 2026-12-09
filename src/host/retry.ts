const MAX_FAILURES = 2

export const STOP_RETRYING = 'Two A2UI payloads failed validation. Stop calling this tool for this turn and finish the answer in text.'

type TurnState = { turn: number; failures: number }

export function createRetryGuard(): (agent: unknown) => TurnState | undefined {
  const turns = new WeakMap<object, TurnState>()
  return (agent) => {
    if (agent === null || typeof agent !== 'object') return undefined
    // DSH 0.2.2 passes its running AgentLoop instance to chat tool execution.
    // Calls without a positive, active turn (including independent tool runs)
    // get guidance only. A per-call signal or call id is not turn identity.
    const phase = (agent as { phase?: { kind?: unknown; turn?: unknown } }).phase
    if (phase?.kind !== 'running' || typeof phase.turn !== 'number'
      || !Number.isSafeInteger(phase.turn) || phase.turn < 1) return undefined
    const existing = turns.get(agent)
    if (existing?.turn === phase.turn) return existing
    const state = { turn: phase.turn, failures: 0 }
    turns.set(agent, state)
    return state
  }
}

export function retriesExhausted(state: TurnState | undefined): boolean {
  return state !== undefined && state.failures >= MAX_FAILURES
}
