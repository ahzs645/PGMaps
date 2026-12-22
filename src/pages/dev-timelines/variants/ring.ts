import { clamp, lerpAt, mix, placeOf, smooth, type Kit } from '../kit'
import { MONTHS } from '../dates'
import { TrackVariant, type Track } from './track'

export type RingKind = 'focus' | 'arc' | 'twin'
type Row = 'months' | 'days' | 'year'
const MONTH_PITCH = 84
const DAY_PITCH = 42

/** The timeline moves and the mark stays, like a lens's focus ring: a cylinder, a dial, or two geared rings. */
export class Ring extends TrackVariant {
  /** The day under the mark, with its fraction. */
  private at = 0
  private to: number | null = null
  private easing = 140
  /** Ticks (0) to day numbers (1). */
  private zoom = 0
  private slowFor = 0
  private numbers = false
  private bloom = 0
  private active = 0
  private row: Row = 'days'
  private month = 0
  private monthPart = 0
  private hits: { x: number; y: number; day: number; row: Row }[] = []
  private last = -1
  private yearOn = 0

  constructor(
    k: Kit,
    track: Track,
    private readonly kind: RingKind,
  ) {
    super(k, track)
  }
  override cursor() {
    return this.k.pointer.down ? 'grabbing' : 'grab'
  }
  private get dayCount() {
    return this.record.days.length
  }
  override layout() {
    this.at = this.track.itemToDay(this.track.position)
    this.to = null
  }
  protected override moveTo(index: number) {
    this.to = null
    this.active = 0
    super.moveTo(index)
  }

  private get pitch() {
    return mix(this.k.settings.pitch, DAY_PITCH, smooth(this.zoom))
  }
  private get yearWidth() {
    return Math.min(this.k.width - 48, 420)
  }
  private yearDay() {
    const { pointer, width } = this.k
    return clamp((pointer.x - width / 2) / this.yearWidth + 0.5, 0, 1) * (this.dayCount - 1)
  }
  /** The day at a fractional month, and the month at the current day. */
  private dayAt(month: number) {
    const { monthDay } = this.record
    return month < 11 ? lerpAt(monthDay, month) : mix(monthDay[11], this.dayCount - 1, (month - 11) / 0.9)
  }
  private monthAt() {
    const { monthDay } = this.record
    const past = this.at > monthDay[11] ? ((this.at - monthDay[11]) / (this.dayCount - monthDay[11])) * 0.9 : 0
    return placeOf(monthDay, Math.min(this.at, monthDay[11])) + past
  }

  override down() {
    const { pointer, height, width } = this.k
    this.to = null
    if (this.kind === 'twin') this.row = pointer.y < height * 0.5 ? 'months' : 'days'
    else {
      const onYear = pointer.y > height - 26 && Math.abs(pointer.x - width / 2) < this.yearWidth / 2 + 10
      this.row = onYear && (this.kind !== 'arc' || this.bloom < 0.4) ? 'year' : 'days'
    }
    this.month = this.monthAt()
    this.monthPart = this.month - Math.floor(this.month)
    if (this.row === 'year') this.at = this.yearDay()
  }
  override drag(dx: number) {
    if (!this.k.pointer.moved) return
    if (this.row === 'year') this.at = this.yearDay()
    else if (this.row === 'months') {
      this.month = clamp(this.month - dx / MONTH_PITCH, 0, 11.9)
      this.at = this.dayAt(this.month)
    } else {
      let by = -dx / this.pitch
      // The ends are soft.
      if ((this.at < 0 && by < 0) || (this.at > this.dayCount - 1 && by > 0)) by *= 0.25
      this.at += by
    }
  }
  override up() {
    const { pointer, settings } = this.k
    if (this.row === 'year') {
      this.to = Math.round(this.at)
      this.easing = 80
      return
    }
    if (!pointer.moved) {
      const hit = this.hitAt(this.kind === 'twin' ? this.row : null)
      if (hit) {
        this.to = hit.day
        this.easing = 140
      }
      return
    }
    const v = -pointer.v
    this.easing = settings.glide
    if (this.row === 'months') {
      const month = Math.round(this.month - this.monthPart + (v / MONTH_PITCH) * settings.glide * 0.7)
      this.to = Math.round(this.dayAt(clamp(month + this.monthPart, 0, 11.9)))
    } else this.to = clamp(Math.round(this.at + (v / this.pitch) * settings.glide), 0, this.dayCount - 1)
  }
  private hitAt(row: Row | null) {
    const { x } = this.k.pointer
    let best: (typeof this.hits)[number] | null = null
    for (const hit of this.hits)
      if ((!row || hit.row === row) && (!best || Math.abs(hit.x - x) < Math.abs(best.x - x))) best = hit
    return best
  }

