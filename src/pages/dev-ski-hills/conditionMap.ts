import { sunPosition } from '@/lib/geo/solarPosition'
import { HOUR, snowfall, type Location, type SnowPoint } from '@/lib/weather/skiConditions'
import type { SkiHill } from './skiHill'

export type ConditionLayer = 'sun' | 'wind' | 'powder' | 'snow' | 'surface'
export type SunWindow = 'hour' | 'before' | 'after' | 'day'
export type SnowWindow = 'depth' | '24' | '48' | '72' | '168' | 'next24' | 'next48' | 'next72'
export interface MapChoice {
  layer: ConditionLayer
  sun: SunWindow
  snow: SnowWindow
  at: number
}

export const GRID_SIZE = 224
type XY = { x: number; z: number }
interface Ground {
  width: number
  height: number
  spacing?: number
  elevation: (x: number, z: number) => number
  xy: (lng: number, lat: number) => XY
  location: (x: number, z: number) => [number, number]
}

/** Cross-country maps have no downhill physics package. Use the same boundary mask
 * and slope calculation with Mapterhorn samples on an east/south metric grid. */
export function nordicGrid(hill: SkiHill, centre: Location) {
  if (!hill.nordic) throw Error('Missing Nordic terrain')
  const { columns, rows, west, north, dx, dy, step, decimetres } = hill.nordic
  return conditionGrid(
    {
      width: columns * step,
      height: rows * step,
      spacing: step,
      xy: (lng, lat) => ({ x: ((lng - west) / dx) * step, z: ((north - lat) / dy) * step }),
      location: (x, z) => [west + (x / step) * dx, north - (z / step) * dy],
      elevation: (x, z) => decimetres[Math.floor(z / step) * columns + Math.floor(x / step)] / 10,
    },
    hill.boundary.map(([lng, lat]) => [lng, lat]),
    centre,
  )
}

/** The same metre plane and projection as the ride. Scanline mask for the mapped boundary. */
export function conditionGrid(ground: Ground, boundary: readonly Location[], centre: Location) {
  const { width, height, xy, location, elevation } = ground
  const step = ground.spacing ?? Math.max(width, height) / GRID_SIZE
  const cols = Math.ceil(width / step),
    rows = Math.ceil(height / step)
  const n = cols * rows
  const mask = new Uint8Array(n),
    heights = new Float32Array(n),
    east = new Float32Array(n),
    north = new Float32Array(n)
  const ring = boundary.map((p) => xy(...p))
  for (let y = 0; y < rows; y++) {
    const z = (y + 0.5) * step
    const crosses: number[] = []
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length]
      if (p.z > z !== q.z > z) crosses.push(p.x + ((q.x - p.x) * (z - p.z)) / (q.z - p.z))
    })
    crosses.sort((a, b) => a - b)
    let j = 0
    for (let x = 0; x < cols; x++) {
      const m = (x + 0.5) * step
      while (crosses[j] < m) j++
      const k = y * cols + x
      mask[k] = j % 2
      heights[k] = elevation(m, z)
    }
  }
  for (let i = 0; i < n; i++) {
    const left = i % cols === 0 ? i : i - 1
    const right = (i + 1) % cols === 0 ? i : i + 1
    east[i] = (heights[left] - heights[right]) / ((right - left) * step)
    const top = i < cols ? i : i - cols
    const bottom = i >= n - cols ? i : i + cols
    north[i] = (heights[bottom] - heights[top]) / (((bottom - top) / cols) * step)
  }
  const origin = xy(...centre),
    up = xy(centre[0], centre[1] + 0.001)
  const convergence = Math.atan2(up.x - origin.x, origin.z - up.z)
  const corners: [[number, number], [number, number], [number, number], [number, number]] = [
    location(0, 0),
    location(cols * step, 0),
    location(cols * step, rows * step),
    location(0, rows * step),
  ]
  return { mask, heights, east, north, cols, rows, step, xy, centre, convergence, corners }
}
type Grid = ReturnType<typeof conditionGrid>

