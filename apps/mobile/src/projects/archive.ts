import type { Place } from '@/lib/mapApps/places'
import { validCamera, type MapCamera } from '@/lib/mapApps/links'
import type { View } from '../offline/area'
import { sceneLayers, sceneCamera, scenePlaces, type Chapter, type SceneBook } from '@/lib/mapApps/projectScene'
import { normalizeStoryOptions } from '@/lib/mapApps/storyNavigation'
import type { Book } from './book'
import { withStoryKey } from './legend'
import type { Frame } from './sources'
import { observationArchive } from '@/lib/mapApps/observationTiles'

// Keep layout choices alongside the guide, including when no layers are saved.
// A cover can carry a remote poster. Only copy its text.
export type StoredPresentation = {
  options: ReturnType<typeof normalizeStoryOptions>
  presentations: (Chapter['presentation'] | null)[]
  sectionIds?: string[]
  document: boolean
  cover?: Omit<NonNullable<Book['cover']>, 'poster'>
}
export function archivePresentation(book: Book): StoredPresentation {
  const { cover } = book
  return {
    options: normalizeStoryOptions(book.workspace.options),
    presentations: book.scenes.map((s) => s.presentation ?? null),
    sectionIds:
      book.sectionIds ?? (!book.steps && book.scenes.every((s) => s.id) ? book.scenes.map((s) => s.id!) : undefined),
    document: !!book.steps,
    cover: cover && { title: cover.title, summary: cover.summary, byline: cover.byline },
  }
}
export function storedPresentation(place?: Place): StoredPresentation | undefined {
  const saved = (place as (Place & { savedPresentation?: StoredPresentation }) | undefined)?.savedPresentation
  if (!saved || !Array.isArray(saved.presentations) || saved.presentations.length !== place?.facts?.chapters?.length)
    return
  const { cover } = saved
  return {
    options: normalizeStoryOptions(saved.options),
    presentations: saved.presentations.map((p) => (p === 'docked' || p === 'floating' || p === 'slideshow' ? p : null)),
    sectionIds:
      Array.isArray(saved.sectionIds) &&
      saved.sectionIds.length === saved.presentations.length &&
      saved.sectionIds.every((id) => typeof id === 'string' && id)
        ? saved.sectionIds
        : undefined,
    document: saved.document === true,
    cover:
      typeof cover?.title === 'string'
        ? {
            title: cover.title,
            summary: typeof cover.summary === 'string' ? cover.summary : undefined,
            byline: typeof cover.byline === 'string' ? cover.byline : undefined,
          }
        : undefined,
  }
}

// Save only references and authored paint, never a second copy of the data.
type ChapterView = Pick<
  Chapter,
  'title' | 'visibleLayerIds' | 'camera' | 'highlights' | 'legend' | 'layerOverrides'
> & {
  chapter: number
  pins: Frame['pins']
}
export type StoredMap = {
  chapter: number
  title: string
  frame: Frame
  omitted: number
  excluded?: string[]
  camera?: MapCamera
  views?: ChapterView[]
  accent?: string
  cameraFit?: 'auto' | 'off'
  choice?: number
  comparison?: {
    labels: [string, string]
    step?: number
    right: Omit<Frame, 'layers'> & { layers: (Frame['layers'][number] & { fromLeft?: number })[] }
  }
}

/** The same rendered pair feeds the interactive split and the download.
 * The camera may be different from Field's map underneath a comparison. */
export type ComparisonFrames = { labels: [string, string]; frames: [Frame, Frame]; target: MapCamera }
export type ComparisonCapture = ComparisonFrames & { bounds?: View['bounds'] }

