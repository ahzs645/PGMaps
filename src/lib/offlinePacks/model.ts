/**
 * The offline pack model shared by PGMaps Field and (later) the web: what a pack is, the sources it
 * can hold, and their keep-tiles terms, credits and expiry. A pack is one folder: a JSON manifest
 * (`pack.json`) and one file per source (a PMTiles archive or a JSON snapshot). `docs/offline-packs.md`.
 *
 * Pure: no DOM, React Native, Node or network access (core-typechecked, runs on Hermes).
 */
import type { MapBounds } from '@/lib/mapApps/places'
import type { StreetPolygon } from '@/lib/fieldNotes/streetPolygon'

export const PACK_FORMAT = 1
export const PACK_MANIFEST = 'pack.json'

/** What a pack can hold. `streets` is the existing OpenFreeMap street archive (`map.pmtiles`). */
export type PackSourceId = 'streets' | 'elevation' | 'slope' | 'aspect' | 'hillshade' | 'avalanche' | 'weather'
export const PACK_SOURCE_IDS: readonly PackSourceId[] = [
  'streets',
  'elevation',
  'slope',
  'aspect',
  'hillshade',
  'avalanche',
  'weather',
]
/** The sources this model adds beside the street basemap, in download order. */
export const EXTRA_SOURCES = ['elevation', 'slope', 'aspect', 'hillshade', 'avalanche', 'weather'] as const
export type ExtraSourceId = (typeof EXTRA_SOURCES)[number]

export type LngLat = [number, number]

/** The area a pack covers. A corridor and a route are a line buffered by `bufferMetres` on each side. */
export type PackSelector =
  | { kind: 'bounds'; bounds: MapBounds; name?: string }
  | { kind: 'polygon'; polygon: StreetPolygon; name?: string }
  | { kind: 'corridor'; line: LngLat[]; bufferMetres: number; name?: string }
  | { kind: 'route'; routeId: string; line: LngLat[]; bufferMetres: number; name?: string }

/** Corridor widths offered on each side of a line, metres. */
export const CORRIDOR_BUFFERS = [250, 500, 1000, 2000] as const
export const MAX_CORRIDOR_BUFFER = 5000

export type ResourceKind = 'tiles' | 'snapshot'

/** One source's file in a pack, with the facts needed to show, check and expire it. */
export interface PackResource {
  source: PackSourceId
  kind: ResourceKind
  /** File name inside the pack folder (generation-named, `generation.ts`). */
  file: string
  bytes: number
  tiles?: number
  minZoom?: number
  maxZoom?: number
  /** What the source called this version: an edition, an ETag, a forecast's product id and issue time. */
  revision?: string
  /** ISO time the bytes were fetched (or derived). */
  fetchedAt: string
  /** ISO time after which the content is no longer valid (a forecast's valid-until). Absent: permanent. */
  expiresAt?: string
  /** ISO time after which the content should be shown as old but still readable (a weather snapshot). */
  staleAt?: string
  /** Elevation range in metres the elevation bands are drawn across. */
  range?: [number, number]
  credit: string
  licence?: string
  /** A short note about the content, such as "No forecast area covers this pack". */
  note?: string
}

export interface Pack {
  format: typeof PACK_FORMAT
  id: string
  name: string
  selector: PackSelector
  bounds: MapBounds
  createdAt: string
  /** Bumped by every refresh; files carry it in their names. */
  generation: number
  /** The most bytes the pack may hold beside the street basemap. */
  budgetBytes: number
  resources: PackResource[]
}

/** The terrain and conditions a person picked for a pack. */
export type PackRequest = Partial<Record<ExtraSourceId, boolean>>

export const PACK_MAX_BYTES = 80_000_000

export interface PackSourceInfo {
  id: PackSourceId
  label: string
  kind: ResourceKind
  credit: string
  licence?: string
  /** Why the app may keep this content on the phone (the host's terms), or what limits it. */
  terms: string
  /** Zooms kept for a tile source. Derived layers are drawn from the elevation tiles at the same zoom. */
  minZoom?: number
  maxZoom?: number
  /** Planning estimate in bytes per tile (measured near Prince George, `docs/offline-packs.md`). */
  bytesPerTile?: number
  /** Planning estimate for a snapshot. */
  bytes?: number
  /** Sources this one is computed from. */
  from?: PackSourceId
}

export const TERRARIUM_PACK_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
/** For BC: the Canadian part of the joerd attribution list, plus the global sources it fills gaps with. */
export const TERRAIN_CREDIT =
  'Terrain Tiles (AWS Open Data): Canada terrain data contains information licensed under the Open Government Licence – Canada; SRTM and GMTED2010 courtesy of the U.S. Geological Survey'
export const AVALANCHE_CREDIT = 'Avalanche Canada'
export const WEATHER_CREDIT = 'Weather by Open-Meteo (CC BY 4.0)'