const rad = Math.PI / 180
/** Parallel rays stepped from the sunward edge. Interpolate the upstream horizon
 * between adjacent cells so an oblique ray doesn't jump a whole row at once.
 * Shadow search stops at the packaged grid. Trees, clouds and remote horizons are not included. */
export function sunlight(grid: Grid, at: number, lit: Uint8Array) {
  const { cols, rows, step, heights, centre, convergence } = grid
  const { elevationDegrees, azimuthDegrees } = sunPosition(at, { lng: centre[0], lat: centre[1] })
  if (elevationDegrees <= 0) return
  const angle = azimuthDegrees * rad + convergence
  const dx = Math.sin(angle),
    dy = -Math.cos(angle)
  const across = Math.abs(dx) > Math.abs(dy)
  const run = across ? dx : dy
  const offset = (across ? dy : dx) / Math.abs(run)
  const neighbour = Math.sign(offset)
  const mix = Math.abs(offset)
  const drop = (step * Math.tan(elevationDegrees * rad)) / Math.abs(run)
  const width = across ? cols : rows,
    height = across ? rows : cols
  let upstream = new Float32Array(height)
  let downstream = new Float32Array(height)
  for (let i = 0; i < width; i++) {
    const x = run > 0 ? width - 1 - i : i
    for (let y = 0; y < height; y++) {
      const k = across ? y * cols + x : x * cols + y
      const next = y + neighbour
      const top =
        i === 0 || next < 0 || next >= height ? -Infinity : upstream[y] * (1 - mix) + upstream[next] * mix - drop
      if (heights[k] >= top) lit[k]++
      downstream[y] = Math.max(top, heights[k])
    }
    const swap = upstream
    upstream = downstream
    downstream = swap
  }
}

function sunCounts(grid: Grid, choice: MapChoice, localHour: number) {
  const lit = new Uint8Array(grid.mask.length)
  const start = { hour: 0, before: -4, after: 1, day: -localHour }[choice.sun]
  const count = { hour: 1, before: 4, after: 4, day: 24 }[choice.sun]
  for (let i = 0; i < count; i++) sunlight(grid, choice.at + (start + i) * HOUR, lit)
  return { lit, count }
}

export function snowValue(point: SnowPoint, index: number, window: SnowWindow) {
  if (index < 0) return null
  if (window === 'depth') return point.hours[index]?.depth ?? null
  const future = window.startsWith('next')
  const hours = Number(future ? window.slice(4) : window)
  return snowfall(point, index + (future ? hours : 0), hours)
}

const depthBreaks = [0, 10, 30, 60, 100, 150]
const freshBreaks = [0, 0.01, 2, 5, 10, 20]
const snowColours = ['#8299ad', '#9bdcfb', '#4e99ef', '#9964e7', '#e55793', '#a81545']
type Key = [string, string][]
/** The same bins drive pixels and the key. */
export function conditionKey({ layer, sun, snow }: MapChoice): Key {
  switch (layer) {
    case 'sun':
      return sun === 'hour'
        ? [
            ['#344360', 'Shade'],
            ['#ffcc22', 'Sun'],
          ]
        : [
            ['#344360', '0 h'],
            ['#847fa0', '1–2 h'],
            ['#ffc463', '3–4 h'],
            ...(sun === 'day' ? [['#ffcf1e', '5+ h'] as [string, string]] : []),
          ]
    case 'wind':
      return [
        ['#4774b3', 'Sheltered'],
        ['#a8b8bc', 'Calm / crosswind'],
        ['#ffb042', 'Exposed'],
        ['#e14972', 'Most exposed'],
      ]
    case 'powder':
      return [
        ['#915fd3', 'Scoured'],
        ['#bccfdb', 'Little drift'],
        ['#53c7fa', 'Lee'],
        ['#1266bf', 'Strong lee'],
      ]
    case 'surface':
      return [
        ['#bc83c6', 'Cold'],
        ['#739cd9', 'Firm'],
        ['#14c6ac', 'Softening'],
        ['#087369', 'Wet'],
      ]
    case 'snow':
      return (snow === 'depth' ? depthBreaks : freshBreaks).map((v, i) => [
        snowColours[i],
        i === 0 ? (snow === 'depth' ? '<10' : '0') : i === 1 && snow !== 'depth' ? '<2' : v + '+',
      ])
  }
}

