import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shared } from '../build/shared.mjs'

const { summarizeBox, histogramBins, validateToolArguments, foldStreaming, LIMITS, BASIC_CATALOG_ID } = shared

test('box statistics use linear quartiles and preserve zero, null, sample order and outliers', () => {
  const samples = [100, 1, 2, null, 3, 4, 5]
  const stats = summarizeBox(samples)
  assert.deepEqual(stats, {
    count: 6, missing: 1, min: 1, q1: 2.25, median: 3.5, q3: 4.75, max: 100,
    whiskerLow: 1, whiskerHigh: 5, outliers: [100],
  })
  assert.deepEqual(samples, [100, 1, 2, null, 3, 4, 5])
  assert.deepEqual(summarizeBox([0, null]), {
    count: 1, missing: 1, min: 0, q1: 0, median: 0, q3: 0, max: 0,
    whiskerLow: 0, whiskerHigh: 0, outliers: [],
  })
  assert.deepEqual(summarizeBox([0, 3, 3, 4, 5, 5, 8]).outliers, [], 'fence endpoints are inliers')
  assert.deepEqual(summarizeBox([0, 0, 0, 0, 100]).outliers, [100], 'a zero IQR retains the distinct value as an outlier')
  assert.equal(summarizeBox([null]), undefined)
})

test('histogram bins include the right endpoint only in the last bin and retain empty intervals', () => {
  assert.deepEqual(histogramBins([0, 4, 4, 8, null], 4), [
    { lower: 0, upper: 2, count: 1, upperInclusive: false },
    { lower: 2, upper: 4, count: 0, upperInclusive: false },
    { lower: 4, upper: 6, count: 2, upperInclusive: false },
    { lower: 6, upper: 8, count: 1, upperInclusive: true },
  ])
  assert.equal(histogramBins([0, 1, 2, 3]).length, 3)
  assert.deepEqual(histogramBins([0, 0, null], 20), [{ lower: 0, upper: 0, count: 2, upperInclusive: true }])
  assert.deepEqual(histogramBins([null]), [])
})

test('near-limit finite numbers and adjacent floats stay drawable and count every observation', () => {
  const max = Number.MAX_VALUE
  const bins = histogramBins([-max, 0, max], 2)
  assert.deepEqual(bins.map(({ lower, upper, count }) => [lower, upper, count]), [[-max, 0, 1], [0, max, 2]])
  const near = histogramBins([1, 1 + Number.EPSILON, 1 + 2 * Number.EPSILON], 40)
  assert.equal(near.length, 2)
  assert.deepEqual(near.map(({ count }) => count), [1, 2])
  const box = summarizeBox([-max, -max * 0.9, max * 0.9, max])
  assert.deepEqual(box.outliers, [])
  assert.equal(box.median, 0)
  assert.ok(Number.isFinite(box.q1) && Number.isFinite(box.q3))
})

const binding = { '@path': '/entries' }
const histogram = { id: 'root', component: 'Histogram', values: binding }
const boxPlot = { id: 'root', component: 'BoxPlot', series: [{ label: 'Trials', values: binding }] }
const surface = (components, dataModel = {}, catalogId) => ({
  version: '1.0', createSurface: { surfaceId: 'stats', components, dataModel, ...(catalogId ? { catalogId } : {}) },
})
const validate = (components, entries, catalogId) => validateToolArguments({
  messages: [surface(components, { entries }, catalogId)],
})

test('distribution catalog enforces numeric sample and bin constraints on literal and bound data', () => {
  assert.ok(validate([histogram], [0, 2, null]).ok)
  assert.ok(validate([boxPlot], [0, 2, null]).ok)
  assert.match(validate([boxPlot], [0, '2']).errors[0].path, /\/series\/0\/values\/1$/u)
  assert.match(validate([{ ...histogram, values: [0, '2'] }], []).errors[0].path, /\/values\/1$/u)
  assert.match(validate([histogram], Array(LIMITS.maxDistributionSamples + 1).fill(null)).errors[0].path, /\/values$/u)
  for (const bins of [0, 1.5, LIMITS.maxHistogramBins + 1]) {
    assert.match(validate([{ ...histogram, bins }], [0]).errors[0].path, /\/bins$/u)
  }
  assert.match(validate([boxPlot], [0], BASIC_CATALOG_ID).errors[0].message, /extension catalog/u)
})

test('distribution bindings wait during streaming and contribute to the expansion budget after resolution', () => {
  const messages = [{
    ...surface([histogram]),
  }]
  assert.equal(foldStreaming(JSON.stringify({ messages }).slice(0, -1)).surfaces.length, 1)
  assert.match(validateToolArguments({ messages }).errors[0].path, /\/values$/u)
  const resolved = [...messages, { version: '1.0', updateDataModel: { surfaceId: 'stats', value: { entries: [3, null, 0] } } }]
  assert.equal(foldStreaming(JSON.stringify({ messages: resolved }).slice(0, -1)).surfaces.length, 1)
  assert.equal(validateToolArguments({ messages: resolved }).ok, true)

  const series = Array.from({ length: 5 }, () => ({ values: binding }))
  const over = validate([{ ...boxPlot, series }], Array(LIMITS.maxDistributionSamples).fill(0))
  assert.match(over.errors[0].message, /more than 5000/u)
})
