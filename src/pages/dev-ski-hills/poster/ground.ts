/**
 * The ground and woods round one hill for its poster, in metres round the hill's middle (east, north). DOM-free: the
 * worker reads the files and pictures.
 */
import type { GroundPoint } from '@/lib/geo/terrainFraming'
import type { SkiHill } from '../skiHill'

const ROUND_M = 40_075_016.7
const mercatorX = (lng: number) => (lng + 180) / 360
const mercatorY = (lat: number) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2

/** A north-up grid of numbers over the hill's metres, read between its cells and clamped at its edge. */
export class Raster {
  constructor(
    readonly data: Float32Array<ArrayBuffer>,
    readonly w: number,
    readonly h: number,
    readonly west: number,
    readonly north: number,
    readonly cell: number,
  ) {}
  at(e: number, n: number): number {
    const c = Math.min(this.w - 1.001, Math.max(0, (e - this.west) / this.cell - 0.5))
    const r = Math.min(this.h - 1.001, Math.max(0, (this.north - n) / this.cell - 0.5))
    const i = c | 0
    const j = r | 0
    const k = j * this.w + i
    const x = c - i
    const y = r - j
    const d = this.data
    return (d[k] * (1 - x) + d[k + 1] * x) * (1 - y) + (d[k + this.w] * (1 - x) + d[k + this.w + 1] * x) * y
  }
  /** 1 well inside the grid, 0 at its edge. */
  inside(e: number, n: number, fade: number): number {
    const c = (e - this.west) / this.cell - 0.5
    const r = (this.north - n) / this.cell - 0.5
    const edge = (Math.min(c, this.w - c, r, this.h - r) * this.cell) / fade
    return edge < 0 ? 0 : edge > 1 ? 1 : edge
  }
  like(data: Float32Array<ArrayBuffer>) {
    return new Raster(data, this.w, this.h, this.west, this.north, this.cell)
  }
}

/** Three box passes each way: near enough to a Gaussian. */
export function blurred(
  from: Float32Array<ArrayBuffer>,
  w: number,
  h: number,
  radius: number,
): Float32Array<ArrayBuffer> {
  const r = Math.round(radius)
  if (r < 1) return from
  let a = Float32Array.from(from)
  let b = new Float32Array(a.length)
  const sweep = (lines: number, count: number, line: number, step: number) => {
    for (let pass = 0; pass < 3; pass++) {
      for (let l = 0; l < lines; l++) {
        const o = l * line
        const last = o + (count - 1) * step
        let sum = 0
        for (let i = -r; i <= r; i++) sum += a[o + Math.min(count - 1, Math.max(0, i)) * step]
        for (let i = 0; i < count; i++) {
          b[o + i * step] = sum / (2 * r + 1)
          sum += (i + r + 1 < count ? a[o + (i + r + 1) * step] : a[last]) - (i - r > 0 ? a[o + (i - r) * step] : a[o])
        }
      }
      ;[a, b] = [b, a]
    }
  }
  sweep(h, w, w, 1)
  sweep(w, h, 1, w)
  return a
}

/** A place in the hill's metres, with its height. */
export type Spot = [number, number, number]

export interface Frame {
  lng: number
  lat: number
  /** Metres to one whole turn of the map at the hill. */
  metres: number
  /** The longer side of the runs and lifts. */
  extent: number
  low: number
  high: number
  /** Every point of the runs and lifts. */
  points: Spot[]
  local: (at: GroundPoint | readonly [number, number]) => Spot
}

export function frameOf(hill: Pick<SkiHill, 'runs' | 'lifts'>): Frame {
  const all = [
    ...hill.runs.flatMap((run) => run.parts.flatMap(({ line }) => line)),
    ...hill.lifts.flatMap((l) => l.line),
  ]
  const span = (i: number) => all.reduce(([a, b], p) => [Math.min(a, p[i]), Math.max(b, p[i])], [Infinity, -Infinity])
  const [west, east] = span(0)
  const [south, north] = span(1)
  const [low, high] = span(2)
  const lng = (west + east) / 2
  const lat = (south + north) / 2
  const metres = ROUND_M * Math.cos((lat * Math.PI) / 180)
  const ox = mercatorX(lng)
  const oy = mercatorY(lat)
  const local: Frame['local'] = (p) => [
    (mercatorX(p[0]) - ox) * metres,
    (oy - mercatorY(p[1])) * metres,
    (p as GroundPoint)[2] ?? 0,
  ]
  const [w, s] = local([west, south])
  const [e, n] = local([east, north])
  return { lng, lat, metres, extent: Math.max(e - w, n - s), low, high, points: all.map(local), local }
}

export const TILE = 512
export interface TileBlock {
  z: number
  x0: number
  y0: number
  across: number
  down: number
}

/** The tiles of the ground near the hill, no finer than the page can show. */
export function tilesNear(frame: Frame, most = 15): TileBlock {
  const half = Math.max(frame.extent * 1.15, Math.min(1500, frame.extent * 3)) / frame.metres
  const z = Math.min(most, Math.max(11, Math.round(Math.log2(frame.metres / TILE / (frame.extent / 850)))))
  const n = 2 ** z
  const ox = mercatorX(frame.lng)
  const oy = mercatorY(frame.lat)
  const [x0, x1, y0, y1] = [ox - half, ox + half, oy - half, oy + half].map((v) => Math.floor(v * n))
  return { z, x0, y0, across: x1 - x0 + 1, down: y1 - y0 + 1 }
}

