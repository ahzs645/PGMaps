/**
 * Choosing historic air photos for a place: the frames whose footprint holds a point (a crossing, a
 * site), the best of each year, and for an area (a block) how much each year covers and the fewest
 * frames that cover a target share of it.
 *
 * The area half ports the fly R package's `fly_coverage()` (covered area and share by a grouping) and
 * `fly_select(mode = "minimal")` (greedy set cover: add the frame that covers the most still-uncovered
 * ground until the target share is reached), MIT, © 2026 New Graph Environment Ltd. (`NOTICE-FLY.md`).
 * The arithmetic is PGMaps' own: the ground is counted on a grid of cells in BC Albers
 * (`coverageGrid.ts`, with its error bound), not by exact polygon unions, which threw on real rolls;
 * and the minimal selection also stops at a frame that adds less than `minGain` of the area. The point half and the "best of a year" ranking are PGMaps' own:
 * fly selects for an area, not a point. fly has no cloud field, and neither has the catalogue, so a
 * cloudy frame is the reviewer's to mark unclear.
 *
 * DOM- and network-free.
 */
import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import type { AirphotoFrame } from './frames'
import { footprints, isSized, placeInFootprint, type Footprint } from './footprint'
import { areaGrid, cellRuns, countOpen, cover, type AreaGrid, type CoverageGridOptions } from './coverageGrid'

/**
 * Within this share of the half width from the centre a point is safely inside the estimated frame.
 * Past it the estimate's own error decides: fly measured the flat-terrain footprint a median 14% too
 * small in area, and a centroid can be misplaced, so a point near the edge may sit just outside the
 * real picture, or on its rebate, and such frames rank after every frame that holds it well inside.
 */
export const EDGE_BAND = 0.9

export interface FrameOverPoint {
  frame: AirphotoFrame
  footprint: Footprint
  /** max(|across|, |along|): 0 at the centre, 1 at the estimated edge. */
  centrality: number
  /** Ground width of the frame, metres: the thumbnail's pixels are spread over it. */
  widthM: number
}

/** The sized frames whose estimated footprint holds the point (WGS84). */
export function framesOverPoint(frames: readonly AirphotoFrame[], lon: number, lat: number): FrameOverPoint[] {
  const point = lngLatToAlbers(lon, lat)
  const fps = footprints(frames)
  return frames.flatMap((frame, i) => {
    const fp = fps[i]
    const place = placeInFootprint(fp, point)
    if (!place) return []
    const centrality = Math.max(Math.abs(place.across), Math.abs(place.along))
    if (centrality > 1) return []
    return [{ frame, footprint: fp, centrality, widthM: 2 * Math.max(fp.halfCross, fp.halfAlong) }]
  })
}

/** Finest first, inner frames before edge ones; ties by centre, then date and id, so the order is fixed. */
export function rankFrames(a: FrameOverPoint, b: FrameOverPoint): number {
  const edge = Number(a.centrality > EDGE_BAND) - Number(b.centrality > EDGE_BAND)
  if (edge) return edge
  if (a.widthM !== b.widthM) return a.widthM - b.widthM
  if (a.centrality !== b.centrality) return a.centrality - b.centrality
  return a.frame.date.localeCompare(b.frame.date) || a.frame.id - b.frame.id
}

export interface YearChoice {
  year: number
  best: FrameOverPoint
  /** Every frame of the year over the point, ranked, `best` first. */
  frames: FrameOverPoint[]
  /** Why `best` was chosen, for the list. */
  reason: string
}

const km = (m: number) => (m >= 10_000 ? `${Math.round(m / 1000)} km` : `${(m / 1000).toFixed(1)} km`)

/** One choice a year, oldest year first. */
export function bestPerYear(hits: readonly FrameOverPoint[]): YearChoice[] {
  const byYear = new Map<number, FrameOverPoint[]>()
  for (const h of hits) byYear.set(h.frame.year, [...(byYear.get(h.frame.year) ?? []), h])
  return [...byYear.entries()]
    .sort(([a], [b]) => a - b)
    .map(([year, list]) => {
      const frames = [...list].sort(rankFrames)
      const best = frames[0]
      const where =
        best.centrality > EDGE_BAND
          ? 'near its estimated edge'
          : `${Math.round(best.centrality * 100)}% of the way to its edge`
      const others = frames.length - 1
      return {
        year,
        best,
        frames,
        reason: `${best.frame.scale || best.frame.media}, ${km(best.widthM)} across, the point ${where}${others ? `; finest of ${frames.length} frames over it this year` : ''}.`,
      }
    })
}

