/**
 * Reads a live map into what its saved page holds (`docs/map-html.md`): the style as it is drawn now, the data behind
 * it, its pictures, markers, legend and cards. Browser-only; the decisions are in `model.ts`.
 */
import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource, LayerSpecification, Map as MapLibreMap, SourceSpecification } from 'maplibre-gl'
import { mapLayerCards } from '@/components/ui/map-layers'
import { markerTooltipContent } from '@/components/ui/map-markers'
import { SATELLITE_SOURCE } from '@/lib/geo/satellite'
import { markersOf } from '@/lib/mapMarkers'
import { carriedBy } from './carried'
import { collectClouds, collectGrids, joined, type DataRun, type PackedData } from './collectData'
import { createFrozenBook, type FrozenBook } from './freeze'
import {
  boxesMeet,
  carriesSecret,
  eventProperties,
  FEATURE_INDEX,
  geometryBox,
  drawsAny,
  groupLayers,
  isMyLocation,
  isShown,
  keptOnSite,
  MAP_HTML_VERSION,
  marksPerson,
  planTiles,
  roundCoordinates,
  sortLayers,
  styleWords,
  tileAddress,
  usedSources,
  type Box,
  type MapHtmlOptions,
  type SavedBasemap,
  type MapHtmlPayload,
  type SavedCards,
  type SavedGroup,
  type SavedTiles,
} from './model'

/** Most tiles kept for one source, and bytes for all of them. A WMS draws each tile afresh, so it is asked for few. */
const MOST_TILES = 400
const MOST_DRAWN_TILES = 48
const MOST_TILE_BYTES = 60e6
/** Most features of one layer whose cards are written out; the rest show their attributes as a table. */
const MOST_CARDS = 20_000
const SATELLITE_ID = 'pgmaps-saved-satellite'
/** The page's drawn-in-place layers (deck.gl, three.js), kept as one picture. */
const PICTURE_ID = 'pgmaps-saved-picture'
/** The groups and layers of the grids and point clouds a page hands over (`carried.ts`). */
const GRID_ID = 'pgmaps-grid-'
const CLOUD_ID = 'pgmaps-cloud-'

type AnySource = Record<string, unknown> & { type: string }
type StyledLayer = LayerSpecification & { source?: string }

/** MapLibre's own parts this reads, which its types keep to themselves or leave loose. */
type Internals = {
  style: {
    stylesheet?: { layers?: { id: string; layout?: { visibility?: unknown } }[] }
    _layers: Record<string, { type: string }>
    imageManager?: { images?: Record<string, StoredImage> }
    tileManagers?: Record<string, { _state?: { state?: Record<string, Record<string, Record<string, unknown>>> } }>
  }
  painter: Record<'renderLayer', (...args: unknown[]) => unknown>
}
type StoredImage = {
  data?: { width: number; height: number; data: Uint8Array | Uint8ClampedArray | null }
  pixelRatio: number
  sdf: boolean
  spriteData?: unknown
  stretchX?: unknown
  stretchY?: unknown
  content?: unknown
}
const internals = (map: MapLibreMap) => map as unknown as Internals

const aborted = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new DOMException('The map was not saved.', 'AbortError')
}
const without = <T extends object>(from: T, ...names: string[]) =>
  Object.fromEntries(Object.entries(from).filter(([name]) => !names.includes(name))) as T
/** Tile addresses, wherever they are kept: an image source's `tiles` is not a list of them. */
const addressesIn = (tiles: unknown): string[] =>
  Array.isArray(tiles) ? tiles.filter((url): url is string => typeof url === 'string') : []
/** Lets the page draw between stretches of work. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve))

export function toBase64(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(text)
}

const blobUrl = async (blob: Blob) =>
  `data:${blob.type || 'application/octet-stream'};base64,${toBase64(new Uint8Array(await blob.arrayBuffer()))}`

const absolute = (url: string) => {
  // `new URL` would write a template's braces as %7B.
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return url
  const origin = new URL(document.baseURI)
  if (url.startsWith('//')) return origin.protocol + url
  return url.startsWith('/') ? origin.origin + url : new URL('.', origin).href + url
}
/** Whether someone who opens the file elsewhere can read an address. */
const reachable = (url: string) =>
  /^https:\/\//i.test(url) && !/^https:\/\/(localhost|127\.|10\.|192\.168\.|\[)/i.test(url) && !carriesSecret(url)

/** What the dialog shows before anything is read. */
export interface MapSurvey {
  groups: (SavedGroup & { features?: number; cells?: number; returns?: number; optional?: boolean })[]
  /** The base map drawn now, and whether there is one at all beyond a plain ground. */
  basemap: 'map' | 'satellite' | null
  hasLegend: boolean
}

