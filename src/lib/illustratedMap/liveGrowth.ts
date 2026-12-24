/**
 * The woods and mountains that come in as the live illustrated map zooms, as stamps for the
 * toolkit's `MapGrowingInkLayer`. Trees stand on a jittered lattice whose cells halve at every zoom
 * level: a tree keeps its exact place on the ground for good, and three new ones may come in round
 * it, thicker or thinner by the forest that grows there. Mountains are real summits, each from the
 * level the atlas gives it. No DOM or network access; the same tile always comes out the same.
 */
import {
  growingRandom,
  GROWING_INK_UNITS,
  GROWING_TILE_SIZE,
  inkRegionContains,
  type GrowingTileId,
  type InkRegion,
} from '@pgmaps/geo-toolkit/patterns'
import type { LiveAtlasFile } from './liveAtlas'

/** `GROWING_STAMP_BYTES` of the toolkit's map entry, which would bring MapLibre into a worker. */
export const STAMP_BYTES = 16

/** The sheet's cells: which drawings each kind of forest and mountain picks from. */
export const STAMP_SHEET = {
  columns: 8,
  rows: 4,
  /** Where a drawing stands in its cell. */
  anchor: [0.5, 0.94] as [number, number],
  coast: [0, 1, 2, 3],
  interior: [4, 5, 6, 7],
  northern: [8, 9, 10],
  open: [11, 12, 13],
  mountains: [16, 17, 18, 19, 20, 21],
  hills: [24, 25, 26, 27],
} as const

/** Forest cover and light over the ground (`cover.png`), read by position in the unit square. */
export interface LiveCover {
  world: number
  x: number
  y: number
  width: number
  height: number
  /** 0 off the map, 1 open, 2 dry forest, 3 interior, 4 northern, 5 coast. */
  kind: Uint8Array
  /** 0 full shade to 255 full light. */
  light: Uint8Array
}

/** Cells of the lattice along a tile: 32 CSS pixels each at the end of a level. */
const CELLS = 16
const FIRST_LEVEL = 6
/** How much of the lattice each kind of forest fills, and how tall its trees stand, CSS pixels. */
const FOREST = [
  { share: 0, size: 0 },
  { share: 0.05, size: 15 },
  { share: 0.34, size: 18 },
  { share: 0.62, size: 20 },
  { share: 0.5, size: 18 },
  { share: 0.74, size: 22 },
] as const
/** A tree goes on growing a little after it comes in, up to this share of its first size. */
const TREE_GROWTH = { perLevel: 0.07, limit: 1.28 }
const PEAK_GROWTH = { perLevel: 0.12, limit: 1.7 }

const seedOf = { place: 0x51f1, kind: 0x7a31, clump: 0x3c07 }
const smooth = (t: number) => t * t * (3 - 2 * t)

function coverAt(cover: LiveCover, x: number, y: number): { kind: number; light: number } {
  const i = Math.floor(x * cover.world) - cover.x
  const j = Math.floor(y * cover.world) - cover.y
  if (i < 0 || j < 0 || i >= cover.width || j >= cover.height) return { kind: 0, light: 128 }
  return { kind: cover.kind[j * cover.width + i], light: cover.light[j * cover.width + i] }
}

/** Smooth light over the ground, 0 shade to 1 light, for weighing the hatch by the relief. */
export function lightAt(cover: LiveCover, x: number, y: number): number {
  const gx = x * cover.world - cover.x - 0.5
  const gy = y * cover.world - cover.y - 0.5
  const i = Math.floor(gx)
  const j = Math.floor(gy)
  if (i < 0 || j < 0 || i + 1 >= cover.width || j + 1 >= cover.height) return 0.5
  const at = j * cover.width + i
  const { light } = cover
  const u = gx - i
  const v = gy - j
  const top = light[at] * (1 - u) + light[at + 1] * u
  const bottom = light[at + cover.width] * (1 - u) + light[at + cover.width + 1] * u
  return (top * (1 - v) + bottom * v) / 255
}

/** Value noise about 160 CSS pixels across at its level, 0 to 1. */
function clumps(level: number, x: number, y: number): number {
  const n = (2 ** level * CELLS) / 5
  const gx = x * n
  const gy = y * n
  const i = Math.floor(gx)
  const j = Math.floor(gy)
  const u = smooth(gx - i)
  const v = smooth(gy - j)
  const at = (a: number, b: number) => growingRandom(seedOf.clump, level, i + a, j + b, 1)
  return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v
}

