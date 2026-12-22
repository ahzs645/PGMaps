import { clamp, mix, smooth, type Kit } from '../kit'
import { MONTHS } from '../dates'
import { TrackVariant, type Track } from './track'

const MARGIN = 32
const LEAST_PITCH = 4.6

/** Drag along to scrub, pull away from the ruler for a finer gear. */
export class PullToRefine extends TrackVariant {
  private at = 0
  private zoom = 1
  private on = 0
  private markX = 0
  private gear = 0
  private shown = 0

  constructor(k: Kit, track: Track) {
    super(k, track)
    this.at = track.itemToDay(track.position)
  }
  private get middle() {
    return this.k.fit(this.k.height * 0.36, 48)
  }
  private get pitch() {
    return (this.k.width - 2 * MARGIN) / this.record.days.length
  }
  /** The pull that reaches the next gear, px. */
  private get stepY() {
    return this.k.settings.step * this.k.fit(1, 0.7)
  }
  private get last() {
    return this.record.days.length - 1
  }
  private get gears() {
    return [1, 2, 4, this.k.settings.fine]
  }
  override get demoY() {
    return this.middle
  }
  override cursor() {
    const { pointer } = this.k
    return pointer.down || Math.abs(pointer.y - this.middle) < 40 ? null : 'default'
  }
  override layout() {
    this.at = this.track.itemToDay(this.track.position)
  }
  private under(x: number) {
    return clamp((x - MARGIN) / this.pitch, 0, this.last)
  }
  override down() {
    this.at = this.under(this.k.pointer.x)
    this.zoom = 1
  }
  override drag(dx: number) {
    this.at += dx / (this.pitch * this.gears[this.gear])
    // Back in the first gear the mark slides under the finger again.
    if (!this.gear) this.at = mix((this.k.pointer.x - MARGIN) / this.pitch, this.at, Math.exp(-Math.abs(dx) / 70))
    this.at = clamp(this.at, 0, this.last)
  }
  override up() {
    this.track.go(this.record.days[this.shown].first)
    this.gear = 0
  }

  frame(dt: number) {
    const { k, track } = this
    const { pointer, palette, width, height, g } = k
    const { days } = this.record
    const y = this.middle
    const away = Math.abs(pointer.y - y)
    const hover = pointer.over && !pointer.down && away < 40
    if (pointer.down) {
      const gear = clamp(Math.floor((away + 6) / this.stepY), 0, 3)
      if (gear > this.gear || (gear < this.gear && away < this.gear * this.stepY - 14)) {
        this.gear = gear
        k.click('month')
      }
    }
    this.on = k.damp(this.on, +(pointer.down || hover), 90, dt)
    this.zoom = k.damp(this.zoom, pointer.down ? this.gears[this.gear] : 1, 110, dt)
    if (hover) this.at = this.under(pointer.x)
    else if (!pointer.down) this.at = k.damp(this.at, track.itemToDay(track.position), 80, dt)
    const shown = Math.round(this.at)
    if (shown !== this.shown) {
      if (pointer.down) k.click(this.gear > 1 ? 'fine' : 'line')
      this.shown = shown
    }
    if (pointer.down) track.go(days[shown].first)

    const home = MARGIN + this.at * this.pitch
    this.markX = pointer.down
      ? k.damp(this.markX, clamp(pointer.x, 20, width - 20), 30, dt)
      : k.damp(this.markX, home, 60, dt)
    const pitch = this.pitch * this.zoom
    const numbers = smooth((pitch - 19) / 12)
    if (pointer.down) this.drawGears(y)

    const every = pitch < LEAST_PITCH ? Math.ceil(LEAST_PITCH / pitch) : 1
    days.forEach((day, d) => {
      const x = this.markX + (d - this.at) * pitch
      const isCurrent = d === shown
      if (x < -20 || x > width + 20 || (!isCurrent && !day.opensMonth && d % every)) return
      const near = Math.exp(-(((Math.abs(d - this.at) * Math.max(1, pitch / 9)) / 2.4) ** 2))
      const edge = clamp(Math.min(x, width - x) / 24, 0, 1)
      const marked = isCurrent && this.on > 0.3
      const h = (day.opensMonth ? 15 : 8) + near * this.on * 6 + (isCurrent ? 16 * this.on : 0)
      const alpha = marked ? 1 : clamp((day.opensMonth ? 0.45 : 0.22) + 0.78 * track.litDay(d), 0, 1)
      k.bar(x, y, isCurrent ? 4 : 3, h, alpha * edge * (1 - numbers), marked ? palette.hot : palette.ink)
      if (numbers > 0.01) {
        k.text(
          day.day,
          x,
          y,
          isCurrent ? 21 : 17,
          numbers * edge * (isCurrent ? 1 : 0.7),
          isCurrent ? palette.hot : palette.ink,
        )
        if (day.opensMonth) k.text(MONTHS[day.month], x, y + 22, 13, numbers * edge * 0.8, undefined, 500)
      } else if (day.opensMonth && !pointer.down && width > 560)
        k.text(MONTHS[day.month], x, y + 26, 13, 0.65, undefined, 500)
    })
    g.globalAlpha = 1
    k.roll(
      days[shown].first,
      track.rollOf(days[shown].first),
      clamp(this.markX, 34, width - 34),
      y - (numbers > 0.5 ? 30 : 36),
      this.on,
      dt,
    )
    if (!pointer.down)
      k.text(
        'Pull down here while you drag',
        width / 2,
        height - this.k.fit(34, 24),
        13,
        0.6 * (1 - this.on * 0.5),
        undefined,
        500,
      )
  }

  private drawGears(y: number) {
    const { k } = this
    const { g, pointer, palette, height } = k
    const side = Math.sign(pointer.y - y) || 1
    for (let gear = 1; gear < 4; gear++) {
      const at = y + side * gear * this.stepY
      if (at < 8 || at > height - 8) continue
      const reached = this.gear >= gear
      const color = reached ? palette.hot : palette.ink
      const half = Math.max(24, 110 - gear * 26)
      g.globalAlpha = reached ? 0.9 : 0.3
      g.strokeStyle = color
      g.lineWidth = 1.5
      g.beginPath()
      g.moveTo(this.markX - half, at)
      g.quadraticCurveTo(this.markX, at + side * 7, this.markX + half, at)
      g.stroke()
      const right = this.markX + half + 46 < k.width
      k.text(
        `1/${this.gears[gear]}`,
        this.markX + (right ? half + 10 : -half - 10),
        at,
        13,
        this.gear === gear ? 1 : 0.6,
        color,
        500,
        right ? 'left' : 'right',
      )
    }
    k.line(this.markX, y + side * 20, pointer.x, clamp(pointer.y, 0, height), {
      color: palette.hot,
      alpha: 0.5,
      dash: [2, 5],
    })
  }
}