  frame(dt: number) {
    const { k, track } = this
    const { pointer, settings } = k
    const { days } = this.record
    const speed = Math.abs(pointer.v)
    let gliding = 0
    if (pointer.down) this.active = 600
    else {
      this.active = Math.max(0, this.active - dt)
      if (this.to !== null) {
        const before = this.at
        this.at = k.damp(this.at, this.to, this.easing, dt)
        gliding = (Math.abs(this.at - before) / dt) * this.pitch
        if (Math.abs(this.at - this.to) < 0.02) {
          this.at = this.to
          this.to = null
          track.settle()
        } else if (Math.abs(this.at - this.to) > 0.1) this.active = Math.max(this.active, 350)
      } else if (track.still) this.at = track.itemToDay(track.position)
      else if (this.active <= 0) this.at = k.damp(this.at, track.itemToDay(track.target), 70, dt)
    }
    if (pointer.down && this.row === 'days')
      this.slowFor = speed < settings.slow ? this.slowFor + dt : speed > settings.fast ? 0 : Math.min(this.slowFor, 150)
    else if (gliding > 0.5 || this.active <= 0) this.slowFor = 0
    if (speed > settings.fast) this.numbers = false
    else if (this.slowFor > 170) this.numbers = true
    if (this.active <= 0 || (!pointer.down && gliding > 0.5) || this.row !== 'days') this.numbers = false
    this.zoom = k.damp(this.zoom, +this.numbers, 90, dt)
    this.bloom = k.damp(this.bloom, this.row === 'year' ? 0 : +(pointer.down || this.active > 0), 120, dt)

    // Click stops: the drawn position lingers on each day.
    const current = Math.round(clamp(this.at, 0, this.dayCount - 1))
    const off = this.at - current
    const stopped =
      current +
      (Math.sign(off) * Math.min(1, Math.abs(2 * off)) ** (1 + settings.detent)) / 2 +
      (Math.abs(off) > 0.5 ? off - Math.sign(off) * 0.5 : 0)
    if (current !== this.last) {
      if (this.last >= 0 && (pointer.down || this.to !== null))
        k.click(this.numbers ? 'fine' : days[current].month !== days[this.last].month ? 'month' : 'line')
      this.last = current
    }
    if ((pointer.down && pointer.moved) || this.to !== null) track.go(days[current].first)

    this.hits = []
    if (this.kind === 'arc') this.drawDial(stopped, current, dt)
    else this.drawCylinder(stopped, current, dt)
    if (this.kind !== 'twin') this.drawYear(stopped, dt)
    this.drawHover(current)
  }

  private shownItem(current: number) {
    const resting = this.active <= 0 && !this.k.pointer.down
    return resting ? Math.round(this.track.position) : this.record.days[current].first
  }

  private drawHover(current: number) {
    const { k } = this
    const { pointer, height, width } = k
    const inside = this.kind === 'twin' ? pointer.y > height * 0.55 : pointer.y < height - 28
    if (!pointer.over || pointer.down || pointer.touch || this.active > 0 || !inside) return
    const hit = this.hitAt('days')
    if (!hit || hit.day === current || Math.abs(hit.x - width / 2) < 54) return
    const day = this.record.days[hit.day]
    k.bar(hit.x, hit.y, 3, 16, 0.9)
    k.text(`${MONTHS[day.month]} ${day.day}`, hit.x, hit.y - (this.kind === 'twin' ? 34 : 42), 14, 0.9, undefined, 500)
  }

