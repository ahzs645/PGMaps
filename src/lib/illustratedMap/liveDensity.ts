/**
 * How thickly each thing stands on the live illustrated map: one dial each for the mountains, woods,
 * rivers and names that come in with the zoom, 1 as the map is made and 2 about twice as many. No DOM
 * or network access.
 */
import type { LiveAtlasFile } from './liveAtlas'

export type LiveDensityKind = 'mountains' | 'trees' | 'rivers' | 'names'
export type LiveDensity = Record<LiveDensityKind, number>
export const STANDARD_DENSITY: LiveDensity = { mountains: 1, trees: 1, rivers: 1, names: 1 }
/** What the map opens with: the few great mountains, so they do not crowd the drawing's own signs. */
export const DEFAULT_LIVE_DENSITY: LiveDensity = { ...STANDARD_DENSITY, mountains: 0.25 }
export const LIVE_DENSITY_RANGE = { min: 0.25, max: 2, step: 0.25 } as const

/** The rules the atlas was made by (`build-live-atlas.py`): `PEAK_SPACING`, `PEAK_LEVELS`, `LONE_PEAK_LEVEL`. */
const PEAK_SPACING = 92
const PEAK_LEVELS = [6, 13] as const
const UNNAMED_PEAK_LEVEL = 8
const LONE_PEAK_LEVEL = 10
/** The level of a mountain that never has room. */
export const NO_LEVEL = 99

const EQUATOR_M = 40_075_016.7
/** Ground metres between marks `spacing` CSS pixels apart at a level, in the middle of the province. */
const gapAt = (level: number, spacing: number) =>
  (spacing * EQUATOR_M * Math.cos((54 * Math.PI) / 180)) / (512 * 2 ** level)

/** Points by square, to ask whether any lies within a distance on the ground. */
class Near {
  private readonly cells = new Map<number, [number, number][]>()
  private readonly side: number
  constructor(private readonly gap: number) {
    // Web Mercator stretches the ground most in the far north: a square there still holds the gap.
    this.side = gap / (EQUATOR_M * Math.cos((61 * Math.PI) / 180))
  }
  private key = (i: number, j: number) => i * 2 ** 26 + j
  add(x: number, y: number) {
    const key = this.key(Math.floor(x / this.side), Math.floor(y / this.side))
    const cell = this.cells.get(key)
    if (cell) cell.push([x, y])
    else this.cells.set(key, [[x, y]])
  }
  /** `metres`: ground metres to a unit of the world there. */
  has(x: number, y: number, metres: number): boolean {
    const i = Math.floor(x / this.side)
    const j = Math.floor(y / this.side)
    for (let u = i - 1; u <= i + 1; u++)
      for (let v = j - 1; v <= j + 1; v++)
        for (const [a, b] of this.cells.get(this.key(u, v)) ?? [])
          if (Math.hypot(a - x, b - y) * metres < this.gap) return true
    return false
  }
}

interface Ranked {
  index: number
  x: number
  y: number
  metres: number
  named: boolean
  /** Alone, outside mountain country. */
  lone: boolean
}
const ranked = new WeakMap<LiveAtlasFile['peaks'], Ranked[]>()

/** The mountains in the order they are given room, with the ones that stand alone told apart. */
function rank(peaks: LiveAtlasFile['peaks']): Ranked[] {
  let order = ranked.get(peaks)
  if (order) return order
  const standing = new Near(gapAt(LONE_PEAK_LEVEL - 1, PEAK_SPACING) * 1.01)
  const all = peaks.map(([lng, lat, , , level, name], index): Ranked => {
    const s = Math.sin((lat * Math.PI) / 180)
    const x = (lng + 180) / 360
    const y = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)
    if (level < LONE_PEAK_LEVEL) standing.add(x, y)
    return { index, x, y, metres: EQUATOR_M * Math.cos((lat * Math.PI) / 180), named: !!name, lone: false }
  })
  // The atlas made a mountain wait for the lone level either for room or because it stands alone. One
  // that had room by then was alone.
  for (const peak of all)
    peak.lone = peaks[peak.index][4] >= LONE_PEAK_LEVEL && !standing.has(peak.x, peak.y, peak.metres)
  const score = ({ index, named }: Ranked) => peaks[index][3] + 0.35 * peaks[index][2] + (named ? 900 : 0)
  order = all.sort((a, b) => score(b) - score(a) || a.index - b.index)
  ranked.set(peaks, order)
  return order
}

/**
 * The level each mountain comes in at, by the atlas's own rules at another spacing: `density` times as
 * many to a screen. They never leave mountain country: a lone hill keeps to the lone level whatever
 * the dial says. At 1 it is the atlas's own answer.
 */
export function peakLevels(peaks: LiveAtlasFile['peaks'], density: number): Uint8Array {
  if (density === 1) return Uint8Array.from(peaks, (peak) => peak[4])
  return thinPeaks(peaks, density)
}

/** `peakLevels` worked out afresh at any density, 1 included. */
export function thinPeaks(peaks: LiveAtlasFile['peaks'], density: number): Uint8Array {
  const levels = new Uint8Array(peaks.length).fill(NO_LEVEL)
  const spacing = PEAK_SPACING / Math.sqrt(density)
  let waiting = rank(peaks)
  const placed: Ranked[] = []
  for (let level: number = PEAK_LEVELS[0]; level <= PEAK_LEVELS[1]; level++) {
    const standing = new Near(gapAt(level, spacing))
    for (const { x, y } of placed) standing.add(x, y)
    waiting = waiting.filter((peak) => {
      const early = (level < UNNAMED_PEAK_LEVEL && !peak.named) || (level < LONE_PEAK_LEVEL && peak.lone)
      if (early || standing.has(peak.x, peak.y, peak.metres)) return true
      standing.add(peak.x, peak.y)
      placed.push(peak)
      levels[peak.index] = level
      return false
    })
  }
  return levels
}

/** Whole levels sooner a name comes in, by its own `roll` (0 to 1): twice as many is half of them one sooner. */
export const nameLevelsSooner = (density: number, roll: number) => Math.floor(0.5 * Math.log2(density) + roll)

/**
 * Levels sooner the smaller rivers come in. A steeper dial than the others: the atlas holds only the
 * larger rivers, so past the level they are all in, fewer can only mean later.
 */
export const riverLevelsSooner = (density: number) => 2.5 * Math.log2(density)
