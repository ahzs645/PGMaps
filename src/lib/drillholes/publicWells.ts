/**
 * The Province's water-well logs over a patch of BC, as a drillhole package. The 3D view, logs and layers then work for
 * any area without a report. Free of DOM access. Rules in docs/drillhole-explorer.md ("Public water wells").
 */
import { strToU8, zipSync } from 'fflate'
import { csvValue } from '@/lib/csv'
import { groupOf } from './formations'
import { PACKAGE_FORMAT, PACKAGE_VERSION, PARTS, partOf } from './package'

/** Owners' and street addresses are never asked for. */
export const WELL_LOGS = {
  layer: 'pub:WHSE_WATER_MANAGEMENT.GW_WATER_WELLS_LITHOLOGY_SP',
  propertyName:
    'GEOMETRY,WELL_TAG_NUMBER,LITHOLOGY_FROM,LITHOLOGY_TO,LITHOLOGY_RAW_DATA,LITHOLOGY_DESCRIPTION,LITHOLOGY_MATERIAL,FINISHED_WELL_DEPTH',
  sortBy: 'GW_WWL_SYSID',
} as const
export const MOST_ROWS = 20_000
/** More wells than this cannot be told apart in one 3D view, and take long to check. */
export const MOST_WELLS = 800
const FEET_TO_M = 0.3048
/** Stands in for a report's number. No assessment report has it, so nothing links to one. */
export const AREA_REPORT = '0'

export interface Box {
  west: number
  south: number
  east: number
  north: number
}
export const wellFilter = ({ west, south, east, north }: Box) =>
  `BBOX(GEOMETRY,${[west, south, east, north].map((degrees) => degrees.toFixed(4)).join(',')},'EPSG:4326')`

type Row = { geometry: { type: string; coordinates?: unknown } | null; properties: Record<string, unknown> }
interface Well {
  tag: number
  lon: number
  lat: number
  depth: number
  log: { from: number; to: number; unit: string }[]
}

/** The wells of a read, those with a usable log, nearest the middle of the box first. */
export function wellsOf(rows: readonly Row[], { west, south, east, north }: Box): Well[] {
  const wells = new Map<number, Well>()
  for (const { geometry, properties } of rows) {
    const tag = Number(properties.WELL_TAG_NUMBER)
    if (geometry?.type !== 'Point' || !Number.isFinite(tag) || tag <= 0) continue
    const [lon, lat] = geometry.coordinates as [number, number]
    const feet = (key: string) => (typeof properties[key] === 'number' ? (properties[key] as number) : NaN)
    const [from, to] = [feet('LITHOLOGY_FROM'), feet('LITHOLOGY_TO')].map((depth) => depth * FEET_TO_M)
    const said = ['LITHOLOGY_RAW_DATA', 'LITHOLOGY_DESCRIPTION', 'LITHOLOGY_MATERIAL']
      .map((key) => properties[key])
      .filter((text): text is string => typeof text === 'string' && !!text.trim())
    // The columns that split up the driller's words often repeat them.
    const unit = said
      .filter(
        (text, index) => !said.slice(0, index).some((earlier) => earlier.toLowerCase().includes(text.toLowerCase())),
      )
      .join(', ')
      .replace(/\s+/g, ' ')
    if (!(from >= 0) || !(to > from) || !unit) continue
    const well = wells.get(tag) ?? { tag, lon, lat, depth: 0, log: [] }
    wells.set(tag, well)
    well.log.push({ from, to, unit })
    well.depth = Math.max(well.depth, to, (feet('FINISHED_WELL_DEPTH') || 0) * FEET_TO_M)
  }
  const [x, y] = [(west + east) / 2, (south + north) / 2]
  const away = ({ lon, lat }: Well) => Math.hypot((lon - x) * Math.cos((y * Math.PI) / 180), lat - y)
  return [...wells.values()].sort((a, b) => away(a) - away(b))
}

const csv = (heading: readonly string[], rows: readonly (readonly (string | number)[])[]) =>
  strToU8([heading, ...rows].map((row) => row.map(csvValue).join(',')).join('\n') + '\n')
const NO_ELEVATION = 1
const metres = (value: number) => Number(value.toFixed(2))

export interface HoleToPack {
  name: string
  lon: number
  lat: number
  elevation: number | null
  azimuth: number | null
  dip: number | null
  depth: number
  log: readonly { from: number; to: number; unit: string; group: number }[]
}

/** One property's holes as a package's bytes. Its report number only sorts them, so any will do. */
export function packHoles(property: string, holes: readonly HoleToPack[], made: string): Uint8Array {
  const middle = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / (values.length || 1)
  const [lat, lon] = [middle(holes.map((hole) => hole.lat)), middle(holes.map((hole) => hole.lon))]
  const files: Record<string, Uint8Array> = {
    'manifest.json': strToU8(JSON.stringify({ format: PACKAGE_FORMAT, version: PACKAGE_VERSION, made })),
    'reports.csv': csv(
      ['ar', 'year', 'lat', 'lon', 'work', 'holes', 'files', 'name'],
      [[AREA_REPORT, '', lat, lon, 1, holes.length, 0, property]],
    ),
    'collars.csv': csv(
      ['id', 'ar', 'name', 'lon', 'lat', 'elev', 'az', 'dip', 'len', 'date', 'nl', 'na', 'flags'],
      holes.map((hole, index) => [
        index + 1,
        AREA_REPORT,
        hole.name,
        hole.lon,
        hole.lat,
        hole.elevation ?? '',
        hole.azimuth ?? '',
        hole.dip ?? '',
        metres(hole.depth),
        '',
        hole.log.length,
        0,
        hole.elevation === null ? NO_ELEVATION : 0,
      ]),
    ),
    'coal.csv': csv(['year', 'lat', 'lon', 'name', 'prop', 'depth', 'rpt'], []),
  }
  for (let part = 0; part < PARTS; part++) {
    const name = partOf(String(part))
    files[`logs-${name}.csv`] = csv(
      ['id', 'from', 'to', 'group', 'unit'],
      name === partOf(AREA_REPORT)
        ? holes.flatMap(({ log }, index) =>
            log.map(({ from, to, group, unit }) => [index + 1, metres(from), metres(to), group, unit]),
          )
        : [],
    )
    files[`assays-${name}.csv`] = csv(['id', 'from', 'to', 'Au', 'Ag', 'Cu', 'Mo', 'Zn', 'Pb'], [])
  }
  return zipSync(files, { level: 6 })
}

/** The nearest wells to the middle of the area, packed. */
export const packWells = (wells: readonly Well[], property: string, made: string) =>
  packHoles(
    property,
    wells.slice(0, MOST_WELLS).map(({ tag, lon, lat, depth, log }) => ({
      name: `Well ${tag}`,
      lon,
      lat,
      elevation: null,
      azimuth: 0,
      dip: -90,
      depth,
      log: [...log].sort((a, b) => a.from - b.from).map((row) => ({ ...row, group: groupOf(row.unit) })),
    })),
    made,
  )