  /** The whole year as twelve pieces, for long jumps. */
  private drawYear(at: number, dt: number) {
    const { k } = this
    const { monthDay } = this.record
    const { pointer, height } = k
    const alpha = this.kind === 'arc' ? clamp(1 - this.bloom * 1.6, 0, 1) : 1
    const w = this.yearWidth
    const x0 = k.width / 2 - w / 2
    const y = height - 13
    const end = this.dayCount - 1
    this.yearOn = k.damp(
      this.yearOn,
      +((pointer.over && pointer.y > height - 28) || (this.row === 'year' && pointer.down)),
      90,
      dt,
    )
    for (let m = 0; m < 12; m++) {
      const [a, b] = [monthDay[m] / end, (m < 11 ? monthDay[m + 1] : end) / end]
      k.bar(x0 + ((a + b) / 2) * w, y, (b - a) * w - 3, mix(3, 6, this.yearOn), (0.24 + 0.2 * this.yearOn) * alpha)
    }
    k.bar(x0 + clamp(at / end, 0, 1) * w, y, mix(4, 5, this.yearOn), mix(11, 17, this.yearOn), alpha, k.palette.hot)
  }

  /** A strip shaded as a cylinder turned towards you. */
  private band(y: number, h: number, radius: number) {
    const { g, width, palette } = this.k
    const cx = width / 2
    const shade = g.createLinearGradient(cx - radius, 0, cx + radius, 0)
    shade.addColorStop(0, palette.paper)
    shade.addColorStop(0.25, palette.raised)
    shade.addColorStop(0.5, palette.raisedMore)
    shade.addColorStop(0.75, palette.raised)
    shade.addColorStop(1, palette.paper)
    g.globalAlpha = palette.dark ? 1 : 0.75
    g.fillStyle = shade
    g.fillRect(cx - radius, y - h / 2, 2 * radius, h)
  }

  private drawCylinder(at: number, current: number, dt: number) {
    const { k } = this
    const { width, height, palette, pointer } = k
    const { days, monthDay } = this.record
    const twin = this.kind === 'twin'
    const cx = width / 2
    const radius = Math.min(width * 0.47, 560)
    const y = twin ? k.fit(height * 0.7, 108) : k.fit(height * 0.48, 65)
    const tall = twin ? 48 : k.fit(62, 56)
    const monthY = k.fit(height * 0.36, 56)
    const pitch = this.pitch
    const numbers = smooth(this.zoom)
    this.band(y, tall, radius)
    const reach = (radius * 1.6) / pitch
    for (let d = Math.max(0, Math.floor(at - reach)); d < Math.min(this.dayCount, at + reach); d++) {
      const angle = ((d - at) * pitch) / radius
      if (Math.abs(angle) > 1.52) continue
      const x = cx + radius * Math.sin(angle)
      const facing = Math.cos(angle)
      const day = days[d]
      const isCurrent = d === current
      const h = (day.opensMonth ? 20 : 9) + 7 * Math.exp(-(((d - at) / 1.3) ** 2))
      const markY = y - (twin ? 0 : 4)
      const alpha = ((day.opensMonth ? 0.6 : 0.3) + 0.6 * this.track.litDay(d)) * facing * (1 - numbers)
      k.bar(x, markY, 3 * facing, h, alpha)
      // A tick takes the mark's colour only as it meets the mark.
      const met = clamp(1.05 - 3 * Math.abs(d - at), 0, 1)
      if (isCurrent) k.bar(x, markY, 3.4 * facing, h, met * (1 - numbers), palette.hot)
      if (numbers > 0.01)
        k.text(
          day.day,
          x,
          markY,
          mix(12, isCurrent ? 22 : 18, numbers),
          numbers * smooth((facing - 0.5) / 0.3) * (isCurrent ? 1 : 0.75),
          isCurrent ? palette.hot : palette.ink,
        )
      if (day.opensMonth && !twin)
        k.text(MONTHS[day.month], x, y + 21, 13, facing ** 2 * mix(0.75, 0.95, numbers), undefined, 500)
      this.hits.push({ x, y: markY, day: d, row: 'days' })
    }
    if (twin) {
      const month = this.row === 'months' && pointer.down ? this.month : this.monthAt()
      this.band(monthY, 40, radius)
      for (let m = 0; m < 12; m++) {
        const angle = ((m - month) * MONTH_PITCH) / radius
        if (Math.abs(angle) > 1.5) continue
        const facing = Math.cos(angle)
        const x = cx + radius * Math.sin(angle)
        const isCurrent = m === days[current].month
        k.g.save()
        k.g.translate(x, monthY)
        k.g.scale(Math.max(0.05, facing), 1)
        k.text(MONTHS[m], 0, 0.5, 17, facing * (isCurrent ? 1 : 0.65), isCurrent ? palette.hot : palette.ink)
        k.g.restore()
        this.hits.push({ x, y: monthY, day: monthDay[m], row: 'months' })
      }
      k.bar(cx, y - tall / 2, 4, 9, 1, palette.hot)
    }
    this.drawRibs(y + tall / 2 + k.fit(15, 10), k.fit(twin ? 20 : 22, 17), at * pitch, radius)
    const top = twin ? monthY - 20 : y - tall / 2
    k.bar(cx, top - 1, 4, 15, 1, palette.hot)
    const item = this.shownItem(current)
    k.roll(item, this.track.rollOf(item), cx, top - 24, 1, dt)
  }

