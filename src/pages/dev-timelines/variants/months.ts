import { clamp, mix, smooth, type Kit } from '../kit'
import { LONG_MONTHS, MONTHS, plural } from '../dates'
import type { MonthlyRecord } from '../data'
import { Ticker, Variant, clampedLabel, playChip, type Chip, type Readout, type Scene } from './base'

const sum = (list: readonly number[], from: number, to: number) => {
  let total = 0
  for (let i = from; i < to; i++) total += list[i] ?? 0
  return total
}
const PRESETS = [
  { months: 1, label: '1 mo' },
  { months: 3, label: '3 mo' },
  { months: 6, label: '6 mo' },
  { months: 12, label: '1 yr' },
  { months: 24, label: '2 yr' },
]

/** Scrubbers over a run of months with a count each. */
abstract class MonthVariant extends Variant {
  protected readonly ticker = new Ticker()
  constructor(
    k: Kit,
    protected readonly record: MonthlyRecord,
    /** The month (by index) the way violations are recorded changes. */
    protected readonly shift: number,
  ) {
    super(k)
  }
  protected get count() {
    return this.record.inspections.length
  }
  protected monthOf(index: number) {
    const at = this.record.firstMonth + index
    return { year: this.record.firstYear + Math.floor(at / 12), month: at % 12 }
  }
  protected name(index: number) {
    const { year, month } = this.monthOf(index)
    return `${MONTHS[month]} ${year}`
  }
  protected range(from: number, to: number) {
    const [a, b] = [this.monthOf(from), this.monthOf(to - 1)]
    if (to - from === 1) return this.name(from)
    return a.year === b.year
      ? `${MONTHS[a.month]} – ${MONTHS[b.month]} ${b.year}`
      : `${this.name(from)} – ${this.name(to - 1)}`
  }
  protected totals(from: number, to: number) {
    const found = plural(sum(this.record.critical, from, to), 'critical violation')
    return `${found} in ${plural(sum(this.record.inspections, from, to), 'inspection')}`
  }
  protected yearLabels(x0: number, pitch: number, y: number) {
    let last = -99
    for (let i = (12 - this.record.firstMonth) % 12; i < this.count; i += 12) {
      const x = x0 + (i + 0.5) * pitch
      if (x - last < 38) continue
      this.k.text(this.monthOf(i).year, x, y, 13, 0.75, undefined, 500)
      last = x
    }
  }
}

/** PGMaps' shared `MapTimeline`, redrawn on this page's canvas, to compare the others with. */
export class SharedTimeline extends MonthVariant {
  private index = 0
  private size = 6
  private every = 1000
  private x0 = 0
  private pitch = 1

