import type { FeatureCollection } from 'geojson'
import { albersToLngLat, lngLatToAlbers } from '@/lib/geo/bcAlbers'
import type { Frame, Surface, XY } from './grid'
import { pixel, type Terrain } from './terrain'

// The input grid is 1 m. Widths are display pixels, never channel widths.
export const flowClasses = [
  { min: 50, colour: '#00869e', width: 1.6 },
  { min: 100, colour: '#005cdd', width: 2.6 },
  { min: 500, colour: '#102576', width: 3.8 },
]
export const basinColour = '#f2af43'

/** A rendered stroke can be wider than the cell underneath it. Only in
 * the drainage pane, pick the nearest visible flow cell within 3 screen
 * pixels, limiting the search to a small neighbourhood even at low zoom. */
export function pathSample(
  s: Surface,
  t: NonNullable<Terrain>,
  minimum: number,
  point: XY,
  project: (p: XY) => { x: number; y: number },
) {
  const index = pixel(s, lngLatToAlbers(...point))
  if (index < 0 || t.flow[index] >= minimum) return point
  const row = Math.floor(index / s.width),
    col = index % s.width
  const origin = project(point)
  let best = point,
    distance = 3
  for (let y = Math.max(0, row - 8); y <= Math.min(s.height - 1, row + 8); y++) {
    for (let x = Math.max(0, col - 8); x <= Math.min(s.width - 1, col + 8); x++) {
      if (t.flow[y * s.width + x] < minimum) continue
      const candidate = albersToLngLat(s.x + x + 0.5, s.y - y - 0.5)
      const p = project(candidate)
      const d = Math.hypot(p.x - origin.x, p.y - origin.y)
      if (d < distance) {
        best = candidate
        distance = d
      }
    }
  }
  return best
}

/** Trace the existing steepest-descent links, retaining every pixel centre.
 * Split at forks and colour boundaries. Pits with no visible inflow get a
 * point. There is no interpolation across pits, missing terrain or flats. */
export function drainageNetwork(s: Frame, t: NonNullable<Terrain>, minimum: number) {
  const lines: FeatureCollection = { type: 'FeatureCollection', features: [] }
  const points: FeatureCollection = { type: 'FeatureCollection', features: [] }
  const groups = flowClasses.map(() => ({ paths: [] as XY[][], isolated: [] as XY[] }))
  const incoming = new Uint8Array(t.flow.length)
  const centre = (i: number) => albersToLngLat(s.x + (i % s.width) + 0.5, s.y - Math.floor(i / s.width) - 0.5)
  const level = (i: number) => (t.flow[i] >= flowClasses[2].min ? 2 : t.flow[i] >= flowClasses[1].min ? 1 : 0)
  for (let i = 0; i < t.flow.length; i++) {
    const j = t.next[i]
    if (t.flow[i] < minimum || j < 0) continue
    // A change of class must start a new stroke, even with one upstream pixel.
    incoming[j] += level(i) === level(j) ? 1 : 2
  }
  for (let i = 0; i < t.flow.length; i++) {
    if (t.flow[i] < minimum || incoming[i] === 1) continue
    const group = groups[level(i)]
    if (t.next[i] < 0) {
      if (!incoming[i]) group.isolated.push(centre(i))
      continue
    }
    const path = [centre(i)]
    let j = i
    do {
      j = t.next[j]
      path.push(centre(j))
    } while (incoming[j] === 1 && t.next[j] >= 0)
    group.paths.push(path)
  }
  groups.forEach(({ paths, isolated }, i) => {
    const properties = flowClasses[i]
    if (paths.length)
      lines.features.push({ type: 'Feature', properties, geometry: { type: 'MultiLineString', coordinates: paths } })
    if (isolated.length)
      points.features.push({ type: 'Feature', properties, geometry: { type: 'MultiPoint', coordinates: isolated } })
  })
  return { lines, points }
}
