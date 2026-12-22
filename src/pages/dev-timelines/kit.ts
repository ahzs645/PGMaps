/**
 * What every scrubber on `/dev/timelines` draws and feels with: the canvas helpers, the pointer, the
 * tuning settings, the rolling date and the click sound. No React and no map: a variant reads the kit,
 * draws one frame and says which moment it is on (`variants/base.ts`).
 */

import type { Haptics } from './haptics'

export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (t: number) => {
  const u = clamp(t, 0, 1)
  return u * u * (3 - 2 * u)
}

/** The value at a fractional place in a list. */
export function lerpAt(list: readonly number[], at: number) {
  if (list.length < 2) return list[0] ?? 0
  const f = clamp(at, 0, list.length - 1)
  const i = Math.min(list.length - 2, Math.floor(f))
  return mix(list[i], list[i + 1], f - i)
}

/** The fractional place of a value in a rising list: the inverse of `lerpAt`. */
export function placeOf(list: readonly number[], value: number) {
  if (!list.length || value <= list[0]) return 0
  for (let i = 0; i < list.length - 1; i++)
    if (value <= list[i + 1]) return i + (value - list[i]) / (list[i + 1] - list[i] || 1)
  return list.length - 1
}

export function nearest(xs: readonly number[], x: number) {
  let best = 0
  for (let i = 1; i < xs.length; i++) if (Math.abs(xs[i] - x) < Math.abs(xs[best] - x)) best = i
  return best
}

/** Push marks apart to at least `gap` (less when they cannot all fit), keeping their order. */
export function spread(xs: readonly number[], gap: number, low: number, high: number) {
  const x = [...xs]
  const n = x.length
  if (!n) return x
  const step = Math.min(gap, (high - low) / Math.max(1, n - 1))
  for (let i = 1; i < n; i++) x[i] = Math.max(x[i], x[i - 1] + step)
  x[n - 1] = Math.min(x[n - 1], high)
  for (let i = n - 2; i >= 0; i--) x[i] = Math.min(x[i], x[i + 1] - step)
  return x
}

export const DEFAULT_SETTINGS = {
  hold: 500,
  fast: 0.9,
  slow: 0.14,
  lean: 16,
  spread: 2.2,
  glide: 325,
  detent: 0.6,
  pitch: 13,
  step: 50,
  fine: 10,
  mag: 6,
  radius: 360,
  dwell: 170,
  stick: 5,
  top: 24,
}
export type Settings = typeof DEFAULT_SETTINGS
export type Setting = keyof Settings

export interface Knob {
  label: string
  min: number
  max: number
  step: number
  format: (value: number) => string
}
const ms = (v: number) => `${v} ms`
const px = (v: number) => `${v} px`
const speed = (v: number) => `${v.toFixed(2)} px/ms`
export const KNOBS: Record<Setting, Knob> = {
  hold: { label: 'Hold before days', min: 150, max: 1200, step: 10, format: ms },
  fast: { label: 'Back to ticks at', min: 0.3, max: 2.5, step: 0.05, format: speed },
  slow: { label: 'Days below', min: 0.03, max: 0.5, step: 0.01, format: speed },
  lean: { label: 'Vertical bounce', min: 0, max: 40, step: 1, format: px },
  spread: { label: 'Swell width', min: 0.8, max: 6, step: 0.1, format: (v) => `${v.toFixed(1)} ticks` },
  glide: { label: 'Glide after a flick', min: 60, max: 900, step: 5, format: ms },
  detent: { label: 'Click-stop strength', min: 0, max: 2, step: 0.05, format: (v) => v.toFixed(2) },
  pitch: { label: 'Tick spacing', min: 7, max: 24, step: 1, format: px },
  step: { label: 'Pull per gear', min: 25, max: 90, step: 1, format: px },
  fine: { label: 'Finest gear', min: 4, max: 20, step: 1, format: (v) => `1/${v}` },
  mag: { label: 'Lens strength', min: 1, max: 12, step: 0.5, format: (v) => `${v}×` },
  radius: { label: 'Dial radius', min: 180, max: 700, step: 10, format: px },
  dwell: { label: 'Slow for', min: 40, max: 600, step: 10, format: ms },
  stick: { label: 'Month stop', min: 0, max: 14, step: 1, format: px },
  top: { label: 'Fastest', min: 4, max: 60, step: 1, format: (v) => `${v} reports/s` },
}

/** The one accent: the mark on a scrubber, and what it stands on on the map. */
export const HOT = { light: '#b45309', dark: '#f59a0b' } as const
const ON_HOT = { light: '#ffffff', dark: '#1c1206' } as const

