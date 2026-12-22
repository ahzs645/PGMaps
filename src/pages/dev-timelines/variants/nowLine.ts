import { clamp, lerpAt, mix, type Kit } from '../kit'
import { Variant, playChip, type Chip, type Readout, type Scene } from './base'

export interface DayEvent {
  step: number
  name: string
  high: boolean
  color: string
}
export interface SimulatedDay {
  /** Wind, km/h, every quarter hour. */
  wind: number[]
  now: number
  events: DayEvent[]
}
const clock = (step: number) =>
  `${String(Math.floor(step / 4)).padStart(2, '0')}:${String((step % 4) * 15).padStart(2, '0')}`

/** Observed on the left of Now, forecast on the right; it catches on Now and on each event. */
export class NowLine extends Variant {
  private at: number
  private playing = false
  private lastPress = 0
  private toNow = false
  private x0 = 0
  private pitch = 1
  private markX: number | null = null

  constructor(
    k: Kit,
    private readonly day: SimulatedDay,
  ) {
    super(k)
    this.at = day.now
  }
  private get last() {
    return this.day.wind.length - 1
  }
  private get current() {
    return Math.round(this.at)
  }
  override layout() {
    this.x0 = 22
    this.pitch = (this.k.width - 44) / this.last
    this.markX = null
  }
  private x(step: number) {
    return this.x0 + step * this.pitch
  }
  private go(to: number) {
    const before = this.current
    this.at = clamp(to, 0, this.last)
    if (this.current === before) return
    const stop = this.current === this.day.now || this.day.events.some((event) => event.step === this.current)
    this.k.click(stop ? 'month' : 'line')
  }
  private aim() {
    const { pointer, settings } = this.k
    let at = (pointer.x - this.x0) / this.pitch
    const reach = 7 / this.pitch
    if (Math.abs(pointer.v) < settings.fast) {
      const event = this.day.events.find(({ step }) => Math.abs(at - step) < reach)
      if (Math.abs(at - this.day.now) < reach * 1.3) at = this.day.now
      else if (event) at = event.step
    }
    this.go(at)
  }
  override down() {
    this.playing = false
    const now = performance.now()
    this.toNow = now - this.lastPress < 320
    this.lastPress = now
    if (this.toNow) this.go(this.day.now)
    else this.aim()
  }
  override drag() {
    if (this.k.pointer.moved) this.toNow = false
    if (!this.toNow) this.aim()
  }
  step(by: number) {
    this.playing = false
    this.go(this.current + by)
  }
  jump(by: number) {
    this.step(by * 4)
  }
  end(side: number) {
    this.step(side * this.last)
  }
  override toggle() {
    this.playing = !this.playing
    if (this.playing && this.current >= this.last) this.at = 0
  }
  private get next() {
    return this.day.events.find((event) => event.step > this.current)
  }
  override chips(): Chip[] {
    const { next } = this
    return [
      playChip(this.playing, () => this.toggle()),
      { label: 'Now', on: this.current === this.day.now, press: () => this.step(this.day.now - this.current) },
      {
        label: next ? `Next event ${clock(next.step)}` : 'No later event',
        press: () => next && this.step(next.step - this.current),
      },
    ]
  }
  readout(): Readout {
    const step = this.current
    const minutes = (step - this.day.now) * 15
    const size = Math.abs(minutes)
    const away = [size >= 60 && `${Math.floor(size / 60)} h`, size % 60 && `${size % 60} min`].filter(Boolean).join(' ')
    const when = minutes ? `${away} ${minutes > 0 ? 'ahead' : 'ago'}. ` : ''
    const event = this.day.events.find((entry) => entry.step === step)
    const { next } = this
    const news = event
      ? `${event.name} reaches ${event.high ? 'high' : 'medium'} risk.`
      : next
        ? `Next: ${next.name.toLowerCase()} at ${clock(next.step)}.`
        : ''
    return {
      title: `${clock(step)}, ${minutes > 0 ? 'forecast' : minutes ? 'observed' : 'now'}`,
      detail: `${when}Wind ${this.day.wind[step]} km/h. ${news}`.trim(),
      now: step,
      max: this.last,
    }
  }
  scene(): Scene {
    return { kind: 'corridor', step: this.current }
  }

  frame(dt: number) {
    const { k } = this
    const { g, palette, height, width } = k
    const { wind, now, events } = this.day
    if (this.playing) {
      // Play slows at each event, so you see it land.
      let rate = 0.009
      for (const { step } of events) rate *= mix(0.22, 1, clamp(Math.abs(this.at - step) / 2.5, 0, 1))
      this.go(this.at + dt * rate)
      if (this.at >= this.last) this.playing = false
    }
    const base = height - k.fit(56, 50)
    const tall = k.fit(84, 58)
    const most = Math.max(...wind)
    const y = (value: number) => base - ((value - 4) / (most - 2)) * tall
    this.markX = k.damp(this.markX ?? this.x(this.at), this.x(this.at), 26, dt)

    g.globalAlpha = 1
    g.fillStyle = palette.raisedMore
    g.beginPath()
    g.moveTo(this.x(0), base)
    for (let s = 0; s <= now; s++) g.lineTo(this.x(s), y(wind[s]))
    g.lineTo(this.x(now), base)
    g.fill()
    const curve = (from: number, to: number, dash: number[], alpha: number) => {
      g.globalAlpha = alpha
      g.strokeStyle = palette.ink
      g.lineWidth = 2
      g.setLineDash(dash)
      g.beginPath()
      for (let s = from; s <= to; s++) g.lineTo(this.x(s), y(wind[s]))
      g.stroke()
      g.setLineDash([])
    }
    curve(0, now, [], 1)
    const every = Math.max(1, Math.ceil(4.5 / this.pitch))
    for (let s = now + every; s <= this.last; s += every)
      for (let dot = base - 4; dot > y(wind[s]); dot -= 7) k.bar(this.x(s), dot, 2.2, 3, 0.36)
    curve(now, this.last, [3, 4], 0.85)
    k.bar(width / 2, base + 1, this.pitch * this.last, 1.5, 0.3)
    for (let hour = 0; hour <= 24; hour += width < 560 ? 6 : 3)
      k.text(
        String(hour).padStart(2, '0'),
        clamp(this.x(hour * 4), 14, width - 14),
        base + k.fit(40, 38),
        13,
        0.75,
        undefined,
        500,
      )
    k.line(this.x(now), base - tall - 4, this.x(now), base + 8, { alpha: 0.8, dash: [] })
    if (Math.abs(this.markX - this.x(now)) > 44) k.text('Now', this.x(now), base - tall - 14, 13, 1)
    for (const event of events) {
      const on = event.step === this.current
      const radius = on ? 7 : 5
      // High is filled and medium is a ring, so it never rests on colour alone.
      if (event.high) k.bar(this.x(event.step), base + 17, radius * 2 + 2, radius * 2 + 2, 1, event.color)
      else k.ring(this.x(event.step), base + 17, radius, event.color, 2.5)
    }
    k.bar(this.markX, base - tall / 2, 4, tall + 12, 1, palette.hot)
    k.bar(this.markX, y(lerpAt(wind, this.at)), 11, 11, 1, palette.hot)
    k.roll(this.current, ['', ...clock(this.current)], clamp(this.markX, 34, width - 34), base - tall - 20, 1, dt, 20)
  }
}
