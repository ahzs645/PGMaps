import { resolveLayer, paneZoomOffset, buildLegend } from '@pgmaps/geo-toolkit/stories/storyScene'
import type { ResolvedLayer } from '@pgmaps/geo-toolkit/stories/storyScene'
import type {
  ProjectStoryLayerDef,
  ProjectStoryOptionsDef,
  ProjectStoryPlaceDef,
  ProjectSceneDef,
} from '@pgmaps/geo-toolkit/projects/storyTypes'
import { validCamera } from './links'

export type Chapter = ProjectSceneDef
export type Measure = { property: string; units: string; breaks: number[] }
export type LayerDefinition = ProjectStoryLayerDef & {
  measure?: Measure
  cimd?: boolean
  parts?: number
  webMap?: { id: string; visible: boolean }[]
  numeric?: boolean
  restrict?: { key: string; values: (string | number)[] }
}
export type SceneLayer = ResolvedLayer & { layer: LayerDefinition }
export type ViewChoice = { label: string; ids: string[]; camera?: Chapter['camera']; cameraFit?: 'off' }
export type SceneBook = {
  layers: { id: string; label: string }[]
  workspace: {
    map?: Chapter['camera']
    accent?: string
    layers: LayerDefinition[]
    places?: ProjectStoryPlaceDef[]
    options?: Pick<Partial<ProjectStoryOptionsDef>, 'layout' | 'sidecarVariant' | 'mobileSheet' | 'cameraFit'>
  }
}
const missing = '#94a3b8'
const scale = ['#f0f9e8', '#bae4bc', '#7bccc4', '#43a2ca', '#0868ac']
export const indexMeasure: Measure = { property: 'indexScore', units: '/ 100', breaks: [20, 40, 60, 80] }
/** Score is keyed to an existing feature. Edits update paint without resending polygon coordinates. */
export function indexPaint(id: string, readings: Record<string, { color: string }>) {
  const matches = Object.entries(readings).flatMap(([key, r]) => [key, r.color])
  return matches.length ? ['match', ['to-string', ['get', id]], ...matches, missing] : missing
}
function ramp(l: LayerDefinition) {
  if (l.measure) return { ...l.measure, colors: scale }
  const c = l.climate
  if (!c) return
  return {
    property: 'value',
    colors: c.colors,
    units: c.units,
    breaks:
      c.breaks ??
      c.colors.slice(1).map((_, i) => c.domain[0] + ((c.domain[1] - c.domain[0]) * (i + 1)) / c.colors.length),
  }
}
const accent = '#1467bd'
// Editorial maps follow the active diagram category across story steps.
export function categoryHighlights(ids: readonly string[], property?: string, selected?: string | null) {
  return property && selected ? ids.map((layerId) => ({ layerId, property, values: [selected], dimOpacity: 0.1 })) : []
}

export function sceneLayers(book: SceneBook, scene: Chapter, ids: readonly string[]): SceneLayer[] {
  const labels = new Map(book.layers.map((l) => [l.id, l.label]))
  return book.workspace.layers
    .filter((l) => ids.includes(l.id))
    .map((l) => {
      const resolved = resolveLayer(l, labels.get(l.id) ?? l.id, scene, book.workspace.accent ?? accent)
      const c = ramp(l)
      if (c) {
        const field = ['get', c.property]
        const paint = ['step', field, c.colors[0], ...c.breaks.flatMap((v, i) => [v, c.colors[i + 1]])]
        resolved.fillColor = l.measure ? ['case', ['==', ['typeof', field], 'number'], paint, missing] : paint
      }
      return resolved
    })
}
export function sceneChoices(scene: Chapter): ViewChoice[] {
  const views: ViewChoice[] = [{ label: 'Chapter view', ids: scene.visibleLayerIds }]
  for (const action of scene.mapActions ?? [])
    views.push({ label: action.label, ids: action.visibleLayerIds, camera: action.camera })
  const compare = scene.comparison
  if (compare)
    views.push(
      { label: compare.leftLabel, ids: compare.leftLayerIds },
      { label: compare.rightLabel, ids: compare.rightLayerIds },
    )
  return views
}
export function sceneCamera(book: SceneBook, scene: Chapter, view: ViewChoice, width: number, height: number) {
  const c = view.camera ?? scene.camera ?? book.workspace.map
  if (!c || !Array.isArray(c.center)) return
  // A detail view can specify a local scale even when its chapter overview fits the pane.
  const fixed = book.workspace.options?.cameraFit === 'off' || view.cameraFit === 'off'
  const offset = fixed ? 0 : paneZoomOffset({ width, height })
  const target = { lng: c.center[0], lat: c.center[1], z: Math.max(0, c.zoom + offset) }
  return validCamera(target) ? target : undefined
}
export function sceneKey(scene: Chapter, visible: SceneLayer[], color = accent) {
  if (!visible.length) return []
  const ids = new Set(visible.map((l) => l.layer.id))
  return buildLegend(scene, visible, ids, color, (l) => {
    const c = ramp(l)
    if (!c) return
    const edge = (i: number) => c.breaks[i - 1].toLocaleString('en-CA', { maximumFractionDigits: 2 })
    const entries = c.colors.map((color, i) => ({
      color,
      label:
        (i === 0 ? '< ' + edge(1) : i === c.colors.length - 1 ? '≥ ' + edge(i) : edge(i) + ' to < ' + edge(i + 1)) +
        ' ' +
        c.units,
    }))
    if ((l as LayerDefinition).measure) entries.push({ label: 'No value', color: missing })
    return entries
  }).filter((entry) => !entry.layerId || ids.has(entry.layerId))
}
export function scenePlaces(book: SceneBook, scene: Chapter): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: (book.workspace.places ?? [])
      .filter((p) => scene.placeIds?.includes(p.id))
      .map((p) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: p.coordinates },
        properties: { label: p.label, note: p.note ?? '', color: p.color ?? accent },
      })),
  }
}
