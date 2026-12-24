/**
 * The geographic illustration's land, province and hatch coverage back on the ground, as longitude
 * and latitude, for a live map. `geography.generated.json` holds them as artboard paths: the fit is
 * undone (one uniform scale from BC Albers metres) and BC Albers is inverted with proj4. NAD83 is
 * taken as WGS84, within 2 m in BC. No DOM or network access.
 */
import proj4 from 'proj4'
import { RecentCache } from '@/lib/recentCache'
import type { HatchTileAreas, LngLatRings } from '@pgmaps/geo-toolkit/patterns'
import data from './geography.generated.json'
import { svgPathLines, svgPathRings } from './svgRings'
import {
  coastalPath,
  drawnRoads,
  type HiddenRoadStretch,
  landPath,
  type LandFilter,
  looseIllustrations,
  type LooseIllustration,
  NORTHERN_REFERENCE_COVERAGE,
  PAGE8_JOURNEY_REGION,
  type GeographicMapOptions,
} from './geographic'
import { COMPASS_INSET_FROM_ALBERS } from './symbols'

proj4.defs(
  'EPSG:3005',
  '+proj=aea +lat_1=50 +lat_2=58.5 +lat_0=45 +lon_0=-126 +x_0=1000000 +y_0=0 +datum=NAD83 +units=m +no_defs',
)
const toLngLat = proj4('EPSG:3005', 'EPSG:4326')

type Point = [number, number]

export { svgPathLines, svgPathRings } from './svgRings'

const { scale, left, top, boundsMetres } = data.projection
/** An artboard point as longitude and latitude. */
export function artboardToLngLat([x, y]: Point): Point {
  const easting = boundsMetres[0] + (x - left) / scale
  const northing = boundsMetres[3] - (y - top) / scale
  const [lng, lat] = toLngLat.forward([easting, northing])
  return [Math.round(lng * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6]
}

/** A place in the units of the compass's BC inset, and an inset point as a place. */
export function compassInsetPoint(lngLat: readonly [number, number]): Point {
  const { scale: inset, x, y } = COMPASS_INSET_FROM_ALBERS
  const [easting, northing] = toLngLat.inverse([...lngLat])
  return [inset * easting + x, y - inset * northing]
}
export function compassPlace([px, py]: readonly [number, number]): Point {
  const { scale: inset, x, y } = COMPASS_INSET_FROM_ALBERS
  return toLngLat.forward([(px - x) / inset, (y - py) / inset]) as Point
}

/** The hatch's areas in the compass inset's units, as path data; the whole inset where all land is hatched. */
export function compassHatch({ coverage }: Pick<HatchTileAreas, 'coverage'>): string[] {
  if (!coverage) return ['M0,0H232V229H0Z']
  return coverage.map((rings) =>
    rings
      .map((ring) => {
        // The inset is an icon: a point nearer the last than it can show is left out.
        let last: Point | null = null
        const points = ring.flatMap((lngLat): string[] => {
          const point = compassInsetPoint(lngLat)
          if (last && Math.hypot(point[0] - last[0], point[1] - last[1]) < 0.3) return []
          last = point
          return [`${point[0].toFixed(1)},${point[1].toFixed(1)}`]
        })
        return points.length > 2 ? `M${points.join('L')}Z` : ''
      })
      .join(''),
  )
}

/** Smaller than this on the compass, a view is marked by a dot, inset units. */
const COMPASS_DOT = 14
/** The compass's whole square, as corners: BC reaches over the ring, and a view of its corner past it. */
const COMPASS_EDGE: Point[] = [
  [228, 225],
  [4, 225],
  [4, 4],
  [228, 4],
]
/** What of a shape is within the compass's square, closed along it (Sutherland and Hodgman's clip). */
function withinCompass(shape: Point[]): Point[] {
  return COMPASS_EDGE.reduce((points, a, i) => {
    const b = COMPASS_EDGE[(i + 1) % COMPASS_EDGE.length]
    const inside = ([x, y]: Point) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])
    return points.flatMap((point, j): Point[] => {
      const before = points[(j + points.length - 1) % points.length]
      const [from, to] = [inside(before), inside(point)]
      const t = from / (from - to)
      const crossing: Point[] =
        from >= 0 !== to >= 0 ? [[before[0] + (point[0] - before[0]) * t, before[1] + (point[1] - before[1]) * t]] : []
      return to >= 0 ? [...crossing, point] : crossing
    })
  }, shape)
}

