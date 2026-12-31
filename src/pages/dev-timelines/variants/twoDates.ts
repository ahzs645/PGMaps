import { clamp, nearest, spread, type Kit } from '../kit'
import { MONTHS, dayNumber, niceDate, partsOf, plural } from '../dates'
import { pairedMeans, sentinelPair, type sentinelScene } from '@/lib/forestry/sentinel'
import { Variant, type Chip, type Readout, type Scene } from './base'

export type SentinelGrid = Parameters<typeof sentinelScene>[0]

/** Its dates, oldest first: a scene's `left` and `right` are places in this list. */
export const datesOf = (grid: SentinelGrid) => Object.keys(grid.scenes).sort()

/** Two dates on one track, for a map with a divider: the gap between them is something you can hold. */
export class TwoDates extends Variant {
  private pair: [number, number]
  private active = 1
  private drawn: [number, number] = [0, 0]
  private xs: number[] = []
  private x0 = 0
  private span = 1
  private holding: 0 | 1 | 'both' = 1
  private grabbed = 0
  private readonly dates: string[]
  private means: { key: string; before: number; after: number; count: number } | null = null

  constructor(
    k: Kit,
    private readonly grid: SentinelGrid,
  ) {
    super(k)
    this.dates = datesOf(grid)
    this.pair = [Math.min(2, this.dates.length - 2), Math.min(3, this.dates.length - 1)]
  }
  private get last() {
    return this.dates.length - 1
  }
  override layout() {
    const { width } = this.k
    this.span = Math.min(width - 76, 900)
    this.x0 = (width - this.span) / 2
    const [first, final] = [dayNumber(this.dates[0]), dayNumber(this.dates[this.last])]
    this.xs = spread(
      this.dates.map((date) => this.x0 + ((dayNumber(date) - first) / (final - first)) * this.span),
      width < 600 ? 52 : 64,
      this.x0,
      this.x0 + this.span,
    )
    this.drawn = [this.xs[this.pair[0]], this.xs[this.pair[1]]]
  }
  private set(side: number, index: number) {
    const at = clamp(index, side ? 1 : 0, side ? this.last : this.last - 1)
    const [left, right] = this.pair
    this.active = side
    // One date pushes the other along instead of passing it.
    const next: [number, number] = side ? [Math.min(left, at - 1), at] : [at, Math.max(right, at + 1)]
    if (next[0] === left && next[1] === right) return
    this.pair = next
    this.k.click('month')
  }
  private slide(by: number) {
    const [left, right] = this.pair
    if (left + by < 0 || right + by > this.last || !by) return false
    this.pair = [left + by, right + by]
    this.k.click('month')
    return true
  }
  override down() {
    const { x, y } = this.k.pointer
    const [left, right] = this.pair.map((i) => this.xs[i])
    const [toLeft, toRight] = [Math.abs(x - left), Math.abs(x - right)]
    if (x > left + 20 && x < right - 20 && right - left > 70) {
      this.holding = 'both'
      this.grabbed = nearest(this.xs, x)
      return
    }
    this.holding = toLeft < toRight || (toLeft === toRight && y < this.k.height / 2) ? 0 : 1
    this.set(this.holding, nearest(this.xs, x))
  }
  override drag() {
    const at = nearest(this.xs, this.k.pointer.x)
    if (this.holding !== 'both') this.set(this.holding, at)
    else if (this.slide(at - this.grabbed)) this.grabbed = at
  }
  step(by: number) {
    this.set(this.active, this.pair[this.active] + by)
  }
  override grow(by: number) {
    const side = 1 - this.active
    this.set(side, this.pair[side] + by)
    this.active = 1 - side
  }
  jump(by: number) {
    this.slide(by)
  }
  end(side: number) {
    this.set(this.active, side < 0 ? 0 : this.last)
  }
  override chips(): Chip[] {
    const pick = (label: string, left: number, right: number): Chip => ({
      label,
      on: this.pair[0] === left && this.pair[1] === right,
      press: () => {
        this.pair = [left, right]
        this.k.click('month')
      },
    })
    return [pick('Before and after the fire', 2, 3), pick('First year back', 3, 4), pick('All four years', 0, 4)]
  }
  /** Mean burn ratio of both dates, over the cells both of them read. */
  private meansOf(left: string, right: string) {
    const key = `${left} ${right}`
    if (this.means?.key !== key) {
      const means = pairedMeans(sentinelPair(this.grid, left, right))
      this.means = { key, before: means?.before.nbr ?? NaN, after: means?.after.nbr ?? NaN, count: means?.count ?? 0 }
    }
    return this.means
  }
  readout(): Readout {
    const [left, right] = this.pair.map((i) => this.dates[i])
    const mean = this.meansOf(left, right)
    const days = Math.round(dayNumber(right) - dayNumber(left))
    const apart = days < 400 ? plural(days, 'day') : `${(days / 365.25).toFixed(1)} years`
    const ratio = (value: number) => value.toFixed(2).replace('-', '−')
    return {
      title: `${niceDate(left)} and ${niceDate(right)}`,
      detail: `${apart} apart. Mean burn ratio ${ratio(mean.before)} to ${ratio(mean.after)} over the ${mean.count.toLocaleString('en-CA')} cells both dates saw.`,
      now: this.pair[this.active],
      max: this.last,
    }
  }
  scene(): Scene {
    return { kind: 'pair', left: this.pair[0], right: this.pair[1] }
  }

  frame(dt: number) {
    const { k } = this
    const { palette, pointer, width, height } = k
    const y = height / 2
    this.drawn = [
      k.damp(this.drawn[0], this.xs[this.pair[0]], 40, dt),
      k.damp(this.drawn[1], this.xs[this.pair[1]], 40, dt),
    ]
    const [left, right] = this.drawn
    k.bar(this.x0 + this.span / 2, y, this.span + 20, 2, 0.2)
    k.box(left, y - 5, right - left, 10, 5, palette.ink, pointer.down && this.holding === 'both' ? 0.45 : 0.25)
    this.dates.forEach((date, i) => {
      const chosen = this.pair.includes(i)
      k.bar(this.xs[i], y, 9, 9, chosen ? 1 : 0.55)
      if (chosen) return
      const near = (x: number) => Math.abs(this.xs[i] - clamp(x, 64, width - 64)) < 84
      const [above, below] = [near(left), near(right)]
      const { year, month } = partsOf(date)
      if (!above || !below)
        k.text(
          `${MONTHS[month]} ’${String(year).slice(2)}`,
          this.xs[i],
          below ? y - 20 : y + 24,
          13,
          0.75,
          undefined,
          500,
        )
    })
    for (const side of [0, 1]) {
      const x = this.drawn[side]
      const at = side ? y + 38 : y - 38
      const [fill, words] = side ? [palette.hot, palette.onHot] : [palette.ink, palette.paper]
      const label = niceDate(this.dates[this.pair[side]])
      k.bar(x, (y + at) / 2, 3, 38, 1, fill)
      k.bar(x, y, 15, 15, 1, fill)
      const w = k.measure(label, 15) + 22
      const cx = clamp(x, w / 2 + 8, width - w / 2 - 8)
      k.box(cx - w / 2, at - 15, w, 30, 15, fill)
      k.text(label, cx, at + 0.5, 15, 1, words, 500)
      const beside = cx + w / 2 + 44 < width
      k.text(
        side ? 'Right' : 'Left',
        beside ? cx + w / 2 + 8 : cx - w / 2 - 8,
        at,
        13,
        this.active === side ? 1 : 0.7,
        undefined,
        500,
        beside ? 'left' : 'right',
      )
    }
  }
}
