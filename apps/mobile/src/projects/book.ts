import { completeLabRecipe } from '@/maps/scorebuilder/lib/recipeCatalogue'
import { sceneChoices } from '@/lib/mapApps/projectScene'
import type { Chapter, LayerDefinition, SceneBook, ViewChoice } from '@/lib/mapApps/projectScene'
import type { ProjectPackage, ProjectPortalMapDef } from '@/lib/projectTypes'
import { normalizeGlobeMap } from '@/lib/mapApps/projectMaps'
import { presetBook } from './presets'
export type Package = Pick<
  ProjectPackage,
  | 'slug'
  | 'title'
  | 'kind'
  | 'summary'
  | 'layers'
  | 'scenes'
  | 'workspace'
  | 'lab'
  | 'globeMap'
  | 'portalMap'
  | 'details'
  | 'links'
> &
  Partial<Pick<ProjectPackage, 'owner' | 'status' | 'files'>>
export type Book = SceneBook & {
  scenes: Chapter[]
  media?: import('./documents').StoryItem[][]
  model?: import('./model').Model
  views?: ViewChoice[]
  options?: { label: string; scene: Chapter }[][]
  notice?: string
  explorer?: 'locations' | 'pins' | 'areas' | 'airports' | 'census'
  project?: Package
}

export function isGlobeProject(p: Package) {
  return p.kind === 'map-story' && !p.workspace && !!normalizeGlobeMap(p.globeMap)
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
function portalLayers(p: ProjectPortalMapDef) {
  const layers: LayerDefinition[] = p.rasterLayers.map(({ id, vectorManifest }) => ({
    ...base,
    id,
    data: vectorManifest ?? p.endpoint,
    numeric: !!vectorManifest,
    lineOpacity: 0,
    fillOpacity: 0.85,
  }))
  for (const l of p.contextLayers) {
    const previous = layers.find((x) => x.id === l.id)
    if (previous) {
      if (previous.restrict && l.featureValue != null) {
        previous.restrict.values.push(l.featureValue)
        if (previous.category) previous.category.colors[String(l.featureValue)] = l.legendColor
      }
      continue
    }
    layers.push({
      ...base,
      id: l.id,
      data: l.data ?? p.endpoint,
      geometry: l.geometry,
      idProperty: l.idProperty ?? base.idProperty,
      fillColor: l.legendColor,
      labelProperty: l.labelProperty ?? l.featureProperty ?? 'name',
      lineColor: l.lineColor ?? l.legendColor,
      lineOpacity: l.lineOpacity ?? 1,
      lineWidth: l.lineWidth ?? 1.5,
      fillOpacity: l.fillOpacity ?? l.opacity,
      category:
        l.featureProperty && l.featureValue != null
          ? {
              property: l.featureProperty,
              colors: { [String(l.featureValue)]: l.legendColor },
              fallback: l.legendColor,
            }
          : undefined,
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
  if (w?.type === 'linked-maps' && w.schema === 'linked-maps-v1') {
    const id = 'linked-areas'
    return {
      project: p,
      scenes,
      explorer: 'census',
      views: [{ ids: [id], label: 'Linked maps' }],
      layers: [{ id, label: 'Census areas' }],
      workspace: {
        map: { center: [-122.767, 53.917], zoom: 10.5 },
        layers: [{ ...base, id, data: w.data, selectionDetailProperty: 'comparison' }],
      },
      notice: 'Choose two indicators. Tap an area to compare them, or swap which indicator colours the map.',
    }
  }
  if (isGlobeProject(p)) {
    const ids = ['routes', 'airports']
    const airport = p.globeMap!.airports[0]
    return {
      project: p,
      scenes,
      explorer: 'airports',
      views: [{ ids, label: 'Flights' }],
      layers: p.layers,
      workspace: {
        map: { center: [airport.location[1], airport.location[0] * 0.5], zoom: 0.8 },
        layers: ids.map((id, i) => ({
          ...base,
          id,
          data: 'flight-paths',
          geometry: i ? 'point' : 'line',
          selectionDetailProperty: 'distance',
          fillColor: '#1474bc',
          lineColor: i ? '#ffffff' : '#d26114',
          lineWidth: i ? 1.25 : 2,
          fillOpacity: 1,
          circleRadius: 6,
        })),
      },
      notice: 'Great-circle distances. The animated 3D globe is available in the full project.',
    }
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
            fallback: c.otherColor,
          },
          attribution: 'BC Timber Sales · LidarBC',
        })
        views.push({ label, ids: [id] })
      }
    return {
      scenes,
      project: p,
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
      fillOpacity: 0.91,
      category: {
        property: 'dominant',
        colors: Object.fromEntries(d.categories.map((x) => [x.id, x.color])),
        fallback: '#64748b',
      },
      labelProperty: 'name',
      selectionDetailProperty: 'detail',
    }
    const boundary = w.features.find((f) => f.type === 'aggregate-boundary')
    const overlays: LayerDefinition[] = boundary
      ? [
          {
            ...base,
            id: 'watershed',
            data: boundary.data,
            idProperty: boundary.idProperty,
            restrict: { key: boundary.idProperty, values: [boundary.featureId] },
            fillOpacity: 0.05,
            lineColor: '#0284c7',
            lineWidth: 1.5,
          },
        ]
      : []
    return {
      project: p,
      explorer: locations ? 'locations' : 'pins',
      scenes: scenes.map((s) => ({ ...s, visibleLayerIds: [...overlays.map((l) => l.id), layer.id] })),
      layers: [
        ...overlays.map((l) => ({ id: l.id, label: boundary!.title })),
        { id: layer.id, label: locations ? 'Publications by location' : 'Story pins' },
      ],
      workspace: { map: w.map, layers: [...overlays, layer] },
      notice: locations
        ? 'Colour shows the most frequent resource type at each location.'
        : 'Tap a pin to read its story.',
    }
  }
  if (p.lab) return presetBook(completeLabRecipe(p.slug, p.lab), scenes, p.slug)
  if (p.portalMap)
    return {
      scenes,
      project: p,
      layers: p.layers,
      workspace: { map: p.portalMap, layers: portalLayers(p.portalMap) },
      notice: 'Climate surfaces, hospitals and boundaries. Water features and labels stream while online.',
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
