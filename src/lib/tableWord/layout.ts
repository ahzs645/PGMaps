import type { SavedContents } from '@/lib/documentContents/savedContents'

export interface WordField<Row> {
  id: string
  label: string
  value: (row: Row) => unknown
}

/** A source can supply a review form. Omitted fields are still available in the column chooser. */
export interface WordTableOptions<Row> {
  title?: string
  thumbnail?: (row: Row) => string | undefined
  fields?: readonly { id: string; heading?: string; width?: number; value?: (row: Row) => unknown }[]
  blankColumns?: readonly string[]
  rowsPerPage?: number
}

export interface WordColumn {
  key: string
  label: string
  heading: string
  width: number
  enabled: boolean
  kind: 'field' | 'thumbnail' | 'blank'
  read?: (index: number) => unknown
}

export type WordLayout = { columns: WordColumn[]; rowsPerPage: number }
export const PAGE_SIZES = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20]

export function blankColumn(key: string, heading: string): WordColumn {
  return { key, label: 'Blank column', heading, width: 1, enabled: true, kind: 'blank' }
}

export function wordLayout<Row>(
  rows: readonly Row[],
  fields: readonly WordField<Row>[],
  options: WordTableOptions<Row> = {},
): WordLayout {
  const columns: WordColumn[] = []
  const thumbnail = options.thumbnail
  if (thumbnail) {
    columns.push({
      key: 'thumbnail',
      kind: 'thumbnail',
      label: 'Thumbnail',
      heading: 'Thumbnail',
      width: 2.4,
      enabled: true,
      read: (index) => thumbnail(rows[index]),
    })
  }
  const remaining = new Map(fields.map((field) => [field.id, field]))
  // A preset cannot bring back a column the user hid in the table.
  const selected: NonNullable<WordTableOptions<Row>['fields']> = options.fields ?? fields
  for (const spec of selected) {
    const field = remaining.get(spec.id)
    if (!field) continue
    const value = spec.value ?? field.value
    columns.push({
      key: 'field:' + spec.id,
      kind: 'field',
      label: field.label,
      heading: spec.heading || field.label,
      width: spec.width ?? 1,
      enabled: true,
      read: (index) => value(rows[index]),
    })
    remaining.delete(spec.id)
  }
  const fallback = !columns.some((column) => column.kind === 'field')
  for (const field of remaining.values()) {
    columns.push({
      key: 'field:' + field.id,
      kind: 'field',
      label: field.label,
      heading: field.label,
      width: 1,
      enabled: fallback,
      read: (index) => field.value(rows[index]),
    })
  }
  options.blankColumns?.forEach((name, i) => columns.push(blankColumn('blank:' + i, name)))
  const size = options.rowsPerPage
  return { columns, rowsPerPage: size && PAGE_SIZES.includes(size) ? size : thumbnail ? 3 : 12 }
}

/** Only layout choices are stored. Never serialize a row, an image URL or the collection title. */
export function layoutSettings({ columns, rowsPerPage }: WordLayout) {
  const states: Record<string, string> = { rows: String(rowsPerPage) }
  for (const column of columns) {
    states[column.key] = column.enabled ? 'on' : 'off'
    if (column.kind === 'blank' || column.heading !== column.label) {
      states['heading:' + column.key] = column.heading.trim() || column.label
    }
  }
  return { states, order: columns.map((column) => column.key) }
}

export function restoreLayout(defaults: WordLayout, { states, order }: SavedContents) {
  const available = new Map(defaults.columns.filter((c) => c.kind !== 'blank').map((c) => [c.key, c]))
  const columns: WordColumn[] = []
  let missing = 0
  for (const key of new Set(order)) {
    const heading = states['heading:' + key]
    const column = key.startsWith('blank:') ? blankColumn(key, heading || 'Notes') : available.get(key)
    if (!column) {
      if (states[key] === 'on') missing++
      continue
    }
    columns.push({ ...column, heading: heading || column.label, enabled: states[key] === 'on' })
    available.delete(key)
  }
  for (const column of available.values()) columns.push({ ...column, enabled: false })
  const size = Number(states.rows)
  return { layout: { columns, rowsPerPage: PAGE_SIZES.includes(size) ? size : defaults.rowsPerPage }, missing }
}