/** Canvas colours, read from the page's tokens (`readPalette`), so the scrubbers follow the theme. */
export interface Palette {
  dark: boolean
  ink: string
  paper: string
  hot: string
  /** Words drawn on `hot`. */
  onHot: string
  /** A raised strip, and the strip raised above it. */
  raised: string
  raisedMore: string
}

export function readPalette(element: Element, dark: boolean): Palette {
  const style = getComputedStyle(element)
  const token = (name: string) => style.getPropertyValue(name).trim()
  return {
    dark,
    ink: `hsl(${token('--foreground')})`,
    paper: `hsl(${token('--background')})`,
    hot: HOT[dark ? 'dark' : 'light'],
    onHot: ON_HOT[dark ? 'dark' : 'light'],
    raised: `hsl(${token('--muted')})`,
    raisedMore: `hsl(${token('--border')})`,
  }
}

export interface Pointer {
  x: number
  y: number
  /** Over the scrubber, or pressed. */
  over: boolean
  down: boolean
  touch: boolean
  moved: boolean
  /** Sideways speed, px/ms, eased. */
  v: number
  x0: number
  y0: number
}

export type ClickKind = 'line' | 'month' | 'fine'
const CLICK_PITCH: Record<ClickKind, number> = { line: 1, month: 0.82, fine: 1.5 }

interface Drum {
  now: string
  before: string
  t: number
  direction: number
}

export class Kit {
  g!: CanvasRenderingContext2D
  width = 0
  height = 0
  font = 'sans-serif'
  calm = false
  /** A phone's canvas, with the marks drawn closer together. */
  compact = false
  palette!: Palette
  settings: Settings = { ...DEFAULT_SETTINGS }
  readonly pointer: Pointer = {
    x: 0,
    y: 0,
    over: false,
    down: false,
    touch: false,
    moved: false,
    v: 0,
    x0: 0,
    y0: 0,
  }

  private audio: AudioContext | null = null
  private haptics: Haptics | null = null
  private lastClick = 0
  private drums: Drum[] = []
  private rollAt = -1
  private rollSince = 0
  private rollMs = 520

  /** The canvas and its size in CSS px. */
  resize(context: CanvasRenderingContext2D, width: number, height: number, font: string, compact: boolean) {
    this.g = context
    this.width = width
    this.height = height
    this.font = font
    this.compact = compact
  }
  /** One length on a computer, another on a phone. */
  fit(roomy: number, compact: number) {
    return this.compact ? compact : roomy
  }
  setPalette(palette: Palette) {
    this.palette = palette
  }
  tune(settings: Settings) {
    this.settings = settings
  }
  /** An empty canvas for the next frame. `calm`: the viewer asks for less motion. */
  clear(calm: boolean) {
    this.calm = calm
    this.g.globalAlpha = 1
    this.g.clearRect(0, 0, this.width, this.height)
  }

  /** Ease towards a value, the same at any frame rate; at once when motion is reduced. */
  damp(from: number, to: number, tau: number, dt: number) {
    return this.calm ? to : from + (to - from) * (1 - Math.exp(-dt / tau))
  }

  // ------ drawing ------------------------------------------------------------

  /** A round-ended mark, by its centre. */
  bar(x: number, y: number, w: number, h: number, alpha: number, color = this.palette.ink) {
    if (alpha <= 0.004 || w <= 0 || h <= 0) return
    const { g } = this
    g.globalAlpha = Math.min(1, alpha)
    g.fillStyle = color
    g.beginPath()
    g.roundRect(x - w / 2, y - h / 2, w, h, Math.min(w, h) / 2)
    g.fill()
  }

  /** A box, by its top left corner. */
  box(x: number, y: number, w: number, h: number, radius: number, color: string, alpha = 1) {
    if (w <= 0 || h <= 0) return
    const { g } = this
    g.globalAlpha = alpha
    g.fillStyle = color
    g.beginPath()
    g.roundRect(x, y, w, h, radius)
    g.fill()
  }

  setFont(size: number, weight = 500) {
    this.g.font = `${weight} ${size}px ${this.font}`
  }

  measure(text: string, size: number, weight = 500) {
    this.setFont(size, weight)
    return this.g.measureText(text).width
  }

  text(
    text: string | number,
    x: number,
    y: number,
    size: number,
    alpha: number,
    color = this.palette.ink,
    weight = 600,
    align: CanvasTextAlign = 'center',
  ) {
    if (alpha <= 0.004) return
    const { g } = this
    g.globalAlpha = Math.min(1, alpha)
    g.fillStyle = color
    this.setFont(size, weight)
    g.textAlign = align
    g.textBaseline = 'middle'
    g.fillText(String(text), x, y)
  }

