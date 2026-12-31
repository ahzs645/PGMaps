import type { MapBounds } from '@/lib/mapApps/places'
import type { Tile } from './streetTiles'

export type StreetPolygon = GeoJSON.Polygon | GeoJSON.MultiPolygon

/** Cover edges as well as interiors. Sampling tile centres alone loses narrow
 * corridors and small islands. Even/odd crossings leave holes empty. */
export function polygonTiles(
  shape: StreetPolygon,
  bounds: MapBounds,
  min: number,
  max: number,
  limit: number,
  tileId: (z: number, x: number, y: number) => number,
) {
  const invalid = () => Error('Invalid basemap polygon. Choose a smaller area on one side of the date line.')
  if (!shape || (shape.type !== 'Polygon' && shape.type !== 'MultiPolygon')) throw invalid()
  const parts = shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates
  if (!Array.isArray(parts) || !parts.length || bounds[2] - bounds[0] > 180) throw invalid()
  let vertices = 0
  const polygons = parts.map((rings) => {
    if (!Array.isArray(rings) || !rings.length) throw invalid()
    return rings.map((ring) => {
      if (!Array.isArray(ring) || ring.length < 4 || (vertices += ring.length) > 300000) throw invalid()
      const points = ring.map((p) => {
        if (!Array.isArray(p)) throw invalid()
        const [lng, lat] = p
        if (
          !Number.isFinite(lng) ||
          !Number.isFinite(lat) ||
          lng < bounds[0] ||
          lng > bounds[2] ||
          lat < bounds[1] ||
          lat > bounds[3]
        )
          throw invalid()
        return [(lng + 180) / 360, (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2]
      })
      if (points[0][0] !== points[points.length - 1][0] || points[0][1] !== points[points.length - 1][1])
        throw invalid()
      return points
    })
  })
  const seen = new Map<number, Tile>()
  const over = { count: limit + 1, tiles: [] as Tile[] }
  for (let z = min; z <= max; z++) {
    const n = 2 ** z
    const cell = (v: number) => Math.max(0, Math.min(n - 1, Math.floor(v)))
    const span = (y: number, a: number, b: number) => {
      const first = cell(Math.min(a, b)),
        last = cell(Math.max(a, b))
      for (let x = first; x <= last; x++) {
        const id = tileId(z, x, y)
        if (!seen.has(id)) seen.set(id, { x, y, z, id })
        if (seen.size > limit) return false
      }
      return true
    }
    for (const rings of polygons) {
      const crossings = new Map<number, number[]>()
      for (const ring of rings) {
        for (let i = 1; i < ring.length; i++) {
          let a = ring[i - 1],
            b = ring[i]
          if (a[1] > b[1]) [a, b] = [b, a]
          const top = a[1] * n,
            bottom = b[1] * n
          const xAt = (v: number) => n * (a[0] + ((b[0] - a[0]) * (v - top)) / (bottom - top))
          for (let y = cell(top); y <= cell(bottom); y++) {
            const left = top === bottom ? a[0] * n : xAt(Math.max(top, y))
            const right = top === bottom ? b[0] * n : xAt(Math.min(bottom, y + 1))
            if (!span(y, left, right)) return over
            if (top <= y + 0.5 && bottom > y + 0.5) {
              const hits = crossings.get(y) ?? []
              hits.push(xAt(y + 0.5))
              crossings.set(y, hits)
            }
          }
        }
      }
      for (const [y, hits] of crossings) {
        hits.sort((a, b) => a - b)
        for (let i = 1; i < hits.length; i += 2) if (!span(y, hits[i - 1], hits[i])) return over
      }
    }
  }
  return { count: seen.size, tiles: [...seen.values()].sort((a, b) => a.id - b.id) }
}
