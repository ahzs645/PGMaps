import proj4 from 'proj4'
import { projectionDefinition } from '@/lib/geo/projectedCrs'
import type { Cloud } from '../cloud'
import { MAX_OUTLINES, MAX_VERTICES, outline, type Operation, type Outline, type XY } from './geometry'

type Plot = Pick<Cloud, 'size' | 'source' | 'id' | 'origin' | 'crs'>
const SCHEMA = 'pgmaps-lidar-boundary-v1'
export const MAX_BYTES = 512_000

/** One editable WGS84 Polygon per operation. No source points or reviewer identifiers leave the page. */
export function boundaryGeoJSON(plot: Plot, outlines: Outline[]) {
  const transform = proj4(projectionDefinition(plot.crs), 'EPSG:4326')
  return JSON.stringify({
    type: 'FeatureCollection',
    features: outlines.map(({ operation, vertices }, i) => {
      const ring = vertices.map(([x, y]) => transform.forward([x + plot.origin[0], y + plot.origin[1]]))
      return {
        type: 'Feature',
        id: i + 1,
        properties: { schema: SCHEMA, plot: plot.id, source: plot.source, operation },
        geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]]] },
      }
    }),
  })
}

export function readBoundaryGeoJSON(plot: Plot, text: string): Outline[] {
  if (text.length > MAX_BYTES) throw Error('Choose a GeoJSON file under 512 KB.')
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw Error('Choose a valid GeoJSON file.')
  }
  const features =
    data?.type === 'FeatureCollection'
      ? data.features
      : [data?.type === 'Polygon' ? { type: 'Feature', geometry: data } : data]
  if (!Array.isArray(features) || !features.length || features.length > MAX_OUTLINES)
    throw Error('Choose a non-empty boundary file with up to 32 outlines.')
  const transform = proj4('EPSG:4326', projectionDefinition(plot.crs))
  const result: Outline[] = []
  let count = 0
  for (const feature of features) {
    const geometry = feature?.geometry
    const p = feature?.properties
    if (
      feature?.type !== 'Feature' ||
      geometry?.type !== 'Polygon' ||
      !Array.isArray(geometry.coordinates) ||
      !geometry.coordinates.length
    )
      throw Error('Choose saved boundary edits or a single longitude/latitude Polygon.')
    let operation: Operation = 'include'
    if (features.length > 1 || p?.schema || p?.operation) {
      if (
        p?.schema !== SCHEMA ||
        (p.operation !== 'include' && p.operation !== 'exclude') ||
        geometry.coordinates.length !== 1
      )
        throw Error('Open PGMaps boundary edits or a single longitude/latitude Polygon.')
      if (p.plot !== plot.id || p.source !== plot.source)
        throw Error('These edits belong to a different plot or source.')
      operation = p.operation
    }
    for (const ring of geometry.coordinates) {
      if (
        !Array.isArray(ring) ||
        ring.length < 4 ||
        (count += ring.length - 1) > MAX_VERTICES ||
        result.length >= MAX_OUTLINES
      )
        throw Error('Use closed polygon rings with up to 512 vertices in total.')
      const xy: XY[] = ring.map((point: unknown) => {
        if (
          !Array.isArray(point) ||
          !Number.isFinite(point[0]) ||
          !Number.isFinite(point[1]) ||
          Math.abs(point[0]) > 180 ||
          Math.abs(point[1]) > 85
        )
          throw Error('Coordinates must be longitude and latitude in degrees.')
        const [x, y] = transform.forward([point[0], point[1]])
        return [x - plot.origin[0], y - plot.origin[1]]
      })
      if (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1])
        throw Error('Close each polygon ring by repeating its first coordinate.')
      result.push(outline(operation, xy.slice(0, -1), plot.size))
      // An ordinary GIS polygon may carry interior rings.
      operation = 'exclude'
    }
  }
  return result
}
