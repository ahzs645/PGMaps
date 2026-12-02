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
import { geographyPaths } from './geographyPaths'
import {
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

proj4.defs(
  'EPSG:3005',
  '+proj=aea +lat_1=50 +lat_2=58.5 +lat_0=45 +lon_0=-126 +x_0=1000000 +y_0=0 +datum=NAD83 +units=m +no_defs',
)
const toLngLat = proj4('EPSG:3005', 'EPSG:4326')

type Point = [number, number]

/** Rings of an absolute SVG path (`M L H V C Z`); cubic segments are flattened to 12 lines each. */
export function svgPathRings(d: string): Point[][] {
  return svgSubpaths(d, 3)
}

/** The open lines of an absolute SVG path, as `svgPathRings` reads them, kept from two points. */
export function svgPathLines(d: string): Point[][] {
  return svgSubpaths(d, 2)
}

function svgSubpaths(d: string, fewest: number): Point[][] {
  const rings: Point[][] = []
  let ring: Point[] = []
  let current: Point = [0, 0]
  const tokens = d.match(/[MLHVCZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []
  let command = ''
  let i = 0
  const number = () => Number(tokens[i++])
  const close = () => {
    if (ring.length >= fewest) rings.push(ring)
    ring = []
  }
  while (i < tokens.length) {
    if (/^[MLHVCZ]$/i.test(tokens[i])) command = tokens[i++].toUpperCase()
    if (command === 'Z') {
      close()
      command = ''
      continue
    }
    if (command === 'M') {
      close()
      current = [number(), number()]
      ring.push(current)
      command = 'L'
    } else if (command === 'L') {
      current = [number(), number()]
      ring.push(current)
    } else if (command === 'H') {
      current = [number(), current[1]]
      ring.push(current)
    } else if (command === 'V') {
      current = [current[0], number()]
      ring.push(current)
    } else if (command === 'C') {
      const [a, b, c]: Point[] = [
        [number(), number()],
        [number(), number()],
        [number(), number()],
      ]
      const start = current
      for (let k = 1; k <= 12; k++) {
        const t = k / 12
        const u = 1 - t
        ring.push([
          u * u * u * start[0] + 3 * u * u * t * a[0] + 3 * u * t * t * b[0] + t * t * t * c[0],
          u * u * u * start[1] + 3 * u * u * t * a[1] + 3 * u * t * t * b[1] + t * t * t * c[1],
        ])
      }
      current = c
    } else i++
  }
  close()
  return rings
}

const { scale, left, top, boundsMetres } = data.projection
/** An artboard point as longitude and latitude. */
export function artboardToLngLat([x, y]: Point): Point {
  const easting = boundsMetres[0] + (x - left) / scale
  const northing = boundsMetres[3] - (y - top) / scale
  const [lng, lat] = toLngLat.forward([easting, northing])
  return [Math.round(lng * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6]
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
    coastal: rings(geographyPaths().coastalCoverage),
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
 * How far illustrations and names on a live map follow the map's scale either side of the
 * drawing's own (`liveDrawingZoom`): names stay readable when the map is small and do not crowd it
 * when it is large.
 */
export const LIVE_ILLUSTRATION_SCALE = {
  symbols: { min: 0.25, max: 1.6 },
  labels: { min: 0.4, max: 1.25 },
} as const

/** Each scale at a zoom: the map's own scale against the drawing's, within its limits. */
export function illustrationScales(zoom: number, drawingZoom = liveDrawingZoom()) {
  const relative = 2 ** (zoom - drawingZoom)
  const within = ({ min, max }: { readonly min: number; readonly max: number }) =>
    Math.min(max, Math.max(min, relative))
  return { symbols: within(LIVE_ILLUSTRATION_SCALE.symbols), labels: within(LIVE_ILLUSTRATION_SCALE.labels) }
}
