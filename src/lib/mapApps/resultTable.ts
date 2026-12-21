import { CLUSTER_LABELS } from '../../maps/scorebuilder/lib/spatialPatternView'
import { geometrySymbol, type LegendSymbol } from './legend'
import { foodPeriod, foodStats, type MapColours } from './colours'
import type { Place } from './places'
import { foodRating } from './foodView'
import { featuresBounds, type ViewportBounds } from '../featureBounds'
import { orderRows, rowsInView, searchRows, type MapFeatureTableSortDirection } from './table'

export type ResultColumn = { id: string; label: string; width: number; numeric?: boolean }
export type Cell = string | number | null
export interface ResultRow {
  place: Place
  color?: string
  band?: string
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
      label: [colours.measurementLabel, colours.unit].filter(Boolean).join(' · '),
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
  if (places.some((p) => p.facts?.icbc))
    extra.push(
      { id: 'crashCount', label: 'Crashes', width: 104, numeric: true, read: (p) => p.facts?.icbc?.count ?? null },
      { id: 'crashType', label: 'Crash type', width: 156, read: (p) => p.facts?.icbc?.dataset || null },
      { id: 'municipality', label: 'Municipality', width: 168, read: (p) => p.facts?.icbc?.municipality || null },
      { id: 'matchedTo', label: 'Matched to', width: 218, read: (p) => p.facts?.icbc?.match || null },
    )
  if (places.some((p) => p.facts?.wars))
    extra.push(
      { id: 'animals', label: 'Animals', width: 100, numeric: true, read: (p) => p.facts?.wars?.quantity ?? null },
      { id: 'year', label: 'Year', width: 88, numeric: true, read: (p) => p.facts?.wars?.year ?? null },
    )
  if (places.some((p) => p.facts?.monitoring))
    extra.push(
      { id: 'monitoring-id', label: 'Location ID', width: 116, read: (p) => p.facts?.monitoring?.id || null },
      { id: 'monitoring-type', label: 'Type', width: 168, read: (p) => p.facts?.monitoring?.type || null },
      {
        id: 'monitoring-permits',
        label: 'Authorizations',
        width: 148,
        read: (p) => p.facts?.monitoring?.permits || null,
      },
      { id: 'monitoring-holders', label: 'Holder', width: 240, read: (p) => p.facts?.monitoring?.holders || null },
      {
        id: 'monitoring-latest',
        label: 'Latest field visit',
        width: 156,
        read: (p) => p.facts?.monitoring?.latest || null,
      },
      {
        id: 'monitoring-visits',
        label: 'Field visits',
        width: 112,
        numeric: true,
        read: (p) => p.facts?.monitoring?.visits ?? null,
      },
      {
        id: 'monitoring-observations',
        label: 'Observations',
        width: 128,
        numeric: true,
        read: (p) => p.facts?.monitoring?.observations ?? null,
      },
      {
        id: 'monitoring-established',
        label: 'Established',
        width: 122,
        read: (p) => p.facts?.monitoring?.established || null,
      },
      { id: 'monitoring-closed', label: 'Closed', width: 122, read: (p) => p.facts?.monitoring?.closed || null },
      {
        id: 'monitoring-watershed',
        label: 'Watershed group',
        width: 188,
        read: (p) => p.facts?.monitoring?.watershed || null,
      },
    )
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
  const cluster = places.find((p) => p.facts?.lab?.cluster)?.facts?.lab?.cluster
  if (cluster)
    extra.push(
      {
        id: 'lab-cluster',
        label: 'PGMaps cluster · ' + cluster.variable,
        width: 190,
        read: (p) => CLUSTER_LABELS[p.facts?.lab?.cluster?.classification ?? 'none'],
      },
      {
        id: 'lab-local-i',
        label: 'Local Moran I',
        width: 135,
        numeric: true,
        read: (p) => p.facts?.lab?.cluster?.localI ?? null,
      },
      {
        id: 'lab-local-p',
        label: 'Permutation p',
        width: 135,
        numeric: true,
        read: (p) => p.facts?.lab?.cluster?.p ?? null,
      },
    )
  const pair = places.find((p) => p.facts?.lab?.kind === 'correlate')?.facts?.lab
  if (pair) {
    const axis = pair.axis
    extra.push(
      {
        id: axis ? 'lab-x' : 'peopleDensity',
        label: axis ? [axis.x, axis.unit].filter(Boolean).join(' · ') : 'People / km²',
        width: 145,
        numeric: true,
        read: (p) => p.facts?.lab?.value ?? null,
      },
      {
        id: axis ? 'lab-y' : 'crimeDensity',
        label: axis ? [axis.y, axis.yUnit].filter(Boolean).join(' · ') : 'Crimes / km²',
        width: 145,
        numeric: true,
        read: (p) => p.facts?.lab?.y ?? null,
      },
    )
  }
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
        foodRating(place),
      )
    }
    if (layers.length > 1) cells.push(place.layer)
    for (const field of extra) cells.push(field.read(place))
    cells.push(place.detail.join(' · ') || null)
    if (coordinates) {
      const coords = place.geometry?.type === 'Point' ? place.geometry.coordinates : undefined
      cells.push(coords?.[1] ?? null, coords?.[0] ?? null)
    }
    return {
      place,
      cells,
      missing,
      band: colours?.keys[index]?.label,
      color: colours?.keys[index]?.color ?? place.color,
    }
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

export type TableSource = {
  label: string
  kind: 'layer' | 'band'
  count: number
  color?: string
  symbol?: LegendSymbol
}

/** Keep source choices available even after panning to an empty extent.
 * Counts follow the extent, independently of the two search boxes. */
export function tableSources(table: ResultTableData, colours?: MapColours) {
  const layers = new Map<string, TableSource>(table.layers.map((label) => [label, { label, kind: 'layer', count: 0 }]))
  const bands = new Map<string, TableSource>()
  if (colours && colours.bins.length > 1 && colours.bins.some((bin) => !layers.has(bin.label))) {
    for (const { label, color, symbol } of colours.bins)
      bands.set(label, { label, color, symbol, count: 0, kind: 'band' })
  }
  for (const row of table.rows) {
    const layer = layers.get(row.place.layer)
    if (layer) {
      const symbol = geometrySymbol(row.place.geometry?.type)
      if (layer.count === 0) {
        layer.color = row.color
        layer.symbol = symbol
      } else {
        if (layer.color !== row.color) layer.color = undefined
        if (layer.symbol !== symbol) layer.symbol = undefined
      }
      layer.count++
    }
    const band = row.band && bands.get(row.band)
    if (band) band.count++
  }
  return [...(layers.size > 1 ? layers.values() : []), ...bands.values()]
}

export function tableSelection(
  table: ResultTableData,
  query: string,
  layer: string | Pick<TableSource, 'kind' | 'label'>,
  sort?: ResultSort,
  columns = displayedColumns(table),
  index?: string[],
) {
  const matches = query.trim() ? searchRows(table.rows, index ?? resultSearchIndex(table, columns), query) : table.rows
  const name = typeof layer === 'string' ? layer : layer.label
  const band = typeof layer !== 'string' && layer.kind === 'band'
  const rows = name ? matches.filter((row) => (band ? row.band : row.place.layer) === name) : matches
  if (!sort || !columns.some((c) => c.index === sort.index)) return rows
  return orderRows(rows, (row) => row.cells[sort.index] ?? null, sort.direction)
}
