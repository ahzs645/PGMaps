import { cellAt } from './grid'
import { CITY_CELL, CITY_N, CITY_SPAN, type CityGrid } from './types'
import { sampleWind, type CityWind } from './wind'

const STEP = CITY_CELL * 0.35
const HALF = 32
const TAIL = 10
const PARTICLES = 1024
const LOOP = 60
const MIN_FLOW = 0.01

type Path = {
  /** Metres east, north and cumulative travel time at a background speed of 1 m/s. */
  points: Float64Array
  first: number
  last: number
  phase: number
  birth: number
}
export type Streamlines = readonly Path[]

/** Trace both ways so air can enter at the boundary. A step is shorter
 * than a cell, so a diagonal move can touch at most two extra cells. */
function trace(points: Float64Array, sign: number, grid: CityGrid, wind: CityWind) {
  let i = HALF
  let x = points[3 * i]
  let y = points[3 * i + 1]
  let cell = cellAt(x, y)
  let [u, v] = sampleWind(wind, x, y)
  for (let count = 0; count < HALF; count++) {
    const speed = Math.sqrt(u * u + v * v)
    if (!(speed >= MIN_FLOW)) break
    const half = (sign * STEP) / (2 * speed)
    const [du, dv] = sampleWind(wind, x + half * u, y + half * v)
    const factor = Math.sqrt(du * du + dv * dv)
    if (!(factor >= MIN_FLOW) || u * du + v * dv <= 0) break
    const dt = (sign * STEP) / factor
    x += dt * du
    y += dt * dv
    const next = cellAt(x, y)
    if (next < 0 || grid.buildings[next]) break
    const dx = (next % CITY_N) - (cell % CITY_N)
    const diagonal = dx !== 0 && next - cell !== dx
    if (diagonal && (grid.buildings[cell + dx] || grid.buildings[next - dx])) break
    const velocity = sampleWind(wind, x, y)
    u = velocity[0]
    v = velocity[1]
    if (!(u * du + v * dv > 0)) break
    cell = next
    i += sign
    points[3 * i] = x
    points[3 * i + 1] = y
    points[3 * i + 2] = points[3 * (i - sign) + 2] + dt
  }
  return i
}

/** Rebuild only when the flow field changes. Stratify over available air
 * cells rather than losing particles to rooftops on dense city blocks. */
export function createStreamlines(grid: CityGrid, wind: CityWind): Streamlines {
  let seed = 34761
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const cells: number[] = []
  for (let i = 0; i < grid.buildings.length; i++) {
    if (!grid.buildings[i] && wind.east[i] ** 2 + wind.north[i] ** 2 >= MIN_FLOW ** 2) cells.push(i)
  }
  const paths: Path[] = []
  const count = Math.min(PARTICLES, cells.length * 2)
  for (let k = 0; k < count; k++) {
    const cell = cells[Math.floor(((k + random()) * cells.length) / count)]
    const points = new Float64Array(3 * (HALF * 2 + 1))
    points[3 * HALF] = ((cell % CITY_N) + random()) * CITY_CELL - CITY_SPAN / 2
    points[3 * HALF + 1] = CITY_SPAN / 2 - (Math.floor(cell / CITY_N) + random()) * CITY_CELL
    const first = trace(points, -1, grid, wind)
    const last = trace(points, 1, grid, wind)
    if (last - first >= 3) paths.push({ points, first, last, phase: random(), birth: random() * LOOP })
  }
  return paths
}

type Draw = (east1: number, north1: number, east2: number, north2: number, speedFactor: number, opacity: number) => void

/** Stateless scrubbing in seconds. Stagger the minute wrap, fading each
 * particle independently at its reset and at the ends of its path. */
export function drawStreamlines(paths: Streamlines, speed: number, time: number, draw: Draw) {
  if (!(speed > 0) || !Number.isFinite(speed) || !Number.isFinite(time)) return
  const mps = speed / 3.6
  const seconds = time % LOOP
  const trail = 6 + mps * 2.4
  for (const { points, first, last, phase, birth } of paths) {
    const duration = points[3 * last + 2] - points[3 * first + 2]
    const age = (seconds + birth + LOOP) % LOOP
    // Anchor the heads at t=0 so changing speed in a static comparison
    // changes the trail lengths while keeping the same sampling positions.
    const offset = phase * duration + (age - birth) * mps
    const t = offset - duration * Math.floor(offset / duration)
    const fade = Math.min(1, age, LOOP - age, Math.min(t, duration - t) / Math.min(duration / 5, 2 + mps * 0.55))
    if (!fade) continue
    const now = points[3 * first + 2] + t
    let lo = first
    let hi = last
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (points[3 * mid + 2] > now) hi = mid
      else lo = mid
    }
    const start = points[3 * lo + 2]
    const head = lo + (now - start) / (points[3 * hi + 2] - start)
    // Clip both ends continuously. At most 11 segments per particle,
    // even if a narrow street accelerates flow past the trail length.
    for (let i = Math.max(first, lo - TAIL); i <= lo; i++) {
      const j = 3 * i
      const dt = points[j + 5] - points[j + 2]
      const a = Math.max(0, head - TAIL - i, (now - trail - points[j + 2]) / dt)
      const b = Math.min(1, head - i)
      if (a >= b) continue
      const mid = (a + b) / 2
      const loss = Math.max((head - i - mid) / TAIL, (now - points[j + 2] - mid * dt) / trail)
      const x = points[j],
        y = points[j + 1]
      const dx = points[j + 3] - x,
        dy = points[j + 4] - y
      draw(x + a * dx, y + a * dy, x + b * dx, y + b * dy, STEP / dt, fade * (1 - loss))
    }
  }
}
