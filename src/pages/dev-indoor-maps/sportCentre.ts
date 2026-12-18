import terrain from './trail-terrain.json'
import { groundDistance } from '../dev-georeference/transforms'
import type { Stop, Walking, XY } from './walking'

// A separate, reversible approach outside the visitor graph. The City polygon
// includes the canopy. Its edge is not the threshold. See docs/indoor-maps.md.
export const sportRoom = '14-200'
export const sportName = 'Northern Sport Centre'
export const sportLabels = [
  '14',
  'Building 14',
  sportRoom,
  sportName,
  'Charles Jago Northern Sport Centre',
  'NSC',
  'Northern Sports Center',
  'Northern Sports Centre',
  'Northern Sport Center',
]
export const approach: XY[] = [
  [-122.81308225200482, 53.889008055129985],
  [-122.81309995980945, 53.88895886365734],
  [-122.81309807489161, 53.888923119737726],
]
export const sportGap = approach.slice(1).reduce((sum, p, i) => sum + groundDistance(approach[i], p), 0)
export const sportStop: Stop = {
  id: sportRoom,
  node: 'n0009',
  name: sportName + ' · ' + sportRoom,
  coordinate: approach[2],
}
export function sportTrail(network: Walking) {
  const { node } = sportStop
  const coordinate = network.walks.nodes[node]?.coordinate
  if (
    !coordinate ||
    terrain.trails !== network.walks.sourceSha256 ||
    !(groundDistance(coordinate, approach[0]) < 0.1) ||
    !network.walks.edges.some((e) => e.sourceRoute === 'L02' && (e.from === node || e.to === node))
  ) {
    throw Error('Check the Sport Centre approach against the updated trails.')
  }
  return { ...sportStop, id: node, coordinate }
}

/** What the roof's heights are measured from: the City's ground elevation for outline 187677. */
export const SPORT_DATUM = 766.83
/** Centimetres. The ground round the building is not level, so the walls reach below the lowest of it. */
export const SPORT_FOOT = -600

export type Roof = { center: XY; rim: number; vertices: number[]; triangles: number[] }
// Coordinates are centimetres east/north/up relative to the City ground datum.
// Lighting uses the local surface normal. The skirt illustrates the rough mass,
// leaving low overhangs open. No wall or entrance is inferred for navigation.
export function roofVertices({ center, rim, vertices: v, triangles: t }: Roof, datum = 0) {
  const scale = 0.01 / (40075016.68557849 * Math.cos((center[1] * Math.PI) / 180))
  const result = new Float32Array((t.length + rim * 6) * 6)
  let cursor = 0
  function vertex(i: number, z: number, light: number, wall = false) {
    result[cursor++] = v[i] * scale
    result[cursor++] = -v[i + 1] * scale
    result[cursor++] = (z + datum * 100) * scale
    result[cursor++] = light * (wall ? 0.28 : 0.49)
    result[cursor++] = light * (wall ? 0.51 : 0.81)
    result[cursor++] = light * (wall ? 0.59 : 0.84)
  }
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i] * 3,
      b = t[i + 1] * 3,
      c = t[i + 2] * 3
    const x = v[b] - v[a],
      y = v[b + 1] - v[a + 1],
      z = v[b + 2] - v[a + 2]
    const u = v[c] - v[a],
      w = v[c + 1] - v[a + 1],
      h = v[c + 2] - v[a + 2]
    const nx = y * h - z * w,
      ny = z * u - x * h,
      nz = x * w - y * u
    const light = 0.58 + 0.48 * Math.max(0, (-0.42 * nx + 0.5 * ny + 0.75 * nz) / Math.max(1, Math.hypot(nx, ny, nz)))
    for (const j of [a, b, c]) vertex(j, v[j + 2], light)
  }
  for (let i = 0; i < rim; i++) {
    const a = i * 3,
      b = ((i + 1) % rim) * 3
    const x = v[a] - v[b],
      y = v[a + 1] - v[b + 1]
    const light = 0.78 + (0.21 * (x + y * 0.4)) / Math.max(1, Math.hypot(x, y))
    const za = v[a + 2],
      zb = v[b + 2],
      base = Math.max(za, zb) < 500 ? Math.max(0, Math.min(za, zb) - 38) : SPORT_FOOT
    vertex(a, za, light, true)
    vertex(b, zb, light, true)
    vertex(a, base, light, true)
    vertex(b, zb, light, true)
    vertex(b, base, light, true)
    vertex(a, base, light, true)
  }
  return result
}
