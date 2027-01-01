import { normalizeStoryOptions } from '@/lib/mapApps/storyNavigation'
import { completeLabRecipe } from '@/maps/scorebuilder/lib/recipeCatalogue'
import { categoryHighlights, sceneChoices } from '@/lib/mapApps/projectScene'
import type { Chapter, LayerDefinition, SceneBook, ViewChoice } from '@/lib/mapApps/projectScene'
import type { ProjectPackage, ProjectPortalMapDef } from '@/lib/projectTypes'
import { normalizeGlobeMap } from '@/lib/mapApps/projectMaps'
import { CANADA_CENTER, FALLOUT_URL, LINE_COLOR, POINT_COLOR } from '@/lib/mapApps/fallout'
import { MSP_CENTER, MSP_FACILITIES_URL, MSP_TYPES } from '@/lib/mapApps/msp'
import { WAIT_DATA_URL, WAIT_MAP_CENTER, WAIT_MAP_ZOOM } from '@/maps/project-workspace/wait-times/data'
import {
  SPECIALIST_WAIT_DATA_URL,
  SPECIALIST_WAIT_MAP_CENTER,
  SPECIALIST_WAIT_MAP_ZOOM,
} from '@/maps/project-workspace/wait-times/specialistData'
import { CVI_INPUTS } from '@/pages/climate-vulnerability/data'
import { checkedProjectLayers } from '@/lib/mapApps/projectPortal'
import { normalizeAreaExplorerWorkspace } from '@/lib/projectAreaExplorer'
import { RESEARCH_BOUNDARY } from '@/maps/project-explorer/adapters/researchMap'
import { powerBook } from './bcPower'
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
  | 'researchMap'
  | 'portalMap'
  | 'details'
  | 'links'
> &
  Partial<Pick<ProjectPackage, 'owner' | 'status' | 'files' | 'defaultLocale' | 'translations'>>
export type ChapterOption = Pick<ViewChoice, 'label' | 'cameraFit'> & { scene: Chapter }
export type Book = SceneBook & {
  sectionIds?: string[]
  comparison?: [number, number][][]
  initiallyHidden?: string[]
  hiddenByChapter?: string[][]
  document?: string[][]
  cover?: import('./documents').StoryCover
  steps?: import('./documents').StoryStep[][]
  editorial?: {
    categories: import('@pgmaps/geo-toolkit/stories/model/types').Category[]
    properties: Record<string, string>
  }
  scenes: Chapter[]
  media?: import('./documents').StoryItem[][]
  model?: import('./model').Model
  views?: ViewChoice[]
  options?: ChapterOption[][]
  notice?: string
  explorer?: 'locations' | 'pins' | 'areas' | 'airports' | 'census' | Exclude<ProjectPackage['researchMap'], 'bc-power'>
  project?: Package
}

export function isGlobeProject(p: Package) {
  return p.kind === 'map-story' && !p.workspace && !!normalizeGlobeMap(p.globeMap)
}

export function chapterViews(book: Book, index: number): (ViewChoice & { scene?: Chapter })[] {
  const portal = book.project?.portalMap
  if (portal && index === 0) {
    const checked = [...checkedProjectLayers(book.project!.layers)]
    const context = checked.filter((id) => !portal.rasterLayers.some((l) => l.id === id))
    return [
      { label: 'Project defaults', ids: checked },
      { label: 'Context only', ids: context },
      ...portal.rasterLayers
        .filter((l) => !checked.includes(l.id))
        .map(({ id }) => ({
          label: book.layers.find((l) => l.id === id)?.label ?? id,
          ids: [...context, id],
        })),
    ]
  }
  const options = book.options?.[index]
  if (options?.length) return options.map((option) => ({ ...option, ids: option.scene.visibleLayerIds }))
  return book.views ?? sceneChoices(book.scenes[index])
}

export function selectedScene(
  book: Book,
  index: number,
  view: ViewChoice & { scene?: Chapter },
  category: string | null,
) {
  const scene = view.scene ?? book.scenes[index]
  if (!category || !book.editorial) return scene
  const highlights = view.ids.flatMap((id) => categoryHighlights([id], book.editorial?.properties[id], category))
  return { ...scene, highlights: [...highlights, ...(scene.highlights ?? [])] }
}

