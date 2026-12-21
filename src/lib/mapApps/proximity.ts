import { haversineKm } from '../geo'
import type { Place } from './places'

type Origin = { lng: number; lat: number }
const valid = ([x, y]: number[]) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(y) <= 90 && Math.abs(x) <= 180
const relative = (delta: number) => (delta > 180 ? delta - 360 : delta < -180 ? delta + 360 : delta)

/** Straight-line distance to the nearest mapped point or segment. Project locally to find
 * the nearest point along each segment, then use the same great-circle distance as other tools. */
export function distanceKmToGeometry(origin: Origin, geometry: GeoJSON.Geometry): number | undefined {
  const { lat, lng } = origin
  if (!valid([lng, lat])) return
  let nearest = Infinity
  const scale = Math.cos((lat * Math.PI) / 180)
  function point(p: number[]) {
    if (valid(p)) nearest = Math.min(nearest, haversineKm(lat, lng, p[1], p[0]))
  }
  function path(line: number[][], ring = false) {
    let inside = false
    // Keep a continuous longitude through the ring for the ray crossing test.
    let unwrapped = ring && line.length ? relative(line[line.length - 1][0] - lng) : 0
    if (line.length === 1) point(line[0])
    for (let i = ring ? 0 : 1; i < line.length; i++) {
      const a = line[i === 0 ? line.length - 1 : i - 1],
        b = line[i]
      if (!valid(a) || !valid(b)) continue
      const ay = a[1] - lat,
        dx = relative(b[0] - a[0]),
        dy = b[1] - a[1]
      const ax = relative(a[0] - lng + dx / 2) - dx / 2
      const denom = dx * dx * scale * scale + dy * dy
      const t = denom ? Math.max(0, Math.min(1, -(ax * dx * scale * scale + ay * dy) / denom)) : 0
      nearest = Math.min(nearest, haversineKm(lat, lng, lat + ay + t * dy, lng + ax + t * dx))
      if (ring && ay > 0 !== b[1] > lat && unwrapped - (dx * ay) / dy > 0) inside = !inside
      unwrapped += dx
    }
    return inside
  }
  function polygon(rings: number[][][]) {
    let inside = false
    rings.forEach((ring, i) => {
      const contains = path(ring, true)
      inside = i === 0 ? contains : inside && !contains
    })
    if (inside) nearest = 0
  }
  function visit(g: GeoJSON.Geometry) {
    switch (g.type) {
      case 'Point':
        point(g.coordinates)
        break
      case 'MultiPoint':
        g.coordinates.forEach(point)
        break
      case 'LineString':
        path(g.coordinates)
        break
      case 'MultiLineString':
        g.coordinates.forEach((line) => path(line))
        break
      case 'Polygon':
        polygon(g.coordinates)
        break
      case 'MultiPolygon':
        g.coordinates.forEach(polygon)
        break
      case 'GeometryCollection':
        g.geometries.forEach(visit)
        break
    }
  }
  visit(geometry)
  return Number.isFinite(nearest) ? nearest : undefined
}

/** Preserve the source row for selection and paint. Never reorder the map's GeoJSON. */
export function nearbyRows(places: readonly Place[], origin?: Origin) {
  const rows = places.map((place, row) => ({
    place,
    row,
    km: origin && place.geometry ? distanceKmToGeometry(origin, place.geometry) : undefined,
  }))
  if (origin) rows.sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity) || a.row - b.row)
  return rows
}
export function distanceLabel(km?: number) {
  if (km === undefined) return ''
  if (km < 0.01) return '< 10 m'
  if (km < 1) return Math.round(km * 100) * 10 + ' m'
  return km.toLocaleString(undefined, { maximumFractionDigits: km < 10 ? 1 : 0 }) + ' km'
}
