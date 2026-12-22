import { clamp, lerpAt, type Kit } from '../kit'
import { MONTHS, niceDate, partsOf } from '../dates'
import type { DroughtReport } from '../data'
import { Variant, playChip, type Chip, type Readout, type Scene } from './base'

/** The spring-loaded ring of an old video deck: how far you pull is how fast it runs. */
export class Shuttle extends Variant {
  private at: number
  private to: number | null = null
  private offset = 0
  private offsetSpeed = 0
  private rate = 0
  private play = 0
  private shown: number
  private pitch = 16
  private readonly dry: number[]
  private readonly most: number

  constructor(
    k: Kit,
    private readonly reports: readonly DroughtReport[],
    private readonly basins: number,
  ) {
    super(k)
    this.dry = reports.map((report) => report.dry)
    this.most = Math.max(1, ...this.dry)
    // Open a little before the driest stretch.
    this.at = this.shown = Math.max(0, this.dry.indexOf(this.most) - 8)
  }
  private get last() {
    return this.reports.length - 1
  }
  private get reach() {
    return Math.min(this.k.width * 0.4, 300)
  }
  override cursor() {
    return this.k.pointer.down ? 'grabbing' : 'grab'
  }
  override layout() {
    this.pitch = clamp(this.k.width / 46, 11, 24)
  }
  override down() {
    this.play = 0
  }
  override up() {
    if (!this.k.pointer.moved) this.step(this.k.pointer.x < this.k.width / 2 ? -1 : 1)
  }
  step(by: number) {
    this.play = 0
    this.to = clamp(Math.round(this.at) + by, 0, this.last)
  }
  jump(by: number) {
    this.step(by * 10)
  }
  end(side: number) {
    this.step(side * this.last)
  }
  override toggle() {
    this.play = this.play ? 0 : 5
    if (this.play && Math.round(this.at) >= this.last) this.at = 0
  }
  override letter(key: string) {
    if (key === 'k') this.play = 0
    else if (key === 'j' || key === 'l') {
      const side = key === 'l' ? 1 : -1
      const { top } = this.k.settings
      this.play = Math.sign(this.play) === side ? clamp(this.play * 2, -top, top) : 3 * side
      this.to = null
    } else return false
    return true
  }
  override chips(): Chip[] {
    return [
      playChip(this.play !== 0, () => this.toggle()),
      { label: '‹ 1 report', press: () => this.step(-1) },
      { label: '1 report ›', press: () => this.step(1) },
    ]
  }
  readout(): Readout {
    const report = this.reports[this.shown]
    const speed = Math.abs(this.rate)
    const running = `Running ${this.rate < 0 ? 'back' : 'forward'} at ${speed.toFixed(speed < 10 ? 1 : 0)} reports a second.`
    return {
      title: niceDate(report.date),
      detail: `${report.dry} of ${this.basins} basins at drought level 3 or higher. ${speed > 0.3 ? running : 'Stopped.'}`,
      now: this.shown,
      max: this.last,
    }
  }
  scene(): Scene {
    return { kind: 'drought', report: this.shown }
  }

