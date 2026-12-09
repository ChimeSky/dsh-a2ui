import { resolveValue, type ResolveContext } from './binding.js'
import type { ResolvedDisplayData } from './display-data.js'
import { isJsonValue, type JsonValue } from './json.js'
import { dynValue, jsonValue, typedCheck, type Violation } from './schema.js'

export const tableRowsInput = typedCheck((value, path, out, context) => {
  // Matrix cells are data, just as cells inside keyed row objects are.
  if (context?.component?.rowFormat === 'array' && Array.isArray(value)) jsonValue(value, path, out)
  else dynValue(value, path, out, context)
}, 'array of objects or arrays | @path | @call')

export function checkArrayTableRows(rows: unknown, columns: number, path: string): Violation | undefined {
  if (!Array.isArray(rows)) return { path, message: 'rowFormat "array" requires an array of rows' }
  for (const [index, row] of rows.entries()) {
    if (!Array.isArray(row) || row.length !== columns) {
      return { path: `${path}/${index}`, message: `must be an array of ${columns} cells in column order; use null for missing cells` }
    }
    if (!isJsonValue(row)) return { path: `${path}/${index}`, message: 'cells must be lossless JSON values' }
  }
  return undefined
}

export function resolveArrayTableRows(
  component: Record<string, unknown>, context: ResolveContext, path: string,
): ResolvedDisplayData<JsonValue[][]> {
  const rows = Array.isArray(component.rows) ? component.rows : resolveValue(component.rows, context)
  if (rows === undefined) {
    return { kind: 'pending', units: 0, issue: { path, message: 'rows did not resolve to an array' } }
  }
  const columns = Array.isArray(component.columns) ? component.columns.length : 0
  const issue = checkArrayTableRows(rows, columns, path)
  if (issue !== undefined) return { kind: 'invalid', units: 0, issue }
  const value = rows as JsonValue[][]
  return { kind: 'ready', units: value.length, value }
}
