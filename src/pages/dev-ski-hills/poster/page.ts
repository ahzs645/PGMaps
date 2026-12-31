/**
 * Where a hill falls on the poster: every run, lift, area and place put on the page, in the form the trail map's own
 * pictures have (`TrailPicture`), so the page's choices, details and planned route work on it too. DOM-free.
 */
import type { GroundPoint } from '@/lib/geo/terrainFraming'
import type { SkiHill } from '../skiHill'
import type { PictureLine, TrailPicture } from '../trailMap'
import { blurred, evenly, type Frame, type Spot } from './ground'
import { fit, Skyline, strips, type Room, type View } from './view'

const STEP_PX = 6
/** A shorter piece of a line, seen or hidden, is not worth a break. */
const ISLAND_PX = 14
const CELLS = 4000

/**
 * The painter's licence: more page where the runs are crowded, less where there are only woods. Done across and up the
 * page each on its own, so what hides what does not change.
 */
class Spread {
  private readonly lo: number
  private readonly step: number
  private readonly page: Float64Array
  constructor(values: readonly number[], from: number, to: number) {
    const lo = values.reduce((a, b) => Math.min(a, b), Infinity)
    const hi = values.reduce((a, b) => Math.max(a, b), -Infinity)
    const span = hi - lo || 1
    this.lo = lo - 3 * span
    this.step = (span * 13) / CELLS
    const count = new Float32Array(CELLS + 1)
    for (const v of values) count[Math.round((v - this.lo) / this.step)]++
    const smooth = blurred(count, CELLS + 1, 1, (span * 0.055) / this.step)
    const first = Math.round((lo - this.lo) / this.step)
    const last = Math.round((hi - this.lo) / this.step)
    const mean = (a: Float32Array) => a.slice(first, last + 1).reduce((s, v) => s + v, 0) / (last - first + 1)
    const usual = mean(smooth)
    let r = smooth.map((c) => Math.min(1.7, Math.max(0.62, (c / usual + 0.25) ** 0.42)))
    r = blurred(r, CELLS + 1, 1, (span * 0.03) / this.step)
    const before = first - Math.round((0.12 * span) / this.step)
    const after = last + Math.round((0.12 * span) / this.step)
    r = r.map((v, i) => (i < before ? r[before] : i > after ? r[after] : v))
    this.page = new Float64Array(CELLS + 1)
    for (let i = 1; i <= CELLS; i++) this.page[i] = this.page[i - 1] + (r[i] + r[i - 1]) / 2
    const [a, b] = [this.at(lo), this.at(hi)]
    const k = (to - from) / (b - a || 1)
    for (let i = 0; i <= CELLS; i++) this.page[i] = from + (this.page[i] - a) * k
  }
  at(v: number): number {
    const c = (v - this.lo) / this.step
    const i = Math.min(CELLS - 1, Math.max(0, Math.floor(c)))
    return this.page[i] + (this.page[i + 1] - this.page[i]) * (c - i)
  }
  /** Back from the page; it falls towards larger values up the page. */
  back(p: number): number {
    const down = this.page[CELLS] < this.page[0]
    let lo = 0
    let hi = CELLS
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (down ? this.page[mid] > p : this.page[mid] < p) lo = mid
      else hi = mid
    }
    const t = (p - this.page[lo]) / (this.page[hi] - this.page[lo] || 1)
    return this.lo + (lo + t) * this.step
  }
}

/**
 * Which places of a line are drawn: those in sight, and stretches always less than `tree` under a crest. The woods along a
 * ridge are as high, and a boundary there stays whole.
 */
export function grazing(seen: boolean[], under: readonly number[], tree: number): boolean[] {
  const out = [...seen]
  for (let a = 0, b = 0; a < out.length; a = b) {
    let deepest = 0
    for (b = a; b < out.length && out[b] === out[a]; b++) deepest = Math.max(deepest, under[b])
    if (!out[a] && deepest < tree) out.fill(true, a, b)
  }
  return out
}

/** Leaves no scrap of a line, seen or hidden, shorter than `ISLAND_PX`. */
function tidy(seen: boolean[], xy: ReadonlyArray<readonly [number, number]>): boolean[] {
  const out = [...seen]
  for (const want of [false, true]) {
    let a = 0
    while (a < out.length) {
      let b = a + 1
      let long = 0
      while (b < out.length && out[b] === out[a]) {
        long += Math.hypot(xy[b][0] - xy[b - 1][0], xy[b][1] - xy[b - 1][1])
        b++
      }
      if (out[a] === want && b - a < out.length && long < ISLAND_PX) out.fill(!want, a, b)
      a = b
    }
  }
  return out
}

export class Page {
  readonly frame: Frame
  readonly skyline: Skyline
  /** Pixels to a metre at the hill's foot, up the page. */
  readonly scale: number
  readonly slack: number
  private readonly x: Spread
  private readonly y: Spread

