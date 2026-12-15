import { sceneChoices } from '@/lib/mapApps/projectScene'
import type { Chapter, LayerDefinition, SceneBook, ViewChoice } from '@/lib/mapApps/projectScene'
import type { ProjectStoryWorkspaceDef } from '@pgmaps/geo-toolkit/projects/storyTypes'
import { presetBook } from './presets'
type MapCenter = { center: [number, number]; zoom: number }
type Class = { label: string; value: string; color: string }
type AreaLevel = Pick<LayerDefinition, 'data' | 'parts' | 'attributes' | 'idProperty' | 'id'> & {
  label: string
  nameProperty: string
  colourBy: { property: string; classes: Class[]; label: string }[]
}
type Explorer = {
  type: 'map-explorer'
  map: MapCenter
  data: {
    adapter: string
    url: string
    baseUrl: string
    files: { locations: string }
    categories: { id: string; color: string; label: string }[]
  }
}
type Portal = MapCenter & {
  contextLayers: {
    id: string
    data?: string
    layerName: string
    idProperty: string
    featureProperty?: string
    featureValue?: string | number
    geometry?: 'point'
    lineColor?: string
    fillOpacity?: number
  }[]
  rasterLayers: { id: string; vectorManifest: string; layerName: string }[]
}
export type Package = {
  slug: string
  kind: string
  title: string
  summary: string
  scenes: Chapter[]
  layers: SceneBook['layers']
  workspace?:
    | ProjectStoryWorkspaceDef
    | Explorer
    | { type: 'area-explorer'; map: MapCenter; levels: AreaLevel[] }
    | { type: 'linked-maps'; schema: 'linked-maps-v1' }
  globeMap?: { airports: unknown[] }
  portalMap?: Portal
  lab?: { boundaryLevel?: string; weights?: Record<string, number>; normalization?: string; aggregation?: string }
}
export type Book = SceneBook & {
  scenes: Chapter[]
  media?: import('./documents').StoryItem[][]
  model?: import('./model').Model
  views?: ViewChoice[]
  options?: { label: string; scene: Chapter }[][]
  notice?: string
  webOnly?: boolean
  explorer?: 'locations' | 'pins' | 'areas'
}

export function isGlobeProject(p: Package) {
  return (
    p.kind === 'map-story' && !p.workspace && Array.isArray(p.globeMap?.airports) && p.globeMap.airports.length >= 2
  )
}

export function chapterViews(book: Book, index: number): (ViewChoice & { scene?: Chapter })[] {
  const options = book.options?.[index]
  if (options?.length) return options.map(({ label, scene }) => ({ label, scene, ids: scene.visibleLayerIds }))
  return book.views ?? sceneChoices(book.scenes[index])
}

