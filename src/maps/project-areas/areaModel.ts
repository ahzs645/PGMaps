/**
 * Rows, search, filters, figures and links of an `area-explorer-v1` level. The map, the sidebar, the
 * list and the table all read the rows `filterAreaRows` returns, so they never disagree.
 *
 * No DOM and no network.
 */
import type { Feature, FeatureCollection, Geometry, Position } from 'geojson'

import { DEFAULT_LOCALE } from '@/lib/format'
import type {
  AreaExplorerColourDef,
  AreaExplorerDrillDef,
  AreaExplorerFieldDef,
  AreaExplorerFormat,
  AreaExplorerHatchDef,
  AreaExplorerLevelDef,
  AreaExplorerSummaryDef,
} from '@/lib/projectAreaExplorer'

export type Bounds = [west: number, south: number, east: number, north: number]

export interface AreaRow {
  id: string
  name: string
  properties: Record<string, unknown>
  bounds: Bounds
  centre: [number, number]
}

export interface AreaFilterState {
  query: string
  /** A chosen value per filter property; absent or null is every value. */
  filters: Readonly<Record<string, string | null>>
  /** Class values switched off in the legend, for the colouring shown. */
  hidden: ReadonlySet<string>
  colour: AreaExplorerColourDef
  /** Rows opened from another level's area: only those whose `property` equals `value`. */
  drill?: { property: string; value: string } | null
}

function positions(geometry: Geometry | null): Position[] {
  if (!geometry) return []
  switch (geometry.type) {
    case 'Polygon':
      return geometry.coordinates.flat()
    case 'MultiPolygon':
      return geometry.coordinates.flat(2)
    default:
      return []
  }
}

export function boundsOf(geometry: Geometry | null): Bounds | null {
  let west = Infinity,
    south = Infinity,
    east = -Infinity,
    north = -Infinity
  for (const [x, y] of positions(geometry)) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    if (x < west) west = x
    if (x > east) east = x
    if (y < south) south = y
    if (y > north) north = y
  }
  return west <= east && south <= north ? [west, south, east, north] : null
}

/** One row per polygon with an id, the first of a repeated id kept. */
export function areaRows(collection: FeatureCollection, level: AreaExplorerLevelDef): AreaRow[] {
  const rows: AreaRow[] = []
  const seen = new Set<string>()
  for (const feature of collection.features as Feature[]) {
    const properties = (feature.properties ?? {}) as Record<string, unknown>
    const raw = properties[level.idProperty]
    if (raw == null || raw === '') continue
    const id = String(raw)
    const bounds = boundsOf(feature.geometry)
    if (seen.has(id) || !bounds) continue
    seen.add(id)
    const name = properties[level.nameProperty]
    rows.push({
      id,
      name: name == null || name === '' ? id : String(name),
      properties,
      bounds,
      centre: [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2],
    })
  }
  return rows
}

/** The class a row's colouring puts it in; `null` for a value no class names. */
export function classOf(row: AreaRow, colour: AreaExplorerColourDef) {
  const value = row.properties[colour.property]
  return colour.classes.find((c) => c.value === String(value ?? '')) ?? null
}

/** Whether a colouring's hatch marks the row: every field it names is a number of at least its `min`. */
export function isHatched(row: AreaRow, hatch: AreaExplorerHatchDef) {
  return hatch.where.every(({ property, min }) => {
    const value = row.properties[property]
    return typeof value === 'number' && value >= min
  })
}

/** Lower case with accents and the forms of dash folded, so "peace liard" finds "Peace - Liard". */
export function foldText(value: string) {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[\s\-‐-―_/·]+/g, ' ')
    .trim()
}

/** A value's words: an array's items, an object's values (a flight's year and project), else its text. */
function words(value: unknown): string {
  if (value == null) return ''
  if (Array.isArray(value)) return value.map(words).join(' ')
  if (typeof value === 'object') return Object.values(value).map(words).join(' ')
  return String(value)
}

function searchText(row: AreaRow, properties: readonly string[]) {
  return foldText([row.name, ...properties.map((key) => words(row.properties[key]))].join(' '))
}