  frame(dt: number) {
    const { k, reach, pitch } = this
    const { g, palette, pointer, width, height, settings } = k
    const pulling = pointer.down && pointer.moved
    if (pulling) {
      this.to = null
      this.offset = k.damp(this.offset, clamp(pointer.x - pointer.x0, -reach, reach), 22, dt)
      this.offsetSpeed = 0
    } else if (k.calm) this.offset = 0
    else
      for (let i = 0; i < 4; i++) {
        const h = dt / 4000
        this.offsetSpeed += (-620 * this.offset - 30 * this.offsetSpeed) * h
        this.offset += this.offsetSpeed * h
      }
    const pull = Math.max(0, Math.abs(this.offset) - 8) / (reach - 8)
    this.rate = pulling ? Math.sign(this.offset) * (1.2 * pull + (settings.top - 1.2) * pull ** 2.4) : this.play
    if (this.rate) {
      this.to = null
      this.at += (this.rate * dt) / 1000
      if (this.at < 0 || this.at > this.last) {
        this.at = clamp(this.at, 0, this.last)
        this.play = 0
      }
    } else {
      this.to ??= Math.round(this.at)
      this.at = k.damp(this.at, this.to, 60, dt)
    }
    const shown = Math.round(this.at)
    if (shown !== this.shown) {
      k.click(this.reports[shown].date.slice(0, 4) !== this.reports[this.shown].date.slice(0, 4) ? 'month' : 'line')
      this.shown = shown
    }

    // ------ the strip runs under a fixed mark ---------------------------------
    const y = k.fit(height * 0.48, 66)
    const middle = width / 2
    const x = (at: number) => middle + (at - this.at) * pitch
    const reachReports = Math.ceil(middle / pitch) + 1
    const [from, until] = [Math.max(0, this.at - reachReports), Math.min(this.last, this.at + reachReports)]
    const top = (at: number) => y - (lerpAt(this.dry, at) / this.most) * k.fit(54, 40)
    g.globalAlpha = 1
    g.fillStyle = palette.raisedMore
    g.beginPath()
    g.moveTo(x(from), y)
    for (let at = from; at <= until; at += 0.25) g.lineTo(x(at), top(at))
    g.lineTo(x(until), y)
    g.fill()
    let labelled = -99
    for (let i = Math.floor(from); i <= until; i++) {
      const at = x(i)
      const edge = clamp(Math.min(at, width - at) / 50, 0, 1)
      const date = partsOf(this.reports[i].date)
      const before = i ? partsOf(this.reports[i - 1].date) : null
      const newYear = before?.year !== date.year
      const newMonth = newYear || before?.month !== date.month
      k.bar(at, y + 9, newMonth ? 3 : 2, newYear ? 20 : newMonth ? 12 : 7, (newMonth ? 0.8 : 0.4) * edge)
      // A year's name wins over a month's too close before it.
      const soon = this.reports[Math.min(this.last, i + Math.ceil(40 / pitch))].date.slice(0, 4)
      if (newMonth && (newYear || (at - labelled > 34 && soon === String(date.year)))) {
        k.text(
          newYear ? date.year : MONTHS[date.month],
          at,
          y + 29,
          13,
          (newYear ? 1 : 0.75) * edge,
          undefined,
          newYear ? 600 : 500,
        )
        labelled = at + (newYear ? 10 : 0)
      }
    }
    k.bar(middle, y - k.fit(20, 12), 4, k.fit(72, 58), 1, palette.hot)
    const { month, day, year } = partsOf(this.reports[shown].date)
    k.roll(shown, [MONTHS[month], String(day), ` ${year}`], middle, y - k.fit(72, 54), 1, dt)

    // ------ the spring ---------------------------------------------------------
    const grip = height - k.fit(26, 18)
    const gripX = middle + this.offset
    for (const side of [-1, 1])
      for (let i = 0; i <= 4; i++) {
        const lit = Math.sign(this.offset) === side && pull >= i / 4 - 0.02 && Math.abs(this.offset) > 8
        k.bar(middle + (side * reach * i) / 4, grip, i === 4 ? 3 : 2, 6 + i * 4, lit ? 0.95 : 0.3)
      }
    k.line(middle, grip, gripX, grip, {
      color: palette.hot,
      dash: [],
      width: clamp(5 - Math.abs(this.offset) / 90, 2, 5),
    })
    k.bar(gripX, grip, 20, 28, 1, palette.hot)
    for (const side of [-3, 3]) k.bar(gripX + side, grip, 1.6, 12, 0.7, palette.onHot)
    if (Math.abs(this.offset) < 30 && !pointer.down && width > 860)
      k.text('Pull further for faster', middle + reach + 14, grip, 13, 0.7, undefined, 500, 'left')
  }
}
