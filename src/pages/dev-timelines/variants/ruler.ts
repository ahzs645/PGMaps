import { clamp, lerpAt, mix, placeOf, smooth, type Kit } from '../kit'
import { MONTHS } from '../dates'
import { TrackVariant, type Track } from './track'

const MARGIN = 24
/** Room for one day number in the open window, and for a month's name. */
const DAY_WIDTH = 38
const MONTH_WIDTH = 56
/** Half the open window. */
const WINDOW = 98
const LEAST_PITCH = 4.6

interface Tick {
  x: number
  from: number
  to: number
}

/**
 * The timeline that started this page (pengzhe.ng/#timeline): a still ruler and a mark that follows
 * the finger, with day numbers that open on a hold. `gears` opens them on speed instead.
 */
export class Ruler extends TrackVariant {
  private ticks: Tick[] = []
  private gaps: { x: number; month: number }[] = []
  private itemX: number[] = []
  private pitch = 6
  /** Days with a month's name slotted in before each new month, and each entry's centre and tick. */
  private entries: { month: number | null; day: number }[] = []
  private entryOf: number[] = []
  private entryAt: number[] = []
  private entryX: number[] = []

  private on = 0
  private pop = 0
  private popSpeed = 0
  private handX = 0
  private markX = 0
  private windowX = 0
  private windowAt = 0
  private windowPull = 0
  private lean = 0
  private bend = 0
  private squeeze = 0
  private nearX = 0
  private nearY = 0
  private open = 0
  private fine = false
  private shown = 0
  private held = 0
  private heldX = 0
  private day = 0
  private day0 = 0
  private fineX = 0
  /** Where the days closed: the mark stays until the pointer leaves that spot. */
  private pinned: number | null = null
  private trail: [number, number][] = []
  private speed = 0
  private speeds: [number, boolean][] = []

  constructor(
    k: Kit,
    track: Track,
    private readonly gears: boolean,
  ) {
    super(k, track)
    const { days } = this.record
    days.forEach((day, i) => {
      if (day.opensMonth && i) this.entries.push({ month: day.month, day: i })
      this.entryOf[i] = this.entries.length
      this.entries.push({ month: null, day: i })
    })
    let at = 0
    this.entryAt = this.entries.map((entry) => {
      const width = entry.month === null ? DAY_WIDTH : MONTH_WIDTH
      at += width
      return at - width / 2
    })
    this.shown = track.current
  }

  private get middle() {
    return this.k.compact ? (this.gears ? 54 : 62) : this.k.height * (this.gears ? 0.44 : 0.6)
  }
  override get demoY() {
    return this.middle
  }
  override cursor() {
    return Math.abs(this.k.pointer.y - this.middle) <= 24 ? null : 'default'
  }

  override layout() {
    const { busy, days } = this.record
    const { width } = this.k
    // One tick an inspection, or one for every few where they would be too fine to see.
    let each = 1
    let count = 0
    for (; ; each++) {
      count = 11 + busy.reduce((sum, n) => sum + Math.ceil(n / each), 0)
      this.pitch = Math.min(9, (width - 2 * MARGIN) / count)
      if (this.pitch >= LEAST_PITCH || each > 8) break
    }
    let x = (width - this.pitch * count) / 2
    let item = 0
    this.ticks = []
    this.gaps = []
    this.itemX = []
    busy.forEach((n, month) => {
      if (month) {
        this.gaps.push({ x: x + this.pitch / 2, month })
        x += this.pitch
      }
      const marks = Math.ceil(n / each)
      const span = marks * this.pitch
      for (let j = 0; j < marks; j++)
        this.ticks.push({
          x: x + (j + 0.5) * this.pitch,
          from: item + Math.floor((j * n) / marks),
          to: item + Math.floor(((j + 1) * n) / marks) - 1,
        })
      for (let j = 0; j < n; j++) this.itemX[item + j] = x + ((j + 0.5) * span) / n
      item += n
      x += span
    })
    this.entryX = this.entries.map((entry) =>
      entry.month === null ? this.itemX[days[entry.day].first] : this.gaps[entry.month - 1].x,
    )
    this.handX = this.markX = lerpAt(this.itemX, this.track.position)
  }