/**
 * A view (west, south, east, north) outlined on the compass's inset, curved as Albers curves it. The
 * outline is always closed: a view past the compass follows its edge. Empty for a view of
 * nothing on the compass.
 */
export function compassView([west, south, east, north]: readonly [number, number, number, number]): {
  d: string
  dot: Point | null
} {
  const lng = [Math.max(-165, west), Math.min(-85, east)] as const
  const lat = [Math.max(40, south), Math.min(68, north)] as const
  const steps = 8
  const edge = (from: Point, to: Point) =>
    Array.from({ length: steps }, (_, i): Point => {
      const t = i / steps
      return compassInsetPoint([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t])
    })
  const corners: Point[] = [
    [lng[0], lat[1]],
    [lng[1], lat[1]],
    [lng[1], lat[0]],
    [lng[0], lat[0]],
  ]
  const points = corners.flatMap((corner, i) => edge(corner, corners[(i + 1) % 4]))
  const span = (axis: 0 | 1) => {
    const values = points.map((point) => point[axis])
    return Math.max(...values) - Math.min(...values)
  }
  const seen = withinCompass(points)
  return {
    d: seen.length ? `M${seen.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L')}Z` : '',
    dot:
      Math.max(span(0), span(1)) < COMPASS_DOT
        ? compassInsetPoint([(lng[0] + lng[1]) / 2, (lat[0] + lat[1]) / 2])
        : null,
  }
}

const rings = (d: string): LngLatRings => svgPathRings(d).map((ring) => ring.map(artboardToLngLat))

let cache: {
  land: LngLatRings
  bcLand: LngLatRings
  coastal: LngLatRings
  northern: LngLatRings
  page8: LngLatRings
} | null = null
function geography() {
  cache ??= {
    land: rings(landPath('land')),
    bcLand: rings(landPath('bcLand')),
    coastal: rings(coastalPath('filled')),
    northern: rings(NORTHERN_REFERENCE_COVERAGE.d),
    // The frame less page 8's journey region, as one even-odd polygon: the frame and the region.
    page8: (
      [
        [
          [-32, -32],
          [data.artboard.width + 32, -32],
          [data.artboard.width + 32, data.artboard.height + 32],
          [-32, data.artboard.height + 32],
        ],
        PAGE8_JOURNEY_REGION.polygon.map(([x, y]) => [x, y]),
      ] as Point[][]
    ).map((ring) => ring.map(artboardToLngLat)),
  }
  return cache
}

/**
 * Filtered land is megabytes for each island and lake size a slider passes through: keep the few
 * used last (the current choice among them), not every one.
 */
const LAND_CACHE_ENTRIES = 6
const filtered = new RecentCache<string, LngLatRings>(LAND_CACHE_ENTRIES)
/** Land rings as `landPath` filters them: without lakes, or without islands or lakes under a size. */
function landRings(kind: 'land' | 'bcLand', filter: LandFilter): LngLatRings {
  const { lakes = true, minIslandKm2 = 0, minLakeKm2 = 0 } = filter
  if (lakes && minIslandKm2 <= 0 && minLakeKm2 <= 0) return geography()[kind]
  const key = `${kind}:${lakes}:${minIslandKm2}:${minLakeKm2}`
  let result = filtered.get(key)
  if (!result) filtered.set(key, (result = rings(landPath(kind, filter))))
  return result
}
/** `true` / `false` are `{ lakes }`. */
const asFilter = (filter: boolean | LandFilter): LandFilter =>
  typeof filter === 'boolean' ? { lakes: filter } : filter
