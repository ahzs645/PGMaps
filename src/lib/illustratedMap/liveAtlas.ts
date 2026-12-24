/**
 * The live illustrated map's own geography (`scripts/illustrated-map/build-live-atlas.py`): the
 * drawing's land and coastal coverage joined to the same sources outside its frame, so the whole
 * province is there at every zoom, and what comes in as the map zooms: rivers, mountains with the
 * level each first stands at, and names. The drawing and its exports never read it. No DOM.
 */
import type { LetteringSource } from './lettering'
import { growingRandom, type HatchTileAreas, type LngLatRings } from '@pgmaps/geo-toolkit/patterns'
import { nameLevelsSooner, NO_LEVEL, peakLevels, STANDARD_DENSITY, type LiveDensity } from './liveDensity'
import type { LandFilter } from './geographic'

/** Rings as stored: the first point, then steps, in `1 / unit` degrees. */
type PackedRing = number[]

export interface LiveAtlasFile {
  version: 1
  unit: number
  /** Polygons, each its outer ring and then its holes. */
  land: PackedRing[][]
  bcLand: PackedRing[][]
  coastal: PackedRing[][]
  /** Where `cover.png` lies: cells of a world `world` cells across, in web mercator. */
  grid: { world: number; x: number; y: number; width: number; height: number }
  /**
   * Longitude, latitude, metres above the sea, metres above its surroundings, level, name. The
   * heights are read off a coarse grid, 100 to 240 m under a sharp summit's own: they rank and
   * draw the mountains, and must never be printed.
   */
  peaks: [number, number, number, number, number, string][]
  /** Stream order, name, line. */
  rivers: [number, string, PackedRing][]
  /** Kind, rank (0 matters most), name, longitude, latitude. */
  names: [LiveNameKind, number, string, number, number][]
}
export type LiveNameKind = 'town' | 'lake' | 'range' | 'sea' | 'island'

export type LivePolygons = LngLatRings[number][][]

export const LIVE_ATLAS_URL = '/illustrated-map/live/atlas.json.gz'
export const LIVE_COVER_URL = '/illustrated-map/live/cover.png'

/** What the live map reads beyond the drawing's own sources; its page credits them. */
export const LIVE_ATLAS_SOURCES = [
  {
    title: 'BC Freshwater Atlas streams',
    url: 'https://catalogue.data.gov.bc.ca/dataset/92344413-8035-4c08-b996-65a9b3f62fca',
  },
  {
    title: 'BC BEC Map (forest zones)',
    url: 'https://catalogue.data.gov.bc.ca/dataset/f358a53b-ffde-4830-a325-a5a03ff672c3',
  },
  {
    title: 'Terrain Tiles (summits and hatch relief)',
    url: 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md',
  },
] as const

export function unpackLine(packed: PackedRing, unit: number): [number, number][] {
  const out: [number, number][] = new Array(packed.length >> 1)
  let x = 0
  let y = 0
  for (let i = 0; i < out.length; i++) {
    x += packed[2 * i]
    y += packed[2 * i + 1]
    out[i] = [x / unit, y / unit]
  }
  return out
}

export const unpackPolygons = (packed: PackedRing[][], unit: number): LivePolygons =>
  packed.map((polygon) => polygon.map((ring) => unpackLine(ring, unit)))

const KM_PER_DEGREE = 111.32
/** A ring's area on the ground, near enough to compare with a slider in square kilometres. */
export function ringKm2(ring: LngLatRings[number]): number {
  let total = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    total += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]
  return (Math.abs(total) / 2) * KM_PER_DEGREE ** 2 * Math.cos((ring[0][1] * Math.PI) / 180)
}

function within([x, y]: readonly [number, number], ring: LngLatRings[number]) {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}

/**
 * Land as the workshop's *Lakes*, *Smallest island* and *Smallest lake* ask, as `landPath` does for
 * the drawing: a filled lake takes the islands in it, an island left out takes its own lakes.
 */
