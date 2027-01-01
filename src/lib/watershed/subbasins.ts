/**
 * Sub-basins between break points on a stream network: each point's whole upstream watershed, less the
 * watersheds of the points above it, so the pieces tile the largest one without overlap.
 *
 * Method from New Graph Environment's breaks app and fresh's `frs_watershed_split()` (MIT, ©
 * 2026 New Graph Environment Ltd., https://github.com/NewGraphEnvironment/fresh, read 20 December
 * 2026): delineate each point, sort by area (largest is furthest down), and from each subtract every
 * smaller watershed it meets. Re-written here for polygons in longitude and latitude; see
 * `NOTICE-NEWGRAPH.md` beside this file. Pure: no DOM, no network.
 */
import area from '@turf/area'
import clipping, { type MultiPolygon as ClipMultiPolygon } from 'polygon-clipping'

export type Outline = GeoJSON.Polygon | GeoJSON.MultiPolygon

/** The share of a smaller watershed that must come out of a larger one for it to count as upstream. */
export const UPSTREAM_SHARE = 0.01

export interface BreakWatershed<T = unknown> {
  /** The break point's own record (its name, blue line, measure …), carried through. */
  point: T
  outline: Outline
}

export interface Subbasin<T = unknown> {
  point: T
  /** The piece of the point's watershed no point above it drains; null when nothing is left. */
  outline: GeoJSON.MultiPolygon | null
  /** The whole watershed above the point, m². */
  watershedM2: number
  /** The sub-basin's own area, m². */
  areaM2: number
  /** How many watersheds above it were taken out. */
  upstream: number
}

const asClip = (o: Outline): ClipMultiPolygon =>
  (o.type === 'Polygon' ? [o.coordinates] : o.coordinates) as unknown as ClipMultiPolygon

const geodesicM2 = (m: GeoJSON.MultiPolygon | null) => (m && m.coordinates.length ? area(m) : 0)

/** True when the two outlines' boxes overlap: the cheap test before a difference. */
function boxesMeet(a: Outline, b: Outline): boolean {
  const box = (o: Outline) => {
    let w = Infinity,
      s = Infinity,
      e = -Infinity,
      n = -Infinity
    for (const ring of asClip(o).flat())
      for (const [x, y] of ring) {
        if (x < w) w = x
        if (x > e) e = x
        if (y < s) s = y
        if (y > n) n = y
      }
    return [w, s, e, n]
  }
  const [aw, as, ae, an] = box(a),
    [bw, bs, be, bn] = box(b)
  return aw <= be && bw <= ae && as <= bn && bs <= an
}

/** The sub-basins, largest watershed first (the order fresh returns them in). */
export function splitWatersheds<T>(watersheds: readonly BreakWatershed<T>[]): Subbasin<T>[] {
  const sized = watersheds.map((w) => ({ ...w, m2: area(w.outline) })).sort((a, b) => b.m2 - a.m2)
  return sized.map((w, i) => {
    let piece: ClipMultiPolygon = asClip(w.outline)
    let upstream = 0
    for (const above of sized.slice(i + 1)) {
      if (!boxesMeet(w.outline, above.outline)) continue
      const next = clipping.difference(piece, asClip(above.outline))
      // Count only a watershed that took a real share of itself away (fresh tests that the two intersect):
      // neighbours that only share a border overlap by slivers of float noise, often more than 1 m².
      const taken = geodesicM2(multi(piece)) - geodesicM2(multi(next))
      if (taken > UPSTREAM_SHARE * above.m2) upstream++
      piece = next
    }
    const outline = multi(piece)
    return { point: w.point, outline, watershedM2: w.m2, areaM2: geodesicM2(outline), upstream }
  })
}

function multi(p: ClipMultiPolygon): GeoJSON.MultiPolygon | null {
  return p.length ? { type: 'MultiPolygon', coordinates: p as unknown as GeoJSON.Position[][][] } : null
}

/** The sub-basins as a GeoJSON collection in longitude and latitude, each with its point's fields and km². */
export function subbasinCollection<T extends Record<string, unknown>>(
  subbasins: readonly Subbasin<T>[],
): GeoJSON.FeatureCollection<GeoJSON.MultiPolygon> {
  return {
    type: 'FeatureCollection',
    features: subbasins.flatMap((s) =>
      s.outline
        ? [
            {
              type: 'Feature' as const,
              geometry: s.outline,
              properties: {
                ...s.point,
                area_km2: Math.round(s.areaM2 / 1e5) / 10,
                watershed_km2: Math.round(s.watershedM2 / 1e5) / 10,
              },
            },
          ]
        : [],
    ),
  }
}