const filterKey = (filter: LandFilter) =>
  `${filter.lakes ?? true}:${filter.minIslandKm2 ?? 0}:${filter.minLakeKm2 ?? 0}`

function inside([x, y]: readonly [number, number], ring: LngLatRings[number]) {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}

const signedArea = (ring: LngLatRings[number]) => {
  let total = 0
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i]
    const [x2, y2] = ring[(i + 1) % ring.length]
    total += x1 * y2 - x2 * y1
  }
  return total / 2
}

/** Rings with more vertices than this are point-tested through a banded edge index. */
const BANDED_RING_VERTICES = 256

/**
 * A point-in-ring test over edges grouped into horizontal bands, so a test reads only the edges
 * that span its latitude. It answers exactly as `inside`: the same edges, the same crossing rule.
 */
function bandedRing(ring: LngLatRings[number], box: readonly number[]) {
  const bands = Math.max(1, Math.min(4096, Math.ceil(ring.length / 8)))
  const [, y0, , y1] = box
  const height = y1 - y0 || 1
  const bandOf = (y: number) => Math.min(bands - 1, Math.max(0, Math.floor(((y - y0) / height) * bands)))
  const members: number[][] = Array.from({ length: bands }, () => [])
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [low, high] = ring[i][1] < ring[j][1] ? [ring[i][1], ring[j][1]] : [ring[j][1], ring[i][1]]
    for (let band = bandOf(low); band <= bandOf(high); band++) members[band].push(i)
  }
  return ([x, y]: readonly [number, number]) => {
    if (y < y0 || y > y1) return false
    let hit = false
    for (const i of members[bandOf(y)]) {
      const j = i === 0 ? ring.length - 1 : i - 1
      const [xi, yi] = ring[i]
      const [xj, yj] = ring[j]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
    }
    return hit
  }
}

/**
 * Rings as polygons with holes, for MapLibre, which fills polygons rather than even-odd paths.
 * The build writes outer rings and holes with opposite windings (6,015 and 1,153 for BC), so the
 * winding of the largest ring marks the outer ones; each hole joins the smallest outer ring round
 * it, found by a vote of a few of its vertices, since shared edges put some on a neighbour.
 * Candidates are tried smallest first and the first that wins the vote is the parent (ties keep
 * their ring order), and large rings are tested through a banded index: testing every hole against
 * the mainland's whole ring took 1.6 s for BC.
 */