  constructor(k: Kit, record: MonthlyRecord, shift: number) {
    super(k, record, shift)
    this.index = Math.round(this.count * 0.63)
  }
  override layout() {
    const w = this.k.width - 24
    this.x0 = 12
    this.pitch = w / this.count
  }
  private window(): [number, number] {
    return [this.size < 0 ? 0 : Math.max(0, this.index - this.size + 1), this.index + 1]
  }
  private set(index: number) {
    const next = clamp(index, 0, this.count - 1)
    if (next === this.index) return
    this.index = next
    this.k.click()
  }
  private under() {
    return clamp(Math.floor((this.k.pointer.x - this.x0) / this.pitch), 0, this.count - 1)
  }
  override down() {
    this.ticker.stop()
    this.set(this.under())
  }
  override drag() {
    this.set(this.under())
  }
  step(by: number) {
    this.ticker.stop()
    this.set(this.index + by)
  }
  jump(by: number) {
    this.step(by * 12)
  }
  end(side: number) {
    this.step(side * this.count)
  }
  toggle() {
    if (this.ticker.playing) return this.ticker.stop()
    if (this.index === this.count - 1) this.index = 0
    this.ticker.start()
  }
  override chips(): Chip[] {
    return [
      { label: '‹', press: () => this.step(-1) },
      playChip(this.ticker.playing, () => this.toggle()),
      { label: '›', press: () => this.step(1) },
      ...[...PRESETS.slice(1), { months: -1, label: 'All' }].map(({ months, label }) => ({
        label,
        on: this.size === months,
        press: () => {
          this.size = months
        },
      })),
      ...[
        [1000, '1×'],
        [500, '2×'],
        [250, '4×'],
      ].map(([every, label]) => ({
        label: String(label),
        on: this.every === every,
        press: () => {
          this.every = Number(every)
        },
      })),
    ]
  }
  readout(): Readout {
    const [from, to] = this.window()
    return {
      title: this.size < 0 ? `Through ${this.name(this.index)}` : this.range(from, to),
      detail: `${this.totals(from, to)}.`,
      now: this.index,
      max: this.count - 1,
    }
  }
  scene(): Scene {
    const [from, to] = this.window()
    return { kind: 'months', from, to, season: null }
  }
  frame(dt: number) {
    if (this.ticker.due(dt, this.every)) {
      if (this.index < this.count - 1) this.set(this.index + 1)
      else this.ticker.stop()
    }
    const { k, x0, pitch } = this
    const { palette, pointer, height } = k
    const [from, to] = this.window()
    const tall = 48
    const top = height - tall - k.fit(34, 30)
    const most = Math.max(...this.record.critical)
    k.box(x0 + from * pitch, top, (to - from) * pitch, tall, 6, palette.hot, 0.15)
    const hover = pointer.over || pointer.down ? this.under() : -1
    this.record.critical.forEach((value, i) => {
      const h = (value ? Math.max(0.08, (value / most) * 0.95) : 0.03) * (tall - 10)
      const lit = i >= from && i < to
      k.box(
        x0 + (i + 0.05) * pitch,
        top + tall - 6 - h,
        pitch * 0.9,
        h,
        0,
        lit ? palette.hot : palette.ink,
        lit ? 1 : i === hover ? 0.6 : 0.28,
      )
    })
    k.box(x0, top + tall - 6, pitch * this.count, 1, 0, palette.ink, 0.2)
    const x = x0 + (this.index + 0.5) * pitch
    k.box(x - 1, top, 2, tall, 1, palette.ink)
    k.bar(x, top + tall - 2, 12, 12, 1)
    this.yearLabels(x0, pitch, height - 14)
    if (hover >= 0)
      clampedLabel(
        k,
        `${this.name(hover)} · ${plural(this.record.critical[hover], 'critical violation')}`,
        x0 + (hover + 0.5) * pitch,
        top - 15,
        13,
        1,
      )
  }
}

type Grip = 'left' | 'right' | 'middle' | 'outside'

/** The window is the thing you hold: drag its middle to move it, an edge to change its length. */
export class WindowBrush extends MonthVariant {
  private from: number
  private to: number
  private drawnFrom: number
  private drawnTo: number
  /** Where the edges would be without snapping. */
  private rawFrom = 0
  private rawTo = 0
  private grip: Grip | null = null
  private offset = 0
  private loupe = 0
  private labelX = 0
  private x0 = 0
  private pitch = 1