function collection(value?: GeoJSON.FeatureCollection) {
  return value?.type === 'FeatureCollection' && Array.isArray(value.features)
}
// Only app-owned snapshots include a local vector file. Other remote sources
// stay out of saved maps. Never use a network URL from saved records.
function excludedReason(l: Frame['layers'][number]) {
  const layer = l?.style?.layer
  if (!layer || typeof layer.data !== 'string') return 'unavailable'
  if (layer.data.startsWith('https://maps.gov.bc.ca/')) return 'live boundary'
  if (l.raster || layer.format === 'raster') return 'streaming imagery'
  if (layer.format === 'pmtiles') return 'streaming tiles'
  if (l.tiles) {
    if (
      l.source ||
      !observationArchive(layer) ||
      l.tiles.sourceLayer !== 'observations' ||
      !Number.isSafeInteger(l.tiles.bytes) ||
      l.tiles.bytes <= 0
    )
      return 'unsupported tile archive'
  } else if (!collection(l.source) || (l.warning && !l.source?.features.length)) return 'unavailable'
}
export function archivable(l: Frame['layers'][number]) {
  return !excludedReason(l)
}
export function excludedLayers(frame: Frame) {
  const excluded = new Set<string>()
  for (const l of frame.layers) {
    const reason = excludedReason(l)
    if (reason) excluded.add(l.style.label + ' (' + reason + ')')
    if (l.missingRaster) excluded.add(l.style.label + ' (missing imagery)')
  }
  return [...excluded]
}
export function includedLayers(frame: Frame) {
  const labels = frame.layers.map(({ style, tiles }) => {
    if (tiles) return style.label + ' (all observations)'
    if (style.layer.webMap || style.layer.climate?.minZoom) return style.label + ' (loaded area only)'
    return style.label
  })
  if (frame.pins.features.length) labels.push('Map pins')
  return [...new Set(labels)].join(', ')
}
export function offlineMapSummary(map: StoredMap) {
  const count = Array.isArray(map.views) ? map.views.length : 0
  if (map.comparison)
    return (
      'Both sides of this comparison' +
      (count ? ' and ' + count + (count === 1 ? ' other chapter map' : ' other chapter maps') : '') +
      ' are included.'
    )
  return count
    ? 'Includes maps for ' + (count + 1) + ' chapters using these layers.'
    : 'Includes only the selected map view.'
}
export function offlineLayerSummary(map: StoredMap) {
  const pair = comparisonFrames(map)
  if (pair) return pair.frames.map((frame, i) => pair.labels[i] + ' · ' + includedLayers(frame)).join('\n')
  return [
    'Included · ' + includedLayers(map.frame),
    map.excluded?.length ? 'Excluded · ' + map.excluded.join(', ') : '',
  ]
    .filter(Boolean)
    .join('\n')
}
function validFrame(frame: Frame) {
  return (
    !!frame &&
    collection(frame.pins) &&
    (frame.sceneLegend === undefined ||
      (Array.isArray(frame.sceneLegend) &&
        frame.sceneLegend.every((e) => typeof e?.label === 'string' && typeof e?.color === 'string'))) &&
    Array.isArray(frame.layers) &&
    frame.layers.every(
      (l) =>
        archivable(l) &&
        (!l.tiles ||
          l.tiles.pmtilesUrl === '' ||
          (typeof l.tiles.pmtilesUrl === 'string' && l.tiles.pmtilesUrl.startsWith('file://'))),
    ) &&
    (frame.layers.length > 0 || frame.pins.features.length > 0)
  )
}
export function validMap(map: StoredMap) {
  return (
    !!map &&
    Number.isInteger(map.chapter) &&
    map.chapter >= 0 &&
    (map.choice === undefined || (Number.isSafeInteger(map.choice) && map.choice >= 0)) &&
    typeof map.title === 'string' &&
    validFrame(map.frame) &&
    (map.comparison === undefined || !!comparisonFrames(map))
  )
}

/** A split must never claim to compare a historical plan after dropping
 * its streamed imagery. A single side can still be saved separately. */