export function filterPolygons(polygons: LivePolygons, filter: LandFilter = {}): LivePolygons {
  const { lakes = true, minIslandKm2 = 0, minLakeKm2 = 0 } = filter
  if (lakes && minIslandKm2 <= 0 && minLakeKm2 <= 0) return polygons
  const filled: { ring: LngLatRings[number]; box: [number, number, number, number] }[] = []
  const kept = polygons.flatMap(([outer, ...holes]) => {
    if (minIslandKm2 > 0 && ringKm2(outer) < minIslandKm2) return []
    const left = holes.filter((hole) => {
      if (lakes && ringKm2(hole) >= minLakeKm2) return true
      const xs = hole.map((p) => p[0])
      const ys = hole.map((p) => p[1])
      filled.push({ ring: hole, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] })
      return false
    })
    return [[outer, ...left]]
  })
  if (!filled.length) return kept
  return kept.filter(([outer]) => {
    const [x, y] = outer[0]
    return !filled.some(({ ring, box }) => x > box[0] && x < box[2] && y > box[1] && y < box[3] && within([x, y], ring))
  })
}

export const polygonsGeoJson = (polygons: LivePolygons): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: polygons.map((rings) => ({
    type: 'Feature',
    properties: {},
    geometry: { type: 'Polygon', coordinates: rings as unknown as GeoJSON.Position[][] },
  })),
})

/** The hatch's areas: dry land, and the coverage it is cut to unless the whole province is hatched. */
export function atlasHatchAreas(land: LivePolygons, coverage: LngLatRings[] | null): HatchTileAreas {
  return coverage ? { land: land.flat(), coverage } : { land: land.flat() }
}

/** How near two points lie to the edge the build cut the data at, in degrees, to be on it. */
const ON_EDGE = 0.03
/**
 * Shores as lines, each with its island's size, for the contour lines offshore: without the straight
 * edges where the data ends.
 */
export function shoresGeoJson(polygons: LivePolygons): GeoJSON.FeatureCollection {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [outer] of polygons)
    for (const [x, y] of outer) {
      west = Math.min(west, x)
      east = Math.max(east, x)
      south = Math.min(south, y)
      north = Math.max(north, y)
    }
  const cut = ([ax, ay]: readonly [number, number], [bx, by]: readonly [number, number]) =>
    (ax - west < ON_EDGE && bx - west < ON_EDGE) ||
    (east - ax < ON_EDGE && east - bx < ON_EDGE) ||
    (ay - south < ON_EDGE && by - south < ON_EDGE) ||
    (north - ay < ON_EDGE && north - by < ON_EDGE)
  const features: GeoJSON.Feature[] = []
  const add = (coordinates: [number, number][], km2: number) => {
    if (coordinates.length > 1)
      features.push({ type: 'Feature', properties: { km2 }, geometry: { type: 'LineString', coordinates } })
  }
  for (const [outer] of polygons) {
    const km2 = Math.round(ringKm2(outer) * 100) / 100
    let run: [number, number][] = []
    outer.forEach((point, i) => {
      if (i && cut(outer[i - 1], point)) {
        add(run, km2)
        run = []
      }
      run.push([point[0], point[1]])
    })
    add(run, km2)
  }
  return { type: 'FeatureCollection', features }
}

export function riversGeoJson(file: LiveAtlasFile): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: file.rivers.map(([order, name, line]) => ({
      type: 'Feature',
      properties: { order, name },
      geometry: { type: 'LineString', coordinates: unpackLine(line, file.unit) },
    })),
  }
}

/** The zoom a name comes in at, by its kind and rank. */
export const NAME_ZOOM: Readonly<Record<LiveNameKind, readonly number[]>> = {
  sea: [6, 7.4, 8.6, 9.6],
  range: [6.2, 7.6, 8.6, 9.8],
  lake: [6.8, 8, 9, 10],
  island: [6.6, 7.8, 9, 10],
  town: [6.6, 7.8, 8.6, 9.4],
}
/** How many levels after a mountain first stands its name is looked for room beside it. */
const PEAK_NAME_DELAY = 1.6
const NAME_SEED = 0x2b91

/** A box standing on the map: its anchor, and its sides about it in CSS pixels at a zoom. */
export interface StandingBox {
  lngLat: readonly [number, number]
  /** Left, top, width and height about the anchor, at the drawing's own scale. */
  box: readonly [number, number, number, number]
  /** Its scale at a zoom. */
  scale: (zoom: number) => number
}

const unitX = (lng: number) => (lng + 180) / 360
const unitY = (lat: number) => {
  const s = Math.sin((lat * Math.PI) / 180)
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)
}