/** The rows a level shows after its search, filters, hidden classes and drill. */
export function filterAreaRows(rows: readonly AreaRow[], level: AreaExplorerLevelDef, state: AreaFilterState) {
  const words = foldText(state.query).split(' ').filter(Boolean)
  return rows.filter((row) => {
    if (state.drill && String(row.properties[state.drill.property] ?? '') !== state.drill.value) return false
    for (const [property, value] of Object.entries(state.filters))
      if (value != null && String(row.properties[property] ?? '') !== value) return false
    if (state.hidden.size) {
      const shown = classOf(row, state.colour)
      if (state.hidden.has(shown ? shown.value : OTHER_CLASS)) return false
    }
    if (!words.length) return true
    const haystack = searchText(row, level.search.properties)
    return words.every((word) => haystack.includes(word))
  })
}

/** The drilled level's rows inside one area of this level. */
export function drilledRows(rows: readonly AreaRow[], drill: AreaExplorerDrillDef, area: AreaRow) {
  const value = String(area.properties[drill.value] ?? '')
  return rows.filter((row) => String(row.properties[drill.property] ?? '') === value)
}

/** The legend key for rows no class names. */
export const OTHER_CLASS = '\u0000other'

export function sortAreaRows(rows: readonly AreaRow[], sort: AreaExplorerLevelDef['sort']) {
  const sign = sort.direction === 'desc' ? -1 : 1
  return [...rows].sort((a, b) => {
    const x = a.properties[sort.property],
      y = b.properties[sort.property]
    const missingX = x == null || x === '',
      missingY = y == null || y === ''
    if (missingX || missingY) return missingX === missingY ? a.name.localeCompare(b.name) : missingX ? 1 : -1
    const order =
      typeof x === 'number' && typeof y === 'number'
        ? x - y
        : String(x).localeCompare(String(y), DEFAULT_LOCALE, { numeric: true })
    return order * sign || a.name.localeCompare(b.name)
  })
}

