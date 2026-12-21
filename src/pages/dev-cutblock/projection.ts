import proj4 from 'proj4'
import type { Coordinate, Surface, Path } from '@pgmaps/geo-toolkit/editing'
import '../dev-avast/projection'
const projection = proj4('EPSG:4326', 'EPSG:3005')
type Shape = Surface | Path | GeoJSON.Point
export function convert<T extends Shape>(g: T, toMap: boolean): T {
  const depth = { Point: 0, LineString: 1, MultiLineString: 2, Polygon: 2, MultiPolygon: 3 }[g.type]
  function visit(coords: unknown, n: number): unknown {
    if (!Array.isArray(coords) || !coords.length) throw Error('Incomplete coordinates.')
    if (n) {
      if (n === 1) {
        const ring = g.type === 'Polygon' || g.type === 'MultiPolygon'
        if (coords.length < (ring ? 4 : 2)) throw Error('Too few coordinates.')
        if (ring && (coords[0][0] !== coords.at(-1)[0] || coords[0][1] !== coords.at(-1)[1]))
          throw Error('Close all polygon rings before importing.')
      }
      return coords.map((p) => visit(p, n - 1))
    }
    const pair = [coords[0], coords[1]] as Coordinate
    if (!pair.every(Number.isFinite)) throw Error('Expected numeric coordinates.')
    const mapped = toMap ? projection.inverse(pair) : projection.forward(pair)
    const [x, y] = toMap ? mapped : pair
    if (!mapped.every(Number.isFinite) || x < -141 || x > -110 || y < 45 || y > 62)
      throw Error('Use WGS84 longitude and latitude in or near BC.')
    return mapped
  }
  return { type: g.type, coordinates: visit(g.coordinates, depth) } as T
}
export const onMap = <T extends Shape>(g: T) => convert(g, true)
export const projected = <T extends Shape>(g: T) => convert(g, false)

// Label the extent centre explicitly. It need not fall inside a concave polygon.
export function locationOf(g: Surface) {
  let left = Infinity,
    right = -Infinity,
    top = -Infinity,
    bottom = Infinity
  const rings = g.type === 'Polygon' ? g.coordinates : g.coordinates.flat()
  for (const ring of rings)
    for (const [x, y] of ring) {
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.max(top, y)
      bottom = Math.min(bottom, y)
    }
  const [LONGITUDE, LATITUDE] = projection.inverse([(left + right) / 2, (bottom + top) / 2])
  return { LONGITUDE, LATITUDE }
}
