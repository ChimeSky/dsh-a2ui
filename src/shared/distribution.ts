/** Input validation and statistics shared by the distribution charts. */
import type { ResolveContext } from './binding.js'
import { arrayOrBinding, resolveArray, type ResolvedDisplayData } from './display-data.js'
import { isPlainObject } from './json.js'
import { LIMITS } from './limits.js'
import { arr, num, typedCheck, type Violation } from './schema.js'

type Samples = Array<number | null>

const finiteNumber = num()
const sampleArray = arr(typedCheck((value, path, out) => {
  if (value !== null) finiteNumber(value, path, out)
}, 'number | null'), { max: LIMITS.maxDistributionSamples })

export const distributionSampleInput = arrayOrBinding(sampleArray)

export function resolveHistogramSamples(input: unknown, context: ResolveContext, path: string): ResolvedDisplayData<Samples> {
  return resolveArray<number | null>(input, context, sampleArray, path)
}

export function resolveBoxSamples(input: unknown, context: ResolveContext, path: string): ResolvedDisplayData<Samples[]> {
  if (!Array.isArray(input) || input.length < 1 || input.length > LIMITS.maxSeries) {
    return { kind: 'invalid', units: 0, issue: { path, message: `must contain 1–${LIMITS.maxSeries} sample series` } }
  }
  const series: Samples[] = []
  let units = 0
  let pending: Violation | undefined
  for (const [index, entry] of input.entries()) {
    const at = `${path}/${index}`
    if (!isPlainObject(entry)) return { kind: 'invalid', units, issue: { path: at, message: 'must be an object' } }
    const data = resolveHistogramSamples(entry.values, context, `${at}/values`)
    if (data.kind === 'invalid') return { ...data, units }
    if (data.kind === 'pending') pending ??= data.issue
    if (data.kind === 'ready') {
      series.push(data.value)
      units += data.units
    }
  }
  return pending === undefined ? { kind: 'ready', value: series, units } : { kind: 'pending', issue: pending, units }
}

export function interpolateNumber(lower: number, upper: number, fraction: number): number {
  if (fraction === 0) return lower
  if (fraction === 1) return upper
  const span = upper - lower
  return Number.isFinite(span)
    ? Math.min(upper, lower + span * fraction)
    : lower * (1 - fraction) + upper * fraction
}

/** Linear percentile (R-7), indexed from 0 through n - 1. */
function percentile(sorted: readonly number[], probability: number): number {
  const position = (sorted.length - 1) * probability
  const index = Math.floor(position)
  return interpolateNumber(sorted[index], sorted[Math.ceil(position)], position - index)
}

export interface BoxSummary {
  count: number
  missing: number
  min: number
  q1: number
  median: number
  q3: number
  max: number
  whiskerLow: number
  whiskerHigh: number
  outliers: number[]
}

export function summarizeBox(samples: readonly (number | null)[]): BoxSummary | undefined {
  const sorted = samples.filter((value): value is number => value !== null).sort((a, b) => a < b ? -1 : a > b ? 1 : 0)
  if (sorted.length === 0) return undefined
  const q1 = percentile(sorted, 0.25)
  const median = percentile(sorted, 0.5)
  const q3 = percentile(sorted, 0.75)
  const margin = (q3 - q1) * 1.5
  // For extreme finite inputs, compute and compare the fences in a smaller
  // scale whenever the unscaled margin or either fence would overflow.
  const shrink = Number.isFinite(q1 - margin) && Number.isFinite(q3 + margin) ? 1 : 4
  const scaledMargin = (q3 / shrink - q1 / shrink) * 1.5
  const lower = q1 / shrink - scaledMargin
  const upper = q3 / shrink + scaledMargin
  const inside = (value: number): boolean => value / shrink >= lower && value / shrink <= upper
  let whiskerLow: number | undefined
  let whiskerHigh: number | undefined
  const outliers: number[] = []
  for (const value of sorted) {
    if (inside(value)) {
      whiskerLow ??= value
      whiskerHigh = value
    } else {
      outliers.push(value)
    }
  }
  return {
    count: sorted.length, missing: samples.length - sorted.length, min: sorted[0], q1, median, q3, max: sorted[sorted.length - 1],
    whiskerLow: whiskerLow ?? median, whiskerHigh: whiskerHigh ?? median, outliers,
  }
}

export interface HistogramBin {
  lower: number
  upper: number
  count: number
  upperInclusive: boolean
}

export function automaticBinCount(count: number): number {
  return count === 0 ? 0 : Math.min(LIMITS.maxHistogramBins, Math.ceil(Math.log2(count)) + 1)
}

export function histogramBins(samples: readonly (number | null)[], requested?: number): HistogramBin[] {
  const values = samples.filter((value): value is number => value !== null)
  if (values.length === 0) return []
  const lower = Math.min(...values)
  const upper = Math.max(...values)
  if (lower === upper) return [{ lower, upper, count: values.length, upperInclusive: true }]
  const count = requested ?? automaticBinCount(values.length)
  const edges = [lower]
  for (let i = 1; i < count; i += 1) {
    const edge = interpolateNumber(lower, upper, i / count)
    // Close floats can round several proposed edges to the same value.
    if (edge > edges[edges.length - 1] && edge < upper) edges.push(edge)
  }
  edges.push(upper)
  const bins = edges.slice(0, -1).map((edge, i) => ({
    lower: edge, upper: edges[i + 1], count: 0, upperInclusive: i === edges.length - 2,
  }))
  for (const value of values) {
    let i = 0
    while (i < bins.length - 1 && value >= bins[i].upper) i += 1
    bins[i].count += 1
  }
  return bins
}
