import * as React from 'react'
import { h } from './h.js'
import type { A2UIComponent } from '../shared/validate.js'
import { LIMITS } from '../shared/limits.js'
import { parseDateValue } from '../shared/date-value.js'
import { isJsonValue, isPlainObject } from '../shared/json.js'
import { resolveArrayTableRows } from '../shared/table-data.js'
import { anyValue, resolveContext, text, type Scope } from './context.js'
import { dataExport } from './data-export.js'
import { TableCategory } from './table-category.js'

interface TableCriteria {
  query: string
  filters: ReadonlyMap<string, FilterValue>
}

export interface TableViewState {
  draft: TableCriteria
  applied: TableCriteria
  sort: { key: string; dir: 1 | -1 } | null
  expanded: boolean
}

interface FilterSpec {
  column: string
  kind: 'category' | 'range'
}

interface FilterValue {
  choice: string
  min: string
  max: string
}

const EMPTY_FILTER: FilterValue = { choice: '', min: '', max: '' }
const EMPTY_CRITERIA: TableCriteria = { query: '', filters: new Map() }
const EMPTY_STATE: TableViewState = { draft: EMPTY_CRITERIA, applied: EMPTY_CRITERIA, sort: null, expanded: false }
const EMPTY_FILTERS: FilterSpec[] = []
const EMPTY_ROWS: readonly unknown[] = []

function cellAt(row: unknown, key: string): unknown {
  return isPlainObject(row) && Object.hasOwn(row, key) ? row[key] : undefined
}

function numericCell(value: unknown): number | undefined {
  if (typeof value === 'string' && value.trim() !== '') value = Number(value)
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function categoryKey(value: unknown): string {
  if (typeof value === 'string') return value.trim() === '' ? '' : 's:' + value
  if (typeof value === 'number' || typeof value === 'boolean') return typeof value === 'number' ? 'n:' + value : 'b:' + value
  return ''
}

function searchText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value).normalize('NFKC').toLowerCase() : ''
}

function rangeBounds(filters: FilterSpec[], criteria: TableCriteria) {
  return filters.flatMap((spec) => {
    const value = criteria.filters.get(spec.column) ?? EMPTY_FILTER
    if (spec.kind !== 'range' || (value.min === '' && value.max === '')) return []
    return [{ column: spec.column, min: numericCell(value.min), max: numericCell(value.max), value }]
  })
}

function cellText(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value) ?? ''
    } catch {
      return ''
    }
  }
  return String(value)
}

function sortValue(value: unknown): number | string | null {
  const numeric = numericCell(value)
  if (numeric !== undefined) return numeric
  const label = cellText(value)
  return label.trim() === '' ? null : label
}

function sortRows(rows: readonly unknown[], sort: TableViewState['sort'], locale: string): readonly unknown[] {
  if (sort === null) return rows
  const collator = new Intl.Collator(locale)
  return rows.map((row) => ({ row, value: sortValue(cellAt(row, sort.key)) }))
    .sort(({ value: a }, { value: b }) => {
      if (a === b) return 0
      // Keep numeric values together and missing cells last in both directions.
      if (a === null || b === null) return a === null ? 1 : -1
      if (typeof a === 'number') return typeof b === 'number' ? (a - b) * sort.dir : -1
      if (typeof b === 'number') return 1
      return collator.compare(a, b) * sort.dir
    })
    .map(({ row }) => row)
}

function exportTable(scope: Scope, component: A2UIComponent, columns: Array<Record<string, unknown>>,
  rows: readonly unknown[], label?: string, dataset?: 'filtered'): ReturnType<typeof h> | null {
  return dataExport(scope, component,
    columns.map((column) => column.label === undefined ? String(column.key ?? '') : text(scope, column.label)),
    function* () {
      for (const row of rows) {
        yield columns.map(({ key }) => {
          const cell = cellAt(row, String(key ?? ''))
          return isJsonValue(cell) ? cell : null
        })
      }
    },
    { columnKeys: columns.map((column) => String(column.key ?? '')) },
    dataset, label,
  )
}