export function conditionPixels(grid: Grid, points: SnowPoint[], choice: MapChoice, localHour: number) {
  const { layer, at } = choice
  const { rows, cols, step, mask, east, north, heights, convergence } = grid
  const pixels = new Uint8ClampedArray(rows * cols * 4)
  const colours = conditionKey(choice).map(([hex]) => parseInt(hex.slice(1), 16))
  const light =
    layer === 'sun' || layer === 'surface'
      ? sunCounts(grid, layer === 'surface' ? { ...choice, sun: 'hour' } : choice, localHour)
      : null
  const samples = points.map((p) => {
    const i = p.hours.findIndex((h) => h.at === at)
    const hour = p.hours[i]
    const angle = (hour?.from ?? 0) * rad + convergence
    return {
      ...grid.xy(...p.location),
      hour,
      level: p.elevation,
      snow: snowValue(p, i, choice.snow),
      fresh: snowfall(p, i, 24),
      dx: Math.sin(angle),
      dy: Math.cos(angle),
    }
  })
  const breaks = choice.snow === 'depth' ? depthBreaks : freshBreaks
  let painted = 0
  for (let k = 0; k < mask.length; k++) {
    if (!mask[k]) continue
    let bin = 0
    if (layer === 'sun' && light) {
      const n = light.lit[k]
      bin = n === 0 ? 0 : n <= 2 ? 1 : n <= 4 ? 2 : 3
    } else {
      // A coarse model can return one cell for the entire hill. Never interpolate snow
      // amounts into run-level detail, or use an adjacent cell to patch a missing value.
      const x = ((k % cols) + 0.5) * step,
        z = (Math.floor(k / cols) + 0.5) * step
      let nearest = Infinity,
        sample = samples[0]
      for (const s of samples) {
        const d = (s.x - x) ** 2 + (s.z - z) ** 2
        if (d < nearest) {
          nearest = d
          sample = s
        }
      }
      const h = sample?.hour
      if (!h) continue
      if (layer === 'snow') {
        if (sample.snow === null) continue
        while (bin + 1 < breaks.length && sample.snow >= breaks[bin + 1]) bin++
      } else if (layer === 'surface') {
        if (h.temperature === null || sample.level === null || !h.depth || !light) continue
        const warmth = h.temperature - 0.0065 * (heights[k] - sample.level) + (light.lit[k] ? 2 : 0)
        bin = warmth < -6 ? 0 : warmth < -1 ? 1 : warmth < 2 ? 2 : 3
      } else {
        if (h.wind === null || (h.wind > 0 && h.from === null)) continue
        const facing = east[k] * sample.dx + north[k] * sample.dy
        if (layer === 'powder') {
          if (sample.fresh === null) continue
          bin = sample.fresh <= 0 || h.wind < 10 ? 1 : facing > 0.18 ? 0 : facing > -0.12 ? 1 : facing > -0.4 ? 2 : 3
        } else {
          bin = h.wind === 0 ? 1 : facing < -0.12 ? 0 : facing < 0.12 ? 1 : facing < 0.4 ? 2 : 3
        }
      }
    }
    const c = colours[bin]
    pixels[k * 4] = c >> 16
    pixels[k * 4 + 1] = (c >> 8) & 255
    pixels[k * 4 + 2] = c & 255
    pixels[k * 4 + 3] = 255
    painted++
  }
  return { pixels, painted }
}
