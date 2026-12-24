/**
 * The snapshot behind the Brazil infrastructure page, unpacked: `scripts/brazil-infrastructure/build.mjs` writes it
 * as tables with whole-number coordinates (`scripts/brazil-infrastructure/pack.mjs`), and this reads them back into
 * records and GeoJSON. DOM-free.
 */
export const COORDINATE_SCALE = 10_000

export type Position = [number, number]
export interface PackedTable {
  fields: string[]
  rows: unknown[][]
}

export type Fuel = 'hydro' | 'wind' | 'solar' | 'fossil' | 'biomass' | 'nuclear'
export type Sector = 'energy' | 'oil' | 'mining' | 'agro' | 'industry' | 'logistics'
export type GenerationSource = 'hydro' | 'wind' | 'solar' | 'rooftop' | 'nuclear' | 'thermal'

export interface Line {
  name: string
  kv: number
  km: number | null
  /** Its row in `flow.bin`, or -1 where the day's programme has no flow for it. */
  row: number
  mva: number | null
  path: Position[][]
}
export interface Plant {
  id: string
  name: string
  kind: string
  fuel: Fuel
  /** 0 operating, 1 under construction, 2 licensed and not started. */
  phase: 0 | 1 | 2
  mw: number
  owner: string | null
  town: string | null
  uf: string
  start: string | null
  at: Position
}
export interface Substation {
  name: string
  kind: string | null
  kv: number | null
  mva: number | null
  owner: string | null
  town: string | null
  uf: string | null
  at: Position
}
export interface DistributionLine {
  name: string | null
  kv: number | null
  km: number | null
  owner: string | null
  path: Position[][]
}
export interface Asset {
  id: string
  sector: Sector
  kind: string
  name: string
  value: number | null
  unit: string | null
  owner: string | null
  place: string | null
  source: 'ANEEL SIGA' | 'ANP' | 'Wikidata'
  url: string | null
  at: Position
}
export interface DataCentre {
  name: string
  owner: string | null
  osm: string
  at: Position
}
export interface Municipality {
  name: string
  uf: string
  at: Position
}
export interface Outline {
  name?: string
  uf?: string
  rings: Position[][][]
}
export interface Day {
  date: string
  generation: Record<GenerationSource, number[]>
  /** Marginal operating cost for the Southeast and Centre-West, R$/MWh. */
  marginalCost: number[]
  counts: {
    transmissionKm: number
    distributionKm: number
    substations: number
    plants: number
    operating: number
    dataCentres: number
    sectors: Record<Sector, number>
  }
}

/** `[x0, y0, dx1, dy1, …]` back to degrees. */
export function unpackLine(packed: readonly number[]): Position[] {
  const out: Position[] = []
  let x = 0
  let y = 0
  for (let i = 0; i < packed.length; i += 2) {
    x += packed[i]
    y += packed[i + 1]
    out.push([x / COORDINATE_SCALE, y / COORDINATE_SCALE])
  }
  return out
}

const UNPACK: Record<string, (value: never) => unknown> = {
  at: ([x, y]: Position): Position => [x / COORDINATE_SCALE, y / COORDINATE_SCALE],
  path: (lines: number[][]) => lines.map(unpackLine),
  rings: (polygons: number[][][]) => polygons.map((rings) => rings.map(unpackLine)),
}

export function unpackTable<T>(json: unknown): T[] {
  const { fields, rows } = json as PackedTable
  return rows.map(
    (row) =>
      Object.fromEntries(
        fields.map((field, i) => [field, UNPACK[field] ? UNPACK[field](row[i] as never) : row[i]]),
      ) as T,
  )
}

type Properties = Record<string, string | number | boolean | null>
const collection = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features })

/** Records as map features whose id is their place in the list, which is how a click finds the record again. */
export function pointFeatures<T extends { at: Position }>(
  records: readonly T[],
  properties: (record: T, id: number) => Properties,
) {
  return collection(
    records.map((record, id) => ({
      type: 'Feature',
      id,
      properties: { id, ...properties(record, id) },
      geometry: { type: 'Point', coordinates: record.at },
    })),
  )
}

export function lineFeatures<T extends { path: Position[][] }>(
  records: readonly T[],
  properties: (record: T) => Properties,
) {
  return collection(
    records.map((record, id) => ({
      type: 'Feature',
      id,
      properties: { id, ...properties(record) },
      geometry: { type: 'MultiLineString', coordinates: record.path },
    })),
  )
}

export function outlineFeatures(records: readonly Outline[]) {
  return collection(
    records.map((record, id) => ({
      type: 'Feature',
      id,
      properties: { id, name: record.name ?? record.uf ?? '' },
      geometry: { type: 'MultiPolygon', coordinates: record.rings },
    })),
  )
}