export interface LivePeak {
  x: number
  y: number
  level: number
  /** Screen size when it comes in, CSS pixels. */
  size: number
  cell: number
  mirror: boolean
}

/** Mountains by tile, so a tile reads its own. */
export class PeakIndex {
  private readonly tiles = new Map<string, LivePeak[]>()
  /** `levels`: when each comes in, where a dial has moved it from the atlas's own (`peakLevels`). */
  constructor(
    peaks: LiveAtlasFile['peaks'],
    levels: ArrayLike<number> | null = null,
    private readonly deepest = 7,
  ) {
    peaks.forEach(([lng, lat, height, rise, level], i) => {
      const s = Math.sin((lat * Math.PI) / 180)
      const x = (lng + 180) / 360
      const y = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)
      // How high it stands above its surroundings decides how it is drawn: a summit or a hill.
      const tall = Math.max(0, Math.min(1, (rise - 250) / 1500))
      const sheet = rise > 620 || height > 1900 ? STAMP_SHEET.mountains : STAMP_SHEET.hills
      const peak: LivePeak = {
        x,
        y,
        level: levels ? levels[i] : level,
        size: 34 + 26 * tall,
        // Drawn by its level in the atlas, so a mountain keeps its shape whatever the dial.
        cell: sheet[Math.floor(growingRandom(seedOf.kind, 1, i, level, 3) * sheet.length)],
        mirror: growingRandom(seedOf.kind, 1, i, level, 4) < 0.5,
      }
      const key = `${Math.floor(x * 2 ** deepest)}/${Math.floor(y * 2 ** deepest)}`
      const list = this.tiles.get(key)
      if (list) list.push(peak)
      else this.tiles.set(key, [peak])
    })
  }
  in({ z, x, y }: GrowingTileId): LivePeak[] {
    const { deepest } = this
    const n = 2 ** z
    const inside = (p: LivePeak) => p.level <= z && Math.floor(p.x * n) === x && Math.floor(p.y * n) === y
    if (z >= deepest) {
      const up = 2 ** (z - deepest)
      return (this.tiles.get(`${Math.floor(x / up)}/${Math.floor(y / up)}`) ?? []).filter(inside)
    }
    const down = 2 ** (deepest - z)
    const out: LivePeak[] = []
    for (let j = y * down; j < (y + 1) * down; j++)
      for (let i = x * down; i < (x + 1) * down; i++)
        for (const peak of this.tiles.get(`${i}/${j}`) ?? []) if (inside(peak)) out.push(peak)
    return out
  }
}

interface TreePlace {
  /** Unit square. */
  x: number
  y: number
  birth: number
}

/**
 * The place of a lattice cell. A cell holding its parent's place keeps it exactly; the other three
 * find one of their own. `memo` holds the levels above for one tile.
 */
function treePlace(level: number, column: number, row: number, memo: Map<number, TreePlace>[]): TreePlace {
  const n = CELLS * 2 ** level
  const own = (): TreePlace => ({
    x: (column + 0.12 + 0.76 * growingRandom(seedOf.place, level, column, row, 1)) / n,
    y: (row + 0.12 + 0.76 * growingRandom(seedOf.place, level, column, row, 2)) / n,
    birth: level,
  })
  if (level <= FIRST_LEVEL) return own()
  const pc = column >> 1
  const pr = row >> 1
  const above = (memo[level - 1] ??= new Map())
  const key = pr * 2 ** 26 + pc
  let parent = above.get(key)
  if (!parent) above.set(key, (parent = treePlace(level - 1, pc, pr, memo)))
  return Math.floor(parent.x * n) === column && Math.floor(parent.y * n) === row ? parent : own()
}

export interface LiveStampOptions {
  trees: boolean
  mountains: boolean
  /** The woods' dial (`liveDensity.ts`), 1 when absent; the mountains' is in their index's levels. */
  treeDensity?: number
}

