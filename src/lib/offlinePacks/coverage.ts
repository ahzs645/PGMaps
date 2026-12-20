/**
 * A pack's area as a shape, and the tiles each source keeps inside it. Bounds, polygons, corridors
 * and routes all become one `StreetPolygon` that the street basemap's own `polygonTiles` covers, so
 * a pack's tiles and its street tiles agree. A corridor is a MultiPolygon of one capsule per segment
 * (each covered on its own, the tiles unioned), so a bend never turns into a hole.
 *
 * Pure: no DOM, React Native or network access.
 */
import { polygonTiles, type StreetPolygon } from '@/lib/fieldNotes/streetPolygon'
import type { Tile } from '@/lib/fieldNotes/streetTiles'
import type { MapBounds } from '@/lib/mapApps/places'
import {
  EXTRA_SOURCES,
  PACK_MAX_BYTES,
  PACK_SOURCES,
  type ExtraSourceId,
  type LngLat,
  type PackRequest,
  type PackSelector,
} from './model'
import { PMTILES_MAX_ENTRIES, pmtilesTileId } from './pmtiles'

const EARTH_RADIUS = 6371008.8
const RAD = Math.PI / 180
/** Points around each capsule end: enough that a 2 km buffer strays under 1 % from a circle. */
const CAP_STEPS = 12

/** Drops points closer than `minMetres` to the last kept one, keeping both ends. */
export function thinLine(line: readonly LngLat[], minMetres: number): LngLat[] {
  if (line.length <= 2) return line.slice()
  const kept: LngLat[] = [line[0]]
  for (let i = 1; i < line.length - 1; i++) if (metres(kept[kept.length - 1], line[i]) >= minMetres) kept.push(line[i])
  kept.push(line[line.length - 1])
  return kept
}

function metres(a: LngLat, b: LngLat) {
  const lat = ((a[1] + b[1]) / 2) * RAD
  const dx = (b[0] - a[0]) * RAD * Math.cos(lat) * EARTH_RADIUS
  const dy = (b[1] - a[1]) * RAD * EARTH_RADIUS
  return Math.hypot(dx, dy)
}

/** The ground within `bufferMetres` of a line: one capsule per segment, a circle for a single point. */
export function corridorPolygon(line: readonly LngLat[], bufferMetres: number): GeoJSON.MultiPolygon {
  if (!(bufferMetres > 0) || line.length < 1) throw Error('A corridor needs a line and a width.')
  const points = thinLine(line, bufferMetres / 4)
  const segments: [LngLat, LngLat][] =
    points.length === 1 ? [[points[0], points[0]]] : points.slice(1).map((p, i) => [points[i], p])
  const polygons = segments.map(([a, b]) => {
    // Local metres around the segment's midpoint latitude.
    const lat = ((a[1] + b[1]) / 2) * RAD
    const mx = RAD * Math.cos(lat) * EARTH_RADIUS,
      my = RAD * EARTH_RADIUS
    const ax = a[0] * mx,
      ay = a[1] * my,
      bx = b[0] * mx,
      by = b[1] * my
    const heading = ax === bx && ay === by ? 0 : Math.atan2(by - ay, bx - ax)
    const ring: LngLat[] = []
    const arc = (cx: number, cy: number, from: number) => {
      for (let i = 0; i <= CAP_STEPS; i++) {
        const angle = from + (Math.PI * i) / CAP_STEPS
        ring.push([
          (cx + bufferMetres * Math.cos(angle)) / mx,
          Math.max(-85.05, Math.min(85.05, (cy + bufferMetres * Math.sin(angle)) / my)),
        ])
      }
    }
    // Counter-clockwise: round the far end, then the near end.
    arc(bx, by, heading - Math.PI / 2)
    arc(ax, ay, heading + Math.PI / 2)
    ring.push(ring[0])
    return [ring]
  })
  return { type: 'MultiPolygon', coordinates: polygons }
}