export function nestRings(all: LngLatRings): number[][][][] {
  const areas = all.map(signedArea)
  const largest = areas.reduce((best, area, i) => (Math.abs(area) > Math.abs(areas[best]) ? i : best), 0)
  const outerSign = Math.sign(areas[largest]) || 1
  const boxes = all.map((ring) => {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
    for (const [x, y] of ring) {
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
    return [x0, y0, x1, y1]
  })
  const outers = all.flatMap((_, i) => (Math.sign(areas[i]) === outerSign ? [i] : []))
  const bySize = [...outers].sort((a, b) => Math.abs(areas[a]) - Math.abs(areas[b]) || a - b)
  // Candidates by grid cell, smallest first in each: a hole's box lies inside a candidate's box,
  // so the cell holding the hole's first corner lists every candidate (holes × outer rings was 7
  // million box checks for BC).
  let [gx0, gy0, gx1, gy1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const j of outers) {
    gx0 = Math.min(gx0, boxes[j][0])
    gy0 = Math.min(gy0, boxes[j][1])
    gx1 = Math.max(gx1, boxes[j][2])
    gy1 = Math.max(gy1, boxes[j][3])
  }
  const cellsAcross = 64
  const cellX = (x: number) =>
    Math.min(cellsAcross - 1, Math.max(0, Math.floor(((x - gx0) / (gx1 - gx0 || 1)) * cellsAcross)))
  const cellY = (y: number) =>
    Math.min(cellsAcross - 1, Math.max(0, Math.floor(((y - gy0) / (gy1 - gy0 || 1)) * cellsAcross)))
  const cells: number[][] = Array.from({ length: cellsAcross * cellsAcross }, () => [])
  for (const j of bySize)
    for (let cy = cellY(boxes[j][1]); cy <= cellY(boxes[j][3]); cy++)
      for (let cx = cellX(boxes[j][0]); cx <= cellX(boxes[j][2]); cx++) cells[cy * cellsAcross + cx].push(j)
  const tests = new Map<number, (point: readonly [number, number]) => boolean>()
  const testOf = (j: number) => {
    let test = tests.get(j)
    if (!test) {
      const ring = all[j]
      test = ring.length > BANDED_RING_VERTICES ? bandedRing(ring, boxes[j]) : (point) => inside(point, ring)
      tests.set(j, test)
    }
    return test
  }
  const polygons = new Map<number, number[][][]>(outers.map((i) => [i, [all[i].map((p) => [...p])]]))
  all.forEach((ring, i) => {
    if (Math.sign(areas[i]) === outerSign) return
    const [c0, d0, c1, d1] = boxes[i]
    const step = Math.max(1, Math.floor(ring.length / 7))
    let parent = -1
    for (const j of cells[cellY(d0) * cellsAcross + cellX(c0)]) {
      const [a0, b0, a1, b1] = boxes[j]
      if (c0 < a0 || d0 < b0 || c1 > a1 || d1 > b1) continue
      const test = testOf(j)
      let votes = 0
      let cast = 0
      for (let k = 0; k < ring.length && cast < 7; k += step, cast++) if (test(ring[k])) votes++
      if (votes * 2 > cast) {
        parent = j
        break
      }
    }
    polygons.get(parent)?.push(ring.map((p) => [...p]))
  })
  return [...polygons.values()]
}

const landCache = new RecentCache<string, GeoJSON.FeatureCollection>(LAND_CACHE_ENTRIES)
/**
 * Land in the frame (all of it, or BC's) as GeoJSON polygons, for a basemap: with their lakes as
 * holes, or with `lakes` false every lake filled as land.
 */
export function liveLandGeoJson(kind: 'land' | 'bcLand', filter: boolean | LandFilter = {}): GeoJSON.FeatureCollection {
  const key = `${kind}:${filterKey(asFilter(filter))}`
  let collection = landCache.get(key)
  if (!collection) {
    collection = {
      type: 'FeatureCollection',
      features: nestRings(landRings(kind, asFilter(filter))).map((coordinates) => ({
        type: 'Feature',
        properties: {},
        geometry: { type: 'Polygon', coordinates },
      })),
    }
    landCache.set(key, collection)
  }
  return collection
}

const areaCache = new RecentCache<string, HatchTileAreas>(LAND_CACHE_ENTRIES)
/**
 * Where the live hatch paints for a coverage choice: BC dry land (lakes as holes, unless `lakes`
 * is false), intersected
 * with the coastal region, the coastal region and the northern extent together, or nothing more.
 * The same object for the same choice, so a map layer sends it once.
 */
export function liveHatchAreas(
  coverage: NonNullable<GeographicMapOptions['coverage']>,
  filter: boolean | LandFilter = {},
): HatchTileAreas {
  const key = `${coverage}:${filterKey(asFilter(filter))}`
  let areas = areaCache.get(key)
  if (!areas) {
    const { coastal, northern, page8 } = geography()
    const bcLand = landRings('bcLand', asFilter(filter))
    areas =
      coverage === 'province'
        ? { land: bcLand }
        : {
            land: bcLand,
            coverage: coverage === 'northern' ? [coastal, northern] : coverage === 'page8' ? [page8] : [coastal],
          }
    areaCache.set(key, areas)
  }
  return areas
}

/** The artboard frame's longitude and latitude box, to open the live map on. */
export function liveFrameBounds(): [[number, number], [number, number]] {
  const corners = [
    artboardToLngLat([0, 0]),
    artboardToLngLat([data.artboard.width, 0]),
    artboardToLngLat([0, data.artboard.height - data.projection.footer]),
    artboardToLngLat([data.artboard.width, data.artboard.height - data.projection.footer]),
  ]
  const lngs = corners.map((c) => c[0])
  const lats = corners.map((c) => c[1])
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ]
}

