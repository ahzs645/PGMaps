import { clamp, type Kit } from '../kit'

/** The moment (or moments) a scrubber is on, as the map needs it. Plain data, so a change is easy to see. */
export type Scene =
  | { kind: 'inspection'; index: number }
  | { kind: 'months'; from: number; to: number; season: number | null }
  | { kind: 'release'; id: string | null }
  | { kind: 'pair'; left: number; right: number }
  | { kind: 'corridor'; step: number }
  | { kind: 'drought'; report: number }
  /** The last date reached, and whether the mark stands on it or past it. */
  | { kind: 'zoning'; stop: number; on: boolean }

export interface Chip {
  label: string
  /** Set for a choice, left out for a plain command. */
  on?: boolean
  press: () => void
}

export interface Readout {
  title: string
  detail: string
  now: number
  max: number
}

/** One scrubber: it owns its state, reads the kit's pointer and draws itself every frame. */
export abstract class Variant {
  constructor(protected readonly k: Kit) {}

  /** The CSS cursor over the canvas; null while the drawing stands in for it. */
  cursor(): string | null {
    return 'pointer'
  }
  /** Called when the canvas changes size. */
  layout() {}
  down() {}
  /** The height the demo's pointer works at. */
  get demoY() {
    return this.k.height / 2
  }
  /** Something clicked on the map: an inspection, or a date with a rezoning. */
  pick?(index: number): void
  /** Before each frame. */
  advance?(dt: number): void
  /** Sideways travel since the last move. */
  drag(_dx: number) {}
  up() {}

  abstract step(by: number): void
  abstract jump(by: number): void
  /** To the first (-1) or last (1) moment. */
  abstract end(side: number): void
  /** Shift with the left and right arrows. */
  grow?(by: number): void
  /** Up and down arrows, where they mean something else than a step. */
  rise?(by: number): void
  toggle?(): void
  /** A letter key; true when the scrubber used it. */
  letter?(key: string): boolean

  chips(): Chip[] {
    return []
  }
  abstract readout(): Readout
  abstract scene(): Scene
  abstract frame(dt: number): void
}

/** The steps a playing scrubber takes, one each `every` ms. */
export class Ticker {
  private elapsed = 0
  playing = false
  start() {
    this.elapsed = 0
    this.playing = true
  }
  stop() {
    this.playing = false
  }
  /** True when a step is due this frame. */
  due(dt: number, every: number) {
    if (!this.playing) return false
    this.elapsed += dt
    if (this.elapsed < every) return false
    this.elapsed = 0
    return true
  }
}

export const playChip = (playing: boolean, press: () => void): Chip => ({ label: playing ? 'Pause' : 'Play', press })

/** Draw `label` near `x`, kept inside the canvas. */
export function clampedLabel(k: Kit, label: string, x: number, y: number, size: number, alpha: number) {
  const half = k.measure(label, size) / 2 + 8
  k.text(label, clamp(x, half, k.width - half), y, size, alpha, k.palette.ink, 500)
}