/** How many of `rows` each class holds, and how many no class names. */
export function classCounts(rows: readonly AreaRow[], colour: AreaExplorerColourDef) {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const key = classOf(row, colour)?.value ?? OTHER_CLASS
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

/** A filter's choices: the field's distinct values, in order. */
export function distinctValues(rows: readonly AreaRow[], property: string) {
  const values = new Set<string>()
  for (const row of rows) {
    const value = row.properties[property]
    if (value != null && value !== '') values.add(String(value))
  }
  return [...values].sort((a, b) => a.localeCompare(b, DEFAULT_LOCALE))
}

const formatters = new Map<number, Intl.NumberFormat>()
function numberText(value: number, digits: number) {
  let formatter = formatters.get(digits)
  if (!formatter) {
    formatter = new Intl.NumberFormat(DEFAULT_LOCALE, { minimumFractionDigits: digits, maximumFractionDigits: digits })
    formatters.set(digits, formatter)
  }
  return formatter.format(value)
}

/** A value as the table's cell and the card print it; `''` when there is none. */
export function formatValue(value: unknown, format: AreaExplorerFormat): string {
  if (value == null || value === '') return ''
  if (Array.isArray(value))
    return value.map((item) => formatValue(item, format === 'years' ? 'year' : format)).join(', ')
  const number = typeof value === 'number' ? value : Number.NaN
  switch (format) {
    case 'percent':
      return Number.isFinite(number) ? `${numberText(number, 1)}%` : String(value)
    case 'hectares':
      // Native Intl and browsers can disagree on exact half-hectare ties.
      return Number.isFinite(number) ? `${numberText(Math.round(number), 0)} ha` : String(value)
    case 'number':
      return Number.isFinite(number) ? numberText(number, Number.isInteger(number) ? 0 : 1) : String(value)
    case 'year':
    case 'years':
      return String(value)
    default:
      return String(value)
  }
}

/** A field as the card prints it, a count with what it is counted from; `''` when there is none. */
export function cardValue(row: AreaRow, field: AreaExplorerFieldDef): string {
  const value = formatValue(row.properties[field.property], field.format)
  const total = field.of ? formatValue(row.properties[field.of], field.format) : ''
  return value && total ? `${value} of ${total}` : value
}

/**
 * A field's total, or `null` when there are rows and none holds a number for it. A package can name a
 * field its data file does not have yet (a kept copy of the file is served for one visit after an
 * update): that is an unknown figure, never zero.
 */
function sumOf(rows: readonly AreaRow[], property: string): number | null {
  // Compensate for floating-point loss when adding hundreds of decimal
  // areas. Sorting the same rows should not change the last displayed digit.
  let total = 0
  let correction = 0
  let held = rows.length === 0
  for (const row of rows) {
    const value = row.properties[property]
    if (typeof value !== 'number' || !Number.isFinite(value)) continue
    held = true
    const addend = value - correction
    const next = total + addend
    correction = next - total - addend
    total = next
  }
  return held ? total : null
}

/** A ratio figure as a percentage, for its bar; `null` when there is nothing to divide. */
export function summaryShare(
  rows: readonly AreaRow[],
  def: Extract<AreaExplorerSummaryDef, { metric: 'ratio' }>,
): number | null {
  const numerator = sumOf(rows, def.numerator)
  const denominator = sumOf(rows, def.denominator)
  return numerator != null && denominator != null && denominator > 0 ? (100 * numerator) / denominator : null
}

/** A figure over the rows shown, `–` when it is not known. */
export function summaryFigure(rows: readonly AreaRow[], def: AreaExplorerSummaryDef): string {
  if (def.metric === 'count') return numberText(rows.length, 0)
  if (def.metric === 'sum') return formatValue(sumOf(rows, def.property), def.format) || '–'
  return formatValue(summaryShare(rows, def), 'percent') || '–'
}

/**
 * `{key}` filled from the first scope that holds it. In a link each value is URL-encoded, so a
 * project name with spaces or `&` stays one parameter. A key no scope holds is left empty.
 * `{key|number}` groups a count's thousands; a plain `{key}` does not, so a year stays a year.
 */
export function fillTemplate(
  template: string,
  scopes: ReadonlyArray<Record<string, unknown>>,
  { encode }: { encode: boolean },
) {
  return template.replace(/\{([^{}|]+)(\|number)?\}/g, (_, key: string, grouped?: string) => {
    const scope = scopes.find((s) => s[key] != null)
    const value = scope ? scope[key] : ''
    const text = grouped ? formatValue(value, 'number') : Array.isArray(value) ? value.join(', ') : String(value)
    return encode ? encodeURIComponent(text) : text
  })
}

/** MapLibre's colour for each feature from the colouring's classes. */
export function colourExpression(colour: AreaExplorerColourDef): unknown[] {
  return [
    'match',
    ['to-string', ['get', colour.property]],
    ...colour.classes.flatMap((c) => [c.value, c.color]),
    colour.otherColor,
  ]
}

/** The property the map's copy keys each polygon by: always a string, so a selection matches it. */
export const AREA_ID = '__area_id'

/**
 * What the map draws: each row's polygon with its string id and the colouring fields only. Arrays and
 * the rest stay with the rows, which the card and table read.
 */
export function displayCollection(
  collection: FeatureCollection,
  level: AreaExplorerLevelDef,
): FeatureCollection<Geometry, Record<string, string | number | null>> {
  const keep = [...new Set(level.colourBy.map((c) => c.property))]
  const seen = new Set<string>()
  const features: Feature<Geometry, Record<string, string | number | null>>[] = []
  for (const feature of collection.features) {
    const properties = (feature.properties ?? {}) as Record<string, unknown>
    const raw = properties[level.idProperty]
    if (raw == null || raw === '' || !feature.geometry || !boundsOf(feature.geometry)) continue
    const id = String(raw)
    if (seen.has(id)) continue
    seen.add(id)
    const kept: Record<string, string | number | null> = { [AREA_ID]: id }
    for (const key of keep) {
      const value = properties[key]
      kept[key] = typeof value === 'number' || typeof value === 'string' ? value : value == null ? null : String(value)
    }
    features.push({ type: 'Feature', properties: kept, geometry: feature.geometry })
  }
  return { type: 'FeatureCollection', features }
}

/** Map table and both downloads use raw measurements, with units on the header. */
export function areaTableColumns(level: AreaExplorerLevelDef) {
  return [
    { id: 'name', label: level.singular.replace(/^./, (c) => c.toUpperCase()), format: 'text' as const },
    ...level.fields.filter((field) => field.table).map(({ property: id, label, format }) => ({ id, label, format })),
  ].map(({ id, label, format }, index) => {
    const unit = format === 'percent' ? '%' : format === 'hectares' ? 'ha' : ''
    const header = unit ? label + ' (' + unit + ')' : label
    if (format === 'percent' || format === 'hectares' || format === 'number') {
      return {
        id,
        label,
        header,
        format,
        numeric: true as const,
        read(row: AreaRow) {
          const value = row.properties[id]
          return typeof value === 'number' && Number.isFinite(value) ? value : null
        },
      }
    }
    return {
      id,
      label,
      header,
      format,
      numeric: false as const,
      read: (row: AreaRow) => (index === 0 ? row.name : formatValue(row.properties[id], format)),
    }
  })
}