const roadCache = new RecentCache<string, GeoJSON.FeatureCollection>(LAND_CACHE_ENTRIES)
/**
 * The drawing's highways as lines on the ground (`drawnRoads`: hidden stretches left out), each
 * with its `role` (`primary`, `supporting`), `route` and `jurisdiction`. The same object for the
 * same stretches, so a map layer sends it once.
 */
export function liveRoadsGeoJson(hidden: readonly HiddenRoadStretch[] = []): GeoJSON.FeatureCollection {
  const key = hidden.map((stretch) => `${stretch.road}@${stretch.landmassOf}`).join('|')
  let collection = roadCache.get(key)
  if (!collection) {
    collection = {
      type: 'FeatureCollection',
      features: drawnRoads(hidden).flatMap((road) => {
        const lines = svgPathLines(road.d).map((line) => line.map(artboardToLngLat))
        if (!lines.length) return []
        return [
          {
            type: 'Feature' as const,
            id: road.id,
            properties: { id: road.id, role: road.role, route: road.route, jurisdiction: road.jurisdiction },
            geometry: { type: 'MultiLineString' as const, coordinates: lines },
          },
        ]
      }),
    }
    roadCache.set(key, collection)
  }
  return collection
}

/** A piece of the drawing on the ground: `LooseIllustration` with its anchor's longitude and latitude. */
export type LiveIllustration = LooseIllustration & { lngLat: Point }

/** The drawing's trees, motifs, shields, places and names, each at its anchor on the ground. */
export function liveIllustrations(options: Parameters<typeof looseIllustrations>[0] = {}): LiveIllustration[] {
  return looseIllustrations(options).map((piece) => ({
    ...piece,
    lngLat: artboardToLngLat(piece.point as Point),
  }))
}

const EARTH_CIRCUMFERENCE_M = 40_075_016.686
/**
 * The web map zoom at which one drawing unit is one CSS pixel at the frame's middle latitude: the
 * drawing's own scale on a 512-pixel-tile map. Illustrations on a live map are their drawn size
 * there, as on the sheet.
 */
export function liveDrawingZoom(): number {
  const [[, south], [, north]] = liveFrameBounds()
  const latitude = (((south + north) / 2) * Math.PI) / 180
  return Math.log2((data.projection.scale * EARTH_CIRCUMFERENCE_M * Math.cos(latitude)) / 512)
}

/**
 * How far each kind of piece follows the map's scale on a live map, against its drawn size at the
 * drawing's own (`liveDrawingZoom`). Zoomed out they shrink with the map as far as `min`; zoomed in
 * they settle at `max`, sized to stand among the mountains (34 to 60 px) and trees (15 to 22 px)
 * that come in with the zoom rather than tower over them. A route's number needs the most room.
 */
export const LIVE_ILLUSTRATION_SCALE = {
  tree: { min: 0.25, max: 0.62 },
  motif: { min: 0.25, max: 0.66 },
  shield: { min: 0.3, max: 0.85 },
  place: { min: 0.25, max: 0.7 },
  'place-label': { min: 0.4, max: 0.68 },
  'region-label': { min: 0.4, max: 0.72 },
} as const satisfies Record<LiveIllustration['kind'], { min: number; max: number }>
export const LIVE_ILLUSTRATION_KINDS = Object.keys(LIVE_ILLUSTRATION_SCALE) as LiveIllustration['kind'][]

/** A kind's scale at a zoom: the map's own scale against the drawing's, within its limits. */
export function illustrationScale(kind: LiveIllustration['kind'], zoom: number, drawingZoom = liveDrawingZoom()) {
  const { min, max } = LIVE_ILLUSTRATION_SCALE[kind]
  return Math.min(max, Math.max(min, 2 ** (zoom - drawingZoom)))
}