export function archiveComparison(
  chapter: number,
  title: string,
  choice: number,
  pair: ComparisonFrames,
  step?: number,
): { map?: StoredMap; excluded: string[] } {
  const excluded = pair.frames.flatMap((frame, i) =>
    excludedLayers(frame).map((reason) => pair.labels[i] + ' · ' + reason),
  )
  if (excluded.length) return { excluded }
  const [left, right] = pair.frames.map((frame) => archiveMap(chapter, title, { ...frame, chapter }))
  if (!left || !right || !validCamera(pair.target)) return { excluded: ['Both maps must be fully loaded.'] }
  // Two map styles can use one GeoJSON collection or companion archive.
  // Save the second paint independently and refer to the first source by slot.
  const layers = right.frame.layers.map((layer) => {
    const fromLeft = left.frame.layers.findIndex((other) =>
      layer.source
        ? other.source === layer.source
        : !!layer.tiles &&
          other.tiles?.bytes === layer.tiles.bytes &&
          other.style.layer.data === layer.style.layer.data,
    )
    return fromLeft < 0 ? layer : { ...layer, source: undefined, tiles: undefined, fromLeft }
  })
  const map: StoredMap = {
    ...left,
    choice,
    camera: pair.target,
    comparison: { labels: pair.labels, step, right: { ...right.frame, layers } },
  }
  return validMap(map) ? { map, excluded } : { excluded: ['This comparison cannot be saved.'] }
}

export function comparisonFrames(map: StoredMap): ComparisonFrames | undefined {
  const { frame, comparison, camera } = map
  if (!comparison || !camera || !validCamera(camera) || !validFrame(frame)) return
  const { labels, right, step } = comparison
  if (
    !Array.isArray(labels) ||
    labels.length !== 2 ||
    !labels.every((l) => typeof l === 'string' && l.trim()) ||
    !Array.isArray(right?.layers) ||
    (step != null && (!Number.isSafeInteger(step) || step < 0))
  )
    return
  const layers = right.layers.map((layer) => {
    const slot = layer?.fromLeft
    if (slot === undefined) return layer
    const source = Number.isSafeInteger(slot) && frame.layers[slot]
    if (
      !source ||
      layer.source ||
      layer.tiles ||
      (source.tiles && layer.style?.layer?.data !== source.style.layer.data)
    )
      return
    return { ...layer, source: source.source, tiles: source.tiles }
  })
  if (layers.some((layer) => !layer)) return
  const other = { ...right, layers: layers as Frame['layers'] }
  if (!validFrame(other) || [frame, other].some((f) => !f.layers.length || excludedLayers(f).length)) return
  return { labels, frames: [frame, other], target: camera }
}

export function archivedLayerCount(map: StoredMap) {
  return map.frame.layers.length + (map.comparison?.right.layers.length ?? 0)
}
function archivedLayers(map: StoredMap) {
  const layers = comparisonFrames(map)?.frames.flatMap((frame) => frame.layers) ?? map.frame.layers
  return new Map(layers.map((l) => [l.style.layer.id, l]))
}
export function archiveMap(chapter: number, title: string, frame: Frame): StoredMap | undefined {
  const layers = frame.layers
    .filter(archivable)
    .map(({ facets: _facets, controls: _controls, search: _search, records: _records, ...layer }) =>
      layer.tiles ? { ...layer, tiles: { ...layer.tiles, pmtilesUrl: '' } } : layer,
    )
  const map = {
    chapter,
    title,
    frame: {
      layers,
      chapter: frame.chapter,
      pins: frame.pins,
      explorer: frame.explorer,
      display: frame.display,
      sceneLegend: layers.length === frame.layers.length ? frame.sceneLegend : undefined,
    },
    omitted: frame.layers.length - layers.length,
    excluded: excludedLayers(frame),
  }
  if (validMap(map)) return map
}