  line(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    { color = this.palette.ink, alpha = 1, dash = [2, 4], width = 1.5 } = {},
  ) {
    const { g } = this
    g.globalAlpha = alpha
    g.strokeStyle = color
    g.lineWidth = width
    g.setLineDash(dash)
    g.beginPath()
    g.moveTo(x0, y0)
    g.lineTo(x1, y1)
    g.stroke()
    g.setLineDash([])
  }

  ring(x: number, y: number, radius: number, color: string, width: number, alpha = 1, from = 0, sweep = Math.PI * 2) {
    const { g } = this
    g.globalAlpha = alpha
    g.strokeStyle = color
    g.lineWidth = width
    g.beginPath()
    g.arc(x, y, radius, from, from + sweep)
    g.stroke()
  }

  // ------ the date, a drum for each part ------------------------------------

  /** Forget the date shown, so the next one appears without rolling. */
  resetRoll() {
    this.rollAt = -1
    this.drums = []
  }

  /** Draw a date at `x`, rolling the parts that differ from the last one. `at` says which way. */
  roll(at: number, parts: readonly string[], x: number, y: number, alpha: number, dt: number, size = 19) {
    if (this.drums.length !== parts.length) {
      this.drums = parts.map(() => ({ now: '', before: '', t: 1, direction: 1 }))
      this.rollAt = -1
    }
    if (at !== this.rollAt) {
      const now = performance.now()
      this.rollMs = clamp(now - this.rollSince, 260, 520)
      this.rollSince = now
      const direction = Math.sign(at - this.rollAt) || 1
      const quick = this.rollAt < 0 || alpha < 0.05 || this.calm
      this.drums.forEach((drum, i) => {
        if (drum.now === parts[i]) return
        drum.before = drum.now
        drum.now = parts[i]
        drum.direction = direction
        drum.t = quick ? 1 : 0
      })
      this.rollAt = at
    }
    if (alpha <= 0.004) return
    const { g } = this
    const gap = size * 0.27
    const width = (text: string) => (text ? this.measure(text, size) : 0)
    const widths = this.drums.map((drum) => {
      drum.t = Math.min(1, drum.t + dt / this.rollMs)
      return mix(width(drum.before), width(drum.now), smooth(drum.t))
    })
    let left = x - (widths.reduce((sum, w) => sum + w, 0) + gap) / 2
    this.drums.forEach((drum, i) => {
      const eased = smooth(drum.t)
      const centre = left + widths[i] / 2
      const face = (text: string, turn: number) => {
        const facing = 1 - Math.abs(turn)
        if (!text || facing <= 0) return
        const blur = 4 * drum.t * (1 - drum.t) * size * 0.13
        g.save()
        g.translate(centre, y + turn * size * 0.95)
        g.scale(1, 0.35 + 0.65 * facing)
        const rolling = drum.t < 1
        for (const offset of rolling ? [-1, 0, 1] : [0])
          this.text(text, 0, offset * blur, size, alpha * facing ** 1.4 * (rolling ? 0.45 : 1), this.palette.ink, 500)
        g.restore()
      }
      face(drum.now, -drum.direction * (1 - eased))
      if (drum.t < 1) face(drum.before, drum.direction * eased)
      left += widths[i] + (i ? 0 : gap)
    })
  }

  // ------ sound and touch ----------------------------------------------------

  setHaptics(haptics: Haptics | null) {
    this.haptics?.stop()
    this.haptics = haptics
  }

  /** Turning sound on needs a press, so call it from one. */
  setSound(on: boolean) {
    if (!on) {
      void this.audio?.close()
      this.audio = null
      return
    }
    this.audio ??= new AudioContext()
    void this.audio.resume()
    this.click('month')
  }

  click(kind: ClickKind = 'line') {
    if (this.pointer.touch) this.haptics?.tick(kind === 'month')
    if (!this.audio) return
    const now = this.audio.currentTime
    if (now - this.lastClick < 0.03) return
    this.lastClick = now
    for (const [frequency, volume] of [
      [5200, 0.05],
      [7400, 0.03],
    ]) {
      const tone = this.audio.createOscillator()
      const envelope = this.audio.createGain()
      tone.frequency.value = frequency * CLICK_PITCH[kind]
      envelope.gain.setValueAtTime(volume, now)
      envelope.gain.exponentialRampToValueAtTime(1e-4, now + 0.012)
      tone.connect(envelope).connect(this.audio.destination)
      tone.start(now)
      tone.stop(now + 0.015)
    }
  }
}