  override down() {
    const { pointer } = this.k
    this.trail = []
    this.pinned = null
    this.held = 0
    this.heldX = pointer.x
    if (pointer.touch) this.handX = pointer.x
  }
  override up() {
    if (!this.k.pointer.moved && !this.fine) this.track.go(this.shown)
    if (this.fine) this.pinned = this.k.pointer.x
    this.fine = false
  }

  private nearestItem(x: number) {
    let best = 0
    for (let i = 1; i < this.itemX.length; i++)
      if (Math.abs(this.itemX[i] - x) < Math.abs(this.itemX[best] - x)) best = i
    return best
  }

  /** Fast enough to fold the days away. A finger's jitter is fast too, so it also has to travel. */
  private quick(speed: number) {
    const { pointer, settings } = this.k
    if (!pointer.touch) return speed > settings.fast
    const now = performance.now()
    this.trail.push([now, pointer.x])
    while (this.trail[1] && this.trail[1][0] <= now - 180) this.trail.shift()
    const travel = pointer.x - this.trail[0][1]
    return Math.abs(travel) >= 80 && speed >= settings.fast * 0.55 && Math.sign(pointer.v) === Math.sign(travel)
  }

  frame(dt: number) {
    const { k } = this
    const { pointer, settings } = k
    const { items, days, dayOf } = this.record
    const y = this.middle
    const on = pointer.down || (pointer.over && Math.abs(pointer.y - y) <= 24)
    const first = this.ticks[0].x
    const last = this.ticks[this.ticks.length - 1].x
    const speed = Math.abs(pointer.v)

    this.on = k.damp(this.on, +on, 110, dt)
    if (k.calm) this.pop = +on
    else
      for (let i = 0; i < 4; i++) {
        const h = dt / 4000
        this.popSpeed += (484 * (+on - this.pop) - 26 * this.popSpeed) * h
        this.pop += this.popSpeed * h
      }
    const aim = on ? pointer.x : lerpAt(this.itemX, this.track.position)
    this.handX = this.on < 0.04 ? aim : k.damp(this.handX, aim, 38, dt)
    const above = pointer.y - y
    this.lean = k.damp(this.lean, on ? clamp(above / 90, -1, 1) : 0, 60, dt)
    const far = pointer.over && !on ? clamp((46 - Math.abs(above)) / 26, 0, 1) ** 2 : 0
    this.nearX = k.damp(this.nearX, pointer.x, 60, dt)
    this.nearY = k.damp(this.nearY, far * Math.sign(above) * 5, 60, dt)
    const past =
      on && !this.fine ? (pointer.x > last ? pointer.x - last : pointer.x < first ? pointer.x - first : 0) : 0
    this.bend = k.damp(this.bend, Math.sign(past) * 16 * Math.tanh(Math.abs(past) / 50), 90, dt)

    this.changeGear(dt, speed)
    const waiting = pointer.down && !this.fine && !this.gears
    this.squeeze = k.damp(
      this.squeeze,
      waiting ? clamp((this.held - 120) / (settings.hold - 120 || 1), 0, 1) : 0,
      50,
      dt,
    )

    // ------ which inspection --------------------------------------------------
    let shown = this.shown
    if (this.fine) {
      const offset = (pointer.x - this.fineX) / DAY_WIDTH
      let steps = this.day - this.day0
      while (offset > steps + 0.72) steps++
      while (offset < steps - 0.72) steps--
      const day = clamp(this.day0 + steps, 0, days.length - 1)
      if (day !== this.day0 + steps) this.fineX = pointer.x - (day - this.day0) * DAY_WIDTH
      if (day !== this.day) {
        this.day = day
        shown = days[day].first
        k.click('fine')
      }
    } else if (this.pinned !== null && (pointer.down || !on || Math.abs(pointer.x - this.pinned) > 6))
      this.pinned = null
    else if (on && this.pinned === null) {
      shown = this.nearestItem(this.handX)
      const [to, from] = [items[shown].month, items[this.shown].month]
      const gap = this.gaps[Math.max(to, from) - 1]
      // A month's edge holds the mark a little.
      if (Math.abs(to - from) === 1 && speed < 0.6 && gap && Math.abs(this.handX - gap.x) < settings.stick)
        shown = this.shown
    } else if (this.on < 0.06) shown = Math.round(this.track.position)
    if (shown !== this.shown) {
      if (on && !this.fine) k.click(items[shown].month !== items[this.shown].month ? 'month' : 'line')
      this.shown = shown
    }
    if (pointer.down && (pointer.moved || this.fine)) this.track.go(this.shown)

    // ------ layout of this frame ----------------------------------------------
    this.open = k.damp(this.open, +this.fine, this.fine ? 70 : 100, dt)
    const { open } = this
    const tick = Math.max(
      0,
      this.ticks.findIndex((t) => shown >= t.from && shown <= t.to),
    )
    if (!this.fine) {
      this.markX = k.damp(this.markX, this.ticks[tick].x, on ? 32 : 1, dt)
      if (open > 0.01) this.windowPull = mix(this.markX, this.windowPull, open)
      else this.windowPull = this.markX
    }
    const centre = mix(this.markX, clamp(this.windowPull, WINDOW + 14, k.width - WINDOW - 14), open)
    this.windowX = centre
    if (this.fine) this.windowAt = k.damp(this.windowAt, this.entryAt[this.entryOf[dayOf[this.shown]]], 42, dt)

    // Ticks under the open window go, and the rest slide apart to make room for it.
    let [left, right, slideLeft, slideRight] = [0, 0, 0, 0]
    if (open > 0.004) {
      const edge = (at: number) => lerpAt(this.entryX, placeOf(this.entryAt, at))
      left = edge(this.windowAt - WINDOW) - this.pitch / 2
      right = edge(this.windowAt + WINDOW) + this.pitch / 2
      slideLeft = Math.min(0, centre - WINDOW - 6 - left)
      slideRight = Math.max(0, centre + WINDOW + 6 - right)
    }
    const warp = (x: number) => {
      const along = this.bend > 0 ? (x - first) / (last - first) : (last - x) / (last - first)
      let to = x + this.bend * clamp(along, 0, 1) ** 4.5
      if (open > 0.004) to += open * (x < centre ? (x < left ? slideLeft : 0) : x > right ? slideRight : 0)
      return to
    }
    const shows = (x: number) => (open > 0.004 && x > left && x < right ? 1 - smooth(open / 0.4) : 1)
    this.draw(dt, tick, warp, shows, first, last)
    if (this.gears) this.drawSpeed(dt, speed)
  }