export const PACK_SOURCES: Readonly<Record<PackSourceId, PackSourceInfo>> = {
  streets: {
    id: 'streets',
    label: 'Streets',
    kind: 'tiles',
    credit: 'OpenFreeMap © OpenMapTiles, data © OpenStreetMap contributors',
    licence: 'https://openfreemap.org/tos/',
    terms: 'OpenFreeMap allows downloads up to 50 MB each; the app keeps 40 MB per download.',
  },
  elevation: {
    id: 'elevation',
    label: 'Elevation',
    kind: 'tiles',
    credit: TERRAIN_CREDIT,
    licence: 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md',
    terms:
      'Open data on the AWS Registry of Open Data: no limit on keeping tiles; the sources ask for attribution (CDEM under the Open Government Licence – Canada).',
    minZoom: 8,
    maxZoom: 12,
    bytesPerTile: 40_000,
  },
  slope: {
    id: 'slope',
    label: 'Slope angle',
    kind: 'tiles',
    credit: TERRAIN_CREDIT,
    terms: 'Computed on the phone from the kept elevation tiles.',
    minZoom: 10,
    maxZoom: 12,
    bytesPerTile: 4_500,
    from: 'elevation',
  },
  aspect: {
    id: 'aspect',
    label: 'Aspect',
    kind: 'tiles',
    credit: TERRAIN_CREDIT,
    terms: 'Computed on the phone from the kept elevation tiles.',
    minZoom: 10,
    maxZoom: 12,
    bytesPerTile: 18_000,
    from: 'elevation',
  },
  hillshade: {
    id: 'hillshade',
    label: 'Baked hillshade',
    kind: 'tiles',
    credit: TERRAIN_CREDIT,
    terms: 'Computed on the phone from the kept elevation tiles.',
    minZoom: 10,
    maxZoom: 12,
    // Measured near Prince George and Rogers Pass: indexed PNGs of 32 alpha steps (docs/offline-packs.md).
    bytesPerTile: 30_000,
    from: 'elevation',
  },
  avalanche: {
    id: 'avalanche',
    label: 'Avalanche forecast',
    kind: 'snapshot',
    credit: AVALANCHE_CREDIT,
    licence: 'https://avalanche.ca/terms-of-use',
    // Owner decision pending: Avalanche Canada's terms of use forbid reproducing or copying site material without
    // written consent and say nothing about apps keeping the public API's forecasts (docs/offline-packs.md).
    terms:
      'A dated copy of the public forecast kept on this phone for personal field use only, never shared or exported; shown with its issue time and valid-until and greyed once it expires. Written permission from Avalanche Canada has not been sought yet.',
    bytes: 40_000,
  },
  weather: {
    id: 'weather',
    label: 'Weather',
    kind: 'snapshot',
    credit: WEATHER_CREDIT,
    licence: 'https://open-meteo.com/en/terms',
    terms: 'Open-Meteo forecast for the pack centre, non-commercial use, CC BY 4.0 with credit.',
    bytes: 3_000,
  },
}

export const validPackSource = (value: unknown): value is PackSourceId =>
  typeof value === 'string' && (PACK_SOURCE_IDS as readonly string[]).includes(value)

const isTime = (value: unknown) => typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value))
const isCount = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const isText = (value: unknown, max: number) => typeof value === 'string' && value.length <= max

export function validLngLat(p: unknown): p is LngLat {
  return (
    Array.isArray(p) &&
    p.length >= 2 &&
    typeof p[0] === 'number' &&
    typeof p[1] === 'number' &&
    Math.abs(p[0]) <= 180 &&
    Math.abs(p[1]) <= 85.051129
  )
}

export function validBoundsShape(b: unknown): b is MapBounds {
  return (
    Array.isArray(b) &&
    b.length === 4 &&
    b.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
    b[0] >= -180 &&
    b[2] <= 180 &&
    b[0] < b[2] &&
    b[1] >= -85.051129 &&
    b[3] <= 85.051129 &&
    b[1] < b[3]
  )
}

/** A line of 2–5,000 points and a buffer up to 5 km. */
function validLine(line: unknown, buffer: unknown) {
  return (
    Array.isArray(line) &&
    line.length >= 2 &&
    line.length <= 5000 &&
    line.every(validLngLat) &&
    typeof buffer === 'number' &&
    buffer > 0 &&
    buffer <= MAX_CORRIDOR_BUFFER
  )
}