function shapeBounds(shape: StreetPolygon): MapBounds {
  let west = Infinity,
    south = Infinity,
    east = -Infinity,
    north = -Infinity
  const parts = shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates
  for (const rings of parts)
    for (const ring of rings)
      for (const [lng, lat] of ring) {
        west = Math.min(west, lng)
        east = Math.max(east, lng)
        south = Math.min(south, lat)
        north = Math.max(north, lat)
      }
  if (!(west < east && south < north)) throw Error('This area has no size.')
  return [west, south, east, north]
}

/** The selector as one shape and its bounds. */
export function selectorShape(selector: PackSelector): { polygon: StreetPolygon; bounds: MapBounds } {
  switch (selector.kind) {
    case 'bounds': {
      const [w, s, e, n] = selector.bounds
      const polygon: GeoJSON.Polygon = {
        type: 'Polygon',
        coordinates: [
          [
            [w, s],
            [e, s],
            [e, n],
            [w, n],
            [w, s],
          ],
        ],
      }
      return { polygon, bounds: selector.bounds }
    }
    case 'polygon':
      return { polygon: selector.polygon, bounds: shapeBounds(selector.polygon) }
    case 'corridor':
    case 'route': {
      const polygon = corridorPolygon(selector.line, selector.bufferMetres)
      return { polygon, bounds: shapeBounds(polygon) }
    }
  }
}

/** Tiles touching the selector from `minZoom` to `maxZoom`, in tile-id order; `count` over `limit` means "too many". */
export function selectorTiles(
  selector: PackSelector,
  minZoom: number,
  maxZoom: number,
  limit = PMTILES_MAX_ENTRIES,
): { count: number; tiles: Tile[] } {
  const { polygon, bounds } = selectorShape(selector)
  // polygonTiles checks every vertex against the bounds; pad them by a hair for rounding.
  const pad = 1e-9
  const padded: MapBounds = [bounds[0] - pad, bounds[1] - pad, bounds[2] + pad, bounds[3] + pad]
  const result = polygonTiles(polygon, padded, minZoom, maxZoom, limit, pmtilesTileId)
  return result.count > limit ? { count: result.count, tiles: [] } : result
}

export interface SourcePlan {
  source: ExtraSourceId
  /** Tiles to keep (tile sources). */
  tiles: Tile[]
  count: number
  minZoom?: number
  maxZoom?: number
  estimateBytes: number
}

export interface PackPlan {
  sources: SourcePlan[]
  estimateBytes: number
  /** Why this plan cannot be downloaded, if it cannot. */
  problem?: string
}

/** What a request keeps for a selector, with a size estimate and the first limit it breaks. */
export function planPack(selector: PackSelector, request: PackRequest): PackPlan {
  const wanted = EXTRA_SOURCES.filter((s) => request[s])
  // Derived layers are drawn from the elevation tiles, so asking for one keeps them.
  const needsElevation = wanted.some((s) => PACK_SOURCES[s].from === 'elevation')
  const sources: SourcePlan[] = []
  let problem: string | undefined
  for (const source of EXTRA_SOURCES) {
    if (!wanted.includes(source) && !(source === 'elevation' && needsElevation)) continue
    const info = PACK_SOURCES[source]
    if (info.kind === 'snapshot') {
      sources.push({ source, tiles: [], count: 0, estimateBytes: info.bytes ?? 0 })
      continue
    }
    const { count, tiles } = selectorTiles(selector, info.minZoom!, info.maxZoom!)
    if (count > PMTILES_MAX_ENTRIES)
      problem ??= `${info.label} needs over ${PMTILES_MAX_ENTRIES.toLocaleString('en-CA')} tiles. Choose a smaller area or a narrower corridor.`
    sources.push({
      source,
      tiles,
      count,
      minZoom: info.minZoom,
      maxZoom: info.maxZoom,
      estimateBytes: count * (info.bytesPerTile ?? 0),
    })
  }
  const estimateBytes = sources.reduce((n, s) => n + s.estimateBytes, 0)
  if (!problem && estimateBytes > PACK_MAX_BYTES)
    problem = `Terrain and conditions may exceed ${PACK_MAX_BYTES / 1e6} MB. Choose a smaller area.`
  return { sources, estimateBytes, problem }
}
