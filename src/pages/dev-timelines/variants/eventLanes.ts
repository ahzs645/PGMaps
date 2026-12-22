import { clamp, type Kit } from '../kit'
import { MONTHS, niceDate, partsOf, plural } from '../dates'
import { Variant, playChip, type Chip, type Readout, type Scene } from './base'

export type Lane = 'homes' | 'business' | 'other'
/** A rezoning the City has published a map of. */
export interface Rezoning {
  number: string
  adopted: string
  zone: string
  subject: string
  lane: Lane
}
const LANES: { id: Lane; label: string; short: string }[] = [
  { id: 'homes', label: 'To homes', short: 'Homes' },
  { id: 'business', label: 'To business', short: 'Business' },
  { id: 'other', label: 'Other zones', short: 'Other' },
]
const CATCH_PX = 9

/** Years as a fraction, so months land where a year's ruler has them. */
export function yearPoint(iso: string) {
  const { year, month, day } = partsOf(iso)
  return year + (month + (day - 1) / 31) / 12
}

/** Few, uneven events: a lane for each kind, and stops on the events rather than on equal steps. */
export class EventLanes extends Variant {
  /** One stop a date, oldest first. */
  readonly stops: { at: number; date: string; entries: Rezoning[] }[]
  private at: number
  private playing = false
  private rest = 0
  private x0 = 0
  private span = 1
  private markX = 0
  private readonly from: number
  private readonly until: number
  private readonly quarters: number[]