  constructor(k: Kit, record: MonthlyRecord, shift: number) {
    super(k, record, shift)
    this.from = Math.round(this.count * 0.55)
    this.to = this.from + 6
    this.drawnFrom = this.from
    this.drawnTo = this.to
  }
  private get base() {
    return this.k.height - this.k.fit(32, 26)
  }
  override get demoY() {
    return this.k.height - 70
  }
  override layout() {
    this.x0 = 18
    this.pitch = (this.k.width - 36) / this.count
  }
  private under() {
    return (this.k.pointer.x - this.x0) / this.pitch
  }
  private gripAt(): Grip {
    const at = this.under()
    const reach = (this.k.pointer.touch ? 22 : 11) / this.pitch
    // The middle keeps a third of a short window, so it can always be moved.
    const inside = Math.min(reach, (this.to - this.from) / 3)
    if (at > this.from - reach && at < this.from + inside) return 'left'
    if (at < this.to + reach && at > this.to - inside) return 'right'
    return at >= this.from && at <= this.to ? 'middle' : 'outside'
  }
  override cursor() {
    const grip = this.k.pointer.down ? this.grip : this.gripAt()
    if (grip === 'left' || grip === 'right') return 'ew-resize'
    if (grip === 'middle') return this.k.pointer.down ? 'grabbing' : 'grab'
    return 'pointer'
  }
  private set(from: number, to: number) {
    if (from === this.from && to === this.to) return
    this.from = from
    this.to = to
    this.k.click(this.grip !== 'middle' && PRESETS.some((preset) => preset.months === to - from) ? 'month' : 'line')
  }
  private slideTo(from: number) {
    const length = this.to - this.from
    const at = clamp(from, 0, this.count - length)
    this.set(at, at + length)
  }

  override down() {
    this.ticker.stop()
    this.grip = this.gripAt()
    if (this.grip === 'outside') {
      this.slideTo(Math.round(this.under() - (this.to - this.from) / 2))
      this.grip = 'middle'
    }
    this.rawFrom = this.from
    this.rawTo = this.to
    this.offset = this.under() - (this.grip === 'right' ? this.to : this.from)
  }
  override drag(dx: number) {
    const { pointer, settings } = this.k
    // A slow drag gears down; a quick one catches the window up with the pointer.
    const [slow, fast] = [settings.slow * 0.4, settings.fast * 0.55]
    const gain = mix(0.3, 1, smooth((Math.abs(pointer.v) - slow) / Math.max(0.05, fast - slow)))
    const moved = (dx / this.pitch) * gain
    const behind = this.under() - this.offset - (this.grip === 'right' ? this.rawTo : this.rawFrom) - moved
    const by = moved + behind * (1 - Math.exp((-Math.abs(dx) * gain * gain) / 45))
    if (this.grip === 'middle') {
      const length = this.rawTo - this.rawFrom
      this.rawFrom = clamp(this.rawFrom + by, 0, this.count - length)
      this.rawTo = this.rawFrom + length
      this.slideTo(Math.round(this.rawFrom))
      return
    }
    const left = this.grip === 'left'
    if (left) this.rawFrom = clamp(this.rawFrom + by, 0, this.to - 1)
    else this.rawTo = clamp(this.rawTo + by, this.from + 1, this.count)
    let length = left ? this.to - this.rawFrom : this.rawTo - this.from
    for (const { months } of PRESETS) if (months > 1 && Math.abs(length - months) < 0.85) length = months
    length = Math.max(1, Math.round(length))
    if (left) this.set(Math.max(0, this.to - length), this.to)
    else this.set(this.from, Math.min(this.count, this.from + length))
  }
  override up() {
    this.grip = null
  }
  step(by: number) {
    this.ticker.stop()
    this.slideTo(this.from + by)
  }
  jump(by: number) {
    this.step(by * (this.to - this.from))
  }
  end(side: number) {
    this.ticker.stop()
    this.slideTo(side < 0 ? 0 : this.count)
  }
  grow(by: number) {
    this.set(this.from, clamp(this.to + by, this.from + 1, this.count))
  }
  toggle() {
    if (this.ticker.playing) return this.ticker.stop()
    if (this.to === this.count) this.slideTo(0)
    this.ticker.start()
  }
  override chips(): Chip[] {
    return [
      playChip(this.ticker.playing, () => this.toggle()),
      ...PRESETS.map(({ months, label }) => ({
        label,
        on: this.to - this.from === months,
        press: () => {
          const to = Math.max(this.to, months)
          this.set(to - months, to)
        },
      })),
      { label: 'All', on: this.from === 0 && this.to === this.count, press: () => this.set(0, this.count) },
    ]
  }
  readout(): Readout {
    const { from, to } = this
    const crosses = from < this.shift && to > this.shift
    return {
      title: this.range(from, to),
      detail: `${this.totals(from, to)} over ${plural(to - from, 'month')}.${
        crosses ? ` It crosses ${this.name(this.shift)}, when far more violations start being recorded.` : ''
      }`,
      now: to - 1,
      max: this.count - 1,
    }
  }
  scene(): Scene {
    return { kind: 'months', from: this.from, to: this.to, season: null }
  }

