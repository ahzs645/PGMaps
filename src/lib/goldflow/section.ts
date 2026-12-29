/**
 * The ground cut square across the creek, and how much of it a flow would wet. Free of DOM access.
 *
 * The level that carries a flow is found from Manning's formula over the section's real shape, as `water.ts` does over a
 * rectangle: one even flow, no backwater. Airborne laser stops at the water's surface, so where the creek ran when it
 * was flown the bed is missing and the ground reads too high; a depth here is the depth above that.
 */
import { sampleBilinear, type SurfaceGrid } from '@pgmaps/geo-toolkit/analysis/surface-grid'
import { placeAlong, type Network } from './network'

/** Metres either side of the creek, between samples, along it to find its direction, and to look for its lowest point. */
const HALF_M = 45
const STEP_M = 0.5
const LEAN_M = 15
const SEARCH_M = 8

export interface Section {
  /** Metres down the main creek, and the reach there. */
  along: number
  reach: number
  x: number
  y: number
  /** A step of one metre to the right, looking downstream. */
  right: [number, number]
  /** Metres from the creek's line: left of it, looking downstream, is below zero. */
  offsets: number[]
  /** Metres above sea level, or null where the terrain has none. */
  levels: (number | null)[]
  /** Which sample is the lowest near the creek's line, or -1 without ground there. */
  lowest: number
}

export function sectionAt(network: Network, grid: SurfaceGrid, along: number, half = HALF_M): Section {
  const { stem, station, length } = network
  const [x, y] = placeAlong(network, along)
  const [ax, ay] = placeAlong(network, Math.max(0, along - LEAN_M))
  const [bx, by] = placeAlong(network, Math.min(length, along + LEAN_M))
  const lean = Math.hypot(bx - ax, by - ay) || 1
  const right: [number, number] = [(by - ay) / lean, (ax - bx) / lean]
  const step = Math.max(STEP_M, grid.cellM / 2)
  const count = Math.floor(half / step)
  const offsets = Array.from({ length: 2 * count + 1 }, (_, index) => (index - count) * step)
  const levels = offsets.map((off) => {
    const level = sampleBilinear(grid, x + right[0] * off, y + right[1] * off)
    return Number.isFinite(level) ? level : null
  })
  let lowest = -1
  offsets.forEach((off, index) => {
    const level = levels[index]
    if (Math.abs(off) <= SEARCH_M && level !== null && (lowest < 0 || level < levels[lowest]!)) lowest = index
  })
  return {
    along,
    reach: stem.filter((each) => station[each] <= along).at(-1) ?? stem[0],
    x,
    y,
    right,
    offsets,
    levels,
    lowest,
  }
}

export interface Wetted {
  level: number
  /** Metres from the creek's line to each edge of the water. */
  from: number
  to: number
  width: number
  /** The deepest, metres. */
  depth: number
  area: number
  /** Metres of ground under water, measured over its ups and downs. */
  perimeter: number
  /** True where the water reached the end of the section, or a gap in the ground, still rising. */
  spills: boolean
}

/** What lies under a level surface, out from the lowest point near the creek until the ground rises through it. */
export function wettedAt({ offsets, levels, lowest }: Section, level: number): Wetted | null {
  const floor = levels[lowest]
  if (floor === undefined || floor === null || level <= floor) return null
  let area = 0
  let perimeter = 0
  let depth = level - floor
  let spills = false
  const reach = (step: 1 | -1) => {
    for (let at = lowest; ; at += step) {
      const here = level - levels[at]!
      const next = levels[at + step]
      if (next === undefined || next === null) {
        spills = true
        return offsets[at]
      }
      const there = level - next
      const run = Math.abs(offsets[at + step] - offsets[at])
      if (there <= 0) {
        const share = here / (here - there)
        area += (here * run * share) / 2
        perimeter += Math.hypot(run * share, here)
        return offsets[at] + step * run * share
      }
      depth = Math.max(depth, there)
      area += ((here + there) / 2) * run
      perimeter += Math.hypot(run, here - there)
    }
  }
  const from = reach(-1)
  const to = reach(1)
  return { level, from, to, width: to - from, depth, area, perimeter, spills }
}

/** The water a flow would make in the section, or null without ground or water. */
export function waterAcross(
  section: Section,
  { discharge, slope, manning }: { discharge: number; slope: number; manning: number },
): (Wetted & { speed: number }) | null {
  const floor = section.levels[section.lowest]
  if (floor === undefined || floor === null || !(discharge > 0)) return null
  const carried = (level: number) => {
    const wet = wettedAt(section, level)
    return wet ? (wet.area * (wet.area / wet.perimeter) ** (2 / 3) * Math.sqrt(slope)) / manning : 0
  }
  let low = floor
  let high = floor + 1
  while (carried(high) < discharge && high < floor + 1000) high += high - floor
  for (let step = 0; step < 60; step++) {
    const middle = (low + high) / 2
    if (carried(middle) < discharge) low = middle
    else high = middle
  }
  const wet = wettedAt(section, high)
  return wet && { ...wet, speed: discharge / wet.area }
}

/** The channel the model runs, set in the section: a box as wide as its reach, on the lowest ground near its line. */
export function boxIn({ reaches }: Network, { reach, offsets, levels, lowest }: Section, depth: number) {
  const floor = levels[lowest]
  if (floor === undefined || floor === null) return null
  const half = reaches[reach].width / 2
  return { from: offsets[lowest] - half, to: offsets[lowest] + half, floor, level: floor + depth }
}