  private changeGear(dt: number, speed: number) {
    const { pointer, settings } = this.k
    if (pointer.down && !this.fine) {
      let opens = false
      if (this.gears) {
        this.held = speed < settings.slow ? this.held + dt : 0
        opens = this.held > settings.dwell
      } else {
        if (Math.abs(pointer.x - this.heldX) > 6) {
          this.heldX = pointer.x
          this.held = 0
        } else this.held += dt
        opens = this.held > settings.hold * (pointer.touch ? 2 : 1)
      }
      if (!opens) return
      this.fine = true
      this.day0 = this.day = this.record.dayOf[this.shown]
      this.fineX = pointer.x
      this.windowAt = this.entryAt[this.entryOf[this.day]]
      this.held = 0
      this.windowPull = this.markX
      this.k.click('fine')
    } else if (this.fine && this.quick(speed)) {
      this.fine = false
      this.held = 0
      this.heldX = pointer.x
      this.k.click()
    }
  }

  private draw(
    dt: number,
    current: number,
    warp: (x: number) => number,
    shows: (x: number) => number,
    first: number,
    last: number,
  ) {
    const { k, open, on, pop, bend } = this
    const { g, palette, settings } = k
    const y = this.middle
    const centre = this.windowX
    const away = (x: number) => Math.abs(x - this.markX) / this.pitch
    g.save()
    if (this.squeeze > 0.002) {
      g.translate(centre, y)
      g.scale(1 - 0.045 * this.squeeze, 1 - 0.09 * this.squeeze)
      g.translate(-centre, -y)
    }
    for (const gap of this.gaps)
      k.bar(warp(gap.x), y + this.nearY * Math.exp(-((away(gap.x) / 2.2) ** 2)), 3, 14, 0.4 * shows(gap.x))
    let [markHeight, markY] = [8, y]
    this.ticks.forEach((tick, i) => {
      const d = away(tick.x)
      const swell = Math.exp(-((d / settings.spread) ** 2))
      const isCurrent = i === current
      const edge = clamp(1 - Math.abs(tick.x - (bend > 0 ? last : first)) / 60, 0, 1)
      const height =
        8 +
        on * (1.5 + 4.5 * swell) +
        (isCurrent ? 18 * pop : 0) * mix(1, Math.max(0, 1 - d) ** 1.5, 0.6) +
        Math.abs(bend) * 0.4 * (bend ? edge : 0)
      let lit = 0
      for (let item = tick.from; item <= tick.to; item++) lit = Math.max(lit, this.track.lit(item))
      const at =
        y +
        (settings.lean * this.lean * (height - 8)) / 24 +
        this.nearY * Math.exp(-(((tick.x - this.nearX) / (this.pitch * 3)) ** 2))
      const alpha = clamp(0.2 + 0.8 * lit * (1 - 0.75 * on * (1 - swell)) + on * (0.12 + 0.4 * swell), 0, 1)
      if (isCurrent && on > 0.02) {
        markHeight = height
        markY = at
        const width = 3 + pop * 0.8
        if (open < 0.5) k.bar(warp(tick.x), at, width, height, alpha * (1 - on) * (1 - open))
        k.bar(warp(tick.x), at, width, height, open > 0.01 ? 0 : on, palette.hot)
      } else k.bar(warp(tick.x), at, 3, height, alpha * shows(tick.x))
    })
    if (open > 0.01) this.drawWindow(centre, y, markY, markHeight)
    g.restore()
    k.roll(
      this.shown,
      this.track.rollOf(this.shown),
      clamp(centre + bend * 0.6, 34, k.width - 34),
      markY - markHeight / 2 - 17,
      (on * 1.4 - 0.2) * (1 - clamp(open * 2.4, 0, 1)),
      dt,
    )
  }

