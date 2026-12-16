/**
 * LidarBC's yearly acquisition footprints (layer 0 of its index): the ground flown each year, whether
 * or not a point cloud is listed for it. One record a year, each a province-wide multipolygon, so a
 * read keeps only the polygons whose box meets the area's.
 *
 * No DOM and no network: `fetch` is passed in.
 */
import { LIDAR_BC_SERVICE } from './bcLidarIndex'
import { areaParts, type AreaShape } from './lidarBcArea'

type Position = GeoJSON.Position
type Box = [west: number, south: number, east: number, north: number]

export interface YearFootprint {
  year: number
  shape: GeoJSON.MultiPolygon
}

function boxOf(rings: readonly (readonly Position[])[]): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity]
  for (const ring of rings)
    for (const [x, y] of ring) {
      box[0] = Math.min(box[0], x)
      box[1] = Math.min(box[1], y)
      box[2] = Math.max(box[2], x)
      box[3] = Math.max(box[3], y)
    }
  return box
}

const meets = (a: Box, b: Box) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]

/** The footprints that meet the area's box, at about 10 cm. */
export function footprintsUrl(shape: AreaShape) {
  const query = new URLSearchParams({
    where: '1=1',
    geometry: boxOf(areaParts(shape)).join(','),
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'OBJECTID,YEAR_',
    outSR: '4326',
    geometryPrecision: '6',
    f: 'geojson',
  })
  return `${LIDAR_BC_SERVICE}/0/query?${query}`
}

/** Each year's polygons near the area, oldest first. An answer cut short is refused, never used in part. */
export function parseFootprints(json: unknown, shape: AreaShape): YearFootprint[] {
  const answer = json as {
    features?: GeoJSON.Feature[]
    error?: { message?: string }
    exceededTransferLimit?: boolean
    properties?: { exceededTransferLimit?: boolean }
  }
  if (answer?.error) throw Error(`LidarBC footprints: ${answer.error.message ?? 'the query failed'}`)
  if (!Array.isArray(answer?.features)) throw Error('The LidarBC index returned no footprints.')
  if (answer.exceededTransferLimit || answer.properties?.exceededTransferLimit)
    throw Error('The LidarBC footprints were cut short.')
  const near = boxOf(areaParts(shape))
  const byYear = new Map<number, Position[][][]>()
  for (const { geometry, properties } of answer.features) {
    const year = Number(properties?.YEAR_)
    if (!Number.isInteger(year) || year <= 0) throw Error('A LidarBC footprint has no year.')
    const polygons =
      geometry?.type === 'Polygon'
        ? [geometry.coordinates]
        : geometry?.type === 'MultiPolygon'
          ? geometry.coordinates
          : []
    const kept = polygons.filter((polygon) => polygon.length > 0 && meets(boxOf([polygon[0]]), near))
    if (kept.length) byYear.set(year, [...(byYear.get(year) ?? []), ...kept])
  }
  return [...byYear]
    .sort(([a], [b]) => a - b)
    .map(([year, coordinates]) => ({ year, shape: { type: 'MultiPolygon', coordinates } }))
}

export async function readFootprints(shape: AreaShape, fetcher: typeof fetch, signal?: AbortSignal) {
  const response = await fetcher(footprintsUrl(shape), { signal, credentials: 'omit' })
  if (!response.ok) throw Error(`The LidarBC footprints did not answer (HTTP ${response.status}).`)
  return parseFootprints(await response.json(), shape)
}
