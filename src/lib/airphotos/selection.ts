/**
 * Choosing historic air photos for a place: the frames whose footprint holds a point (a crossing, a
 * site), the best of each year, and for an area (a block) how much each year covers and the fewest
 * frames that cover a target share of it.
 *
 * The area half ports the fly R package's `fly_coverage()` (covered area and share by a grouping) and
 * `fly_select(mode = "minimal")` (greedy set cover: add the frame that covers the most still-uncovered
 * ground until the target share is reached), MIT, © 2026 New Graph Environment Ltd. (`NOTICE-FLY.md`),
 * on polygon-clipping in BC Albers. The point half and the "best of a year" ranking are PGMaps' own:
 * fly selects for an area, not a point. fly has no cloud field, and neither has the catalogue, so a
 * cloudy frame is the reviewer's to mark unclear.
 *
 * DOM- and network-free.
 */
import polygonClipping, { type MultiPolygon as PcMultiPolygon, type Polygon as PcPolygon } from 'polygon-clipping'
import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import type { AirphotoFrame } from './frames'
import { footprints, isSized, placeInFootprint, type Footprint, type XY } from './footprint'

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

type Ring = [number, number][]

/** A WGS84 Polygon or MultiPolygon in BC Albers, as polygon-clipping's multipolygon. */
export function areaToAlbers(shape: GeoJSON.Polygon | GeoJSON.MultiPolygon): PcMultiPolygon {
  const polys = shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates
  const projected = polys.map((p) => p.map((ring) => ring.map(([x, y]) => lngLatToAlbers(x, y)) as Ring))
  // A union of the parts, as fly unions and validates its area before measuring.
  return projected.length
    ? polygonClipping.union(projected[0] as PcPolygon, ...(projected.slice(1) as PcPolygon[]))
    : []
}

const ringArea = (r: Ring) => {
  let s = 0
  for (let i = 0, n = r.length; i < n; i++) {
    const [x1, y1] = r[i]
    const [x2, y2] = r[(i + 1) % n]
    s += x1 * y2 - x2 * y1
  }
  return Math.abs(s) / 2
}
/** Square metres of a polygon-clipping multipolygon (outer ring less its holes). */
export const multiArea = (m: PcMultiPolygon) =>
  m.reduce((sum, poly) => sum + poly.reduce((s, ring, i) => s + (i === 0 ? 1 : -1) * ringArea(ring as Ring), 0), 0)

const closed = (ring: XY[]): Ring => [...ring, ring[0]] as Ring

export interface GroupCoverage {
  group: string
  frames: number
  coveredKm2: number
  coveragePct: number
  /** Frames left out because they have no footprint (fly warns about these). */
  unsized: number
}

/** How much of the area each group's frames cover together (fly's `fly_coverage()`), groups sorted. */
export function coverageBy(
  frames: readonly AirphotoFrame[],
  area: GeoJSON.Polygon | GeoJSON.MultiPolygon,
  groupOf: (frame: AirphotoFrame) => string = (f) => String(f.year),
): GroupCoverage[] {
  const aoi = areaToAlbers(area)
  const aoiArea = multiArea(aoi)
  const fps = footprints(frames)
  const groups = new Map<string, number[]>()
  frames.forEach((f, i) => groups.set(groupOf(f), [...(groups.get(groupOf(f)) ?? []), i]))
  return [...groups.keys()].sort().map((group) => {
    const idx = groups.get(group)!
    const rings = idx.filter((i) => isSized(fps[i])).map((i) => [closed(fps[i].ring)] as PcPolygon)
    const covered = rings.length
      ? polygonClipping.intersection(polygonClipping.union(rings[0], ...rings.slice(1)), aoi)
      : []
    const m2 = multiArea(covered)
    return {
      group,
      frames: idx.length,
      coveredKm2: Math.round(m2 / 1e5) / 10,
      coveragePct: aoiArea ? Math.round((m2 / aoiArea) * 1000) / 10 : 0,
      unsized: idx.length - rings.length,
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

/**
 * The fewest frames, greedily, that cover `target` (0–1) of the area (fly's
 * `fly_select(mode = "minimal")`): each step adds the frame covering the most still-uncovered ground,
 * the first in input order on a tie, and stops at the target or when no frame adds anything.
 */
export function selectMinimal(
  frames: readonly AirphotoFrame[],
  area: GeoJSON.Polygon | GeoJSON.MultiPolygon,
  target = 0.95,
): MinimalSelection {
  const aoi = areaToAlbers(area)
  const aoiArea = multiArea(aoi)
  const fps = footprints(frames)
  const polys = fps.map((fp) => (isSized(fp) ? ([closed(fp.ring)] as PcPolygon) : null))
  let uncovered: PcMultiPolygon = aoi
  let covered: PcMultiPolygon = []
  const chosen: number[] = []
  const cumulativePct: number[] = []
  let pct = 0
  while (pct < target && aoiArea > 0) {
    let best = -1
    let bestGain = 0
    polys.forEach((poly, i) => {
      if (!poly || chosen.includes(i)) return
      const gain = multiArea(polygonClipping.intersection(poly, uncovered))
      if (gain > bestGain) {
        best = i
        bestGain = gain
      }
    })
    if (best < 0) break
    chosen.push(best)
    covered = polygonClipping.union(covered, polys[best]!)
    uncovered = polygonClipping.difference(aoi, covered)
    pct = multiArea(polygonClipping.intersection(covered, aoi)) / aoiArea
    cumulativePct.push(Math.round(pct * 1000) / 10)
  }
  return { chosen: chosen.map((i) => frames[i]), cumulativePct, unsized: polys.filter((p) => !p).length }
}
