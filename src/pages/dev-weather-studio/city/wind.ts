import { CITY_CELL, CITY_N as N, CITY_SPAN, type CityGrid } from './types'

/** Cell-centre components as fractions of the prescribed background speed. */
export type CityWind = { east: Float32Array; north: Float32Array }

const S = N + 2 // one halo of prescribed potential around the city
const SIZE = S * S
const LIMIT = 3

function cityIndex(k: number) {
  return (Math.floor(k / S) - 1) * N + (k % S) - 1
}

/** Only cells with a face-connected path to the outside can receive
 * horizontal flow. Leave sealed courtyards and wall corners isolated. */
function openCells(buildings: Float32Array) {
  const air = new Uint8Array(SIZE)
  const queue = new Int32Array(N * N)
  let count = 0
  function visit(k: number) {
    if (air[k] || buildings[cityIndex(k)] !== 0) return
    air[k] = 1
    queue[count++] = k
  }
  // The halo counts as open, but is never a solve variable.
  for (let i = 0; i < S; i++) air[i] = air[SIZE - S + i] = air[i * S] = air[i * S + S - 1] = 1
  for (let i = 1; i <= N; i++) {
    visit(S + i)
    visit(N * S + i)
    visit(i * S + 1)
    visit(i * S + N)
  }
  for (let i = 0; i < count; i++) {
    const k = queue[i]
    visit(k - S)
    visit(k + S)
    visit(k - 1)
    visit(k + 1)
  }

  // A one-face pocket has zero net flux through that face. Removing
  // these branches exactly keeps long, blind alleys still even on a
  // bounded iteration budget. A halo node has no degree entry.
  const degree = new Uint8Array(SIZE)
  for (let i = 0; i < count; i++) {
    const k = queue[i]
    degree[k] = air[k - 1] + air[k + 1] + air[k - S] + air[k + S]
  }
  for (let i = 0; i < count; i++) {
    let k = queue[i]
    while (degree[k] === 1) {
      degree[k] = air[k] = 0
      k = air[k - 1] ? k - 1 : air[k + 1] ? k + 1 : air[k - S] ? k - S : k + S
      if (degree[k]) degree[k]--
    }
  }
  return { air, degree }
}

/** Illustrative street-level potential flow. Each open face transports the
 * difference of neighbouring potentials. At a wall that flux is exactly zero.
 * Relaxing to the mean of open neighbours balances inflow and outflow.
 * No vertical escape, terrain, drag, turbulence or measured street weather. */
export function cityWind(grid: CityGrid, direction: number): CityWind {
  const east = new Float32Array(N * N)
  const north = new Float32Array(N * N)
  if (!Number.isFinite(direction) || grid.buildings.length !== N * N) return { east, north }
  const bearing = ((((direction % 360) + 360) % 360) * Math.PI) / 180
  const u = -Math.sin(bearing)
  const v = -Math.cos(bearing)
  if (grid.buildings.every((height) => height === 0)) {
    east.fill(Math.abs(u) < 1e-12 ? 0 : u)
    north.fill(Math.abs(v) < 1e-12 ? 0 : v)
    return { east, north }
  }
  const { air, degree } = openCells(grid.buildings)
  const phi = new Float64Array(SIZE)
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) if (air[y * S + x]) phi[y * S + x] = (x - (S - 1) / 2) * u - (y - (S - 1) / 2) * v

  // Red-black successive over-relaxation. Excluded cells stay zero in
  // the sum and do not enter the divisor. Halo values remain prescribed.
  // Fixed budget for this 128² grid, checked against a separate converged
  // graph-Laplacian solve on the city footprints. Only visit open cells.
  const omega = 1.955
  const weights = new Float64Array(SIZE)
  const order = new Int32Array(N * N)
  let count = 0
  for (let parity = 0; parity < 2; parity++) {
    for (let y = 1; y <= N; y++) {
      for (let x = 1 + ((parity + y + 1) % 2); x <= N; x += 2) {
        const k = y * S + x
        if (!degree[k]) continue
        weights[k] = omega / degree[k]
        order[count++] = k
      }
    }
  }
  for (let sweep = 0; sweep < 384; sweep++) {
    for (let i = 0; i < count; i++) {
      const k = order[i]
      phi[k] = (1 - omega) * phi[k] + weights[k] * (phi[k - 1] + phi[k + 1] + phi[k - S] + phi[k + S])
    }
  }

  // Average opposing face flows to the cell centre. Bound the displayed
  // factor near unresolved corners and thin gaps, preserving its direction.
  for (let i = 0; i < count; i++) {
    const k = order[i]
    const j = cityIndex(k)
    const dx = ((air[k + 1] ? phi[k + 1] : phi[k]) - (air[k - 1] ? phi[k - 1] : phi[k])) / 2
    const dy = ((air[k - S] ? phi[k - S] : phi[k]) - (air[k + S] ? phi[k + S] : phi[k])) / 2
    const speed = Math.hypot(dx, dy)
    if (speed < 1e-5) continue
    const scale = speed > LIMIT ? LIMIT / speed : 1
    east[j] = dx * scale
    north[j] = dy * scale
  }
  return { east, north }
}

/** Bilinear interpolation in local metres. Use the nearest centre, two
 * face midpoints and their shared corner. This reduces to ordinary bilinear
 * sampling in open air. At a wall keep the tangent and zero the normal.
 * Corners touching two differently oriented walls are stagnation points. */
export function sampleWind(wind: CityWind, east: number, north: number): [number, number] {
  if (!(Math.abs(east) <= CITY_SPAN / 2 && Math.abs(north) <= CITY_SPAN / 2)) return [0, 0]
  const x = east / CITY_CELL + (N - 1) / 2
  const y = -north / CITY_CELL + (N - 1) / 2
  const col = Math.min(N - 1, Math.round(x))
  const row = Math.min(N - 1, Math.round(y))
  const a = row * N + col
  const { east: u, north: v } = wind
  if (!u[a] && !v[a]) return [0, 0]
  const b = row * N + Math.min(N - 1, Math.max(0, col + (x < col ? -1 : 1)))
  const c = Math.min(N - 1, Math.max(0, row + (y < row ? -1 : 1))) * N + col
  const d = b + c - a
  const bx = !!(u[b] || v[b])
  const by = !!(u[c] || v[c])
  const diagonal = !!(u[d] || v[d])
  const tx = 2 * Math.abs(x - col)
  const ty = 2 * Math.abs(y - row)
  const ux = bx ? (u[a] + u[b]) / 2 : 0
  const vx = bx ? (v[a] + v[b]) / 2 : v[a]
  const uy = by ? (u[a] + u[c]) / 2 : u[a]
  const vy = by ? (v[a] + v[c]) / 2 : 0
  const open = bx && by && diagonal
  const cornerU = open ? (u[a] + u[b] + u[c] + u[d]) / 4 : !by && !diagonal ? ux : 0
  const cornerV = open ? (v[a] + v[b] + v[c] + v[d]) / 4 : !bx && !diagonal ? vy : 0
  return [
    (1 - ty) * ((1 - tx) * u[a] + tx * ux) + ty * ((1 - tx) * uy + tx * cornerU),
    (1 - ty) * ((1 - tx) * v[a] + tx * vx) + ty * ((1 - tx) * vy + tx * cornerV),
  ]
}