/**
 * The first zoom from `zoom` on, by quarters, at which a name clears the drawing's own pieces: those
 * are page elements over the map, which the map's own search for room cannot see.
 */
function clearZoom(name: string, lng: number, lat: number, zoom: number, standing: readonly StandingBox[]): number {
  const halfWidth = Math.min(name.length, 14) * 4.2 + 4
  const x = unitX(lng)
  const y = unitY(lat)
  const near = standing
    .map(({ lngLat, box, scale }) => ({ dx: x - unitX(lngLat[0]), dy: y - unitY(lngLat[1]), box, scale }))
    .filter(({ dx, dy }) => Math.max(Math.abs(dx), Math.abs(dy)) * 512 * 2 ** zoom < 260)
  for (let z = zoom; z < 15; z += 0.25) {
    const side = 512 * 2 ** z
    const hidden = near.some(({ dx, dy, box: [left, top, width, height], scale }) => {
      const k = scale(z)
      const px = dx * side
      const py = dy * side
      return (
        px + halfWidth > left * k &&
        px - halfWidth < (left + width) * k &&
        py + 14 > top * k &&
        py - 14 < (top + height) * k
      )
    })
    if (!hidden) return z
  }
  return 15
}

/** The fonts the drawing is lettered in, by role; a role left out is the built-in Great Forest. */
export interface NameLettering {
  places?: LetteringSource
  regions?: LetteringSource
}
/** The names lettered as the drawing's regions are; the rest are lettered as its places. */
export const REGION_NAME_KINDS: ReadonlySet<string> = new Set(['sea', 'range'])
/** The capitals and marks that both built-in Great Forest faces have. */
const GREAT_FOREST_TEXT = /^[ -~ÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜÝ’]*$/

/**
 * A name in capitals for a lettering font, or null where the font lacks a letter of it, as Great
 * Forest does for some Indigenous names (Ḵ, ʔ, ə): those are set whole in BC Sans, as written.
 */
export function letteredName(name: string, font?: LetteringSource): string | null {
  const text = name.normalize('NFC').toUpperCase()
  const has = typeof font === 'object' ? [...text].every((letter) => font.glyph(letter)) : GREAT_FOREST_TEXT.test(text)
  return has ? text : null
}

/**
 * Names as points, each with its kind, the zoom it comes in at and its place in the queue for room.
 * `taken` are the names, in lower case, that the drawing's own lettering already sets, `standing` its pieces.
 * `text` is the name as it is lettered: in capitals, as the drawing's are, or as written where
 * `plain` says the lettering font lacks a letter of it. `density` is the names' and mountains' dials.
 */
export function namesGeoJson(
  file: LiveAtlasFile,
  taken: ReadonlySet<string> = new Set(),
  standing: readonly StandingBox[] = [],
  lettering: NameLettering = {},
  density: Pick<LiveDensity, 'names' | 'mountains'> = STANDARD_DENSITY,
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = []
  const add = (kind: string, name: string, lng: number, lat: number, zoom: number, sort: number) => {
    const lettered = letteredName(name, REGION_NAME_KINDS.has(kind) ? lettering.regions : lettering.places)
    features.push({
      type: 'Feature',
      properties: {
        kind,
        name,
        text: lettered ?? name,
        plain: lettered === null,
        zoom: clearZoom(name, lng, lat, zoom, standing),
        sort,
      },
      geometry: { type: 'Point', coordinates: [lng, lat] },
    })
  }
  const sooner = (lng: number, lat: number) =>
    nameLevelsSooner(density.names, growingRandom(NAME_SEED, 0, Math.round(lng * 1e4) + 2e6, Math.round(lat * 1e4), 1))
  for (const [kind, rank, name, lng, lat] of file.names)
    if (!taken.has(name.toLowerCase()))
      add(kind, name, lng, lat, (NAME_ZOOM[kind][rank] ?? 10) - sooner(lng, lat), rank * 10)
  // A summit is named once its mountain stands, wherever the mountains' dial has put it.
  const levels = peakLevels(file.peaks, density.mountains)
  file.peaks.forEach(([lng, lat, , , , name], i) => {
    const level = levels[i]
    if (name && level !== NO_LEVEL)
      add('peak', name, lng, lat, Math.max(7, level, level + PEAK_NAME_DELAY - sooner(lng, lat)), 25 + level)
  })
  return { type: 'FeatureCollection', features }
}