const base = {
  idProperty: 'id',
  labelProperty: 'name',
  fillColor: '#0369a1',
  fillOpacity: 0.67,
  lineColor: '#dae7f0',
  lineWidth: 1,
  lineOpacity: 0.8,
}
function portalLayers(p: Portal) {
  const layers: LayerDefinition[] = p.rasterLayers.map(({ id, vectorManifest }) => ({
    ...base,
    id,
    data: vectorManifest,
    numeric: true,
    lineOpacity: 0,
    fillOpacity: 0.85,
  }))
  for (const l of p.contextLayers) {
    if (!l.data) continue
    const previous = layers.find((x) => x.id === l.id)
    if (previous) {
      if (previous.restrict && l.featureValue != null) previous.restrict.values.push(l.featureValue)
      continue
    }
    layers.push({
      ...base,
      id: l.id,
      data: l.data,
      geometry: l.geometry,
      idProperty: l.idProperty,
      fillColor: l.geometry === 'point' ? '#ce4040' : base.fillColor,
      labelProperty: l.featureProperty ?? 'name',
      lineColor: l.lineColor ?? '#fff',
      fillOpacity: l.fillOpacity ?? 0.87,
      restrict:
        l.featureProperty && l.featureValue != null ? { key: l.featureProperty, values: [l.featureValue] } : undefined,
    })
  }
  return layers
}
export function projectBook(p: Package): Book | undefined {
  const w = p.workspace
  const scenes = p.scenes.length
    ? p.scenes
    : [{ title: p.title, text: p.summary, label: 'Overview', visibleLayerIds: [], focus: '' }]
  // These workspaces have an offline guide but no native scene layers to load or archive.
  const linked = w?.type === 'linked-maps' && w.schema === 'linked-maps-v1'
  if (linked || isGlobeProject(p))
    return {
      scenes,
      layers: [],
      workspace: { layers: [] },
      webOnly: true,
      notice: linked ? 'Open linked maps on the web' : 'Open the interactive globe on the web',
    }
  if (w?.type === 'story-map')
    return {
      scenes,
      layers: p.layers,
      workspace: w,
      notice: w.document ? 'Open the web project for the original document, media and embedded maps.' : undefined,
    }
  if (w?.type === 'area-explorer') {
    const layers: LayerDefinition[] = [],
      views: ViewChoice[] = []
    for (const level of w.levels)
      for (const c of level.colourBy) {
        const id = level.id + '-' + c.property
        const label = level.label + ' · ' + c.label
        layers.push({
          ...base,
          id,
          data: level.data,
          attributes: level.attributes,
          parts: level.parts,
          idProperty: level.idProperty,
          labelProperty: level.nameProperty,
          category: {
            property: c.property,
            colors: Object.fromEntries(c.classes.map((x) => [x.value, x.color])),
            fallback: '#94a3b8',
          },
          attribution: 'BC Timber Sales · LidarBC',
        })
        views.push({ label, ids: [id] })
      }
    return {
      scenes,
      explorer: 'areas',
      layers: views.map((v) => ({ id: v.ids[0], label: v.label })),
      views,
      workspace: { map: w.map, layers },
      notice: 'Live boundaries with published coverage figures. Detailed flight layers and exports open on the web.',
    }
  }
  if (w?.type === 'map-explorer') {
    const d = w.data,
      locations = d.adapter === 'research-records-v1'
    const layer: LayerDefinition = {
      ...base,
      id: 'records',
      data: locations ? d.baseUrl + d.files.locations : d.url,
      geometry: 'point',
      circleRadius: 6,
      locations,
      fillOpacity: 0.91,
      category: {
        property: locations ? 'dominant' : 'region',
        colors: Object.fromEntries(d.categories.map((x) => [x.id, x.color])),
        fallback: '#64748b',
      },
      labelProperty: locations ? 'name' : 'title',
      selectionDetailProperty: locations ? 'count' : 'month',
    }
    return {
      explorer: locations ? 'locations' : 'pins',
      scenes: scenes.map((s) => ({ ...s, visibleLayerIds: [layer.id] })),
      layers: [{ id: layer.id, label: locations ? 'Publications by location' : 'Story pins' }],
      workspace: { map: w.map, layers: [layer] },
      notice: locations
        ? 'Colour shows the most frequent resource type at each location. The full research timeline is on the web.'
        : 'Tap a pin for its title and date.',
    }
  }
  if (p.lab) return presetBook(p.lab, scenes, p.slug)
  if (p.portalMap)
    return {
      scenes,
      layers: p.layers,
      workspace: { map: p.portalMap, layers: portalLayers(p.portalMap) },
      notice: 'Climate surfaces, hospitals and boundaries. Additional reference layers are on the web.',
    }
}
export function factorWeights(lab: Package['lab']) {
  return Object.entries(lab?.weights ?? {})
    .filter(([, v]) => Number.isFinite(v) && v !== 0)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .map(([id, value]) => ({
      label: id
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/_/g, ' ')
        .replace(/^./, (c) => c.toUpperCase()),
      value,
    }))
}