export function validSelector(s: unknown): s is PackSelector {
  if (!s || typeof s !== 'object') return false
  const v = s as Record<string, unknown>
  if (v.name !== undefined && !isText(v.name, 160)) return false
  switch (v.kind) {
    case 'bounds':
      return validBoundsShape(v.bounds)
    case 'polygon': {
      const p = v.polygon as { type?: unknown; coordinates?: unknown } | undefined
      return !!p && (p.type === 'Polygon' || p.type === 'MultiPolygon') && Array.isArray(p.coordinates)
    }
    case 'corridor':
      return validLine(v.line, v.bufferMetres)
    case 'route':
      return isText(v.routeId, 100) && validLine(v.line, v.bufferMetres)
    default:
      return false
  }
}

export function validResource(r: unknown): r is PackResource {
  if (!r || typeof r !== 'object') return false
  const v = r as Record<string, unknown>
  return (
    validPackSource(v.source) &&
    (v.kind === 'tiles' || v.kind === 'snapshot') &&
    typeof v.file === 'string' &&
    /^[a-z0-9][a-z0-9._-]{0,80}$/i.test(v.file) &&
    !v.file.includes('..') &&
    isCount(v.bytes) &&
    (v.tiles === undefined || isCount(v.tiles)) &&
    (v.minZoom === undefined || isCount(v.minZoom)) &&
    (v.maxZoom === undefined || isCount(v.maxZoom)) &&
    (v.revision === undefined || isText(v.revision, 4000)) &&
    isTime(v.fetchedAt) &&
    (v.expiresAt === undefined || isTime(v.expiresAt)) &&
    (v.staleAt === undefined || isTime(v.staleAt)) &&
    (v.range === undefined ||
      (Array.isArray(v.range) && v.range.length === 2 && v.range.every((n) => Number.isFinite(n)))) &&
    isText(v.credit, 300) &&
    (v.licence === undefined || isText(v.licence, 300)) &&
    (v.note === undefined || isText(v.note, 500))
  )
}

export function validPack(p: unknown): p is Pack {
  if (!p || typeof p !== 'object') return false
  const v = p as Record<string, unknown>
  return (
    v.format === PACK_FORMAT &&
    isText(v.id, 100) &&
    isText(v.name, 100) &&
    validSelector(v.selector) &&
    validBoundsShape(v.bounds) &&
    isTime(v.createdAt) &&
    isCount(v.generation) &&
    (v.generation as number) >= 1 &&
    isCount(v.budgetBytes) &&
    Array.isArray(v.resources) &&
    v.resources.length <= PACK_SOURCE_IDS.length &&
    v.resources.every(validResource) &&
    new Set(v.resources.map((r: PackResource) => r.source)).size === v.resources.length &&
    v.resources.reduce((n: number, r: PackResource) => n + r.bytes, 0) <= (v.budgetBytes as number)
  )
}

/** Reads a manifest, refusing anything that is not a whole, valid pack. */
export function readPack(text: string): Pack {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw Error('The pack manifest is unreadable. Repair or remove the download.')
  }
  if (!validPack(value)) throw Error('The pack manifest is incomplete. Repair or remove the download.')
  return value
}

/** The small summary the phone keeps in its index beside each download (the manifest stays in the folder). */
export interface PackSummary {
  sources: PackSourceId[]
  bytes: number
  generation: number
  /** The earliest expiry among the resources, if any expire. */
  expiresAt?: string
  staleAt?: string
  selector: PackSelector['kind']
  bufferMetres?: number
}

export function packSummary(pack: Pack): PackSummary {
  const earliest = (key: 'expiresAt' | 'staleAt') =>
    pack.resources
      .map((r) => r[key])
      .filter((t): t is string => !!t)
      .sort((a, b) => Date.parse(a) - Date.parse(b))[0]
  const s = pack.selector
  return {
    sources: pack.resources.map((r) => r.source),
    bytes: pack.resources.reduce((n, r) => n + r.bytes, 0),
    generation: pack.generation,
    expiresAt: earliest('expiresAt'),
    staleAt: earliest('staleAt'),
    selector: s.kind,
    bufferMetres: s.kind === 'corridor' || s.kind === 'route' ? s.bufferMetres : undefined,
  }
}

export function validPackSummary(s: unknown): s is PackSummary {
  if (!s || typeof s !== 'object') return false
  const v = s as Record<string, unknown>
  return (
    Array.isArray(v.sources) &&
    v.sources.length <= PACK_SOURCE_IDS.length &&
    v.sources.every(validPackSource) &&
    isCount(v.bytes) &&
    (v.bytes as number) <= PACK_MAX_BYTES &&
    isCount(v.generation) &&
    (v.expiresAt === undefined || isTime(v.expiresAt)) &&
    (v.staleAt === undefined || isTime(v.staleAt)) &&
    (v.selector === 'bounds' || v.selector === 'polygon' || v.selector === 'corridor' || v.selector === 'route') &&
    (v.bufferMetres === undefined || (typeof v.bufferMetres === 'number' && v.bufferMetres > 0))
  )
}
