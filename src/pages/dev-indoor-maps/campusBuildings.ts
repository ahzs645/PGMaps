/**
 * The main building and the Forestry Laboratory as the LiDAR saw them: one plane a roof, upright
 * walls, each at its own elevation (CGVD2013), so they stand on the terrain without being fitted to
 * it. Built by scripts/indoor-maps/prepare-ground.py. The floor drawing's own shell is a different
 * thing: even 3.5 m storeys with the courtyards filled in.
 */

export interface RoofPart {
  /** Bottom of the walls, below the lowest ground they meet, in centimetres. */
  foot: number
  /** East, north and up in centimetres: from `center`, and above the datum. */
  vertices: number[]
  triangles: number[]
  rings: number[][]
}
export interface LidarBuilding {
  feature: number
  center: [number, number]
  parts: RoofPart[]
}

const EARTH = 40075016.68557849
// A soft sky from the south-west. Only the difference between faces matters.
const LIGHT = [-0.46, -0.36, 0.81]

/** Vertices for `sceneLayer`: position then colour (0–1), three a triangle. */
export function buildingVertices({ center, parts }: LidarBuilding, roof: readonly number[], wall: readonly number[]) {
  const unit = 0.01 / (EARTH * Math.cos((center[1] * Math.PI) / 180))
  const faces = parts.reduce((n, p) => n + p.triangles.length + 6 * p.rings.reduce((m, r) => m + r.length, 0), 0)
  const out = new Float32Array(faces * 6)
  let at = 0
  const put = (x: number, y: number, z: number, colour: readonly number[], light: number) => {
    out[at++] = x * unit
    out[at++] = -y * unit
    out[at++] = z * unit
    for (const c of colour) out[at++] = Math.min(1, (c / 255) * light)
  }
  for (const { foot, vertices: v, triangles, rings } of parts) {
    for (let i = 0; i < triangles.length; i += 3) {
      const [a, b, c] = [triangles[i] * 3, triangles[i + 1] * 3, triangles[i + 2] * 3]
      const [ux, uy, uz] = [v[b] - v[a], v[b + 1] - v[a + 1], v[b + 2] - v[a + 2]]
      const [wx, wy, wz] = [v[c] - v[a], v[c + 1] - v[a + 1], v[c + 2] - v[a + 2]]
      const n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx]
      const size = Math.hypot(...n) * Math.sign(n[2] || 1) || 1
      const facing = (n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]) / size
      // Level roofs sit at 1; a pitch toward or away from the light moves either side of it.
      const light = 1 + 0.9 * (facing - LIGHT[2])
      for (const k of [a, b, c]) put(v[k], v[k + 1], v[k + 2], roof, light)
    }
    for (const ring of rings)
      for (let i = 0; i < ring.length; i++) {
        const [a, b] = [ring[i] * 3, ring[(i + 1) % ring.length] * 3]
        const [dx, dy] = [v[b] - v[a], v[b + 1] - v[a + 1]]
        // Either winding: the side that faces the light is the one a person can see lit.
        const facing = (dy * LIGHT[0] - dx * LIGHT[1]) / (Math.hypot(dx, dy) || 1)
        const light = 0.88 + 0.2 * facing
        put(v[a], v[a + 1], v[a + 2], wall, light)
        put(v[b], v[b + 1], v[b + 2], wall, light)
        put(v[a], v[a + 1], foot, wall, light * 0.86)
        put(v[b], v[b + 1], v[b + 2], wall, light)
        put(v[b], v[b + 1], foot, wall, light * 0.86)
        put(v[a], v[a + 1], foot, wall, light * 0.86)
      }
  }
  return out
}
