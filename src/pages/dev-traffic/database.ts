import type { BindParams, Database } from 'sql.js'
import type { FeatureCollection } from 'geojson'
import type { Layer } from './data'
import type { Corridor } from './princeGeorge'

import { withBase } from '@/lib/dataUrl'
import type { Reading } from './princeGeorge'

export const databaseUrl = withBase('/data/traffic/traffic.sqlite.gz')

export function historyBySite(db: Database) {
  const sites = new Map<string, Reading[]>()
  for (const r of query<{ feature_id: string; year: number; annual: number; summer: number | null }>(
    db,
    'SELECT feature_id,year,annual,summer FROM historical_volumes WHERE annual IS NOT NULL ORDER BY feature_id,year',
  )) {
    const list = sites.get(r.feature_id) ?? []
    list.push([r.year, r.annual, r.summer])
    sites.set(r.feature_id, list)
  }
  return sites
}

export async function openTraffic(signal: AbortSignal) {
  const [module, wasm, response] = await Promise.all([
    import('sql.js'),
    import('sql.js/dist/sql-wasm.wasm?url'),
    fetch(databaseUrl, { signal }),
  ])
  if (!response.ok) throw new Error('Traffic snapshot HTTP ' + response.status)
  const sqlite = await module.default({ locateFile: () => wasm.default })
  let bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes[0] === 31 && bytes[1] === 139) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  }
  signal.throwIfAborted()
  const db = new sqlite.Database(bytes)
  if (db.exec('PRAGMA user_version')[0]?.values[0][0] !== 1) {
    db.close()
    throw new Error('Unsupported traffic database')
  }
  return db
}

export function query<T>(db: Database, sql: string, params: BindParams = []): T[] {
  const stmt = db.prepare(sql, params)
  try {
    const result: T[] = []
    while (stmt.step()) result.push(stmt.getAsObject() as T)
    return result
  } finally {
    stmt.free()
  }
}

export function features(db: Database, layer: Layer): FeatureCollection {
  const results = query<{ geometry: string; properties: string }>(
    db,
    'SELECT geometry, properties FROM map_features WHERE layer=?',
    [layer],
  )
  return {
    type: 'FeatureCollection',
    features: results.map((r) => ({
      type: 'Feature',
      geometry: JSON.parse(r.geometry),
      properties: JSON.parse(r.properties),
    })),
  }
}

export function readCorridors(db: Database) {
  const corridors: Record<string, Corridor> = {}
  const rows = query<
    Pick<Corridor, 'highway' | 'station' | 'name' | 'reportId'> & {
      segment: string
      lon: number
      lat: number
      year: number
      annual: number
      summer: number
    }
  >(
    db,
    'SELECT segment,highway,station,report_id AS reportId,name,lon,lat,year,annual,summer FROM corridors JOIN volumes USING(segment) ORDER BY segment,year',
  )
  for (const { segment, highway, station, name, lon, lat, reportId, year, annual, summer } of rows) {
    corridors[segment] ??= { highway, station, name, reportId, anchor: [lon, lat], readings: [] }
    corridors[segment].readings.push([year, annual, summer])
  }
  return corridors
}

export function sourceUrl(db: Database, id: string) {
  return query<{ url: string }>(db, 'SELECT url FROM sources WHERE id=?', [id])[0]?.url
}
