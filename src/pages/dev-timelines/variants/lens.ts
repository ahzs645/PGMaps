import { clamp, lerpAt, smooth, type Kit } from '../kit'
import { MONTHS } from '../dates'
import { TrackVariant, type Track } from './track'

const MARGIN = 24

/** Real calendar time under a lens: the lens stretches the days near the pointer, and a press pins it. */
export class DensityLens extends TrackVariant {
  private focus = 0
  private on = 0
  private shown = 0
  private stemX = 0
  /** Inspections near each day of the year, smoothed. */
  private readonly density: number[]
  private readonly densest: number

  constructor(k: Kit, track: Track) {
    super(k, track)
    const { days, daysInYear } = this.record
    const counts = Array<number>(daysInYear).fill(0)
    for (const day of days) counts[day.dayOfYear] = day.count
    this.density = counts.map((_, i) => {
      let sum = 0
      for (let j = -16; j <= 16; j++) sum += (counts[i + j] ?? 0) * Math.exp(-(j * j) / 40)
      return sum
    })
    this.densest = Math.max(...this.density)
    this.shown = this.record.dayOf[track.current]
  }
  private get base() {
    return this.k.fit(this.k.height * 0.76, 105)
  }
  override get demoY() {
    return this.base - 10
  }
  private get pitch() {
    return (this.k.width - 2 * MARGIN) / this.record.daysInYear
  }
  private get reach() {
    return Math.min(190, this.k.width * 0.36)
  }
  private xOf(dayOfYear: number) {
    return MARGIN + (dayOfYear + 0.5) * this.pitch
  }
  /** Through the lens, and back. */
  private warp(x: number) {
    const m = this.k.settings.mag * this.on
    const u = (x - this.focus) / this.reach
    return Math.abs(u) >= 1 ? x : this.focus + (this.reach * u * (m + 1)) / (m * Math.abs(u) + 1)
  }
  private unwarp(x: number) {
    const m = this.k.settings.mag * this.on
    const u = (x - this.focus) / this.reach
    return Math.abs(u) >= 1 ? x : this.focus + (this.reach * u) / (m + 1 - m * Math.abs(u))
  }

  override layout() {
    this.focus = this.stemX = this.xOf(this.record.days[this.shown].dayOfYear)
  }
  override down() {
    if (this.k.pointer.touch) this.focus = this.k.pointer.x
  }
  override up() {
    this.track.go(this.record.days[this.shown].first)
  }

  frame(dt: number) {
    const { k, track } = this
    const { pointer, palette, width, g } = k
    const { days, dayOf, year, daysInYear } = this.record
    const y = this.base
    const row = k.fit(12, 7)
    const on = pointer.down || pointer.over
    this.on = k.damp(this.on, +on, 120, dt)
    if (pointer.down) {
      const edge = this.reach * 0.62
      const off = pointer.x - this.focus
      if (Math.abs(off) > edge) this.focus = k.damp(this.focus, pointer.x - Math.sign(off) * edge, 30, dt)
    } else if (pointer.over) this.focus = k.damp(this.focus, pointer.x, 40, dt)
    else this.focus = k.damp(this.focus, this.xOf(days[this.shown].dayOfYear), 120, dt)
    this.focus = clamp(this.focus, MARGIN, width - MARGIN)

    const hand = clamp(pointer.x, MARGIN, width - MARGIN)
    if (on) {
      const at = (this.unwarp(hand) - MARGIN) / this.pitch - 0.5
      let best = 0
      days.forEach((day, i) => {
        if (Math.abs(day.dayOfYear - at) < Math.abs(days[best].dayOfYear - at)) best = i
      })
      if (best !== this.shown) {
        k.click(days[best].month !== days[this.shown].month ? 'month' : 'line')
        this.shown = best
      }
    } else this.shown = dayOf[track.current]
    if (pointer.down) track.go(days[this.shown].first)
    const current = days[this.shown]

    // How busy the year is, stretched with the days.
    const [left, right] = [this.warp(this.xOf(0)), this.warp(this.xOf(daysInYear - 1))]
    g.globalAlpha = 0.9
    g.fillStyle = palette.raisedMore
    g.beginPath()
    g.moveTo(left, y)
    for (let x = left; x <= right; x += 2) {
      const busy = lerpAt(this.density, (this.unwarp(x) - MARGIN) / this.pitch - 0.5) / this.densest
      g.lineTo(x, y - 4 - 50 * busy)
    }
    g.lineTo(right, y)
    g.fill()

    const starts = Array.from({ length: 13 }, (_, m) =>
      m === 12
        ? width - MARGIN
        : this.warp(this.xOf(Math.round((Date.UTC(year, m, 1) - Date.UTC(year, 0, 1)) / 864e5))),
    )
    const own = clamp((starts[current.month] + starts[current.month + 1]) / 2, 15, width - 15)
    let last = -99
    for (let m = 0; m < 12; m++) {
      k.bar(starts[m], y + 9, 2, 8, 0.4)
      const isOwn = m === current.month
      const x = isOwn ? own : (starts[m] + starts[m + 1]) / 2
      if (isOwn || (starts[m + 1] - starts[m] > 26 && x - last > 34 && Math.abs(own - x) > 34)) {
        k.text(MONTHS[m], x, y + 26, 13, isOwn ? 1 : 0.7, undefined, 500)
        last = x
      }
    }
    const x = this.warp(this.xOf(current.dayOfYear))
    if (on && Math.abs(x - hand) > 12) {
      k.line(hand, y + 2, x, y + 2, { color: palette.hot, alpha: 0.6 })
      k.bar(hand, y + 2, 3, 9, 0.7, palette.hot)
    }
    days.forEach((day, i) => {
      const at = this.warp(this.xOf(day.dayOfYear))
      const room = this.warp(this.xOf(day.dayOfYear + 0.5)) - this.warp(this.xOf(day.dayOfYear - 0.5))
      const isCurrent = i === this.shown
      const w = clamp(room * 0.55, 1.5, 11)
      for (let j = 0; j < day.count; j++)
        k.bar(
          at,
          y - 8 - j * row,
          isCurrent ? Math.max(4, w) : w,
          row - k.fit(3, 1.5),
          isCurrent ? 1 : 0.4 + 0.6 * track.litDay(i),
          isCurrent ? palette.hot : palette.ink,
        )
      if (room > 13 && !isCurrent)
        k.text(day.day, at, y - 14 - day.count * row, 12, smooth((room - 13) / 6) * 0.8, undefined, 500)
    })
    this.stemX = k.damp(this.stemX, x, 45, dt)
    const top = y - Math.max(k.fit(76, 66), current.count * row + 22)
    const foot = y - 8 - current.count * row
    k.bar(this.stemX, (foot + top + 14) / 2, 1.5, Math.max(0, foot - top - 14), 0.7, palette.hot)
    const label = clamp(this.stemX, 64, width - 64)
    k.roll(current.first, track.rollOf(current.first), label, top - 18, 1, dt)
    k.text(
      current.count > 1 ? `${current.count} inspections` : '1 inspection',
      label,
      top + 2,
      13,
      0.75,
      undefined,
      500,
    )
  }
}