  private drawWindow(centre: number, y: number, markY: number, markHeight: number) {
    const { k, open } = this
    const { palette } = k
    const eased = smooth(open)
    const height = mix(markHeight / 2, 9, eased)
    const offset = mix(markHeight / 4, 23, eased)
    for (const side of [-1, 1]) k.bar(centre, mix(markY, y, open) + side * offset, 4, height, 1, palette.hot)
    const words = smooth((open - 0.38) / 0.5)
    const current = this.entryOf[this.record.dayOf[this.shown]]
    this.entries.forEach((entry, i) => {
      const from = this.entryAt[i] - this.windowAt
      if (Math.abs(from) > WINDOW + 20) return
      const isCurrent = i === current
      const steps = Math.abs(from) / DAY_WIDTH
      const alpha = isCurrent
        ? 1
        : clamp(1.02 - 0.25 * steps, 0.3, 0.85) * clamp((WINDOW + 8 - Math.abs(from)) / 20, 0, 1)
      const month = entry.month !== null
      k.text(
        month ? MONTHS[entry.month!].toUpperCase() : this.record.days[entry.day].day,
        centre + from * mix(0.6, 1, open),
        y + 0.5,
        month ? 14 : mix(12, isCurrent ? 20 : 18 - steps, open),
        alpha * words,
        isCurrent ? palette.hot : palette.ink,
      )
    })
  }

  /** The last two seconds of speed against both thresholds, for tuning them. */
  private drawSpeed(dt: number, speed: number) {
    const { k } = this
    const { settings, palette, pointer, width } = k
    this.speed = k.damp(this.speed, pointer.down ? speed : 0, 50, dt)
    this.speeds.push([this.speed, this.fine])
    if (this.speeds.length > 110) this.speeds.shift()
    const span = Math.min(330, width - 128)
    const x0 = width / 2 - span / 2
    const base = k.height - 10
    const tall = k.fit(48, 36)
    const level = (v: number) => base - tall * Math.sqrt(clamp(v / 2.5, 0, 1))
    for (const [at, name, color] of [
      [settings.slow, 'Days', palette.hot],
      [settings.fast, 'Ticks', palette.ink],
    ] as const) {
      k.line(x0, level(at), x0 + span, level(at), { color, alpha: 0.55 })
      k.text(name, x0 + span + 8, level(at), 13, 0.85, color, 500, 'left')
    }
    this.speeds.forEach(([v, fine], i) => {
      const height = Math.max(1.6, base - level(v))
      const color = fine ? palette.hot : palette.ink
      k.bar(
        x0 + ((i + 0.5) * span) / 110,
        base - height / 2,
        Math.max(1.6, span / 110 - 1),
        height,
        0.25 + 0.7 * (i / this.speeds.length),
        color,
      )
    })
    k.text('Speed', x0 - 8, base - tall / 2, 13, 0.7, palette.ink, 500, 'right')
  }
}