  frame(dt: number) {
    if (this.ticker.due(dt, 420)) {
      if (this.to < this.count) this.slideTo(this.from + 1)
      else this.ticker.stop()
    }
    const { k, x0, pitch } = this
    const { palette, pointer, width } = k
    const y = this.base
    const tall = k.fit(70, 54)
    this.drawnFrom = k.damp(this.drawnFrom, this.from, 45, dt)
    this.drawnTo = k.damp(this.drawnTo, this.to, 45, dt)
    this.loupe = k.damp(this.loupe, +(pointer.down && pointer.moved), 90, dt)
    const [left, right] = [x0 + this.drawnFrom * pitch, x0 + this.drawnTo * pitch]
    const grip = pointer.down ? this.grip : pointer.over && pointer.y > y - tall - 20 ? this.gripAt() : null
    const most = Math.max(...this.record.critical)
    k.box(left, y - tall - 6, right - left, tall + 6, 7, palette.hot, grip === 'middle' ? 0.22 : 0.15)
    this.record.critical.forEach((value, i) => {
      const lit = i >= this.from && i < this.to
      const h = value ? Math.max(4, (value / most) * tall) : 2
      k.box(
        x0 + (i + 0.1) * pitch,
        y - h,
        pitch * 0.8,
        h,
        Math.min(2, pitch * 0.3),
        lit ? palette.hot : palette.ink,
        lit ? 1 : 0.28,
      )
    })
    k.box(x0, y, pitch * this.count, 1, 0, palette.ink, 0.25)
    this.yearLabels(x0, pitch, y + 17)
    const shift = x0 + this.shift * pitch
    k.line(shift, y - tall - 2, shift, y, { alpha: 0.6 })
    const quiet = 1 - this.loupe * 2
    if (width > 620) k.text('Recording changes', shift - 8, y - tall + 4, 13, 0.75 * quiet, undefined, 500, 'right')
    for (const [x, side] of [
      [left, 'left'],
      [right, 'right'],
    ] as const) {
      const w = grip === side ? 7 : 5
      k.box(x - w / 2, y - tall - 6, w, tall + 6, 3, palette.hot)
      k.box(x - 0.75, y - tall / 2 - 10, 1.5, 16, 1, palette.onHot, 0.7)
    }
    const label = this.range(this.from, this.to)
    const half = k.measure(label, 18) / 2 + 10
    const middle = clamp((left + right) / 2, half, width - half)
    this.labelX = this.labelX ? k.damp(this.labelX, middle, 40, dt) : middle
    k.text(label, this.labelX, 16, 18, 1, undefined, 500)
    const months = this.to - this.from
    const preset = PRESETS.find((entry) => entry.months === months)?.label ?? `${months} months`
    k.text(preset, this.labelX, 36, 13, 0.8 * quiet, undefined, 500)
    if (this.loupe > 0.02) this.drawLoupe(this.grip === 'left' ? left : right)
  }

  /** The months round the moving edge at a size a finger can read. */
  private drawLoupe(edge: number) {
    const { k } = this
    const { palette, width } = k
    const cell = 26
    const at = this.grip === 'left' ? this.from : this.to - 1
    const x = clamp(edge, 122, width - 122)
    for (let i = at - 4; i <= at + 4; i++) {
      if (i < 0 || i >= this.count) continue
      const cx = x + (i - at) * cell
      const lit = i >= this.from && i < this.to
      const alpha = clamp(1.25 - Math.abs(i - at) / 4.4, 0, 1) * this.loupe
      const { year, month } = this.monthOf(i)
      k.box(cx - cell / 2 + 1.5, 31, cell - 3, 26, 5, lit ? palette.hot : palette.raisedMore, alpha)
      k.text(MONTHS[month][0], cx, 44.5, 14, alpha, lit ? palette.onHot : palette.ink)
      if (month === 0) k.text(year, cx, 67, 13, alpha * 0.9, undefined, 500)
    }
  }
}

