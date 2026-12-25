/**
 * What a map saved as a web page holds (`docs/map-html.md`), and the arithmetic of making one: which tiles to keep,
 * which layers are one thing to a reader, which addresses must never be written into a file. No DOM or network
 * access: `collect.ts` reads the live map, `viewer.js` draws the saved one.
 */
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import type { RasterStyle } from '@/lib/rasterSources/types'
import type { CloudColouring, Corners } from './carried'
import { isBasemapSource, isStateLayer, layerLabel, type SourceSpecLike } from '@/lib/geo/whatsHere'

export const MAP_HTML_VERSION = 1

/** The property a saved feature carries: its place in its source, which its cards are looked up by. */
export const FEATURE_INDEX = '__pgmaps'

/** `map` as the page drew it, `satellite` for imagery, `none` for a plain ground. */
export type SavedBasemap = 'map' | 'satellite' | 'none'

export interface MapHtmlOptions {
  title: string
  /** The base map the page opens on. With `none` no base map goes in the file at all. */
  basemap: SavedBasemap
  /** Let the reader change between Map, Satellite and None. */
  basemapChoice: boolean
  /** Keep only the features that reach into the view. */
  viewOnly: boolean
  legend: boolean
  /** What a feature says when it is pointed at or clicked. */
  details: boolean
  /** Let the reader download each layer's features. */
  downloads: boolean
  /** Layer groups left out, by `SavedGroup.id`. */
  without: readonly string[]
  /** Names the person gave a group, by its id. */
  names: Readonly<Record<string, string>>
}

/** One thing in the reader's Layers list: often a fill, its outline and its labels together. */
export interface SavedGroup {
  id: string
  label: string
  layers: string[]
  /** GeoJSON sources whose features a reader can download. */
  sources: string[]
  /** Its one colour, when it has one. */
  color?: string
  /** Goes along switched off. */
  off?: boolean
}

export interface SavedMarker {
  lng: number
  lat: number
  html: string
  anchor: string
  offset: [number, number]
  rotation: number
  label: string
  tooltip?: string
  popup?: string
}

/** Tiles kept in the file, base64, by `z/x/y`. */
export interface SavedTiles {
  kind: 'vector' | 'raster' | 'raster-dem'
  tiles: Record<string, string>
  /** Where the rest are read, when they can be. */
  remote?: string
  scheme?: 'xyz' | 'tms'
}

export interface SavedCards {
  /** For a GeoJSON source: by `FEATURE_INDEX`, the card's place in `texts`, or -1. */
  hover?: number[]
  click?: number[]
  /** For a tile source: by the feature's properties as JSON text. */
  keyed?: Record<string, [hover: number, click: number]>
}

/** A grid of values in the file. Its cells are among the packed bytes, `bytes` of them from `at`. */
export interface SavedGrid {
  id: string
  /** The group whose row switches it. */
  group: string
  label: string
  detail?: string
  quantity: string
  unit: string
  corners: Corners
  /** Metres across and down a cell. */
  cell: [number, number]
  native?: { epsg: number; bounds: number[] }
  style: RasterStyle
  /** Other colours the reader can choose. */
  styles: { label: string; style: RasterStyle }[]
  width: number
  height: number
  /** A cell's value is `base` and its code times `step`. */
  base: number
  step: number
  minimum: number
  maximum: number
  at: number
  bytes: number
}

/** A point cloud in the file, kept as `packCloud` packs it. */
export interface SavedCloud {
  id: string
  group: string
  label: string
  detail?: string
  rgbLabel?: string
  count: number
  base: number
  box: [low: number, high: number][]
  /** Elevations the colours run between: the ends without the strays. */
  usual: [number, number]
  has: ('kind' | 'strength' | 'rgb')[]
  colouring: CloudColouring
  size: number
  hidden: number[]
  at: number
  bytes: number
}