  /** The knurled grip, which shows the ring turning even between days. */
  private drawRibs(y: number, h: number, offset: number, radius: number) {
    const { k } = this
    const gap = 9
    const middle = Math.floor(offset / gap)
    const reach = Math.ceil((radius * 1.6) / gap)
    for (let i = middle - reach; i < middle + reach; i++) {
      const angle = (i * gap - offset) / radius
      if (Math.abs(angle) > 1.5) continue
      const facing = Math.cos(angle)
      k.bar(k.width / 2 + radius * Math.sin(angle), y, 5 * facing, h - 8, 0.14 * facing)
    }
  }

  private drawDial(at: number, current: number, dt: number) {
    const { k } = this
    const { g, width, height, palette, settings } = k
    const { days } = this.record
    const cx = width / 2
    const bloom = smooth(this.bloom)
    const radius = mix(2600, Math.min(settings.radius, width * 1.1), bloom)
    const y = mix(k.fit(height * 0.56, 60), k.fit(height * 0.4, 60), bloom)
    const cy = y + radius
    const pitch = this.pitch * mix(0.7, 1.15, bloom)
    const numbers = smooth(this.zoom)
    const widest = Math.min(1.25, ((width / 2 + 30) / radius) * 1.5)
    if (bloom > 0.01) {
      const face = g.createRadialGradient(cx, cy, Math.max(0, radius - 120), cx, cy, radius + 26)
      face.addColorStop(0, palette.paper)
      face.addColorStop(1, palette.raised)
      g.globalAlpha = bloom
      g.fillStyle = face
      g.beginPath()
      g.arc(cx, cy, radius + 26, 0, 7)
      g.fill()
      k.ring(cx, cy, radius + 26, palette.raisedMore, 1, bloom)
    }
    const reach = (widest * radius) / pitch
    for (let d = Math.max(0, Math.floor(at - reach)); d < Math.min(this.dayCount, at + reach); d++) {
      const angle = ((d - at) * pitch) / radius
      if (Math.abs(angle) > widest) continue
      const x = cx + radius * Math.sin(angle)
      const day = days[d]
      const isCurrent = d === current
      const fade = mix(
        clamp((width * 0.36 - Math.abs(x - cx)) / 60, 0, 1),
        clamp(1.25 - Math.abs(angle) / widest, 0, 1),
        bloom,
      )
      if (!fade) continue
      const h = (day.opensMonth ? 18 : 9) + 9 * Math.exp(-(((d - at) / 1.3) ** 2)) * bloom
      g.save()
      g.translate(cx, cy)
      g.rotate(angle)
      const alpha = fade * (1 - numbers) * ((day.opensMonth ? 0.6 : 0.3) + 0.6 * this.track.litDay(d))
      k.bar(0, -radius + h / 2 - 4, 3, h, alpha)
      const met = clamp(1.05 - 3 * Math.abs(d - at), 0, 1)
      if (isCurrent) k.bar(0, -radius + h / 2 - 4, 3.4, h, met * bloom * (1 - numbers), palette.hot)
      if (numbers > 0.01)
        k.text(
          day.day,
          0,
          -radius + 8,
          mix(12, isCurrent ? 22 : 18, numbers),
          numbers * fade * (isCurrent ? 1 : 0.75),
          isCurrent ? palette.hot : palette.ink,
        )
      if (day.opensMonth) k.text(MONTHS[day.month], 0, -radius + 34, 13, fade * bloom * 0.85, undefined, 500)
      g.restore()
      this.hits.push({ x, y: cy - radius * Math.cos(angle), day: d, row: 'days' })
    }
    k.bar(cx, y - mix(14, k.fit(26, 22), bloom) - 2, 4, mix(8, 14, bloom), 1, palette.hot)
    const item = this.shownItem(current)
    k.roll(item, this.track.rollOf(item), cx, y - mix(34, k.fit(54, 47), bloom), 1, dt)
  }
}
