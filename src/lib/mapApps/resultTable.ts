import { foodPeriod, foodStats, type MapColours } from './colours'
import type { Place } from './places'
import { featuresBounds, type ViewportBounds } from '../featureBounds'
import { orderRows, rowsInView, searchRows, type MapFeatureTableSortDirection } from './table'

export type ResultColumn = { id: string; label: string; width: number; numeric?: boolean }
export type Cell = string | number | null
export interface ResultRow {
  place: Place
  color?: string
  cells: Cell[]
  /** A reason for a missing value, for display only. The raw cell stays null. */
  missing?: Readonly<Record<string, string>>
}
const noInspection = { violations: 'No inspection', critical: 'No inspection' }
export type ResultSort = { index: number; direction: MapFeatureTableSortDirection }
export function resultTable(places: Place[], domain: Place[], colours?: MapColours) {
  const layers = [...new Set(places.map((place) => place.layer))]
  // An all-history chart has its own measurement and date range. Never
  // label a twelve-month count with that chart's all-history heading.
  const period =
    colours?.bands && places.length && places.every((place) => place.layer === 'Food') ? foodPeriod(domain) : undefined
  const coordinates = places.some((p) => p.geometry?.type === 'Point')
  const columns: ResultColumn[] = [{ id: 'name', label: 'Name', width: 136 }]
  const metric = colours && !period && !['Map layers', 'Layer', ...layers].includes(colours.title)
  if (metric)
    columns.push({
      id: 'measure',
      label: [colours.title, colours.unit].filter(Boolean).join(' · '),
      width: 156,
      numeric: !!colours.measurement,
    })
  if (period)
    columns.push(
      { id: 'violations', label: 'Violations', width: 104, numeric: true },
      { id: 'critical', label: 'Critical', width: 78, numeric: true },
      { id: 'inspections', label: 'Inspections', width: 94, numeric: true },
      { id: 'last-inspection', label: 'Last inspection', width: 106 },
      { id: 'hazard-rating', label: 'Hazard rating', width: 144 },
    )
  if (layers.length > 1) columns.push({ id: 'layer', label: 'Layer', width: 148 })
  const extra: (ResultColumn & { read(p: Place): Cell })[] = []
  if (places.some((p) => p.facts?.charger))
    extra.push(
      { id: 'fast', label: 'Fast', width: 90, numeric: true, read: (p) => p.facts?.charger?.fast ?? null },
      { id: 'level-2', label: 'Level 2', width: 102, numeric: true, read: (p) => p.facts?.charger?.level2 ?? null },
      {
        id: 'connectors',
        label: 'Connectors',
        width: 188,
        read: (p) => p.facts?.charger?.connectors.join(', ') || null,
      },
    )
  if (places.some((p) => p.facts?.day))
    extra.push({ id: 'date', label: 'Date', width: 130, read: (p) => p.facts?.day ?? null })
  if (places.some((p) => p.facts?.stop))
    extra.push({ id: 'stop-id', label: 'Stop ID', width: 118, read: (p) => p.facts?.stop ?? null })
  if (places.some((p) => p.facts?.route))
    extra.push({ id: 'route', label: 'Route', width: 120, read: (p) => p.facts?.route ?? null })
  if (places.some((p) => p.facts?.station))
    extra.push({ id: 'network', label: 'Network', width: 126, read: (p) => p.facts?.station?.network ?? null })
  columns.push(...extra)
  columns.push({ id: 'details', label: 'Details', width: 268 })
  if (coordinates)
    columns.push(
      { id: 'latitude', label: 'Latitude', width: 96, numeric: true },
      { id: 'longitude', label: 'Longitude', width: 104, numeric: true },
    )
  const rows = places.map((place, index) => {
    const cells: Cell[] = [place.title]
    let missing: ResultRow['missing']
    if (metric) {
      const value = colours.measurement?.(place)
      cells.push(
        colours.measurement ? (value != null && Number.isFinite(value) ? value : null) : colours.describe(place),
      )
    }
    if (period) {
      const { total, inspectionCount, critical, last } = foodStats(place, period)
      if (place.facts?.inspections && !inspectionCount) missing = noInspection
      const date =
        last &&
        [
          last.getFullYear(),
          String(last.getMonth() + 1).padStart(2, '0'),
          String(last.getDate()).padStart(2, '0'),
        ].join('-')
      cells.push(
        inspectionCount ? total : null,
        inspectionCount ? critical : null,
        place.facts?.inspections ? inspectionCount : null,
        date ?? null,
        place.dining?.rating ?? null,
      )
    }
    if (layers.length > 1) cells.push(place.layer)
    for (const field of extra) cells.push(field.read(place))
    cells.push(place.detail.join(' · ') || null)
    if (coordinates) {
      const coords = place.geometry?.type === 'Point' ? place.geometry.coordinates : undefined
      cells.push(coords?.[1] ?? null, coords?.[0] ?? null)
    }
    return { place, cells, missing, color: colours?.keys[index]?.color ?? place.color }
  })
  return { columns, layers, rows }
}

export type ResultTableData = ReturnType<typeof resultTable>

/** Keep cell indices, layers, and the original classification window when
 * changing extent. Search, statistics and both exports use these same rows. */
export function tableInView(table: ResultTableData, bounds: ViewportBounds): ResultTableData {
  const rows = rowsInView(table.rows, bounds, {
    getRowBounds: ({ place }) => (place.geometry ? featuresBounds([{ geometry: place.geometry }]) : null),
  })
  return { ...table, rows }
}
export type TableLayout = { hidden: string[]; first?: string }
export const allColumns: TableLayout = { hidden: [] }

/** Keep source cell indices when projecting a view. The name stays pinned and
 * new columns from another metric stay available even in an older layout. */
export function displayedColumns(table: ResultTableData, layout: TableLayout = allColumns) {
  const columns = table.columns
    .map((column, index) => ({ ...column, index }))
    .filter((c) => c.index === 0 || !layout.hidden.includes(c.id))
  const first = columns.findIndex((c) => c.id === layout.first)
  if (first > 1) columns.splice(1, 0, ...columns.splice(first, 1))
  return columns
}
export type DisplayedColumns = ReturnType<typeof displayedColumns>

export function resultSearchIndex(table: ResultTableData, columns: DisplayedColumns) {
  return table.rows.map(({ cells }) =>
    columns
      .map((c) => cells[c.index])
      .join(' ')
      .toLowerCase(),
  )
}

export function tableSelection(
  table: ResultTableData,
  query: string,
  layer: string,
  sort?: ResultSort,
  columns = displayedColumns(table),
  index?: string[],
) {
  const matches = query.trim() ? searchRows(table.rows, index ?? resultSearchIndex(table, columns), query) : table.rows
  const rows = layer ? matches.filter((row) => row.place.layer === layer) : matches
  if (!sort || !columns.some((c) => c.index === sort.index)) return rows
  return orderRows(rows, (row) => row.cells[sort.index] ?? null, sort.direction)
}
