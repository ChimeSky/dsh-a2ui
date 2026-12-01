import { compileExpression, type CompiledExpression } from './expression.js'

export const COMPUTE_FUNCTION = 'compute'
export const MAX_COMPUTE_VARIABLES = 16
export const COMPUTE_VARIABLE = /^[a-zA-Z_][a-zA-Z0-9_]*$/u
const MAX_COMPILED = 128
const compiled = new Map<string, CompiledExpression>()

/** Cache only parsed formulas. Values are always resolved from the current surface. */
export function compileCompute(expression: string): CompiledExpression {
  const cached = compiled.get(expression)
  if (cached !== undefined) return cached
  const result = compileExpression(expression, { includeX: true, finite: true })
  compiled.set(expression, result)
  if (compiled.size > MAX_COMPILED) {
    const oldest = compiled.keys().next()
    if (!oldest.done) compiled.delete(oldest.value)
  }
  return result
}

export function computeValue(args: unknown, evaluate: (value: unknown) => unknown): number | undefined {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return undefined
  const { expression, variables } = args as Record<string, unknown>
  if (typeof expression !== 'string') return undefined
  const formula = compileCompute(expression)
  if (formula.variables.length > MAX_COMPUTE_VARIABLES) return undefined
  const values: Record<string, number> = Object.create(null)
  for (const name of formula.variables) {
    if (variables === null || typeof variables !== 'object' || Array.isArray(variables) || !Object.hasOwn(variables, name)) return undefined
    const input = evaluate((variables as Record<string, unknown>)[name])
    const value = typeof input === 'string' && input.trim() !== '' ? Number(input) : input
    if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
    values[name] = value
  }
  const result = formula.evaluate(values)
  return Number.isFinite(result) ? (result === 0 ? 0 : result) : undefined
}