// ---- Areas (fly_coverage, fly_select minimal) ----

/** Each frame's cells on the grid, or null when it has no footprint. */
const frameRuns = (grid: AreaGrid, frames: readonly AirphotoFrame[]) =>
  footprints(frames).map((fp) => (isSized(fp) ? cellRuns(grid, [fp.ring]) : null))

const pctOf = (cells: number, grid: AreaGrid) => (grid.areaCells ? Math.round((cells / grid.areaCells) * 1000) / 10 : 0)

export interface GroupCoverage {
  group: string
  frames: number
  coveredKm2: number
  coveragePct: number
  /** Frames left out because they have no footprint (fly warns about these). */
  unsized: number
}

/**
 * How much of the area each group's frames cover together (fly's `fly_coverage()`), groups sorted.
 * Counted on a grid (`coverageGrid.ts`; `options` sets its cell budget).
 */
export function coverageBy(
  frames: readonly AirphotoFrame[],
  area: GeoJSON.Polygon | GeoJSON.MultiPolygon,
  groupOf: (frame: AirphotoFrame) => string = (f) => String(f.year),
  options: CoverageGridOptions = {},
): GroupCoverage[] {
  const grid = areaGrid(area, options)
  const runs = frameRuns(grid, frames)
  const groups = new Map<string, number[]>()
  frames.forEach((f, i) => groups.set(groupOf(f), [...(groups.get(groupOf(f)) ?? []), i]))
  const open = new Uint8Array(grid.inArea.length)
  return [...groups.keys()].sort().map((group) => {
    const idx = groups.get(group)!
    const sized = idx.filter((i) => runs[i])
    open.set(grid.inArea)
    const cells = sized.reduce((n, i) => n + cover(open, runs[i]!), 0)
    const m2 = cells * grid.cellM * grid.cellM
    return {
      group,
      frames: idx.length,
      coveredKm2: Math.round(m2 / 1e5) / 10,
      coveragePct: pctOf(cells, grid),
      unsized: idx.length - sized.length,
    }
  })
}

export interface MinimalSelection {
  /** Chosen frames, in the order chosen. */
  chosen: AirphotoFrame[]
  /** Coverage after each choice, percent to one decimal (fly's `cumulative_coverage_pct`). */
  cumulativePct: number[]
  /** Frames left out because they have no footprint. */
  unsized: number
}

/** A frame that adds less than this share of the area ends the minimal selection. */
export const MIN_GAIN = 0.005

export interface MinimalOptions extends CoverageGridOptions {
  /** The least share of the area (0–1) a frame must add to be taken; default `MIN_GAIN` (0.5%). 0: any gain. */
  minGain?: number
}

/**
 * The fewest frames, greedily, that cover `target` (0–1) of the area (fly's
 * `fly_select(mode = "minimal")`): each step adds the frame covering the most still-uncovered
 * ground, the first in input order on a tie, and stops at the target or when the best frame adds
 * less than `minGain` of the area (or nothing). Without that floor a year of scattered frames
 * took 32 frames for 17.1% of a 4 km square, the last 23 adding 0.3% or less each.
 */
export function selectMinimal(
  frames: readonly AirphotoFrame[],
  area: GeoJSON.Polygon | GeoJSON.MultiPolygon,
  target = 0.95,
  { minGain = MIN_GAIN, ...gridOptions }: MinimalOptions = {},
): MinimalSelection {
  const grid = areaGrid(area, gridOptions)
  const runs = frameRuns(grid, frames)
  const open = grid.inArea.slice()
  const least = Math.max(1, Math.ceil(minGain * grid.areaCells - 1e-9))
  // Gains only shrink as cells are covered, so a frame's last count bounds its gain now (lazy greedy).
  const bound = runs.map((r) => (r ? countOpen(open, r) : -1))
  const chosen: number[] = []
  const cumulativePct: number[] = []
  let cells = 0
  while (grid.areaCells > 0 && cells < target * grid.areaCells) {
    let best = -1
    for (;;) {
      best = -1
      bound.forEach((b, i) => {
        if (b >= 0 && (best < 0 || b > bound[best])) best = i
      })
      if (best < 0 || bound[best] < least) break
      const gain = countOpen(open, runs[best]!)
      if (gain === bound[best]) break
      bound[best] = gain
    }
    if (best < 0 || bound[best] < least) break
    cells += cover(open, runs[best]!)
    bound[best] = -1
    chosen.push(best)
    cumulativePct.push(pctOf(cells, grid))
  }
  return { chosen: chosen.map((i) => frames[i]), cumulativePct, unsized: runs.filter((r) => !r).length }
}