// Other chapters can reuse a complete source with different paint, pins and
// camera. Never stand in for a missing layer, a viewport query or a comparison.
export function archiveViews(map: StoredMap, book: Book): StoredMap {
  if (book.steps || book.options || book.views || book.explorer || book.model) return map
  const ids = new Set(
    [...archivedLayers(map).values()].flatMap(({ style: { layer }, warning }) =>
      !warning && !layer.webMap && !layer.climate && (!layer.format || layer.format === 'geojson') ? [layer.id] : [],
    ),
  )
  const views = book.scenes.flatMap((scene, chapter): ChapterView[] => {
    if (chapter === map.chapter || scene.comparison || book.comparison?.[chapter]?.length) return []
    const { title, visibleLayerIds, camera, highlights, legend, layerOverrides } = scene
    if (!visibleLayerIds.every((id) => ids.has(id))) return []
    const pins = scenePlaces(book, scene)
    if (!visibleLayerIds.length && !pins.features.length) return []
    return [
      {
        chapter,
        title,
        visibleLayerIds,
        camera: camera ?? book.workspace.map,
        highlights,
        legend,
        layerOverrides,
        pins,
      },
    ]
  })
  return views.length
    ? { ...map, views, accent: book.workspace.accent, cameraFit: book.workspace.options?.cameraFit }
    : map
}
export function downloadedChapter(
  map: StoredMap,
  chapter: number,
  width: number,
  height: number,
): { title: string; frame: Frame; camera?: MapCamera } | undefined {
  if (chapter === map.chapter)
    return {
      title: map.title,
      frame: map.frame,
      camera: map.camera && validCamera(map.camera) ? map.camera : undefined,
    }
  const view = Array.isArray(map.views) && map.views.find((v) => v?.chapter === chapter)
  if (!view || !collection(view.pins) || !Array.isArray(view.visibleLayerIds) || typeof view.title !== 'string') return
  const saved = archivedLayers(map)
  if (!view.visibleLayerIds.every((id) => saved.has(id))) return
  const book: SceneBook = {
    workspace: {
      layers: [...saved.values()].map((l) => l.style.layer),
      accent: map.accent,
      options: { cameraFit: map.cameraFit },
    },
    layers: [...saved.values()].map(({ style }) => ({ id: style.layer.id, label: style.label })),
  }
  const scene = { label: '', focus: '', text: '', ...view }
  try {
    const layers = sceneLayers(book, scene, scene.visibleLayerIds).map((style) => ({
      ...saved.get(style.layer.id)!,
      style,
      legend: undefined,
    }))
    const frame = { ...withStoryKey(scene, map.accent, layers), pins: view.pins, chapter }
    const camera = sceneCamera(book, scene, { label: '', ids: scene.visibleLayerIds }, width, height)
    return { title: view.title, frame, camera }
  } catch {
    // A damaged optional view should leave the original download readable.
    return
  }
}
export function storedMap(place?: Place) {
  const map = (place as (Place & { savedMap?: StoredMap }) | undefined)?.savedMap
  return map && validMap(map) && map.chapter < (place?.facts?.chapters?.length ?? 0) ? map : undefined
}

export type ComparisonMode = 'split' | 'left' | 'right'
/** Missing chapters and other map stops must not retain a stale comparison. */
export function downloadedView(
  map: StoredMap,
  chapter: number,
  choice: number,
  mode: ComparisonMode,
  width: number,
  height: number,
) {
  if (chapter === map.chapter && choice !== (map.choice ?? 0)) return
  const view = downloadedChapter(map, chapter, width, height)
  if (!view) return
  const pair = chapter === map.chapter ? comparisonFrames(map) : undefined
  if (!pair) return { ...view, pair: undefined }
  const side = mode === 'right' ? 1 : 0
  return { ...view, pair, title: mode === 'split' ? view.title : pair.labels[side], frame: pair.frames[side] }
}

// One companion file per vector layer, named by its slot within the saved
// frame. Rebind its URI on open since iOS can move the app sandbox.
export function observationFiles(place?: Place) {
  const map = storedMap(place)
  if (!map) return []
  // Shared slots carry no tiles of their own. Only the left file is downloaded and rebound.
  return [...map.frame.layers, ...(map.comparison?.right.layers ?? [])].flatMap(({ style, tiles }, index) =>
    tiles ? [{ name: 'observations-' + index + '.pmtiles', layer: style.layer, tiles }] : [],
  )
}
