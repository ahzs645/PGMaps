import { clamp, lerpAt, placeOf, smooth, type Kit } from '../kit'
import { MONTHS } from '../dates'
import { TrackVariant, type Track } from './track'

const MARGIN = 22

/** The ruler stood on end, down the side of the map. */
export class SideRail extends TrackVariant {
  private itemY: number[] = []
  private starts: number[] = []
  private pitch = 3
  private handY = 0
  private markY = 0
  private on = 0
  private shown = 0

  constructor(k: Kit, track: Track) {
    super(k, track)
    this.shown = track.current
  }
  override layout() {
    const { busy, items } = this.record
    this.pitch = (this.k.height - 2 * MARGIN) / (items.length + 11)
    this.itemY = []
    this.starts = []
    let y = MARGIN
    busy.forEach((count, month) => {
      this.starts.push(y)
      if (month) y += this.pitch
      for (let i = 0; i < count; i++) {
        this.itemY.push(y + this.pitch / 2)
        y += this.pitch
      }
    })
    this.handY = this.markY = lerpAt(this.itemY, this.track.position)
  }
  override up() {
    this.track.go(this.shown)
  }
  // Down the rail is later, as down a list is.
  rise(by: number) {
    this.step(-by)
  }

  frame(dt: number) {
    const { k, track } = this
    const { pointer, palette, width, height, settings } = k
    const { items } = this.record
    const on = pointer.down || pointer.over
    const right = width - 14
    this.on = k.damp(this.on, +on, 100, dt)
    const aim = on ? clamp(pointer.y, this.itemY[0], this.itemY[items.length - 1]) : lerpAt(this.itemY, track.position)
    this.handY = k.damp(this.handY, aim, on ? 35 : 60, dt)
    const shown = on ? Math.round(placeOf(this.itemY, this.handY)) : Math.round(track.position)
    if (shown !== this.shown) {
      if (on) k.click(items[shown].month !== items[this.shown].month ? 'month' : 'line')
      this.shown = shown
    }
    if (pointer.down) track.go(shown)
    this.markY = k.damp(this.markY, this.itemY[shown], 38, dt)
    const every = Math.max(1, Math.ceil(3.6 / this.pitch))
    items.forEach((_, i) => {
      const isCurrent = i === shown
      if (!isCurrent && i % every) return
      const near = Math.exp(-((((Math.abs(this.itemY[i] - this.markY) / 11 / settings.spread) * 2.2) / 1.6) ** 2))
      const length = 9 + this.on * 24 * near + (isCurrent ? 8 * this.on : 0)
      const y = this.itemY[i] + (isCurrent ? 0 : Math.sign(i - shown) * 5 * this.on * near)
      const alpha = isCurrent ? 1 : clamp(0.24 + 0.76 * track.lit(i) + 0.3 * near * this.on, 0, 1)
      k.bar(right - length / 2, y, length, isCurrent ? 4 : 2.2, alpha, isCurrent ? palette.hot : palette.ink)
    })
    this.starts.forEach((y, month) => {
      const away = Math.abs(y - this.markY)
      const alpha = (month === items[shown].month ? 1 : 0.65) * (1 - this.on * (1 - smooth((away - 20) / 14)))
      k.text(
        MONTHS[month],
        right - 20 - this.on * 26 * Math.exp(-((away / 40) ** 2)),
        y + 8,
        13,
        alpha,
        undefined,
        500,
        'right',
      )
    })
    const y = clamp(this.markY, 20, height - 20)
    const alpha = this.on
    if (alpha > 0.02) k.box(right - 122, y - 16, 70, 32, 16, palette.raisedMore, alpha)
    k.roll(shown, track.rollOf(shown), right - 87, y + 0.5, alpha, dt, 16)
  }
}