function readStyle(map: MapLibreMap) {
  const style = map.getStyle()
  const own = internals(map).style.stylesheet?.layers ?? []
  const sources = style.sources as unknown as Record<string, AnySource>
  const all = style.layers as StyledLayer[]
  const sorted = sortLayers(all, sources, new Set(own.map(({ id }) => id)))
  const satellite = all.some((layer) => sorted.satellite.includes(layer.id) && isShown(layer))
  // Under imagery a page may hide its streets, which the saved page's Map choice needs back.
  const hiddenAtFirst = new Set(own.filter((layer) => !isShown(layer)).map(({ id }) => id))
  const basemap = all.filter(
    (layer) => sorted.basemap.includes(layer.id) && (isShown(layer) || (satellite && !hiddenAtFirst.has(layer.id))),
  )
  const page = all.filter(
    (layer) =>
      sorted.page.includes(layer.id) && isShown(layer) && !isMyLocation(layer.source) && layer.type !== undefined,
  )
  return { style, sources, basemap, page, satellite }
}

/** Canvases a page lays over its map (wind, a lens), apart from the map's own and those in its controls and markers. */
function canvasesOver(map: MapLibreMap): HTMLCanvasElement[] {
  const carried = carriedBy(map).canvases
  return [...map.getContainer().querySelectorAll('canvas')].filter(
    (canvas) =>
      canvas !== map.getCanvas() &&
      !carried.has(canvas) &&
      canvas.clientWidth > 80 &&
      canvas.clientHeight > 80 &&
      !canvas.closest(
        '.maplibregl-marker, .maplibregl-control-container, .maplibregl-popup, [data-map-legend-panel], [data-map-loader]',
      ) &&
      getComputedStyle(canvas).visibility !== 'hidden',
  )
}

/** Whether the page still shows its loading animation over the map. */
export const isMapLoading = (map: MapLibreMap) => !!map.getContainer().querySelector('[data-map-loader="loading"]')

/** The legends drawn with this map: in the nearest ancestor that holds one, as the page lays them beside the map. */
function legendsOf(map: MapLibreMap): HTMLElement[] {
  if (!carriedBy(map).legend) return []
  const box = map.getContainer().getBoundingClientRect()
  for (let scope: HTMLElement | null = map.getContainer(); scope; scope = scope.parentElement) {
    const panels = [...scope.querySelectorAll<HTMLElement>('[data-map-legend-panel]')]
    if (!panels.length) continue
    return panels.filter((panel) => {
      // Beside other maps, a legend belongs to the one it stands with.
      let pane = panel.parentElement
      while (pane && !pane.querySelector('.maplibregl-map')) pane = pane.parentElement
      if (!pane?.contains(map.getContainer()) && !map.getContainer().contains(panel)) return false
      const rect = panel.getBoundingClientRect()
      return rect.height > 0 && rect.left < box.right && rect.right > box.left
    })
  }
  return []
}

/** A GeoJSON source's features as they are now, `updateData` changes included. */
async function featuresOf(map: MapLibreMap, id: string): Promise<GeoJSON.Feature[]> {
  const data = (await map.getSource<GeoJSONSource>(id)!.getData()) as GeoJSON.GeoJSON | undefined
  if (!data) return []
  if (data.type === 'FeatureCollection') return data.features
  return [data.type === 'Feature' ? data : { type: 'Feature', geometry: data, properties: {} }]
}

/** The layers a page draws with its own WebGL. */
const customLayers = (map: MapLibreMap) =>
  Object.entries(internals(map).style._layers).flatMap(([id, layer]) => (layer.type === 'custom' ? [id] : []))

export async function surveyMap(map: MapLibreMap): Promise<MapSurvey> {
  const { sources, basemap, page: drawn, satellite } = readStyle(map)
  const { grids, clouds, names } = carriedBy(map)
  // The one on top is listed first; those the map does not draw follow.
  const place = ({ layers = [] }: { layers?: readonly string[] }) =>
    drawn.findIndex((layer) => layers.includes(layer.id))
  grids.sort((a, b) => place(b) - place(a))
  // What the page hands over as data is that, not the picture it draws of it.
  const carried = new Set([...grids, ...clouds].flatMap(({ layers = [] }) => layers))
  const page = drawn.filter(({ id }) => !carried.has(id))
  const custom = customLayers(map).some((id) => !carried.has(id)) || canvasesOver(map).length > 0
  const counts = new Map<string, number>()
  const shapes = new Map<string, Set<string>>()
  await Promise.all(
    [...new Set(page.map((layer) => layer.source))].map(async (id) => {
      if (id && sources[id]?.type === 'geojson')
        await featuresOf(map, id).then(
          (features) => {
            counts.set(id, features.length)
            shapes.set(id, new Set(features.map(({ geometry }) => geometry?.type)))
          },
          () => counts.set(id, 0),
        )
    }),
  )
  // A layer waiting for a selection or a drawing is on the map with nothing in it.
  const groups = groupLayers(
    page.filter(
      (layer) => !layer.source || (counts.get(layer.source) !== 0 && drawsAny(layer, shapes.get(layer.source))),
    ),
    sources,
    names,
  ).map((group) => ({
    ...group,
    ...(group.sources.length ? { features: group.sources.reduce((sum, id) => sum + counts.get(id)!, 0) } : {}),
  }))
  return {
    groups: [
      ...clouds.map(({ id, label, count, layers = [], optional }) => ({
        id: CLOUD_ID + id,
        label,
        layers: [CLOUD_ID + id],
        sources: [],
        returns: count,
        ...(optional ? { optional } : {}),
        ...(layers.length && !customLayers(map).some((layer) => layers.includes(layer)) ? { off: true } : {}),
      })),
      ...(custom ? [{ id: PICTURE_ID, label: 'Drawn on the map', layers: [PICTURE_ID], sources: [] }] : []),
      ...groups,
      ...grids.map(({ id, label, width, height, layers = [], optional }) => ({
        id: GRID_ID + id,
        label,
        layers: [GRID_ID + id],
        sources: [],
        cells: width * height,
        ...(optional ? { optional } : {}),
        ...([...drawn.map((layer) => layer.id), ...customLayers(map)].some((layer) => layers.includes(layer))
          ? {}
          : { off: true }),
      })),
    ],
    basemap: satellite ? 'satellite' : basemap.some((layer) => layer.type !== 'background') ? 'map' : null,
    hasLegend: legendsOf(map).length > 0,
  }
}

