import * as React from 'react'
import { h } from './h.js'
import type { JsonValue } from '../shared/json.js'
import type { A2UIComponent } from '../shared/validate.js'
import { text, type Scope } from './context.js'

type DataRow = readonly (JsonValue | undefined)[]
type ExportFormat = 'csv' | 'json'
type ExportError = 'exportTooLarge' | 'exportFailed'
type ExportDataset = 'samples' | 'summary' | 'filtered'

type DataExportProps = { scope: Scope; component: A2UIComponent; label?: string } & (
  | { columns: readonly string[]; rows: () => Iterable<DataRow>; metadata?: Record<string, JsonValue>; dataset?: ExportDataset;
      document?: () => Record<string, JsonValue> }
  | { document: () => Record<string, JsonValue> }
)

interface CategoricalSeries {
  label: string
  values: readonly (number | null | undefined)[]
  errorBars?: readonly ({ lower: number; upper: number } | null)[]
  errorLabel?: string
}

export function categoricalExport(
  scope: Scope,
  component: A2UIComponent,
  categories: string[],
  series: CategoricalSeries[],
  count: number,
  unit?: string,
): ReturnType<typeof h> | null {
  if (series.length === 0 || count === 0) return null
  const hasErrors = series.some((entry) => entry.errorBars !== undefined)
  const columns = ['series_index', 'series', 'category_index', 'category', 'value']
  if (hasErrors) columns.push('error_lower', 'error_upper', 'error_label')
  return dataExport(scope, component, columns, function* () {
    for (const [index, entry] of series.entries()) {
      for (let i = 0; i < count; i += 1) {
        const range = entry.errorBars?.[i]
        yield [index + 1, entry.label, i + 1, categories[i], entry.values[i],
          ...(hasErrors ? [range?.lower, range?.upper, range ? entry.errorLabel : undefined] : [])]
      }
    }
  }, unit ? { unit } : undefined)
}

const MAX_EXPORT_CHARS = 4 * 1024 * 1024
const spreadsheetPrefix = /^[\t\r\n]|^[\p{White_Space}\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]/u

function csvCell(value: DataRow[number]): string {
  if (value == null) return ''
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  const cell = typeof value === 'string' ? value : JSON.stringify(value)
  // A quoted cell can still be a formula. Prefix formula-like text while
  // keeping actual numeric values, including negatives, as numbers.
  const escaped = cell.replace(/"/gu, '""')
  return '"' + (spreadsheetPrefix.test(cell) ? '\t' : '') + escaped + '"'
}

function serialize(props: DataExportProps, format: ExportFormat, caption: string): string {
  if (format === 'json' && props.document !== undefined) {
    const contents = JSON.stringify({
      component: props.component.component, caption: caption || undefined, ...props.document(),
    }, null, 2)
    if (contents.length > MAX_EXPORT_CHARS) throw new RangeError('exportTooLarge')
    return contents + '\n'
  }
  if (!('columns' in props)) throw new Error('Missing tabular export')
  const { component, columns, rows, metadata } = props
  const header = { component: component.component, caption: caption || undefined, dataset: props.dataset, columns, ...metadata }
  const start = format === 'csv'
    ? '\ufeff' + columns.map(csvCell).join(',') + '\r\n'
    : JSON.stringify(header).slice(0, -1) + ',"rows":[\n'
  const parts = [start]
  let length = start.length
  for (const row of rows()) {
    const line = format === 'csv'
      ? row.map(csvCell).join(',') + '\r\n'
      : (parts.length === 1 ? '' : ',\n') + JSON.stringify(row)
    length += line.length
    if (length > MAX_EXPORT_CHARS) throw new RangeError('exportTooLarge')
    parts.push(line)
  }
  if (format === 'json') parts.push('\n]}\n')
  return parts.join('')
}

function fileStem(caption: string, fallback: string): string {
  const clean = (value: string): string => Array.from(value.replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, '-').trim())
    .slice(0, 72).join('').replace(/[.\s]+$/u, '')
  return 'a2ui-' + (clean(caption) || clean(fallback) || 'data')
}