  constructor(
    k: Kit,
    rezonings: readonly Rezoning[],
    /** Adoption dates of every amendment to the bylaw, mapped or not. */
    amendments: readonly string[],
  ) {
    super(k)
    const byDate = new Map<string, Rezoning[]>()
    for (const entry of rezonings) byDate.set(entry.adopted, [...(byDate.get(entry.adopted) ?? []), entry])
    this.stops = [...byDate]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, entries]) => ({ at: yearPoint(date), date, entries }))
    this.from = Math.floor(this.stops[0].at)
    this.until = Math.ceil(this.stops[this.stops.length - 1].at + 0.02)
    this.quarters = Array<number>((this.until - this.from) * 4).fill(0)
    for (const date of amendments) {
      const i = Math.floor((yearPoint(date) - this.from) * 4)
      if (i >= 0 && i < this.quarters.length) this.quarters[i]++
    }
    this.at = this.stops[Math.round(this.stops.length * 0.55)].at
  }
  /** The last stop reached; -1 before the first. */
  private get reached() {
    let last = -1
    this.stops.forEach((stop, i) => {
      if (stop.at <= this.at + 1e-6) last = i
    })
    return last
  }
  override layout() {
    const { width } = this.k
    const left = width < 600 ? 14 : 96
    this.x0 = left
    this.span = width - left - (width < 600 ? 14 : 24)
    this.markX = this.x(this.at)
  }
  private x(at: number) {
    return this.x0 + ((at - this.from) / (this.until - this.from)) * this.span
  }
  private go(to: number) {
    const before = this.reached
    const month = Math.floor(this.at * 12)
    this.at = clamp(to, this.from, this.until - 0.002)
    if (this.reached !== before) this.k.click('month')
    else if (Math.floor(this.at * 12) !== month) this.k.click()
  }
  private aim() {
    const { pointer, settings } = this.k
    let at = this.from + ((pointer.x - this.x0) / this.span) * (this.until - this.from)
    const near = this.stops.reduce((a, b) => (Math.abs(b.at - at) < Math.abs(a.at - at) ? b : a))
    if (Math.abs(pointer.v) < settings.fast && Math.abs(this.x(near.at) - pointer.x) < CATCH_PX) at = near.at
    this.go(at)
  }
  override down() {
    this.playing = false
    this.aim()
  }
  override drag() {
    this.aim()
  }
  /** The arrows go from one event to the next. */
  step(by: number) {
    this.playing = false
    const stop =
      by > 0
        ? this.stops.find((entry) => entry.at > this.at + 1e-4)
        : [...this.stops].reverse().find((entry) => entry.at < this.at - 1e-4)
    if (stop) this.go(stop.at)
  }
  override pick(index: number) {
    this.playing = false
    if (this.stops[index]) this.go(this.stops[index].at)
  }
  jump(by: number) {
    this.playing = false
    this.go(this.at + by)
  }
  end(side: number) {
    this.playing = false
    this.go(side < 0 ? this.from : this.until)
  }
  override toggle() {
    this.playing = !this.playing
    this.rest = 0
    if (this.playing && this.reached === this.stops.length - 1) this.at = this.from
  }
  override chips(): Chip[] {
    return [
      playChip(this.playing, () => this.toggle()),
      { label: '‹ Event', press: () => this.step(-1) },
      { label: 'Event ›', press: () => this.step(1) },
    ]
  }
  private get on() {
    const stop = this.stops[this.reached]
    return stop && Math.abs(stop.at - this.at) < 0.004 ? stop : null
  }
  readout(): Readout {
    const { on, reached } = this
    const month = `${MONTHS[Math.floor((this.at % 1) * 12)]} ${Math.floor(this.at)}`
    const soFar = this.stops.slice(0, reached + 1).reduce((total, stop) => total + stop.entries.length, 0)
    const named = on?.entries.map((entry) => `${entry.subject} to ${entry.zone} (bylaw ${entry.number})`).join('; ')
    return {
      title: on ? niceDate(on.date) : month,
      detail: named ? `Rezoned: ${named}.` : `${plural(soFar, 'mapped rezoning')} since ${this.from}.`,
      now: Math.max(0, reached),
      max: this.stops.length - 1,
    }
  }
  scene(): Scene {
    return { kind: 'zoning', stop: this.reached, on: !!this.on }
  }

  frame(dt: number) {
    if (this.playing) {
      if (this.rest > 0) this.rest -= dt
      else {
        const next = this.stops.find((stop) => stop.at > this.at + 1e-4)
        const to = this.at + dt * 0.0008
        if (!next) this.playing = false
        else if (to >= next.at) {
          this.go(next.at)
          this.rest = 900
        } else this.go(to)
      }
    }
    const { k, x0, span } = this
    const { palette, width, height } = k
    const narrow = width < 600
    this.markX = k.damp(this.markX, this.x(this.at), 30, dt)
    const rows = k.compact ? [46, 73, 100] : [56, 86, 116]
    const { on } = this
    LANES.forEach((lane, i) => {
      if (narrow) k.text(lane.short, x0, rows[i] - 11, 12, 0.7, undefined, 500, 'left')
      else k.text(lane.label, x0 - 14, rows[i], 13, 0.85, undefined, 500, 'right')
      k.box(x0, rows[i], span, 1, 0, palette.ink, 0.16)
    })
    for (const stop of this.stops) {
      const isOn = stop === on
      const past = stop.at <= this.at + 1e-6
      for (const [i, lane] of LANES.entries()) {
        const count = stop.entries.filter((entry) => entry.lane === lane.id).length
        if (count)
          k.bar(
            this.x(stop.at),
            rows[i],
            isOn ? 9 : 5 + count * 1.5,
            isOn ? 20 : 15,
            past ? 1 : 0.38,
            isOn ? palette.hot : palette.ink,
          )
      }
    }
    const base = height - k.fit(34, 30)
    const most = Math.max(...this.quarters)
    const w = span / this.quarters.length
    this.quarters.forEach((count, i) => {
      const h = (count / most) * 24
      k.box(
        x0 + i * w + 1,
        base - h,
        Math.max(1.5, w - 2),
        h,
        1.5,
        palette.ink,
        this.from + i / 4 <= this.at ? 0.7 : 0.28,
      )
    })
    if (!narrow) k.text('All changes', x0 - 14, base - 9, 13, 0.85, undefined, 500, 'right')
    k.box(x0, base, span, 1, 0, palette.ink, 0.25)
    for (let year = this.from; year < this.until; year++)
      k.text(year, this.x(year + 0.5), height - k.fit(15, 13), 13, 0.75, undefined, 500)
    const top = rows[0] - 18
    k.bar(this.markX, (top + base) / 2, 4, base - top, 1, palette.hot)
    const parts = on ? partsOf(on.date) : { month: Math.floor((this.at % 1) * 12), day: 0, year: Math.floor(this.at) }
    k.roll(
      Math.round(this.at * 365),
      [MONTHS[parts.month], parts.day ? String(parts.day) : '', ` ${parts.year}`],
      clamp(this.markX, 58, width - 58),
      k.fit(18, 13),
      1,
      dt,
    )
  }
}
