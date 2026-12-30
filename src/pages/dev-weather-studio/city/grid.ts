import { CITY_CELL, CITY_N, CITY_SPAN, type CityGrid, type CityPoint, type CitySite, type CityTerrain } from './types'

const half = CITY_SPAN / 2
const stride = CITY_N + 1
const epsilon = 1e-8 // metres, for intersections lying exactly on a cell centre

/** Internal grid lines belong to the cell east/south of the line. Include all four outer edges. */
export function cellAt(east: number, north: number): number {
  if (!(east >= -half && east <= half && north >= -half && north <= half)) return -1
  const column = Math.min(CITY_N - 1, Math.floor((east + half) / CITY_CELL))
  const row = Math.min(CITY_N - 1, Math.floor((half - north) / CITY_CELL))
  return row * CITY_N + column
}

function mix(a: number, b: number, fraction: number) {
  // A missing neighbour with zero weight must not invalidate an exact node.
  if (fraction === 0) return a
  if (fraction === 1) return b
  return a + fraction * (b - a)
}

/** Bilinear DEM sample. Geometry extending past the patch uses the nearest edge. */
export function groundAt(terrain: CityTerrain, east: number, north: number): number {
  if (!Number.isFinite(east) || !Number.isFinite(north)) return NaN
  const x = Math.min(CITY_N, Math.max(0, (east + half) / CITY_CELL))
  const y = Math.min(CITY_N, Math.max(0, (half - north) / CITY_CELL))
  const left = Math.min(CITY_N - 1, Math.floor(x))
  const top = Math.min(CITY_N - 1, Math.floor(y))
  const i = top * stride + left
  const z = terrain.elevation
  const value = mix(mix(z[i], z[i + 1], x - left), mix(z[i + stride], z[i + stride + 1], x - left), y - top)
  return Number.isFinite(value) ? value : NaN
}

function validRing(ring: CityPoint[]) {
  if (ring.length < 3) return false
  let area = 0
  let a = ring[ring.length - 1]
  for (const b of ring) {
    area += a[0] * b[1] - a[1] * b[0]
    a = b
  }
  return Number.isFinite(area) && area !== 0
}

// Tile clipping can collapse a tiny hole to a line. Keep the exterior but
// never promote a hole to a shell if the exterior itself is degenerate.
function usableRings(rings: CityPoint[][]) {
  if (!rings.length || !validRing(rings[0])) return []
  for (let i = 1; i < rings.length; i++) {
    if (!validRing(rings[i])) return rings.filter(validRing)
  }
  return rings
}

/** Pair even-odd crossings across the exterior and all holes, independent of winding.
 * The half-open edge rule counts a shared vertex once. Include horizontal edges and
 * isolated top vertices separately so the entire boundary is pickable. */
function spans(rings: CityPoint[][], north: number, cover: (west: number, east: number) => void) {
  const crossings: number[] = []
  for (const ring of rings) {
    let a = ring[ring.length - 1]
    for (const b of ring) {
      if (a[1] === north) {
        const end = b[1] === north ? b[0] : a[0]
        cover(Math.min(a[0], end), Math.max(a[0], end))
      }
      if ((a[1] <= north && b[1] > north) || (b[1] <= north && a[1] > north)) {
        crossings.push(a[0] + ((north - a[1]) * (b[0] - a[0])) / (b[1] - a[1]))
      }
      a = b
    }
  }
  if (crossings.length === 2) {
    cover(Math.min(crossings[0], crossings[1]), Math.max(crossings[0], crossings[1]))
    return
  }
  if (crossings.length > 2) crossings.sort((a, b) => a - b)
  for (let i = 1; i < crossings.length; i += 2) cover(crossings[i - 1], crossings[i])
}

export function inFootprint(rings: CityPoint[][], east: number, north: number): boolean {
  if (!Number.isFinite(east) || !Number.isFinite(north)) return false
  let hit = false
  spans(usableRings(rings), north, (left, right) => {
    if (east >= left - epsilon && east <= right + epsilon) hit = true
  })
  return hit
}

function rasterize(shape: CityPoint[][], target: Float32Array | Uint8Array, value: number, keepSmall: boolean) {
  const rings = usableRings(shape)
  if (!rings.length) return
  let south = Infinity
  let north = -Infinity
  for (const point of rings[0]) {
    south = Math.min(south, point[1])
    north = Math.max(north, point[1])
  }
  south = Math.max(-half, south)
  north = Math.min(half, north)
  if (south >= north) return
  const start = Math.ceil((half - north) / CITY_CELL - 0.5)
  const end = Math.floor((half - south) / CITY_CELL - 0.5)
  let covered = false
  for (let row = start; row <= end; row++) {
    spans(rings, half - (row + 0.5) * CITY_CELL, (left, right) => {
      const first = Math.max(0, Math.ceil((left + half - epsilon) / CITY_CELL - 0.5))
      const last = Math.min(CITY_N - 1, Math.floor((right + half + epsilon) / CITY_CELL - 0.5))
      for (let col = first; col <= last; col++) {
        const i = row * CITY_N + col
        target[i] = Math.max(target[i], value)
        covered = true
      }
    })
  }
  if (covered || !keepSmall) return

  // A sub-cell roof may miss every centre. Use one cell along the widest section
  // at mid-height, avoiding the empty centre of a concave or courtyard footprint.
  const middle = (north + south) / 2
  let width = 0
  let index = -1
  spans(rings, middle, (left, right) => {
    const from = Math.max(-half, left)
    const to = Math.min(half, right)
    if (to - from > width) {
      width = to - from
      index = cellAt((from + to) / 2, middle)
    }
  })
  if (index >= 0) target[index] = Math.max(target[index], value)
}

/** A 2D obstruction grid uses the tallest roof in a cell, including raised parts.
 * It cannot resolve clearance underneath them. Mapped water remains independent. */
export function cityGrid(site: CitySite): CityGrid {
  const elevation = new Float32Array(CITY_N * CITY_N)
  const buildings = new Float32Array(elevation.length)
  const water = new Uint8Array(elevation.length)
  const z = site.terrain.elevation
  for (let row = 0; row < CITY_N; row++) {
    for (let col = 0; col < CITY_N; col++) {
      const i = row * stride + col
      elevation[row * CITY_N + col] = (z[i] + z[i + 1] + z[i + stride] + z[i + stride + 1]) / 4
    }
  }
  for (const { rings, height } of site.features.buildings) {
    if (Number.isFinite(height) && height > 0) rasterize(rings, buildings, height, true)
  }
  for (const rings of site.features.water) rasterize(rings, water, 1, false)
  return { elevation, buildings, water }
}