export interface MapHtmlPayload {
  version: typeof MAP_HTML_VERSION
  title: string
  /** ISO date and time it was saved. */
  saved: string
  dark: boolean
  camera: { center: [number, number]; zoom: number; bearing: number; pitch: number }
  /** The map's size on the page, in CSS pixels: the reader's window opens on the same ground, whatever its size. */
  size: [width: number, height: number]
  limits: { minZoom: number; maxZoom: number; maxPitch: number; bounds?: [[number, number], [number, number]] }
  style: StyleSpecification
  images: { id: string; url: string; pixelRatio: number; sdf: boolean; extra?: Record<string, unknown> }[]
  states: { source: string; sourceLayer?: string; id: string; state: Record<string, unknown> }[]
  tiles: Record<string, SavedTiles>
  groups: SavedGroup[]
  grids: SavedGrid[]
  clouds: SavedCloud[]
  basemap: { start: SavedBasemap; choices: SavedBasemap[]; layers: string[]; satellite: string[] }
  /** By layer id. */
  cards: Record<string, SavedCards>
  texts: string[]
  markers: SavedMarker[]
  legends: string[]
  css: string
  /** The cells and returns of every grid and cloud, packed; kept beside the JSON, not in it. */
  data: Uint8Array
  credits: string
  /** What the page could not take along, in plain words. */
  notes: string[]
  details: boolean
  downloads: boolean
}