/** `size`: cells across one tile. */
export function tiledRaster(
  frame: Frame,
  data: Float32Array<ArrayBuffer>,
  { z, x0, y0, across, down }: TileBlock,
  size: number,
): Raster {
  const n = 2 ** z
  return new Raster(
    data,
    across * size,
    down * size,
    (x0 / n - mercatorX(frame.lng)) * frame.metres,
    (mercatorY(frame.lat) - y0 / n) * frame.metres,
    frame.metres / n / size,
  )
}

/** `<hill>-land.bin`, the mountains for 50 km round (`build_land.py`), once inflated. */
export function readLand(frame: Frame, head: DataView, body: Uint8Array): Raster {
  const [version, z, x0, y0, across, down] = [0, 4, 8, 12, 16, 20].map((at) => head.getInt32(at, true))
  if (version !== 1) throw new Error('The land file is of another version')
  const w = across * 256
  const h = down * 256
  const cells = w * h
  const out = new Float32Array(cells)
  for (let i = 0; i < cells; i++) {
    const g = body[i] | (body[i + cells] << 8)
    const step = (g >> 1) ^ -(g & 1)
    const left = i % w ? out[i - 1] : 0
    const above = i >= w ? out[i - w] : 0
    const corner = i % w && i >= w ? out[i - w - 1] : 0
    out[i] = step + left + above - corner
  }
  return tiledRaster(frame, out, { z, x0, y0, across, down }, 256)
}

export interface GroundParts {
  near: Raster
  land: Raster
  /** Share of the ground under trees, 0 to 1. */
  cover: Raster
}

/** The tree cover's picture: its bounds are in the trees' file. */
export function coverRaster(
  frame: Frame,
  [west, south, east, north]: readonly number[],
  picture: { data: Uint8ClampedArray; width: number; height: number },
): Raster {
  const [w, n] = frame.local([west, north])
  const [e, s] = frame.local([east, south])
  const cell = (e - w) / picture.width
  const h = Math.round((n - s) / cell)
  const data = new Float32Array(picture.width * h)
  for (let r = 0; r < h; r++) {
    const from = Math.min(picture.height - 1, Math.floor(((r + 0.5) / h) * picture.height)) * picture.width
    for (let c = 0; c < picture.width; c++) data[r * picture.width + c] = picture.data[(from + c) * 4] / 255
  }
  return new Raster(data, picture.width, h, w, n, cell)
}

export class Land {
  private readonly heights: number[] = []
  private readonly shares: number[] = []
  constructor(
    readonly frame: Frame,
    readonly parts: GroundParts,
  ) {
    // What the woods do outside the cover's picture: this hill's own mean cover at each height.
    const { cover } = parts
    const step = Math.max(1, Math.round(cover.w / 300))
    const seen: Array<[number, number]> = []
    for (let r = 0; r < cover.h; r += step)
      for (let c = 0; c < cover.w; c += step)
        seen.push([
          this.height(cover.west + (c + 0.5) * cover.cell, cover.north - (r + 0.5) * cover.cell),
          cover.data[r * cover.w + c],
        ])
    seen.sort((a, b) => a[0] - b[0])
    const size = Math.max(1, Math.floor(seen.length / 25))
    for (let i = 0; i + size <= seen.length; i += size) {
      const group = seen.slice(i, i + size)
      this.heights.push(group.reduce((sum, g) => sum + g[0], 0) / size)
      this.shares.push(group.reduce((sum, g) => sum + g[1], 0) / size)
    }
  }
  height(e: number, n: number): number {
    const { near, land } = this.parts
    const f = near.inside(e, n, this.frame.extent * 0.12)
    if (f >= 1) return near.at(e, n)
    if (f <= 0) return land.at(e, n)
    return near.at(e, n) * f + land.at(e, n) * (1 - f)
  }
  woods(e: number, n: number, z: number): number {
    const { cover } = this.parts
    const f = cover.inside(e, n, this.frame.extent * 0.1)
    if (f >= 1) return cover.at(e, n)
    const top = this.heights[this.heights.length - 1]
    // Above the picture's heights the woods thin out to nothing over 250 m.
    const thin = Math.min(1, Math.max(0, 1 - (z - top) / 250))
    const usual = interpolate(z, this.heights, this.shares) * thin
    return f <= 0 ? usual : cover.at(e, n) * f + usual * (1 - f)
  }
}

/** `at` in the rising `xs`, read off `ys` and held at the ends. */
export function interpolate(at: number, xs: ArrayLike<number>, ys: ArrayLike<number>): number {
  const last = xs.length - 1
  if (at <= xs[0]) return ys[0]
  if (at >= xs[last]) return ys[last]
  const i = firstAtLeast(xs, at)
  return ys[i - 1] + ((ys[i] - ys[i - 1]) * (at - xs[i - 1])) / (xs[i] - xs[i - 1] || 1)
}

/** The first place in the rising `xs` that is `at` or more. */
export function firstAtLeast(xs: ArrayLike<number>, at: number): number {
  let lo = 0
  let hi = xs.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (xs[mid] < at) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** A line's points at even steps along the ground, `step` metres apart. */
export function evenly(line: readonly Spot[], step: number): Spot[] {
  const at = [0]
  for (let i = 1; i < line.length; i++)
    at.push(at[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]))
  const whole = at[at.length - 1]
  const n = Math.max(2, Math.floor(whole / step) + 1)
  let j = 1
  return Array.from({ length: n }, (_, i) => {
    const d = (whole * i) / (n - 1)
    while (j < line.length - 1 && at[j] < d) j++
    const t = Math.min(1, Math.max(0, (d - at[j - 1]) / (at[j] - at[j - 1] || 1)))
    const [a, b] = [line[j - 1], line[j]]
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
  })
}

/** The same numbers every time, so a poster drawn twice is the same poster. */
export function randoms(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