function formatCell(value: unknown, column: Record<string, unknown>, locale: string): string {
  if (value === undefined || value === null) return ''
  const format = typeof column.format === 'string' ? column.format : 'text'
  const numeric = numericCell(value)
  const decimals = typeof column.decimals === 'number' ? Math.max(0, Math.min(6, Math.trunc(column.decimals))) : undefined
  if (format === 'number' && numeric !== undefined) {
    try {
      return new Intl.NumberFormat(locale, { minimumFractionDigits: decimals ?? 0, maximumFractionDigits: decimals ?? 2 }).format(numeric)
    } catch {
      return String(numeric)
    }
  }
  if (format === 'percent' && numeric !== undefined) {
    try {
      return new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: decimals ?? 1, maximumFractionDigits: decimals ?? 1 }).format(numeric)
    } catch {
      return `${String(numeric)}%`
    }
  }
  if (format === 'currency' && numeric !== undefined) {
    const currency = typeof column.currency === 'string' ? column.currency.toUpperCase() : ''
    if (/^[A-Z]{3}$/u.test(currency)) {
      try {
        return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(numeric)
      } catch {
        return String(numeric)
      }
    }
  }
  if (format === 'date') {
    const parsed = parseDateValue(value)
    if (parsed !== undefined) {
      try {
        return new Intl.DateTimeFormat(locale, {
          dateStyle: 'medium',
          timeZone: parsed.calendarOnly ? 'UTC' : undefined,
        }).format(parsed.date)
      } catch {
        return String(value)
      }
    }
  }
  return cellText(value)
}

function TableControls({ scope, component, columns, rows, filters, state, update }: {
  scope: Scope
  component: A2UIComponent
  columns: Array<Record<string, unknown>>
  rows: readonly unknown[]
  filters: FilterSpec[]
  state: TableViewState
  update: (state: TableViewState) => void
}): ReturnType<typeof h> {
  const { t } = scope.view
  const { draft, applied } = state
  const controls = React.useRef<HTMLDivElement>(null)
  const [invalidRange, setInvalidRange] = React.useState(false)
  const edit = (next: TableCriteria): void => {
    setInvalidRange(false)
    update({ ...state, draft: next })
  }
  const setFilter = (column: string, patch: Partial<FilterValue>): void => {
    const next = new Map(draft.filters)
    const value = { ...(next.get(column) ?? EMPTY_FILTER), ...patch }
    if (value.choice === '' && value.min === '' && value.max === '') next.delete(column)
    else next.set(column, value)
    edit({ ...draft, filters: next })
  }
  const apply = (): void => {
    const invalid = Boolean(controls.current?.querySelector('input[type=number]:invalid'))
      || rangeBounds(filters, draft).some(({ min, max, value }) => (
        (value.min !== '' && min === undefined) || (value.max !== '' && max === undefined)
        || (min !== undefined && max !== undefined && min > max)
      ))
    setInvalidRange(invalid)
    if (!invalid) update({ ...state, applied: draft })
  }
  const applyOnEnter = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    apply()
  }
  return h('div', { ref: controls, className: 'a2ui-table-controls', role: 'group', 'aria-label': t('tableFilterControls') },
    component.search === true ? h('label', { className: 'a2ui-table-control' },
      h('span', null, t('tableSearch')),
      h('input', {
        type: 'search', value: draft.query, maxLength: 160, className: 'a2ui-input',
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => edit({ ...draft, query: event.currentTarget.value }),
        onKeyDown: applyOnEnter,
      }),
    ) : null,
    ...filters.map(({ column, kind }) => {
      const spec = columns.find(({ key }) => key === column)
      const label = spec?.label === undefined ? column : text(scope, spec.label)
      const value = draft.filters.get(column) ?? EMPTY_FILTER
      if (kind === 'category') {
        const choices = new Map<string, string>()
        for (const row of rows) {
          const cell = cellAt(row, column)
          const key = categoryKey(cell)
          if (key) choices.set(key, String(cell))
        }
        if (value.choice && !choices.has(value.choice)) choices.set(value.choice, value.choice.slice(2))
        const options: [string, string][] = [['', t('tableAnyValue')],
          ...[...choices].sort((a, b) => a[1].localeCompare(b[1], scope.view.locale))]
        return h(TableCategory, {
          key: column, label, options, value: value.choice,
          onChange: (choice: string) => setFilter(column, { choice }),
        })
      }
      return h('fieldset', { key: column, className: 'a2ui-table-range' },
        h('legend', null, label),
        ...(['min', 'max'] as const).map((bound) => h('label', { key: bound, className: 'a2ui-table-control' },
          h('span', null, t(bound === 'min' ? 'tableRangeMin' : 'tableRangeMax')),
          h('input', {
            className: 'a2ui-input', type: 'number', step: 'any', value: value[bound],
            'aria-label': `${label} — ${t(bound === 'min' ? 'tableRangeMin' : 'tableRangeMax')}`,
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => setFilter(column, { [bound]: event.currentTarget.value }),
            onKeyDown: applyOnEnter,
          }),
        )),
      )
    }),
    h('button', { type: 'button', className: 'a2ui-btn a2ui-btn-primary a2ui-table-search', onClick: apply }, t('tableApplyFilters')),
    draft.query || applied.query || draft.filters.size > 0 || applied.filters.size > 0 || invalidRange ? h('button', {
      type: 'button', className: 'a2ui-btn a2ui-btn-borderless',
      onClick: () => {
        controls.current?.querySelector<HTMLButtonElement>('.a2ui-table-search')?.focus()
        // A partially typed number can have a visible edit even when its DOM value is empty.
        controls.current?.querySelectorAll<HTMLInputElement>('input[type=number]:invalid').forEach((input) => {
          input.value = ''
        })
        setInvalidRange(false)
        update({ ...state, draft: EMPTY_CRITERIA, applied: EMPTY_CRITERIA })
      },
    }, t('tableResetFilters')) : null,
    invalidRange ? h('p', { className: 'a2ui-caption a2ui-error a2ui-table-filter-error', role: 'alert' }, t('tableInvalidRange')) : null,
  )
}