export function comparisonViews(book: Book, index: number, category: string | null) {
  const pairs = book.comparison?.[index]
  if (!pairs?.length && !book.scenes[index]?.comparison) return []
  const choices = chapterViews(book, index)
  const side = (view: (typeof choices)[number]) => ({ ...view, scene: selectedScene(book, index, view, category) })
  return (pairs?.length ? pairs : [[choices.length - 2, choices.length - 1]]).flatMap(([a, b]) =>
    choices[a] && choices[b] ? [[side(choices[a]), side(choices[b])] as const] : [],
  )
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
// The web explorers use the supplied centre and zoom directly. Story
// cameras are authored for a reference pane and have their own fit policy.
const explorerOptions = { cameraFit: 'off' } as const
export function projectBook(p: Package): Book | undefined {
  const w = p.workspace
  const scenes = p.scenes.length
    ? p.scenes
    : [{ title: p.title, text: p.summary, label: 'Overview', visibleLayerIds: [], focus: '' }]
  if (p.researchMap === 'bc-power') return powerBook(p, scenes)
  const explorer = p.researchMap
  if (explorer) {
    const point = { ...base, geometry: 'point', circleRadius: 6, selectionDetailProperty: 'detail' } as const
    const research = (map: Chapter['camera'], layers: LayerDefinition[], views?: ViewChoice[]): Book => ({
      project: p,
      scenes,
      explorer,
      layers: p.layers,
      views: views ?? [{ label: p.title, ids: layers.map((layer) => layer.id) }],
      workspace: { map, options: explorerOptions, layers },
    })
    switch (explorer) {
      case 'fallout':
        return research({ center: CANADA_CENTER, zoom: 3.3 }, [
          {
            ...base,
            id: 'lines',
            data: FALLOUT_URL,
            geometry: 'line',
            lineColor: LINE_COLOR,
            lineWidth: 2,
            selectionDetailProperty: 'detail',
          },
          { ...point, id: 'points', data: FALLOUT_URL, fillColor: POINT_COLOR },
        ])
      case 'msp':
        return research({ center: MSP_CENTER, zoom: 4.7 }, [
          {
            ...point,
            id: 'facilities',
            labelProperty: 'payeeName',
            data: MSP_FACILITIES_URL,
            category: {
              property: 'payeeType',
              colors: Object.fromEntries(Object.entries(MSP_TYPES).map(([key, type]) => [key, type.color])),
              fallback: '#64748b',
            },
          },
        ])
      case 'climate-vulnerability':
        return research({ center: [-124.6, 54.2], zoom: 4.3 }, [
          {
            ...base,
            id: 'fsa',
            data: CVI_INPUTS,
            geometry: 'polygon',
            selectionDetailProperty: 'detail',
            fillOpacity: 0.82,
          },
        ])
      case 'wait-times':
        return research(
          { center: WAIT_MAP_CENTER, zoom: WAIT_MAP_ZOOM },
          [
            { ...point, id: 'er', data: WAIT_DATA_URL },
            { ...point, id: 'surgery', data: SPECIALIST_WAIT_DATA_URL },
          ],
          [
            { label: 'ER wait times', ids: ['er'] },
            {
              label: 'Surgery specialists',
              ids: ['surgery'],
              camera: { center: SPECIALIST_WAIT_MAP_CENTER, zoom: SPECIALIST_WAIT_MAP_ZOOM },
            },
          ],
        )
    }
  }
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
      notice: 'Compare four maps together or tap an area on the main map to compare two indicators.',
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
      notice: 'Illustrative routes with great-circle distances. Drag the 3D globe to rotate it.',
    }
  }
  if (w?.type === 'story-map') {
    const options = normalizeStoryOptions(w.options)
    return {
      scenes,
      layers: p.layers,
      workspace: { ...w, options },
      cover:
        options.layout === 'sidecar' && options.storyCover
          ? { title: p.title, summary: p.summary, byline: p.owner }
          : undefined,
      notice: w.document ? 'Open the web project for the original document, media and embedded maps.' : undefined,
    }
  }
  if (w?.type === 'area-explorer') {
    // Raw packages omit optional defaults. MapLibre requires a concrete fallback in every match expression.
    const workspace = normalizeAreaExplorerWorkspace({ ...w })
    if (!workspace) return
    const layers: LayerDefinition[] = [],
      views: ViewChoice[] = []
    for (const level of workspace.levels)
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
      project: { ...p, workspace },
      explorer: 'areas',
      layers: views.map((v) => ({ id: v.ids[0], label: v.label })),
      views,
      workspace: { map: workspace.map, options: explorerOptions, layers },
      notice: 'Coverage figures are published totals. Tap an operating area to check the live LidarBC index.',
    }
  }
  if (w?.type === 'map-explorer') {
    const d = w.data,
      locations = d.adapter === 'research-records-v1',
      hubs = d.adapter === 'iea-hubs-v1'
    const layer: LayerDefinition = {
      ...base,
      id: 'records',
      data: locations ? d.baseUrl + d.files.locations : hubs ? d.baseUrl + d.files.records : d.url,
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
            fillOpacity: RESEARCH_BOUNDARY.opacity,
            fillColor: RESEARCH_BOUNDARY.fillColor,
            lineColor: RESEARCH_BOUNDARY.lineColor,
            lineWidth: RESEARCH_BOUNDARY.lineWidth,
            lineOpacity: RESEARCH_BOUNDARY.lineOpacity,
          },
        ]
      : []
    return {
      project: p,
      explorer: locations ? 'locations' : 'pins',
      initiallyHidden: overlays.map((l) => l.id),
      scenes: scenes.map((s) => ({ ...s, visibleLayerIds: [...overlays.map((l) => l.id), layer.id] })),
      layers: [
        ...overlays.map((l) => ({ id: l.id, label: boundary!.title })),
        { id: layer.id, label: locations ? 'Publications by location' : hubs ? 'Data centre hubs' : 'Story pins' },
      ],
      workspace: { map: w.map, options: explorerOptions, layers: [...overlays, layer] },
      notice: hubs
        ? 'Hub pins require a local IEA snapshot. Open the project in PGMaps on the web to see the infrastructure lines.'
        : locations
          ? 'Rings show the mix of publication types. Tap a group to zoom or a location to filter. A publication can have several locations.'
          : 'Tap a pin to read its story.',
    }
  }
  if (p.lab) return presetBook(completeLabRecipe(p.slug, p.lab), scenes, p.slug, p.layers)
  if (p.portalMap)
    return {
      scenes,
      project: p,
      layers: p.layers,
      workspace: { map: p.portalMap, options: explorerOptions, layers: portalLayers(p.portalMap) },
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