  constructor(
    readonly hill: SkiHill,
    readonly view: View,
    readonly w: number,
    readonly h: number,
    room: Room,
    /** Only these runs, for the inset. */
    readonly only: ReadonlySet<string> | null = null,
    /** The sign fits the outline too, leaving the paper outside it for the frame. */
    fitOutline = false,
  ) {
    const frame = (this.frame = view.land.frame)
    this.slack = frame.extent * 0.004
    const lines = (only ? hill.runs.filter(({ id }) => only.has(id)) : hill.runs)
      .flatMap((run) => run.parts.map(({ line }) => line))
      .concat(only ? [] : hill.lifts.map(({ line }) => line))
    if (fitOutline && hill.boundary.length) lines.push(hill.boundary)
    const placed = lines.flatMap((line) => {
      const points = fitOutline
        ? this.laid(line, frame.extent / 400)
        : evenly(line.map(frame.local), frame.extent / 400)
      return points.map((p) => view.project(p))
    })
    // A lift is drawn between its recorded end heights, which can differ from the sampled ground.
    if (fitOutline)
      for (const lift of hill.lifts)
        for (const p of [lift.line[0], lift.line[lift.line.length - 1]]) placed.push(view.project(frame.local(p)))
    const range = (values: number[]) => [
      values.reduce((a, b) => Math.min(a, b), Infinity),
      values.reduce((a, b) => Math.max(a, b), -Infinity),
    ]
    let seen = placed
    if (!fitOutline) {
      const [left, right] = range(placed.map((p) => p[0]))
      const rough = new Skyline(
        view,
        Float64Array.from({ length: 400 }, (_, i) => left + ((right - left) * i) / 399),
        strips(view, 400, 0),
      )
      seen = placed.filter((p) => rough.sees(p, this.slack))
    }
    const [x0, x1] = range(seen.map((p) => p[0]))
    const [y0, y1] = range(seen.map((p) => p[1]))
    const k = fit(x1 - x0, y1 - y0, room)
    this.scale = Math.sqrt(k.across * k.up)
    const middle = (room.left + room.right) / 2
    const half = ((x1 - x0) * k.across) / 2
    const foot = room.bottom - Math.max(0, (room.bottom - room.top - (y1 - y0) * k.up) * 0.35)
    this.x = new Spread(
      seen.map((p) => p[0]),
      middle - half,
      middle + half,
    )
    this.y = new Spread(
      seen.map((p) => p[1]),
      foot,
      foot - (y1 - y0) * k.up,
    )
    this.skyline = new Skyline(
      view,
      Float64Array.from({ length: Math.ceil(w / 2) }, (_, c) => this.x.back((c + 0.5) * 2)),
      strips(view, Math.round(h * 0.8), Math.round(h * 0.42)),
    )
  }
  /** How high a tree is painted on the page. */
  get tree(): number {
    return Math.min(46, Math.max(17, 18 * this.scale * this.view.stretch * 0.6))
  }
  px(x: number): number {
    return this.x.at(x)
  }
  py(y: number): number {
    return this.y.at(y)
  }
  columnAt(px: number): number {
    return this.x.back(px)
  }
  rowAt(py: number): number {
    return this.y.back(py)
  }
  /** How many pixels of the page a place lies out of sight under a crest. Past the page's edge, no crest is known. */
  private under(at: Spot): number {
    const [x, y, off] = this.view.project(at)
    const [px, py] = [this.px(x), this.py(y)]
    if (px <= 0 || py <= 0 || px >= this.w || py >= this.h) return Infinity
    return py - this.py(this.skyline.before(x, off, 2) - this.slack)
  }
  /** A place on the page, how far off it is, and whether it can be seen. */
  place(at: Spot): { x: number; y: number; off: number; seen: boolean } {
    const p = this.view.project(at)
    const x = this.px(p[0])
    const y = this.py(p[1])
    return { x, y, off: p[2], seen: x > 0 && y > 0 && x < this.w && y < this.h && this.skyline.sees(p, this.slack) }
  }
  /**
   * A line laid on the painted ground. Its own heights are true only at its corners, so between them it would sink under
   * a rise in finer ground and count as hidden.
   */
  private laid(points: readonly GroundPoint[], step: number): Spot[] {
    return evenly(points.map(this.frame.local), step).map(([e, n]): Spot => [e, n, this.view.land.height(e, n)])
  }
  /** The highest the land reaches on the page, from its left edge to `right`. */
  horizon(right: number): number {
    const { top, off } = this.skyline
    let high = this.h
    for (let c = 0; c < right / 2; c++) high = Math.min(high, this.py(top[(c + 1) * off.length - 1]))
    return high
  }
  line(points: readonly GroundPoint[], straight = false): PictureLine & { share: number } {
    return straight
      ? this.path(points.map(this.frame.local), true, true)
      : this.path(this.laid(points, this.frame.extent / 1200), false, true)
  }
  /** The same of a line already in the hill's metres. `graze`: one that only grazes a crest is drawn along it. */
  path(points: readonly Spot[], straight = false, graze = false): PictureLine & { share: number } {
    const ground = evenly(points, this.frame.extent / 1200)
    const on = ground.map((p) => this.place(p))
    const last = on.length - 1
    if (graze) {
      const under = ground.map((p) => this.under(p))
      const kept = grazing(
        on.map((p) => p.seen),
        under,
        this.tree,
      )
      // It goes along the crest: drawn at its own place it would seem to cross the slope in front.
      on.forEach((p, i) => {
        if (!p.seen && kept[i]) on[i] = { ...p, y: p.y - Math.max(0, under[i]), seen: true }
      })
    }
    if (straight)
      on.forEach((p, i) => {
        p.x = on[0].x + ((on[last].x - on[0].x) * i) / last
        p.y = on[0].y + ((on[last].y - on[0].y) * i) / last
      })
    let long = 0
    for (let i = 1; i < on.length; i++) long += Math.hypot(on[i].x - on[i - 1].x, on[i].y - on[i - 1].y)
    const n = Math.max(2, Math.floor(long / STEP_PX) + 1)
    const at = (i: number) => {
      const t = (last * i) / (n - 1)
      const j = Math.min(last - 1, Math.floor(t))
      return { x: on[j].x + (on[j + 1].x - on[j].x) * (t - j), y: on[j].y + (on[j + 1].y - on[j].y) * (t - j) }
    }
    const xy = Array.from({ length: n }, (_, i): [number, number] => [at(i).x, at(i).y])
    const seen = tidy(
      xy.map((_, i) => on[Math.round((last * i) / (n - 1))].seen),
      xy,
    )
    const off: number[] = []
    for (let i = 0; i <= n; i++) if ((i === 0 || seen[i - 1]) !== (i === n || seen[i])) off.push(i)
    return {
      xy: xy.flatMap(([x, y]) => [Math.round(x * 10), Math.round(y * 10)]),
      ...(off.length && { off }),
      share: seen.filter(Boolean).length / n,
    }
  }
  /** Everything the poster draws, by its id in the hill's file. */
  lines(): Pick<TrailPicture, 'runs' | 'lifts' | 'areas' | 'boundary'> {
    const bare = ({ xy, off }: PictureLine): PictureLine => (off ? { xy, off } : { xy })
    const enough = this.only ? 0.25 : 0
    const runs: TrailPicture['runs'] = {}
    for (const run of this.hill.runs) {
      const parts = run.parts.map(({ line }) => this.line(line))
      if (parts.reduce((s, p) => s + p.share, 0) / parts.length < enough) continue
      runs[run.id] = {
        parts: parts.map(bare),
        ...(run.profile && { profile: bare(this.line(run.profile)) }),
      }
    }
    const lifts: TrailPicture['lifts'] = {}
    for (const lift of this.hill.lifts) {
      const line = this.line(lift.line, true)
      // It hangs over the ground: a fold that hides the snow under it does not hide the lift.
      if (line.share > 0.4) lifts[lift.id] = { xy: line.xy }
      else if (line.share > enough) lifts[lift.id] = bare(line)
    }
    const areas: TrailPicture['areas'] = {}
    for (const area of this.hill.areas) {
      const rings = area.polygons.map(([ring]) => this.line([...ring, ring[0]]))
      if (rings.reduce((s, r) => s + r.share, 0) / rings.length > 0.5) areas[area.id] = rings.map(({ xy }) => xy)
    }
    return {
      runs,
      lifts,
      areas,
      ...(!this.hill.approximateExtent && { boundary: bare(this.line(this.hill.boundary)) }),
    }
  }
  /** Runs this page does not show: mostly hidden, or not to be told apart where four or more meet. They get the inset. */
  unclear(): string[] {
    const runs = this.hill.runs.map((run) => {
      const ground = run.parts.flatMap(({ line }) => this.laid(line, this.frame.extent / 150))
      return { id: run.id, ground, on: ground.map((p) => this.place(p)) }
    })
    const facts = runs.map((run) => {
      const clear = run.on
        .map((p) => {
          if (!p.seen) return 0
          let nearest = 20
          for (const other of runs) {
            if (other === run) continue
            for (const q of other.on) {
              const dx = Math.abs(p.x - q.x)
              const dy = Math.abs(p.y - q.y)
              if (dx < nearest && dy < nearest) nearest = Math.min(nearest, Math.hypot(dx, dy))
            }
          }
          return nearest / 20
        })
        .sort((a, b) => a - b)
      const mean = (i: 0 | 1) => run.ground.reduce((s, p) => s + p[i], 0) / run.ground.length
      return {
        id: run.id,
        bad: clear[clear.length >> 1] < 0.5,
        hidden: run.on.filter((p) => p.seen).length < run.on.length / 3,
        at: [mean(0), mean(1)] as const,
      }
    })
    const bad = facts.filter((f) => f.bad)
    const groups = bad.map((a) =>
      bad.filter((b) => Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) < this.frame.extent * 0.15),
    )
    const group = groups.reduce((a, b) => (b.length > a.length ? b : a), [])
    const together = new Set(
      [...facts.filter((f) => f.hidden), ...(group.length >= 4 ? group : [])].map(({ id }) => id),
    )
    return facts.filter(({ id }) => together.has(id)).map(({ id }) => id)
  }
}
