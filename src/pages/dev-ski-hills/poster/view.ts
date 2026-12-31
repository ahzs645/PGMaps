/**
 * How the poster's painter looks at a hill, and the choice of where from. Near ground is tipped up towards the reader and
 * far ground lies flat, as on a hand-painted trail map, so the whole hill fits on one page. DOM-free.
 */
import type { SkiHill } from '../skiHill'
import { evenly, firstAtLeast, interpolate, type Land, type Spot } from './ground'

/** The part of the page the runs fill, in pixels. */
export interface Room {
  left: number
  right: number
  top: number
  bottom: number
}

/** Across the page may be this much wider than up it, to fill the room. */
export const MOST_WIDER = 1.3

export class View {
  readonly f: [number, number]
  readonly r: [number, number]
  readonly from: number
  readonly length: number
  readonly depth: number
  private readonly ts: Float64Array
  private readonly tg: Float64Array

  constructor(
    readonly land: Land,
    readonly bearing: number,
    near: number,
    readonly stretch: number,
    far = 0.1,
  ) {
    const { points, extent } = land.frame
    const a = (bearing * Math.PI) / 180
    this.f = [Math.sin(a), Math.cos(a)]
    this.r = [Math.cos(a), -Math.sin(a)]
    let lo = Infinity
    let hi = -Infinity
    for (const [e, n] of points) {
      const d = e * this.f[0] + n * this.f[1]
      lo = Math.min(lo, d)
      hi = Math.max(hi, d)
    }
    this.from = lo
    this.length = Math.max(hi - lo, extent * 0.35)
    this.depth = 2.6 * Math.max(this.length, extent * 0.7)
    const L = this.length
    const flat = 1200
    this.ts = Float64Array.from({ length: flat * 2 }, (_, i) =>
      i < flat ? -0.6 * L + (1.9 * L * i) / (flat - 1) : 1.3 * L + 90_000 ** ((i - flat) / (flat - 1)),
    )
    this.tg = new Float64Array(this.ts.length)
    const slope = (s: number) => {
      const t = Math.min(1, Math.max(0, s / (1.05 * L)))
      return (near + (far - near) * t * t * (3 - 2 * t)) * this.shrink(s) ** 2
    }
    for (let i = 1; i < this.ts.length; i++)
      this.tg[i] = this.tg[i - 1] + ((slope(this.ts[i]) + slope(this.ts[i - 1])) / 2) * (this.ts[i] - this.ts[i - 1])
    const zero = interpolate(0, this.ts, this.tg)
    for (let i = 0; i < this.tg.length; i++) this.tg[i] -= zero
  }
  /** How small things are drawn `s` metres off. */
  shrink(s: number): number {
    return 1 / (1 + Math.max(s, -0.6 * this.length) / this.depth)
  }
  off(e: number, n: number): number {
    return e * this.f[0] + n * this.f[1] - this.from
  }
  across(e: number, n: number): number {
    return e * this.r[0] + n * this.r[1]
  }
  east(s: number, u: number): number {
    return (s + this.from) * this.f[0] + u * this.r[0]
  }
  north(s: number, u: number): number {
    return (s + this.from) * this.f[1] + u * this.r[1]
  }
  /** The page's height of flat ground at the hill's foot. */
  rise(s: number): number {
    return interpolate(s, this.ts, this.tg)
  }
  up(s: number, z: number, rise = this.rise(s)): number {
    const { low } = this.land.frame
    // Ground in front of the hill is not let up over its foot.
    const k = s < 0 ? Math.min(1, -s / (0.15 * this.length)) : 0
    const h = z > low ? (z - low) * (1 - k) : z - low
    return rise + h * this.stretch * this.shrink(s)
  }
  /** Across, up and off. */
  project([e, n, z]: Spot): Spot {
    const s = this.off(e, n)
    return [this.across(e, n) * this.shrink(s), this.up(s, z), s]
  }
}

/** How far off each strip of ground is that the painter goes through, near to far. */
export function strips(view: View, near: number, far: number, reach = 48_000): Float32Array {
  const L = view.length
  const step = (1.9 * L) / near
  return Float32Array.from({ length: near + far }, (_, i) =>
    i < near
      ? -0.6 * L + step * i
      : 1.3 * L + step * 0.7 * (reach / (step * 0.7)) ** ((i - near) / Math.max(1, far - 1)),
  )
}

/** For every column of the page, the highest ground up to each strip: what stands lower behind it is hidden. */
export class Skyline {
  readonly top: Float32Array
  constructor(
    readonly view: View,
    readonly columns: Float64Array,
    readonly off: Float32Array,
  ) {
    const rows = off.length
    this.top = new Float32Array(columns.length * rows)
    const rise = Float64Array.from(off, (s) => view.rise(s))
    const shrink = Float64Array.from(off, (s) => view.shrink(s))
    for (let c = 0; c < columns.length; c++) {
      let most = -Infinity
      for (let i = 0; i < rows; i++) {
        const u = columns[c] / shrink[i]
        const y = view.up(off[i], view.land.height(view.east(off[i], u), view.north(off[i], u)), rise[i])
        if (y > most) most = y
        this.top[c * rows + i] = most
      }
    }
  }
  /** The highest ground in front of something `s` metres off, `back` strips nearer. */
  before(x: number, s: number, back: number): number {
    const c = Math.min(this.columns.length - 1, firstAtLeast(this.columns, x))
    const i = Math.min(this.off.length - 1, Math.max(0, firstAtLeast(this.off, s) - back))
    return this.top[c * this.off.length + i]
  }
  sees([x, y, s]: Spot, slack: number): boolean {
    return y >= this.before(x, s, 2) - slack
  }
}