function download(document: Document, contents: string, filename: string, format: ExportFormat): void {
  const browser = document.defaultView
  if (!browser) throw new Error('Missing browser window')
  const blob = new browser.Blob([contents], { type: format === 'csv' ? 'text/csv;charset=UTF-8' : 'application/json' })
  const url = browser.URL.createObjectURL(blob)
  const link = document.createElement('a')
  try {
    link.href = url
    link.download = filename
    link.hidden = true
    document.body.append(link)
    link.click()
  } finally {
    link.remove()
    // Give the browser time to consume the URL after the click.
    browser.setTimeout(() => browser.URL.revokeObjectURL(url), 1000)
  }
}

function DataExport(props: DataExportProps): ReturnType<typeof h> {
  const { scope, component } = props
  const formats: ExportFormat[] = 'columns' in props ? ['csv', 'json'] : ['json']
  const dataset = 'columns' in props ? props.dataset : undefined
  const { t, surfaceId } = scope.view
  const label = props.label ?? t(dataset === 'samples' ? 'exportSamples' : dataset === 'summary' ? 'exportSummary'
    : dataset === 'filtered' ? 'exportTableFiltered' : 'exportData')
  const [error, setError] = React.useState<ExportError>()
  const caption = component.caption === undefined ? '' : text(scope, component.caption)
  const start = (event: React.MouseEvent<HTMLButtonElement>, format: ExportFormat): void => {
    event.stopPropagation()
    setError(undefined)
    try {
      const contents = serialize(props, format, caption)
      const stem = fileStem(caption, surfaceId + '-' + component.id)
      const suffix = dataset === undefined ? '' : '-' + dataset
      download(event.currentTarget.ownerDocument, contents, stem + suffix + '.' + format, format)
    } catch (cause) {
      setError(cause instanceof RangeError && cause.message === 'exportTooLarge' ? 'exportTooLarge' : 'exportFailed')
    }
  }
  return h('div', { className: 'a2ui-export', role: 'group', 'aria-label': label, 'data-dataset': dataset },
    h('span', { className: 'a2ui-caption' }, label),
    ...formats.map((format) => h('button', {
      key: format, type: 'button', className: 'a2ui-export-button',
      'aria-label': dataset === undefined && props.label === undefined
        ? t('exportFormat').replace('{format}', format.toUpperCase())
        : `${label} (${format.toUpperCase()})`,
      'data-format': format,
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => start(event, format),
    }, format.toUpperCase())),
    error === undefined ? null : h('span', { className: 'a2ui-caption a2ui-export-error', role: 'status' }, t(error)),
  )
}

export function dataExport(
  scope: Scope,
  component: A2UIComponent,
  columns: readonly string[],
  rows: () => Iterable<DataRow>,
  metadata?: Record<string, JsonValue>,
  dataset?: ExportDataset,
  label?: string,
): ReturnType<typeof h> | null {
  return scope.view.streaming || scope.view.dataExport === false ? null : h(DataExport, { scope, component, columns, rows, metadata, dataset, label })
}

/** Export a graph as structural JSON or tabular edge rows through the same control. */
export function graphExport(
  scope: Scope, component: A2UIComponent,
  columns: readonly string[], rows: () => Iterable<DataRow>, document: () => Record<string, JsonValue>,
): ReturnType<typeof h> | null {
  return scope.view.streaming || scope.view.dataExport === false ? null : h(DataExport, { scope, component, columns, rows, document })
}

export function jsonExport(scope: Scope, component: A2UIComponent, document: () => Record<string, JsonValue>): ReturnType<typeof h> | null {
  return scope.view.streaming || scope.view.dataExport === false ? null : h(DataExport, { scope, component, document })
}