/** The trees and mountains standing on one tile, north to south; null where there are none. */
export function liveStampTile(
  { land, cover, peaks }: { land: InkRegion; cover: LiveCover; peaks: PeakIndex },
  id: GrowingTileId,
  options: LiveStampOptions,
): { data: ArrayBuffer; count: number } | null {
  const n = 2 ** id.z
  const pixel = 1 / (GROWING_TILE_SIZE * n)
  const marks: { x: number; y: number; from: number; to: number; cell: number; timing: number; mirror: boolean }[] = []
  const grown = (age: number, { perLevel, limit }: { perLevel: number; limit: number }) =>
    Math.min(limit, 1 + perLevel * Math.max(0, age))
  if (options.mountains)
    for (const peak of peaks.in(id)) {
      const age = id.z - peak.level
      marks.push({
        x: peak.x,
        y: peak.y,
        from: age > 0 ? peak.size * grown(age - 1, PEAK_GROWTH) : 0,
        to: peak.size * grown(age, PEAK_GROWTH),
        cell: peak.cell,
        timing: growingRandom(seedOf.kind, peak.level, Math.floor(peak.x * 1e6), Math.floor(peak.y * 1e6), 5),
        mirror: peak.mirror,
      })
    }
  if (options.trees && id.z >= FIRST_LEVEL) {
    const { treeDensity = 1 } = options
    const memo: Map<number, TreePlace>[] = []
    for (let r = 0; r < CELLS; r++)
      for (let c = 0; c < CELLS; c++) {
        const { x, y, birth } = treePlace(id.z, id.x * CELLS + c, id.y * CELLS + r, memo)
        const { kind } = coverAt(cover, x, y)
        const forest = FOREST[kind]
        if (!forest.share) continue
        const column = Math.floor(x * 1e7)
        const row = Math.floor(y * 1e7)
        const roll = (channel: number) => growingRandom(seedOf.kind, birth, column, row, channel)
        // Woods gather in stands: thick in the middle of one, bare between, and the stands of one
        // level lie mostly within those of the level before.
        const stand = 0.6 * clumps(birth, x, y) + 0.4 * clumps(birth - 1, x, y)
        const thick = Math.max(0, Math.min(1, (stand - 0.53) * 6 + 0.4))
        if (roll(1) > forest.share * 1.35 * thick * treeDensity) continue
        const size = forest.size * (0.82 + 0.36 * roll(2))
        // It stands on dry land with its whole foot, at the scale it came in at.
        const foot = size * 0.34 * pixel * 2 ** (id.z - birth)
        if (
          !inkRegionContains(land, x, y) ||
          !inkRegionContains(land, x - foot, y) ||
          !inkRegionContains(land, x + foot, y)
        )
          continue
        const cells =
          kind === 5
            ? STAMP_SHEET.coast
            : kind === 4
              ? STAMP_SHEET.northern
              : kind === 3
                ? STAMP_SHEET.interior
                : STAMP_SHEET.open
        const age = id.z - birth
        marks.push({
          x,
          y,
          from: age > 0 ? size * grown(age - 1, TREE_GROWTH) : 0,
          to: size * grown(age, TREE_GROWTH),
          cell: cells[Math.floor(roll(3) * cells.length)],
          timing: roll(4),
          mirror: roll(5) < 0.5,
        })
      }
  }
  if (!marks.length) return null
  marks.sort((a, b) => a.y - b.y || a.x - b.x)
  const data = new ArrayBuffer(marks.length * STAMP_BYTES)
  const shorts = new Int16Array(data)
  const bytes = new Uint8Array(data)
  marks.forEach((mark, i) => {
    const px = mark.x * n * GROWING_TILE_SIZE - id.x * GROWING_TILE_SIZE
    const py = mark.y * n * GROWING_TILE_SIZE - id.y * GROWING_TILE_SIZE
    shorts[i * 8] = Math.round(px * GROWING_INK_UNITS)
    shorts[i * 8 + 1] = Math.round(py * GROWING_INK_UNITS)
    shorts[i * 8 + 2] = Math.round(mark.from * GROWING_INK_UNITS)
    shorts[i * 8 + 3] = Math.round(mark.to * GROWING_INK_UNITS)
    const b = i * STAMP_BYTES + 8
    bytes[b] = mark.cell
    bytes[b + 1] = Math.floor(mark.timing * 256)
    bytes[b + 2] = mark.mirror ? 1 : 0
    bytes[b + 3] = Math.min(255, Math.floor((px * 256) / GROWING_TILE_SIZE))
    bytes[b + 4] = Math.min(255, Math.floor((py * 256) / GROWING_TILE_SIZE))
  })
  return { data, count: marks.length }
}