/** Query names that carry a key: an address holding one is somebody's credential, never written into a file. */
const SECRET_QUERY =
  /[?&](access[-_]?token|api[-_]?key|apikey|token|key|subscription-key|sig|signature|sas|x-amz-[a-z-]+)=[^&{]/i

export const carriesSecret = (url: string) => SECRET_QUERY.test(url) || /^[a-z]+:\/\/[^/@]+:[^/@]+@/i.test(url)

/**
 * Sources whose terms or owner's decision keep them on this site: a saved page is a copy that leaves it.
 * Avalanche Canada: `docs/offline-packs.md`, **Sources and their terms**.
 */
const NOT_SAVED: readonly { test: RegExp; name: string; why: string }[] = [
  {
    test: /avalanche/i,
    name: 'Avalanche Canada’s regions',
    why: 'its forecasts may not be copied; see avalanche.ca for the current one',
  },
]

export const keptOnSite = (sourceId: string, attribution = '') =>
  NOT_SAVED.find(({ test }) => test.test(sourceId) || test.test(attribution)) ?? null

/** The `sourceKey` of the dot that follows the person: where they stand never goes into a file. */
export const MY_LOCATION = 'my-location'
export const isMyLocation = (sourceId: string | undefined) => !!sourceId?.endsWith(`-shared-${MY_LOCATION}`)

/** A marker that says it is where the person stands. */
export const marksPerson = (label: string) => /\b(your|my|current) (location|position)\b|\byou are here\b/i.test(label)

type LayerLike = {
  id: string
  type: string
  source?: string
  filter?: unknown
  layout?: { visibility?: unknown }
  paint?: object
}

/** Whether a layer is drawn at some zoom: a page's hidden layers stay out of the file. */
export const isShown = (layer: Pick<LayerLike, 'layout'>) => layer.layout?.visibility !== 'none'

/** Esri imagery laid over the vector map, which the saved page's own Satellite choice stands for. */
const isImagery = (spec: SourceSpecLike | undefined) =>
  [spec?.url, ...(spec?.tiles ?? [])].some((url) => /World_Imagery/i.test(url ?? ''))

/**
 * Splits a style's layers into the base map, its imagery and the page's own. `base` holds the ids of the style the
 * map was opened on; a provider's layer the page added itself (the gallery's ArcGIS layers) is the page's.
 */
export function sortLayers(
  layers: readonly LayerLike[],
  sources: Readonly<Record<string, SourceSpecLike | undefined>>,
  base: ReadonlySet<string>,
) {
  const basemap: string[] = []
  const satellite: string[] = []
  const page: string[] = []
  for (const layer of layers) {
    const spec = layer.source ? sources[layer.source] : undefined
    if (isImagery(spec)) satellite.push(layer.id)
    else if (layer.type === 'background' ? base.has(layer.id) || !page.length : false) basemap.push(layer.id)
    else if (isBasemapSource(spec) && (base.has(layer.id) || /World_Topo_Map/i.test(spec?.tiles?.[0] ?? '')))
      basemap.push(layer.id)
    else page.push(layer.id)
  }
  return { basemap, satellite, page }
}

const KIND: Record<string, string> = {
  fill: 'Areas',
  'fill-extrusion': 'Buildings',
  line: 'Lines',
  circle: 'Points',
  symbol: 'Labels',
  heatmap: 'Heat map',
  raster: 'Picture',
  hillshade: 'Relief',
  'color-relief': 'Relief',
}

/** What React's `useId` makes (`:r1a:`, `«r4»`, `_r_2_`), alone or at the end of an id: the toolkit's own layers. */
const REACT_ID = /[:«»_]+r_?[0-9a-z]{1,4}[:«»_]+|(^|[-_])r[0-9][0-9a-z]{0,3}$|-(layer|source)-r[0-9a-z]{1,3}$/i

/** Whether an id says nothing to a reader: one React made, or nothing left once the kind of drawing is taken out. */
/**
 * Whether a layer has any of its source's shapes to draw: a page adds a fill, a line and a circle layer for whatever
 * comes, each filtered to its own. Not sure, it says yes.
 */
export function drawsAny(layer: LayerLike, shapes?: ReadonlySet<string>): boolean {
  if (!shapes || shapes.has('GeometryCollection')) return true
  const has = (kind: string) => [...shapes].some((shape) => shape?.endsWith(kind))
  if (layer.type === 'fill' || layer.type === 'fill-extrusion') return has('Polygon')
  const filter = JSON.stringify(layer.filter ?? null)
  const asked = ['Polygon', 'LineString', 'Point'].filter((kind) => filter.includes(kind))
  return !/geometry-type|\$type/.test(filter) || /"!|"case"|"any"/.test(filter) || !asked.length || asked.some(has)
}

const madeUp = (id: string) =>
  REACT_ID.test(id) ||
  id
    .replace(
      /(^|[^a-z])(fill|line|circle|raster|symbol|heatmap|hit|layer|source|src|map|geojson|image|canvas|pmtiles)s?(?=[^a-z]|$)/gi,
      '',
    )
    .replace(/[^a-z]+/gi, '').length < 3

/** A line's border and the like, named after the layer it goes with: `run-case` beside `run`. */
const TRIM = / (case|edge|shadow|border)$/i

/** The toolkit's selection layers, beside the names `isStateLayer` knows. */
const showsState = (id: string) => isStateLayer(id) || /(^|-)sel-/.test(id)

/** A layer's own colour where it has a single one, for the swatch beside its name. */
function swatchOf(layer: LayerLike): string | undefined {
  const paint = layer.paint as Record<string, unknown> | undefined
  const color = paint?.[`${layer.type === 'symbol' ? 'text' : layer.type}-color`]
  return typeof color === 'string' && /^(#|rgb|hsl)/i.test(color) ? color : undefined
}

/**
 * The page's layers as a reader counts them: those of one source and one name are one group, and a hover ring or a
 * hit area goes with its source's group and is never listed alone. Topmost first, as a Layers list reads.
 */
export function groupLayers(
  layers: readonly LayerLike[],
  sources: Readonly<Record<string, SourceSpecLike | undefined>>,
  /** What the page itself calls a layer; '' for one that is nothing to a reader. */
  names: Readonly<Record<string, string>> = {},
): SavedGroup[] {
  type Group = SavedGroup & { kinds: string[] }
  const list: Group[] = []
  const state: LayerLike[] = []
  for (const layer of [...layers].reverse()) {
    const given = names[layer.id]
    if (given === '') continue
    if (showsState(layer.id)) {
      state.push(layer)
      continue
    }
    const from = layer.source ?? ''
    const unnamed = !given && madeUp(layer.id)
    // Unnamed layers of one source are one thing drawn in parts; a name met again is the same thing on another source.
    let group = unnamed
      ? list.find((other) => from !== '' && other.id.startsWith(`${from}|`))
      : list.find((other) => other.label === (given ?? layerLabel(layer.id)))
    if (!group) {
      const source = from.replace(/^(fill|line|circle|heatmap|point)-shared-/, '')
      const label = unnamed ? (madeUp(source) ? '' : layerLabel(source)) : (given ?? layerLabel(layer.id))
      group = (label && list.find((other) => other.label === label)) || undefined
      if (!group) list.push((group = { id: `${from}|${label}`, label, layers: [], sources: [], kinds: [] }))
    }
    group.layers.push(layer.id)
    group.kinds.push(layer.type)
    group.color ??= swatchOf(layer)
    if (sources[from]?.type === 'geojson' && !group.sources.includes(from)) group.sources.push(from)
  }
  for (const group of list)
    if (!group.label) {
      const kind = ['fill', 'fill-extrusion', 'circle', 'line'].find((k) => group.kinds.includes(k)) ?? group.kinds[0]
      group.label = KIND[kind] ?? 'Layer'
    }
  for (const trim of list.filter(({ label }) => TRIM.test(label))) {
    const whole = list.find(
      (group) => group.label === trim.label.replace(TRIM, '') && group.sources.some((id) => trim.sources.includes(id)),
    )
    if (!whole) continue
    whole.layers.push(...trim.layers)
    list.splice(list.indexOf(trim), 1)
  }
  const drawn = new Map(layers.map((layer) => [layer.id, layer.source]))
  for (const layer of state)
    list.find((group) => group.layers.some((id) => drawn.get(id) === layer.source))?.layers.push(layer.id)
  const used = new Map<string, number>()
  return list.map(({ id, label, color, layers: ids, sources: from }) => {
    const count = (used.get(label) ?? 0) + 1
    used.set(label, count)
    return {
      id,
      label: count > 1 ? `${label} ${count}` : label,
      layers: ids,
      sources: from,
      ...(color ? { color } : {}),
    }
  })
}

export type Box = [west: number, south: number, east: number, north: number]

type Coordinates = readonly number[] | readonly Coordinates[]
type GeometryLike = { type: string; coordinates?: unknown; geometries?: readonly GeometryLike[] } | null | undefined

/** A geometry's bounding box, or null for an empty one. */
export function geometryBox(geometry: GeometryLike): Box | null {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity]
  const add = (at: Coordinates): void => {
    if (typeof at[0] === 'number') {
      const [x, y] = at as readonly number[]
      box[0] = Math.min(box[0], x)
      box[1] = Math.min(box[1], y)
      box[2] = Math.max(box[2], x)
      box[3] = Math.max(box[3], y)
    } else for (const part of at as readonly Coordinates[]) add(part)
  }
  const visit = (shape: GeometryLike) => {
    if (!shape) return
    if (shape.geometries) shape.geometries.forEach(visit)
    else if (Array.isArray(shape.coordinates) && shape.coordinates.length) add(shape.coordinates as Coordinates)
  }
  visit(geometry)
  return box[0] <= box[2] ? box : null
}

export const boxesMeet = (a: Box, b: Box) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]