/** The layers the page draws itself, alone on a clear ground: one frame drawn without the rest, then the map again. */
function pictureOfCustomLayers(map: MapLibreMap, only: ReadonlySet<string>): Promise<HTMLCanvasElement | null> {
  const { painter, style } = internals(map)
  const inherited = painter.renderLayer
  return new Promise((resolve) => {
    const restore = () => {
      delete (painter as Partial<typeof painter>).renderLayer
      map.off('render', drawn)
      clearTimeout(timer)
      map.triggerRepaint()
    }
    const drawn = () => {
      let copy: HTMLCanvasElement | null = null
      try {
        const canvas = map.getCanvas()
        copy = document.createElement('canvas')
        copy.width = canvas.width
        copy.height = canvas.height
        const context = copy.getContext('2d')!
        context.drawImage(canvas, 0, 0)
        const box = canvas.getBoundingClientRect()
        const sharp = canvas.width / box.width
        for (const over of canvasesOver(map)) {
          if (isBlank(over)) continue
          const { left, top, width, height } = over.getBoundingClientRect()
          context.globalAlpha = Number(getComputedStyle(over).opacity)
          context.drawImage(over, (left - box.left) * sharp, (top - box.top) * sharp, width * sharp, height * sharp)
        }
      } finally {
        restore()
        resolve(copy)
      }
    }
    const timer = setTimeout(() => {
      restore()
      resolve(null)
    }, 4000)
    painter.renderLayer = function (this: unknown, ...args: unknown[]) {
      const layer = args.find((arg) => !!arg && typeof arg === 'object' && 'id' in arg && 'type' in arg) as
        | { id: string; type: string }
        | undefined
      if (layer && style._layers[layer.id]?.type === 'custom' && only.has(layer.id)) return inherited.apply(this, args)
    }
    map.on('render', drawn)
    map.triggerRepaint()
  })
}

/** Whether a picture has nothing on it, or nothing this page may read: one drawn from another site's files. */
function isBlank(canvas: HTMLCanvasElement): boolean {
  const small = document.createElement('canvas')
  small.width = small.height = 64
  const context = small.getContext('2d', { willReadFrequently: true })!
  try {
    context.drawImage(canvas, 0, 0, 64, 64)
    return !context.getImageData(0, 0, 64, 64).data.some(Boolean)
  } catch {
    return true
  }
}

/** One tile through whichever protocol the page reads it by. */
async function readTile(url: string, raster: boolean, signal: AbortSignal): Promise<Uint8Array | null> {
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(url)?.[1] ?? ''
  const protocol = maplibregl.config.REGISTERED_PROTOCOLS[scheme]
  if (!protocol) {
    const response = await fetch(url, { signal })
    return response.ok ? new Uint8Array(await response.arrayBuffer()) : null
  }
  const controller = new AbortController()
  const stop = () => controller.abort()
  signal.addEventListener('abort', stop, { once: true })
  try {
    const { data } = (await protocol({ url, type: raster ? 'image' : 'arrayBuffer' } as never, controller)) as {
      data: unknown
    }
    if (!data) return null
    if (data instanceof ArrayBuffer) return new Uint8Array(data)
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    if (data instanceof Blob) return new Uint8Array(await data.arrayBuffer())
    const canvas = document.createElement('canvas')
    const picture = data as ImageBitmap | HTMLImageElement
    canvas.width = picture.width
    canvas.height = picture.height
    canvas.getContext('2d')!.drawImage(picture, 0, 0)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve))
    return blob && new Uint8Array(await blob.arrayBuffer())
  } finally {
    signal.removeEventListener('abort', stop)
  }
}

export interface CollectRun {
  signal?: AbortSignal
  /** What is being read now, in plain words. */
  progress?: (message: string) => void
}