/** Years down, months across: a season is one downward stroke. */
export class YearGrid extends MonthVariant {
  private index: number
  private playing: 'months' | 'years' | null = null
  private axis: 'row' | 'column' | null = null
  private lastAxis: 'row' | 'column' | null = null
  private run = 0
  private x0 = 0
  private y0 = 24
  private cell = { w: 1, h: 1 }
  private drawn: { row: number; month: number } | null = null

  constructor(k: Kit, record: MonthlyRecord, shift: number) {
    super(k, record, shift)
    this.index = Math.round(this.count * 0.6)
  }
  private get rows() {
    return this.monthOf(this.count - 1).year - this.record.firstYear + 1
  }
  override layout() {
    const w = Math.min(this.k.width - 20, 860)
    this.x0 = (this.k.width - w) / 2 + 44
    this.cell = { w: (w - 44) / 12, h: (this.k.height - 28) / this.rows }
  }
  private place(index: number) {
    const { year, month } = this.monthOf(index)
    return { row: year - this.record.firstYear, month }
  }
  private indexAt(row: number, month: number) {
    return row * 12 + month - this.record.firstMonth
  }
  private inside(index: number) {
    return index >= 0 && index < this.count
  }
  private under() {
    const { x, y } = this.k.pointer
    return { row: (y - this.y0) / this.cell.h - 0.5, month: (x - this.x0) / this.cell.w - 0.5 }
  }
  private set(index: number) {
    if (!this.inside(index) || index === this.index) return
    const before = this.place(this.index).row
    this.index = index
    this.k.click(before !== this.place(index).row ? 'month' : 'line')
  }
  private fit(row: number, month: number) {
    const at = this.indexAt(clamp(row, 0, this.rows - 1), clamp(month, 0, 11))
    this.set(clamp(at, 0, this.count - 1))
  }
  override down() {
    this.playing = null
    this.axis = this.lastAxis = null
    this.run = 0
    const at = this.under()
    this.fit(Math.round(at.row), Math.round(at.month))
  }
  /** After two steps the same way, the other direction takes a bigger move. */
  override drag() {
    const at = this.under()
    const from = this.place(this.index)
    let { row, month } = from
    if (Math.abs(at.row - row) > (this.axis === 'column' ? 1.05 : 0.66)) row = Math.round(at.row)
    if (Math.abs(at.month - month) > (this.axis === 'row' ? 1.05 : 0.66)) month = Math.round(at.month)
    row = clamp(row, 0, this.rows - 1)
    month = clamp(month, 0, 11)
    if (row === from.row && month === from.month) return
    const axis = row === from.row ? 'row' : month === from.month ? 'column' : null
    this.run = axis === this.lastAxis ? this.run + 1 : 1
    this.lastAxis = axis
    this.axis = this.run > 1 ? axis : null
    this.fit(row, month)
  }
  step(by: number) {
    this.playing = null
    this.set(this.index + by)
  }
  rise(by: number) {
    this.jump(-by)
  }
  jump(by: number) {
    this.playing = null
    this.set(this.index + 12 * by)
  }
  end(side: number) {
    this.playing = null
    this.set(side < 0 ? 0 : this.count - 1)
  }
  toggle() {
    this.play('months')
  }
  private play(what: 'months' | 'years') {
    this.playing = this.playing === what ? null : what
    this.ticker.start()
  }
  override chips(): Chip[] {
    const { month } = this.place(this.index)
    return [
      { label: this.playing === 'months' ? 'Pause' : 'Play the months', press: () => this.play('months') },
      {
        label: this.playing === 'years' ? 'Pause' : `Play every ${LONG_MONTHS[month]}`,
        press: () => this.play('years'),
      },
    ]
  }
  readout(): Readout {
    const { row, month } = this.place(this.index)
    const same: number[] = []
    for (let r = 0; r < this.rows; r++) {
      const at = this.indexAt(r, month)
      if (this.inside(at)) same.push(this.record.inspections[at])
    }
    const mean = same.reduce((total, n) => total + n, 0) / same.length
    const name = LONG_MONTHS[month]
    return {
      title: `${name} ${row + this.record.firstYear}`,
      detail: `${plural(this.record.inspections[this.index], 'inspection')}. ${name} averages ${mean.toFixed(0)} over ${same.length} years.`,
      now: this.index,
      max: this.count - 1,
    }
  }
  scene(): Scene {
    return { kind: 'months', from: this.index, to: this.index + 1, season: this.place(this.index).month }
  }