export function TableView({ scope, component }: { scope: Scope; component: A2UIComponent }): ReturnType<typeof h> {
  const view = scope.view
  const columns = React.useMemo(
    () => (Array.isArray(component.columns) ? component.columns : []).slice(0, 24) as Array<Record<string, unknown>>,
    [component.columns],
  )
  const arrayRows = component.rowFormat === 'array'
    ? resolveArrayTableRows(component, resolveContext(scope), '/rows')
    : undefined
  const rowsValue = arrayRows === undefined ? anyValue(scope, component.rows) : undefined
  const compactRows = arrayRows?.kind === 'ready' ? arrayRows.value : undefined
  const sourceRows = React.useMemo(() => {
    if (compactRows === undefined) return Array.isArray(rowsValue) ? rowsValue : EMPTY_ROWS
    const keys = columns.map(({ key }) => String(key))
    return compactRows.map((row) => Object.fromEntries(keys.map((key, index) => [key, row[index]])))
  }, [columns, compactRows, rowsValue])
  const totalRows = sourceRows.length
  const rows = React.useMemo(() => sourceRows.slice(0, LIMITS.maxTableRows), [sourceRows])
  const truncated = totalRows > rows.length
  const filters = Array.isArray(component.filters) ? component.filters as unknown as FilterSpec[] : EMPTY_FILTERS
  const canFilter = !view.streaming && (component.search === true || filters.length > 0)
  const instance = scope.instanceKey ?? component.id
  const [stored, setStored] = React.useState(() => view.readTableState?.(instance) ?? EMPTY_STATE)
  const state = view.streaming ? EMPTY_STATE : stored
  const update = (next: TableViewState): void => {
    if (view.streaming) return
    view.writeTableState?.(instance, next)
    setStored(next)
  }
  const sort = columns.some((column) => column.key === state.sort?.key) ? state.sort : null
  const toggleSort = (key: string): void => {
    const next = sort?.key !== key ? { key, dir: 1 as const } : sort.dir === 1 ? { key, dir: -1 as const } : null
    update({ ...state, sort: next })
  }

  const { applied, expanded } = state
  const filteredRows = React.useMemo(() => {
    if (!canFilter) return rows
    const terms = component.search === true ? searchText(applied.query).trim().split(/\s+/u).filter(Boolean) : []
    const bounds = rangeBounds(filters, applied)
    const categories = filters.flatMap(({ column, kind }) => {
      const choice = applied.filters.get(column)?.choice
      return kind === 'category' && choice ? [{ column, choice }] : []
    })
    if (terms.length === 0 && categories.length === 0 && bounds.length === 0) return rows
    return rows.filter((row) => {
      if (!categories.every(({ column, choice }) => categoryKey(cellAt(row, column)) === choice)) return false
      if (!bounds.every(({ column, min, max }) => {
        const number = numericCell(cellAt(row, column))
        return number !== undefined && (min === undefined || number >= min) && (max === undefined || number <= max)
      })) return false
      if (terms.length === 0) return true
      const searchable = columns.map(({ key }) => searchText(cellAt(row, String(key ?? ''))))
      return terms.every((term) => searchable.some((cell) => cell.includes(term)))
    })
  }, [canFilter, rows, filters, columns, applied, component.search])
  const sortedRows = React.useMemo(() => sortRows(filteredRows, sort, view.locale), [filteredRows, sort, view.locale])
  const visible = expanded ? sortedRows : sortedRows.slice(0, 40)
  const showRows = view.t(truncated ? 'tableShowAvailable' : 'showAll')
  const caption = component.caption === undefined ? null : h('p', { className: 'a2ui-caption' }, text(scope, component.caption))
  if (rows.length === 0) {
    const invalidRows = arrayRows?.kind === 'invalid' || (arrayRows?.kind === 'pending' && !view.streaming)
    return h('div', { className: 'a2ui-stack' }, caption,
      h('p', { className: 'a2ui-caption' }, view.t(invalidRows ? 'tableInvalidRows' : 'tableEmpty')))
  }
  return h(
    'div',
    { className: 'a2ui-stack' },
    caption,
    canFilter ? h(TableControls, { scope, component, columns, rows, filters, state, update }) : null,
    canFilter ? h('p', { className: 'a2ui-caption', role: 'status' },
      view.t('tableMatching').replace('{matches}', String(filteredRows.length))
        .replace('{limit}', String(rows.length)).replace('{total}', String(totalRows)),
    ) : truncated ? h('p', { className: 'a2ui-caption' },
      view.t('tableRowLimit').replace('{limit}', String(rows.length)).replace('{total}', String(totalRows)),
    ) : null,
    sortedRows.length === 0 ? h('p', { className: 'a2ui-caption' }, view.t('tableNoMatches')) : null,
    h(
      'div',
      { className: 'a2ui-table-wrap', style: typeof component.height === 'number' ? { maxHeight: `${component.height}px` } : undefined },
      h(
        'table',
        { className: 'a2ui-table' },
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            ...columns.map((column, index) => {
              const key = typeof column.key === 'string' ? column.key : ''
              const active = sort?.key === key ? sort.dir : undefined
              return h(
                'th',
                {
                  key: `h${index}`,
                  scope: 'col',
                  'aria-sort': active === undefined ? 'none' : active === 1 ? 'ascending' : 'descending',
                  style: {
                    textAlign: column.align === 'end' ? 'right' : column.align === 'center' ? 'center' : 'left',
                    ...(typeof column.width === 'number' ? { minWidth: `${Math.max(24, Math.min(800, column.width))}px` } : {}),
                  },
                },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'a2ui-th-sort',
                    onClick: key === '' ? undefined : () => toggleSort(key),
                    title: view.t('sortHint'),
                  },
                  column.label === undefined ? String(column.key ?? '') : text(scope, column.label),
                  active === undefined ? null : h('span', { className: 'a2ui-th-arrow', 'aria-hidden': true }, active === 1 ? '▲' : '▼'),
                ),
              )
            }),
          ),
        ),
        h(
          'tbody',
          null,
          ...visible.map((row, rowIndex) => {
            return h(
              'tr',
              { key: `r${rowIndex}` },
              ...columns.map((column, columnIndex) => {
                const key = typeof column.key === 'string' ? column.key : ''
                const value = cellAt(row, key)
                const isNumeric = typeof value === 'number' || column.format === 'number' || column.format === 'currency' || column.format === 'percent'
                return h(
                  'td',
                  { key: `c${columnIndex}`, className: isNumeric ? 'a2ui-num' : undefined, style: { textAlign: column.align === 'end' ? 'right' : column.align === 'center' ? 'center' : 'left' } },
                  formatCell(value, column, view.locale),
                )
              }),
            )
          }),
        ),
      ),
    ),
    sortedRows.length > 40
      ? h('button', { type: 'button', className: 'a2ui-btn a2ui-btn-borderless', onClick: () => update({ ...state, expanded: !expanded }) }, expanded ? view.t('showLess') : `${showRows} (${sortedRows.length})`)
      : null,
    canFilter ? h('div', { className: 'a2ui-table-exports' },
      exportTable(scope, component, columns, sourceRows, view.t('exportTableAll')),
      exportTable(scope, component, columns, sortedRows, undefined, 'filtered'),
    ) : exportTable(scope, component, columns, sourceRows),
  )
}
