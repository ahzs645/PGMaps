/**
 * Test helper: the features of a GeoPackage table (sql.js passed in) as plain rows with their
 * geometry's coordinates, for the parity tests against flooded's and drift's bundled data. Reads the
 * GeoPackage binary header and the WKB after it (lines, polygons and their multi forms, 2D only).
 */
import type { SqlJsStatic } from 'sql.js'

export type WkbGeometry =
  | { type: 'LineString'; coordinates: [number, number][] }
  | { type: 'Polygon'; coordinates: [number, number][][] }
  | { type: 'MultiLineString'; coordinates: [number, number][][] }
  | { type: 'MultiPolygon'; coordinates: [number, number][][][] }

function readWkb(view: DataView, start: number): { geometry: WkbGeometry; end: number } {
  let o = start
  const little = view.getUint8(o) === 1
  o += 1
  const type = view.getUint32(o, little) % 1000
  o += 4
  const u32 = () => {
    const v = view.getUint32(o, little)
    o += 4
    return v
  }
  const points = () => {
    const n = u32()
    const out: [number, number][] = []
    for (let k = 0; k < n; k++) {
      out.push([view.getFloat64(o, little), view.getFloat64(o + 8, little)])
      o += 16
    }
    return out
  }
  if (type === 2) return { geometry: { type: 'LineString', coordinates: points() }, end: o }
  if (type === 3) {
    const rings = u32()
    const coordinates = Array.from({ length: rings }, points)
    return { geometry: { type: 'Polygon', coordinates }, end: o }
  }
  if (type === 5 || type === 6) {
    const parts = u32()
    const members: WkbGeometry[] = []
    for (let k = 0; k < parts; k++) {
      const part = readWkb(view, o)
      members.push(part.geometry)
      o = part.end
    }
    return type === 5
      ? {
          geometry: { type: 'MultiLineString', coordinates: members.map((m) => m.coordinates as [number, number][]) },
          end: o,
        }
      : {
          geometry: { type: 'MultiPolygon', coordinates: members.map((m) => m.coordinates as [number, number][][]) },
          end: o,
        }
  }
  throw Error(`WKB geometry type ${type} is not read here.`)
}

/** A GeoPackage geometry blob's geometry. */
export function readGpkgGeometry(blob: Uint8Array): WkbGeometry {
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)
  if (blob[0] !== 0x47 || blob[1] !== 0x50) throw Error('Not a GeoPackage geometry.')
  const envelope = (blob[3] >> 1) & 7
  const envelopeBytes = [0, 32, 48, 48, 64][envelope] ?? 0
  return readWkb(view, 8 + envelopeBytes).geometry
}

/** Every row of a feature table, its geometry parsed. */
export function readGpkgFeatures(
  SQL: SqlJsStatic,
  bytes: Uint8Array,
  table: string,
  geometryColumn = 'geom',
): Array<Record<string, unknown> & { geometry: WkbGeometry }> {
  const db = new SQL.Database(bytes)
  try {
    const result = db.exec(`SELECT * FROM "${table.replace(/"/g, '""')}"`)[0]
    if (!result) return []
    return result.values.map((row) => {
      const record: Record<string, unknown> = {}
      result.columns.forEach((name, k) => (record[name] = row[k]))
      const geometry = readGpkgGeometry(record[geometryColumn] as Uint8Array)
      delete record[geometryColumn]
      return { ...record, geometry }
    })
  } finally {
    db.close()
  }
}