  frame(dt: number) {
    if (this.playing && this.ticker.due(dt, this.playing === 'months' ? 420 : 900)) {
      const by = this.playing === 'months' ? 1 : 12
      if (this.inside(this.index + by)) this.set(this.index + by)
      else this.set(by === 1 ? 0 : this.index % 12)
    }
    const { k, x0, y0 } = this
    const { palette, pointer, g } = k
    const { w, h } = this.cell
    const current = this.place(this.index)
    const most = Math.max(...this.record.inspections)
    for (let m = 0; m < 12; m++) {
      const own = m === current.month
      k.text(
        w > 34 ? MONTHS[m] : MONTHS[m][0],
        x0 + (m + 0.5) * w,
        11,
        13,
        own ? 1 : 0.7,
        own ? palette.hot : palette.ink,
        own ? 600 : 500,
      )
    }
    let hover = -1
    if (pointer.over && !pointer.down) {
      const at = this.under()
      if (at.row > -0.5 && at.row < this.rows - 0.5)
        hover = this.indexAt(Math.round(at.row), clamp(Math.round(at.month), 0, 11))
    }
    for (let row = 0; row < this.rows; row++) {
      const own = row === current.row
      k.text(
        this.record.firstYear + row,
        x0 - 9,
        y0 + (row + 0.5) * h,
        13,
        own ? 1 : 0.7,
        own ? palette.hot : palette.ink,
        own ? 600 : 500,
        'right',
      )
      for (let m = 0; m < 12; m++) {
        const index = this.indexAt(row, m)
        const [x, y] = [x0 + m * w + 1.5, y0 + row * h + 1.5]
        if (!this.inside(index)) {
          k.box(x, y, w - 3, h - 3, 5, palette.ink, 0.03)
          continue
        }
        const value = this.record.inspections[index]
        const depth = Math.sqrt(value / most)
        k.box(x, y, w - 3, h - 3, 5, palette.ink, 0.06 + 0.84 * depth)
        const crossed = own !== (m === current.month)
        if (hover === index || crossed) {
          g.globalAlpha = hover === index ? 1 : 0.55
          g.strokeStyle = palette.ink
          g.lineWidth = hover === index ? 2 : 1
          g.stroke()
        }
        k.text(value, x + (w - 3) / 2, y + (h - 3) / 2 + 0.5, 13, 1, depth > 0.48 ? palette.paper : palette.ink, 500)
      }
    }
    this.drawn ??= { ...current }
    this.drawn.row = k.damp(this.drawn.row, current.row, 45, dt)
    this.drawn.month = k.damp(this.drawn.month, current.month, 45, dt)
    g.globalAlpha = 1
    g.strokeStyle = palette.hot
    g.lineWidth = 3.5
    g.beginPath()
    g.roundRect(x0 + this.drawn.month * w, y0 + this.drawn.row * h, w, h, 7)
    g.stroke()
  }
}
