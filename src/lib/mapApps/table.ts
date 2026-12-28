import { boundsOverlap, type ViewportBounds } from '../featureBounds'

export type MapFeatureTableSortDirection = 'asc' | 'desc'

/** Visible rows use the map's geographic extent. A trail or area can reach
 * the view even if its centre lies outside. Rows without a location stay in All. */
export function rowsInView<T>(
  rows: T[],
  bounds: ViewportBounds,
  source: {
    getRowBounds?: (row: T) => ViewportBounds | null
    getRowCenter?: (row: T) => [number, number] | null
  },
) {
  return rows.filter((row) => {
    const box = source.getRowBounds?.(row)
    if (box) return boundsOverlap(box, bounds)
    const center = source.getRowCenter?.(row)
    return !!center && boundsOverlap([center[0], center[1], center[0], center[1]], bounds)
  })
}

/** A header click steps through ascending, descending and unsorted. */
export function nextSortDirection(current: MapFeatureTableSortDirection | null): MapFeatureTableSortDirection | null {
  return current === null ? 'asc' : current === 'asc' ? 'desc' : null
}

/** Every whitespace-separated term must appear somewhere in the row. */
export function searchRows<TRow>(rows: TRow[], index: readonly string[], query: string): TRow[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (terms.length === 0) return rows
  return rows.filter((_, position) => {
    const text = index[position]
    return terms.every((term) => text.includes(term))
  })
}

export function compareSortValues(a: number | string | null, b: number | string | null): number {
  if (a === b) return 0
  if (a === null) return 1
  if (b === null) return -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b), undefined, { numeric: true })
}

/** Stable sort; empty cells stay at the bottom in both directions. */
export function orderRows<TRow>(
  rows: readonly TRow[],
  valueOf: (row: TRow) => number | string | null,
  direction: MapFeatureTableSortDirection,
): TRow[] {
  const keyed = rows.map((row, index) => ({ row, index, value: valueOf(row) }))
  keyed.sort((a, b) => {
    if (a.value === null || b.value === null) return compareSortValues(a.value, b.value) || a.index - b.index
    const order = compareSortValues(a.value, b.value)
    return (direction === 'asc' ? order : -order) || a.index - b.index
  })
  return keyed.map((entry) => entry.row)
}

/** The web and native exporters use the same sheet name and column sizing. */
export function workbookSheetName(name: string) {
  const safe = Array.from(name.replace(/[\\/?*[\]:]/g, ' '), (char) => (char.charCodeAt(0) < 32 ? ' ' : char))
    .join('')
    .trim()
  return (
    safe
      .slice(0, 31)
      .replace(/[\ud800-\udbff]$/, '')
      .replace(/^'+|'+$/g, '')
      .trim() || 'Table'
  )
}

export function workbookColumnWidth(pixels: number) {
  return Math.min(60, Math.max(10, Math.round(pixels / 7)))
}
