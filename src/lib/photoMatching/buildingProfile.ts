/** Form an angular horizon from a registered building mesh. Only the search
 * uses this height grid. Rendering and landmark picks use the full mesh.
 * Axes are east/up/south in metres. Window triangles and small railings
 * should not occupy an entire column like an exterior wall. */
export interface BuildingMesh {
  positions: Float32Array
  indices: Uint32Array
  base: number
}
const cell = 0.25
export function buildingProfile({ positions: p, indices, base }: BuildingMesh) {
  let west = Infinity,
    north = Infinity,
    east = -Infinity,
    south = -Infinity
  for (let i = 0; i < p.length; i += 3) {
    west = Math.min(west, p[i])
    east = Math.max(east, p[i])
    north = Math.min(north, p[i + 2])
    south = Math.max(south, p[i + 2])
  }
  const w = Math.ceil((east - west) / cell) + 1,
    h = Math.ceil((south - north) / cell) + 1
  if (!Number.isFinite(w * h) || w * h > 16_000_000) throw Error('The building model is outside the matching area.')
  const grid = new Float32Array(w * h)
  for (let t = 0; t < indices.length; t += 3) {
    const i = indices[t] * 3,
      j = indices[t + 1] * 3,
      k = indices[t + 2] * 3
    const x = (p[i] - west) / cell,
      z = (p[i + 2] - north) / cell
    const u = (p[j] - p[i]) / cell,
      v = (p[j + 2] - p[i + 2]) / cell,
      a = (p[k] - p[i]) / cell,
      b = (p[k + 2] - p[i + 2]) / cell
    const det = u * b - a * v
    if (Math.abs(det) < 0.1 || Math.max(p[i + 1], p[j + 1], p[k + 1]) < base + 1) continue
    const minX = Math.ceil(x + Math.min(0, u, a)),
      maxX = Math.floor(x + Math.max(0, u, a))
    const minZ = Math.ceil(z + Math.min(0, v, b)),
      maxZ = Math.floor(z + Math.max(0, v, b))
    for (let iz = minZ; iz <= maxZ; iz++)
      for (let ix = minX; ix <= maxX; ix++) {
        const r = ((ix - x) * b - (iz - z) * a) / det,
          s = ((iz - z) * u - (ix - x) * v) / det
        if (r < 0 || s < 0 || r + s > 1) continue
        const at = iz * w + ix
        grid[at] = Math.max(grid[at], p[i + 1] + r * (p[j + 1] - p[i + 1]) + s * (p[k + 1] - p[i + 1]) - base)
      }
  }
  function height(x: number, z: number) {
    const ix = Math.round((x - west) / cell),
      iz = Math.round((z - north) / cell)
    return ix < 0 || iz < 0 || ix >= w || iz >= h ? 0 : grid[iz * w + ix]
  }
  // The near wall creates a second usable edge below the skyline, e.g.
  // where a low entrance canopy stands in front of a taller building.
  function panorama(x: number, y: number, z: number, step: number) {
    const n = Math.round(360 / step)
    const rise = new Float32Array(n).fill(-Infinity),
      depth = new Float32Array(n),
      front = new Float32Array(n),
      ledge = new Float32Array(n)
    for (let k = 0; k < n; k++) {
      const angle = (k * 2 * Math.PI) / n,
        dx = Math.sin(angle),
        dz = -Math.cos(angle)
      let best = -Infinity
      for (let d = 1; d < 240; d += d < 60 ? 0.4 : 1.25) {
        const top = height(x + d * dx, z + d * dz)
        if (!top) continue
        const slope = (base + top - y) / d
        if (!front[k]) {
          front[k] = d
          ledge[k] = slope
        }
        if (slope > best) {
          best = slope
          rise[k] = slope
          depth[k] = d
        }
        if (best > 0 && best * d > maxHeight - y) break
      }
    }
    return { rise, depth, front, ledge, step }
  }
  let maxHeight = base
  for (let i = 1; i < p.length; i += 3) maxHeight = Math.max(maxHeight, p[i])
  return { height, panorama }
}