/** Pixels to a metre, across and up, that fit a box of the picture in the room. */
export function fit(wide: number, tall: number, room: Room): { across: number; up: number } {
  const w = (room.right - room.left) / Math.max(wide, 1)
  const h = (room.bottom - room.top) / Math.max(tall, 1)
  return { across: Math.min(w, h * MOST_WIDER), up: Math.min(h, w * MOST_WIDER) }
}

const least = (values: readonly number[]) => values.reduce((a, b) => Math.min(a, b), Infinity)
const most = (values: readonly number[]) => values.reduce((a, b) => Math.max(a, b), -Infinity)

/**
 * The view that shows the runs best on a page of this shape, by trying them: runs in sight, well apart from each other,
 * lifts going up the page, and no more stretch than that needs. `bearing` holds the way it looks.
 */
export function chooseView(
  land: Land,
  hill: Pick<SkiHill, 'runs' | 'lifts'>,
  room: Room,
  bearing?: number,
  sign = false,
): View {
  const { frame } = land
  const step = frame.extent / 300
  const runs = hill.runs.map((run) => run.parts.flatMap((part) => evenly(part.line.map(frame.local), step)))
  const points = runs.flat()
  const owner = runs.flatMap((run, i) => run.map(() => i))
  const every = Math.max(1, Math.floor(points.length / 420))
  const lifts = hill.lifts.map(({ line }) => [line[0], line[line.length - 1]].map(frame.local))
  // Low hills are drawn taller, and a tall page wants a taller hill.
  const shape = (room.bottom - room.top) / (room.right - room.left)
  const lowest = Math.max(1, (0.6 * shape * frame.extent) / (frame.high - frame.low))

  // A sign looks down more steeply all the way to the far side, keeping the woods inside its snowy rim.
  const make = (b: number, near: number, stretch: number) => new View(land, b, near, stretch, sign ? 0.72 : 0.1)
  const score = (b: number, near: number, stretch: number) => {
    const view = make(b, near, stretch)
    const placed = points.map((p) => view.project(p))
    const xs = placed.map((p) => p[0])
    const ys = placed.map((p) => p[1])
    const left = least(xs)
    const right = most(xs)
    const columns = Float64Array.from({ length: 150 }, (_, i) => left + ((right - left) * i) / 149)
    const skyline = new Skyline(view, columns, strips(view, 170, 0))
    const ok = placed.map((p) => skyline.sees(p, frame.extent * 0.006))
    const k = fit(right - left, most(ys) - least(ys), room)
    let apart = 0
    let counted = 0
    for (let i = 0; i < placed.length; i += every) {
      if (!ok[i]) continue
      let nearest = 60 ** 2
      for (let j = 0; j < placed.length; j += every) {
        if (owner[j] === owner[i]) continue
        nearest = Math.min(nearest, ((xs[i] - xs[j]) * k.across) ** 2 + ((ys[i] - ys[j]) * k.up) ** 2)
      }
      apart += Math.sqrt(nearest)
      counted++
    }
    let climb = 0
    let whole = 0
    for (const [bottom, top] of lifts) {
      const [x0, y0] = view.project(bottom)
      const [x1, y1] = view.project(top)
      const long = Math.hypot(top[0] - bottom[0], top[1] - bottom[1])
      climb += ((y1 - y0) / Math.max(1e-6, Math.hypot(x1 - x0, y1 - y0))) * long
      whole += long
    }
    const up = whole ? Math.max(0, climb / whole) : 1
    const seen = ok.filter(Boolean).length / ok.length
    return seen ** 2 * (apart / Math.max(1, counted)) * (0.5 + 0.5 * up) * (sign ? 1 : 1 - 0.1 * (stretch / lowest - 1))
  }
  const best = (tries: Array<[number, number, number]>) =>
    tries.map((t) => ({ t, score: score(...t) })).reduce((a, b) => (b.score > a.score ? b : a)).t
  if (sign) {
    const way = bearing ?? best(Array.from({ length: 24 }, (_, i) => [i * 15, 1.05, 0.8]))[0]
    return make(way, 1.05, 0.8)
  }
  const way = bearing ?? best(Array.from({ length: 24 }, (_, i) => [i * 15, 0.7, lowest * 1.2]))[0]
  const [b, near, stretch] = best(
    (bearing === undefined ? [-8, 0, 8] : [0]).flatMap((turn) =>
      [0.45, 0.65, 0.85, 1.05].flatMap((n) =>
        [1, 1.3, 1.7].map((e): [number, number, number] => [way + turn, n, lowest * e]),
      ),
    ),
  )
  return make((b + 360) % 360, near, stretch)
}
