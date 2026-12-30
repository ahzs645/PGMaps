import { fetchJson } from '@/lib/fetchJson'
import atlasUrl from './atlas-detail.json.gz?url'

type Ranked = { rank: number }
type Ring = number[]
type Polygon = Ring[]
type Packed = { scale: number; land: Polygon[]; lakes: [number, Polygon][]; rivers: [number, Ring][] }

export interface AtlasDetail {
  land: GeoJSON.Feature<GeoJSON.Polygon>[]
  lakes: GeoJSON.Feature<GeoJSON.Polygon, Ranked>[]
  rivers: GeoJSON.Feature<GeoJSON.LineString, Ranked>[]
}

/** Each path starts at an absolute longitude/latitude in integer units.
 * Accumulate deltas before rescaling, so shared edges stay coincident. */
export function decodeAtlas({ scale, land, lakes, rivers }: Packed): AtlasDetail {
  const invalid = new Error('The detailed atlas is incomplete.')
  if (scale !== 10000 || !land.length) throw invalid
  function path(values: Ring, closed: boolean) {
    if (values.length % 2 || values.length < (closed ? 8 : 4)) throw invalid
    const result: GeoJSON.Position[] = new Array(values.length / 2)
    let x = 0
    let y = 0
    for (let i = 0; i < values.length; i += 2) {
      x += values[i]
      y += values[i + 1]
      if (!(Math.abs(x) <= 180 * scale && Math.abs(y) <= 90 * scale)) throw invalid
      result[i / 2] = [x / scale, y / scale]
    }
    if (closed && (x !== values[0] || y !== values[1])) throw invalid
    return result
  }
  function bounds(line: GeoJSON.Position[]): GeoJSON.BBox {
    let west = Infinity,
      south = Infinity,
      east = -Infinity,
      north = -Infinity
    for (const point of line) {
      west = Math.min(west, point[0])
      east = Math.max(east, point[0])
      south = Math.min(south, point[1])
      north = Math.max(north, point[1])
    }
    return [west, south, east, north]
  }
  function polygon<P extends GeoJSON.GeoJsonProperties>(
    rings: Polygon,
    properties: P,
  ): GeoJSON.Feature<GeoJSON.Polygon, P> {
    if (!rings.length) throw invalid
    const coordinates = rings.map((ring) => path(ring, true))
    return { type: 'Feature', bbox: bounds(coordinates[0]), properties, geometry: { type: 'Polygon', coordinates } }
  }
  return {
    land: land.map((rings) => polygon(rings, {})),
    lakes: lakes.map(([rank, rings]) => polygon(rings, { rank })),
    rivers: rivers.map(([rank, line]) => {
      const coordinates = path(line, false)
      return {
        type: 'Feature',
        bbox: bounds(coordinates),
        properties: { rank },
        geometry: { type: 'LineString', coordinates },
      }
    }),
  }
}

function openAtlas() {
  const controller = new AbortController()
  const data = fetchJson<Packed>(new URL(atlasUrl, location.href).href, controller.signal).then(decodeAtlas)
  return { controller, data, users: new Set<AbortSignal>() }
}

let cache: ReturnType<typeof openAtlas> | undefined

/** Share one detailed atlas across 2D and 3D while either scene needs it.
 * Drop the decoded paths when the last viewer leaves the studio. */
export async function loadAtlasDetail(signal: AbortSignal) {
  signal.throwIfAborted()
  const active = (cache ??= openAtlas())
  if (!active.users.has(signal)) {
    active.users.add(signal)
    signal.addEventListener(
      'abort',
      () => {
        active.users.delete(signal)
        if (active.users.size === 0 && cache === active) {
          active.controller.abort()
          cache = undefined
        }
      },
      { once: true },
    )
  }
  try {
    const detail = await active.data
    signal.throwIfAborted()
    return detail
  } catch (error) {
    if (!signal.aborted && cache === active) cache = undefined
    throw error
  }
}