const tileX = (lng: number, z: number) => Math.floor(((lng + 180) / 360) * 2 ** z)
const tileY = (lat: number, z: number) => {
  const sin = Math.sin((Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180)
  return Math.floor((0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * 2 ** z)
}

export type TileAt = { z: number; x: number; y: number }

function tilesIn(box: Box, z: number): TileAt[] {
  const last = 2 ** z - 1
  const clamp = (value: number) => Math.max(0, Math.min(last, value))
  const tiles: TileAt[] = []
  for (let x = clamp(tileX(box[0], z)); x <= clamp(tileX(box[2], z)); x++)
    for (let y = clamp(tileY(box[3], z)); y <= clamp(tileY(box[1], z)); y++) tiles.push({ z, x, y })
  return tiles
}

/**
 * The tiles to keep so the view reads the same without a network: every coarser level that covers it (a handful of
 * tiles), the level drawn now, and up to two finer ones while the count allows.
 */
export function planTiles(
  box: Box,
  {
    zoom,
    tileSize,
    minzoom,
    maxzoom,
    raster,
  }: { zoom: number; tileSize: number; minzoom: number; maxzoom: number; raster: boolean },
  most: number,
): TileAt[] {
  const drawn = zoom + Math.log2(512 / tileSize)
  const at = Math.max(minzoom, Math.min(maxzoom, raster ? Math.round(drawn) : Math.floor(drawn)))
  const tiles: TileAt[] = []
  for (let z = minzoom; z <= Math.min(maxzoom, at + 2); z++) {
    const level = tilesIn(box, z)
    if (tiles.length + level.length > most) break
    tiles.push(...level)
  }
  return tiles
}

/** A tile template's address for one tile, with every token MapLibre fills in. */
export function tileAddress(template: string, { z, x, y }: TileAt, scheme: 'xyz' | 'tms' = 'xyz'): string {
  const size = 40075016.68557849 / 2 ** z
  const west = -20037508.342789244 + x * size
  const north = 20037508.342789244 - y * size
  let quadkey = ''
  for (let bit = z; bit > 0; bit--) quadkey += String(((x >> (bit - 1)) & 1) + 2 * ((y >> (bit - 1)) & 1))
  return template
    .replace(/{prefix}/g, (x % 16).toString(16) + (y % 16).toString(16))
    .replace(/{z}/g, String(z))
    .replace(/{x}/g, String(x))
    .replace(/{y}/g, String(scheme === 'tms' ? 2 ** z - y - 1 : y))
    .replace(/{ratio}/g, '')
    .replace(/{quadkey}/g, quadkey)
    .replace(/{bbox-epsg-3857}/g, [west, north - size, west + size, north].join(','))
}

/** Sources a style's layers and terrain still use. */
export function usedSources(
  layers: readonly LayerSpecification[],
  terrain: StyleSpecification['terrain'],
): Set<string> {
  const used = new Set<string>()
  for (const layer of layers) if ('source' in layer && typeof layer.source === 'string') used.add(layer.source)
  if (terrain) used.add(terrain.source)
  return used
}

/** A feature's properties as a layer event hands them over: a nested value is its JSON text. */
export function eventProperties(properties: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(properties ?? {}))
    if (value !== undefined) out[key] = value !== null && typeof value === 'object' ? JSON.stringify(value) : value
  return out
}

/**
 * Every text a style's layers hold, which takes in each property name they read (`['get', 'name']`, `{name}`): a file
 * whose reader sees no attributes keeps only the properties found here.
 */
export function styleWords(layers: unknown): Set<string> {
  const words = new Set<string>()
  const visit = (value: unknown): void => {
    if (typeof value === 'string') {
      words.add(value)
      for (const [, token] of value.matchAll(/{([^{}]+)}/g)) words.add(token)
    } else if (Array.isArray(value)) value.forEach(visit)
    else if (value && typeof value === 'object') Object.values(value).forEach(visit)
  }
  visit(layers)
  return words
}

/** Coordinates to 7 decimals, a centimetre: the rest is noise that does not compress. */
export function roundCoordinates<T>(value: T): T {
  if (typeof value === 'number') return (Math.round(value * 1e7) / 1e7) as T
  return Array.isArray(value) ? (value.map(roundCoordinates) as T) : value
}