/** Everything the saved page holds. Rejects with an `AbortError` when `signal` fires. */
export async function collectMap(
  map: MapLibreMap,
  options: MapHtmlOptions,
  { signal, progress = () => {} }: CollectRun = {},
): Promise<MapHtmlPayload> {
  aborted(signal)
  const notes: string[] = []
  const note = (text: string) => {
    if (!notes.includes(text)) notes.push(text)
  }
  const read = readStyle(map)
  const { style, sources } = read
  const survey = await surveyMap(map)
  const groups = survey.groups
    .filter(({ id }) => !options.without.includes(id))
    .map((group) => ({
      ...without(group, 'features', 'cells', 'returns', 'optional'),
      label: options.names[group.id]?.trim() || group.label,
    }))
  const grouped = new Set(groups.flatMap((group) => group.layers))
  const bounds = map.getBounds()
  const view: Box = [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()]

  // -- Layers ------------------------------------------------------------------------------------------------------
  const refused = new Set<string>()
  for (const [id, spec] of Object.entries(sources)) {
    const kept = keptOnSite(id, String(spec.attribution ?? ''))
    if (kept) {
      if (read.page.some((layer) => layer.source === id)) note(`${kept.name} stayed on the site: ${kept.why}.`)
      refused.add(id)
    }
    const live = map.getSource(id) as unknown as { tiles?: unknown } | undefined
    const addresses = [spec.url, ...addressesIn(spec.tiles), ...addressesIn(live?.tiles)]
    if (addresses.some((url) => typeof url === 'string' && carriesSecret(url))) {
      const tiled = ['vector', 'raster', 'raster-dem'].includes(spec.type)
      const basemap = read.basemap.some((layer) => layer.source === id)
      // A data file is read into the page and its address forgotten; a tile address would have to be written down.
      if (tiled && basemap) {
        note('The base map is read with a private key, which is never written into a file.')
        refused.add(id)
      }
    }
  }
  const allowed = (layer: StyledLayer) => !layer.source || !refused.has(layer.source)
  const baseLayers = options.basemap === 'none' && !options.basemapChoice ? [] : read.basemap.filter(allowed)
  const handed = carriedBy(map)
  /** Grids and clouds that go along, with their group and the name the person gave it. */
  const chosenOf = <T extends { id: string }>(prefix: string, list: readonly T[]) =>
    list.flatMap((one) => {
      const group = groups.find(({ id }) => id === prefix + one.id)
      return group ? [{ ...one, group: group.id, name: group.label }] : []
    })
  const carriedGrids = chosenOf(GRID_ID, handed.grids).filter(({ id, credit }) => {
    const kept = keptOnSite(id, credit)
    if (kept) note(`${kept.name}: ${kept.why}.`)
    return !kept
  })
  const carriedClouds = chosenOf(CLOUD_ID, handed.clouds)
  const pageLayers = read.page.filter((layer) => grouped.has(layer.id) && allowed(layer))
  const chosen = new Set([...baseLayers, ...pageLayers].map(({ id }) => id))
  const layers = (style.layers as StyledLayer[])
    .filter(({ id }) => chosen.has(id))
    .map((layer) => {
      const copy = structuredClone(layer)
      if (copy.layout && 'visibility' in copy.layout) delete copy.layout.visibility
      return copy
    })
  const terrain = style.terrain && !refused.has(style.terrain.source) ? style.terrain : undefined
  const used = usedSources(layers, terrain)

  // -- Data --------------------------------------------------------------------------------------------------------
  const savedSources: Record<string, SourceSpecification> = {}
  const collections = new Map<string, GeoJSON.Feature[]>()
  const attributes = options.details || options.downloads
  const words = attributes
    ? null
    : styleWords([
        layers,
        Object.values(sources).map(({ promoteId, filter, clusterProperties }) => [
          promoteId,
          filter,
          clusterProperties,
        ]),
      ])
  const drop = (id: string, why: string) => {
    note(why)
    for (let at = layers.length - 1; at >= 0; at--) if (layers[at].source === id) layers.splice(at, 1)
  }
  const nameOf = (id: string) => {
    const mine = groups.find((group) =>
      group.layers.some((layer) => pageLayers.find((l) => l.id === layer)?.source === id),
    )
    return mine ? `“${mine.label}”` : 'A layer'
  }

  for (const id of used) {
    aborted(signal)
    const spec = sources[id]
    if (spec?.type === 'geojson') {
      progress(`Reading ${nameOf(id)}`)
      const { generateId, ...rest } = without(spec, 'data')
      try {
        const all = await featuresOf(map, id)
        const kept: GeoJSON.Feature[] = []
        for (const [index, feature] of all.entries()) {
          if (index % 5000 === 4999) await breathe()
          if (options.viewOnly) {
            const box = geometryBox(feature.geometry)
            if (!box || !boxesMeet(box, view)) continue
          }
          const own = feature.properties ?? {}
          const properties = words
            ? Object.fromEntries(Object.entries(own).filter(([key]) => words.has(key)))
            : { ...own }
          properties[FEATURE_INDEX] = kept.length
          const geometry = feature.geometry && { ...feature.geometry }
          if (geometry && 'coordinates' in geometry)
            geometry.coordinates = roundCoordinates(geometry.coordinates) as never
          kept.push({
            type: 'Feature',
            ...(generateId ? { id: index } : feature.id !== undefined ? { id: feature.id } : {}),
            geometry,
            properties,
          })
        }
        collections.set(id, kept)
        savedSources[id] = {
          ...rest,
          data: { type: 'FeatureCollection', features: kept },
        } as unknown as SourceSpecification
      } catch (reason) {
        aborted(signal)
        drop(id, `${nameOf(id)} could not be read (${reason instanceof Error ? reason.message : String(reason)}).`)
      }
    } else if (spec) savedSources[id] = spec as unknown as SourceSpecification
  }

  // -- Pictures and tiles --------------------------------------------------------------------------------------------
  const tiles: Record<string, SavedTiles> = {}
  let bytes = 0
  const basemapSources = new Set(baseLayers.map((layer) => layer.source))
  for (const id of Object.keys(savedSources)) {
    aborted(signal)
    const spec = sources[id]
    const live = map.getSource(id) as unknown as Record<string, unknown>
    if (spec.type === 'image' || spec.type === 'canvas') {
      progress(`Reading ${nameOf(id)}`)
      try {
        let url: string
        if (spec.type === 'canvas') {
          const canvas = (live.canvas ??
            (typeof spec.canvas === 'string' ? document.getElementById(spec.canvas) : spec.canvas)) as HTMLCanvasElement
          url = canvas.toDataURL('image/png')
        } else {
          const response = await fetch(String(spec.url), { signal })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          url = await blobUrl(await response.blob())
        }
        savedSources[id] = {
          type: 'image',
          url,
          coordinates: live.coordinates ?? spec.coordinates,
        } as SourceSpecification
      } catch {
        aborted(signal)
        delete savedSources[id]
        drop(id, `${nameOf(id)} is a picture this browser may not copy.`)
      }
      continue
    }
    if (spec.type === 'video') {
      delete savedSources[id]
      drop(id, `${nameOf(id)} is a video, which a saved page cannot hold.`)
      continue
    }
    if (!['vector', 'raster', 'raster-dem'].includes(spec.type)) continue
    const template = addressesIn(live.tiles ?? spec.tiles).map(absolute)
    const url = typeof spec.url === 'string' ? absolute(spec.url) : undefined
    if (basemapSources.has(id) || (spec.type === 'raster-dem' && template.length && template.every(reachable))) {
      const rest = { ...spec }
      if (url) rest.url = url
      if (spec.tiles) rest.tiles = addressesIn(spec.tiles).map(absolute)
      savedSources[id] = rest as unknown as SourceSpecification
      continue
    }
    if (!template.length) {
      delete savedSources[id]
      drop(id, `${nameOf(id)} had not loaded, so it was left out.`)
      continue
    }
    const kind = spec.type as SavedTiles['kind']
    const raster = kind !== 'vector'
    const scheme = (live.scheme ?? spec.scheme ?? 'xyz') as 'xyz' | 'tms'
    const minzoom = Number(live.minzoom ?? spec.minzoom ?? 0)
    const maxzoom = Number(live.maxzoom ?? spec.maxzoom ?? 22)
    const tileSize = Number(live.tileSize ?? spec.tileSize ?? 512)
    const plan = planTiles(
      view,
      { zoom: map.getZoom(), tileSize, minzoom, maxzoom, raster },
      template[0].includes('{bbox-epsg-3857}') ? MOST_DRAWN_TILES : MOST_TILES,
    )
    const saved: SavedTiles = { kind, tiles: {}, scheme }
    if (reachable(template[0])) saved.remote = template[0]
    const label = nameOf(id)
    const stop = new AbortController()
    const forward = () => stop.abort()
    signal?.addEventListener('abort', forward, { once: true })
    let done = 0
    let failed = 0
    let last = -1
    const queue = plan.values()
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        for (const tile of queue) {
          if (stop.signal.aborted || bytes > MOST_TILE_BYTES) return
          try {
            const data = await readTile(
              tileAddress(template[(tile.x + tile.y) % template.length], tile, scheme),
              raster,
              stop.signal,
            )
            if (data?.length) {
              bytes += data.length
              saved.tiles[`${tile.z}/${tile.x}/${tile.y}`] = toBase64(data)
              last = Math.max(last, tile.z)
            }
          } catch {
            failed++
          }
          progress(`Reading ${label}, tile ${++done} of ${plan.length}`)
        }
      }),
    )
    signal?.removeEventListener('abort', forward)
    aborted(signal)
    if (last < 0 && !saved.remote) {
      delete savedSources[id]
      drop(id, failed ? `${label} could not be read.` : `${label} has nothing in this view.`)
      continue
    }
    if (!saved.remote) note(`${label} covers the saved view only, and gets no sharper when zoomed far in.`)
    else if (last < 0) note(`${label} is read from its own server each time, so it needs a connection.`)
    tiles[id] = saved
    const rest = without(spec, 'url', 'tiles')
    savedSources[id] = {
      ...rest,
      minzoom,
      maxzoom: saved.remote ? maxzoom : last,
      ...(live.bounds ? { bounds: live.bounds } : {}),
      ...(live.attribution ? { attribution: live.attribution } : {}),
    } as unknown as SourceSpecification
  }

  // -- Grids and point clouds ----------------------------------------------------------------------------------------
  const packedData: PackedData = { parts: [], length: 0 }
  const run: DataRun = { view: options.viewOnly ? view : null, note, progress, check: () => aborted(signal) }
  const grids = await collectGrids(carriedGrids, packedData, run)
  const clouds = await collectClouds(carriedClouds, packedData, run)
  /** The ids of the map's own layers from the bottom up: where a grid's picture stood. */
  const order = (style.layers as StyledLayer[]).map(({ id }) => id)
  const rank = new Map(order.map((id, at) => [id, at]))
  const firstOverGround = () => {
    const at = layers.findIndex(
      ({ id, type }) => pageLayers.some((layer) => layer.id === id) && !['raster', 'hillshade'].includes(type),
    )
    return at < 0 ? layers.length : at
  }
  for (const grid of [...grids].reverse()) {
    const own = carriedGrids.find(({ id }) => id === grid.id)!
    const stood = order.findIndex((id) => own.layers?.includes(id) && read.page.some((layer) => layer.id === id))
    const above = stood < 0 ? -1 : layers.findIndex(({ id }) => (rank.get(id) ?? -1) > stood)
    rank.set(grid.group, stood)
    layers.splice(stood < 0 ? firstOverGround() : above < 0 ? layers.length : above, 0, {
      id: grid.group,
      type: 'raster',
      source: grid.group,
      ...(groups.find(({ id }) => id === grid.group)?.off ? { layout: { visibility: 'none' } } : {}),
      paint: { 'raster-opacity': own.opacity ?? 1, 'raster-resampling': 'nearest', 'raster-fade-duration': 0 },
    })
    // The page paints the canvas from the cells when it opens.
    savedSources[grid.group] = {
      type: 'canvas',
      animate: false,
      coordinates: grid.corners as never,
    } as unknown as SourceSpecification
  }

  // -- What the page draws itself -------------------------------------------------------------------------------------
  const savedGroups = groups.map((group) => ({
    ...group,
    layers: group.layers.filter(
      (id) =>
        id === PICTURE_ID || clouds.some((cloud) => cloud.group === id) || layers.some((layer) => layer.id === id),
    ),
    sources: group.sources.filter((id) => collections.get(id)?.length),
  }))
  if (groups.some(({ id }) => id === PICTURE_ID)) {
    const flat = map.getPitch() < 1 && !terrain && (map.getProjection()?.type ?? 'mercator') === 'mercator'
    const dropPicture = () =>
      savedGroups.splice(
        savedGroups.findIndex(({ id }) => id === PICTURE_ID),
        1,
      )
    if (!flat) {
      dropPicture()
      note('Shapes drawn in 3D were left out. Look straight down first to keep them as a flat picture.')
    } else {
      progress('Drawing the map’s own shapes')
      const cloudLayers = new Set([...handed.clouds, ...handed.grids].flatMap(({ layers = [] }) => layers))
      const picture = await pictureOfCustomLayers(map, new Set(customLayers(map).filter((id) => !cloudLayers.has(id))))
      if (picture && !isBlank(picture)) {
        const { clientWidth: width, clientHeight: height } = map.getCanvas()
        const corners = [
          [0, 0],
          [width, 0],
          [width, height],
          [0, height],
        ].map((at) => map.unproject(at as [number, number]).toArray())
        savedSources[PICTURE_ID] = { type: 'image', url: picture.toDataURL('image/png'), coordinates: corners as never }
        layers.push({ id: PICTURE_ID, type: 'raster', source: PICTURE_ID, paint: { 'raster-fade-duration': 0 } })
        note(
          'Some shapes were kept as a picture of the saved view: they do not sharpen when zoomed in, and cannot be clicked.',
        )
      } else {
        dropPicture()
        // An empty drawing (its layers switched off) is no loss; a canvas this cannot read is.
        if (canvasesOver(map).length) note('What the page lays over its map, such as a lens, was left out.')
      }
    }
  }

  // -- Base map ------------------------------------------------------------------------------------------------------
  const drawnBase = baseLayers.filter((layer) => layers.some(({ id }) => id === layer.id))
  // Names alone, over imagery, are no street map to change to.
  const hasMap = drawnBase.some((layer) => layer.type !== 'background' && layer.type !== 'symbol')
  const choices: readonly SavedBasemap[] = options.basemapChoice
    ? [...(hasMap ? (['map'] as const) : []), 'satellite', 'none']
    : [options.basemap]
  const wantsSatellite = choices.includes('satellite')
  if (wantsSatellite) {
    savedSources[SATELLITE_ID] = { type: 'raster', ...SATELLITE_SOURCE }
    const ground = layers.findIndex((layer) => layer.type !== 'background')
    layers.splice(ground < 0 ? layers.length : ground, 0, {
      id: SATELLITE_ID,
      type: 'raster',
      source: SATELLITE_ID,
      ...(options.basemap === 'satellite' ? {} : { layout: { visibility: 'none' } }),
    })
  }

  // -- Pictures, states ------------------------------------------------------------------------------------------------
  const images: MapHtmlPayload['images'] = []
  for (const [id, image] of Object.entries(internals(map).style.imageManager?.images ?? {})) {
    if (image.spriteData || !image.data?.data || !image.data.width || !image.data.height) continue
    const canvas = document.createElement('canvas')
    canvas.width = image.data.width
    canvas.height = image.data.height
    canvas
      .getContext('2d')!
      .putImageData(new ImageData(new Uint8ClampedArray(image.data.data), canvas.width, canvas.height), 0, 0)
    const { stretchX, stretchY, content } = image
    images.push({
      id,
      url: canvas.toDataURL('image/png'),
      pixelRatio: image.pixelRatio,
      sdf: image.sdf,
      ...(stretchX || stretchY || content ? { extra: { stretchX, stretchY, content } } : {}),
    })
  }
  const states: MapHtmlPayload['states'] = []
  for (const id of Object.keys(savedSources))
    for (const [sourceLayer, byId] of Object.entries(internals(map).style.tileManagers?.[id]?._state?.state ?? {}))
      for (const [feature, state] of Object.entries(byId)) {
        // A pointer resting on the map is not part of it.
        const rest = without(state, 'hover', 'hovered')
        if (Object.keys(rest).length)
          states.push({
            source: id,
            ...(savedSources[id].type === 'geojson' ? {} : { sourceLayer }),
            id: feature,
            state: rest,
          })
      }

  // -- Words: legend, markers, cards ------------------------------------------------------------------------------------
  const book: FrozenBook = createFrozenBook(map.getContainer())
  try {
    const legends = options.legend
      ? legendsOf(map).map((panel) =>
          book.element(panel, {
            position: 'static',
            width: 'auto',
            'max-width': 'none',
            'max-height': 'none',
            transform: 'none',
            'box-shadow': 'none',
            'border-top-width': '0',
            'border-right-width': '0',
            'border-bottom-width': '0',
            'border-left-width': '0',
            'background-color': 'transparent',
            opacity: '1',
            visibility: 'visible',
          }),
        )
      : []

    const markers: MapHtmlPayload['markers'] = []
    const standing = markersOf(map)
    if (standing.length) progress('Reading the markers')
    for (const [index, marker] of standing.entries()) {
      if (index % 100 === 99) {
        aborted(signal)
        await breathe()
      }
      const element = marker.getElement()
      const { lng, lat } = marker.getLngLat()
      if (options.viewOnly && !boxesMeet([lng, lat, lng, lat], view)) continue
      const label =
        element.getAttribute('aria-label') ??
        element.querySelector('[aria-label]')?.getAttribute('aria-label') ??
        element.title
      const said = label === 'Map marker' ? '' : (label ?? '')
      if (marksPerson(said) || marksPerson(element.textContent ?? '')) continue
      if (getComputedStyle(element).display === 'none') continue
      const offset = marker.getOffset()
      const popup = options.details
        ? (marker.getPopup() as unknown as { _content?: HTMLElement } | undefined)?._content
        : undefined
      const tooltip = options.details ? markerTooltipContent(marker) : null
      markers.push({
        lng,
        lat,
        html: book.marker(element, {
          position: 'relative',
          transform: 'none',
          opacity: '1',
          top: 'auto',
          left: 'auto',
        }),
        anchor: (marker as unknown as { _anchor?: string })._anchor ?? 'center',
        offset: [offset.x, offset.y],
        rotation: marker.getRotation(),
        label: said,
        ...(popup?.childElementCount || popup?.textContent ? { popup: book.html(popup.innerHTML) } : {}),
        ...(tooltip?.childElementCount ? { tooltip: book.html(tooltip.innerHTML) } : {}),
      })
    }

    const texts: string[] = []
    const cards: Record<string, SavedCards> = {}
    if (options.details) {
      const places = new Map<string, number>()
      const place = (make: ((properties: never) => string | null) | null, properties: Record<string, unknown>) => {
        if (!make) return -1
        let html: string | null
        try {
          html = make(properties as never)
        } catch {
          return -1
        }
        if (!html) return -1
        let at = places.get(html)
        if (at === undefined) {
          at = texts.push(book.html(html)) - 1
          places.set(html, at)
        }
        return at
      }
      let since = performance.now()
      const pause = async () => {
        // Each pause lets the map draw a frame, which on a slow machine takes longer than the work.
        if (performance.now() - since < 100) return
        await breathe()
        aborted(signal)
        since = performance.now()
      }
      for (const layer of layers) {
        const { hover, click } = mapLayerCards(map, layer.id)
        const id = layer.source
        if (!id || (!hover && !click)) continue
        const features = collections.get(id)
        if (features) {
          progress(`Writing the cards of ${nameOf(id)}`)
          const made: SavedCards = { ...(hover ? { hover: [] } : {}), ...(click ? { click: [] } : {}) }
          for (const { properties } of features.slice(0, MOST_CARDS)) {
            const own = without(eventProperties(properties), FEATURE_INDEX)
            made.hover?.push(place(hover, own))
            made.click?.push(place(click, own))
            await pause()
          }
          cards[layer.id] = made
          if (features.length > MOST_CARDS)
            note(
              `${nameOf(id)} has cards for its first ${MOST_CARDS.toLocaleString('en-CA')} features; the rest list their attributes.`,
            )
        } else if (tiles[id]) {
          const seen = map.querySourceFeatures(id, {
            sourceLayer: (layer as { 'source-layer'?: string })['source-layer'],
          })
          const keyed: NonNullable<SavedCards['keyed']> = {}
          for (const { properties } of seen) {
            const key = JSON.stringify(properties)
            if (key in keyed || Object.keys(keyed).length > MOST_CARDS / 4) continue
            keyed[key] = [place(hover, properties), place(click, properties)]
            await pause()
          }
          cards[layer.id] = { keyed }
        }
      }
    }

    // Pictures the frozen markup names on this site, taken along; a public address stays as it is.
    progress('Reading the pictures')
    let css = book.css()
    const inlined = new Map<string, string>()
    await Promise.all(
      [...book.urls].map(async (address) => {
        if (address.startsWith('data:') || (reachable(address) && new URL(address).origin !== location.origin)) return
        try {
          const response = await fetch(address, { signal })
          if (response.ok) inlined.set(address, await blobUrl(await response.blob()))
        } catch {
          // The place stays empty.
        }
      }),
    )
    aborted(signal)
    const inline = (text: string) => {
      for (const [address, data] of inlined) {
        text = text.split(address).join(data)
        const escaped = address.replace(/&/g, '&amp;')
        if (escaped !== address) text = text.split(escaped).join(data)
      }
      return text
    }
    css = inline(css)

    const camera = map.getCenter()
    const most = map.getMaxBounds()
    const sprite = style.sprite
    const glyphs = style.glyphs ? absolute(style.glyphs) : undefined
    const secretGlyphs = !!glyphs && carriesSecret(glyphs)
    const maxPitch = map.getMaxPitch()
    return {
      version: MAP_HTML_VERSION,
      title: options.title,
      saved: new Date().toISOString(),
      dark: document.documentElement.classList.contains('dark'),
      camera: {
        center: [camera.lng, camera.lat],
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
      },
      size: [map.getContainer().clientWidth, map.getContainer().clientHeight],
      limits: {
        minZoom: map.getMinZoom(),
        maxZoom: map.getMaxZoom(),
        maxPitch,
        ...(most ? { bounds: most.toArray() as [[number, number], [number, number]] } : {}),
      },
      style: {
        version: 8,
        ...(style.light ? { light: style.light } : {}),
        ...(style.sky ? { sky: style.sky } : {}),
        ...(style.projection ? { projection: style.projection } : {}),
        ...(style.transition ? { transition: style.transition } : {}),
        ...(glyphs && !secretGlyphs ? { glyphs } : {}),
        ...(typeof sprite === 'string'
          ? carriesSecret(sprite)
            ? {}
            : { sprite: absolute(sprite) }
          : sprite
            ? {
                sprite: sprite
                  .filter(({ url }) => !carriesSecret(url))
                  .map(({ id, url }) => ({ id, url: absolute(url) })),
              }
            : {}),
        ...(terrain && savedSources[terrain.source] ? { terrain } : {}),
        sources: savedSources,
        layers: layers.filter((layer) => !layer.source || savedSources[layer.source]) as LayerSpecification[],
      },
      images,
      states,
      tiles,
      groups: savedGroups.filter((group) => group.layers.length),
      grids,
      clouds,
      basemap: {
        start: choices.includes(options.basemap) ? options.basemap : choices[0],
        choices: [...choices],
        layers: drawnBase.map(({ id }) => id),
        satellite: wantsSatellite ? [SATELLITE_ID] : [],
      },
      cards,
      texts: texts.map(inline),
      markers: markers.map((marker) => ({
        ...marker,
        html: inline(marker.html),
        ...(marker.popup ? { popup: inline(marker.popup) } : {}),
        ...(marker.tooltip ? { tooltip: inline(marker.tooltip) } : {}),
      })),
      legends: legends.map(inline),
      css,
      data: joined(packedData),
      credits: [
        ...new Set(
          [...map.getContainer().querySelectorAll('.maplibregl-ctrl-attrib-inner')]
            .map((element) => element.textContent?.replace(/\s+/g, ' ').trim() ?? '')
            .filter(Boolean)
            .concat(carriedGrids.flatMap(({ credit }) => (credit ? [credit] : []))),
        ),
      ].join(' · '),
      notes,
      details: options.details,
      downloads: options.downloads,
    }
  } finally {
    book.dispose()
  }
}
