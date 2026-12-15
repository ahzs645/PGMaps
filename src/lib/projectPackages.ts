import {
  createProjectCodec,
  createProjectCollectionStore,
  createProjectRepository,
  downloadProjectJson,
  exportProjectJson,
  parseProjectJson,
  type ProjectRepository,
} from '@pgmaps/geo-toolkit/projects'
import { normalizeAreaExplorerWorkspace, type ProjectAreaExplorerWorkspaceDef } from './projectAreaExplorer'
import type {
  ProjectSceneHighlightDef,
  ProjectStoryCategoryDef,
  ProjectSceneLayerOverrideDef,
  ProjectSceneInteractionDef,
  ProjectSceneDef,
  ProjectStoryClimateDef,
  ProjectStoryLayerDef,
  ProjectStoryPlaceDef,
  ProjectStoryOptionsDef,
  ProjectStoryWorkspaceDef,
} from '@pgmaps/geo-toolkit/projects/storyTypes'
export type {
  ProjectSceneHighlightDef,
  ProjectStoryCategoryDef,
  ProjectSceneLayerOverrideDef,
  ProjectSceneInteractionDef,
  ProjectSceneDef,
  ProjectStoryClimateDef,
  ProjectStoryLayerDef,
  ProjectStoryPlaceDef,
  ProjectStoryOptionsDef,
  ProjectStoryWorkspaceDef,
} from '@pgmaps/geo-toolkit/projects/storyTypes'
import {
  SCORE_METRICS,
  SCORE_PRESETS,
  encodeWeightsToParams,
  getScoreDataSourcesForWeights,
} from '@/maps/scorebuilder/constants'
import type { ScoreBuilderShareState } from '@/maps/scorebuilder/lib/shareState'
import {
  encodeWalkabilitySurfaceTuning,
  walkabilitySurfaceTuningFor,
  type WalkabilitySurfaceModel,
} from '@/maps/scorebuilder/lib/walkabilitySurface'
import type { ScoreMetricWeightMap, ScoreMethodSettings } from '@/maps/scorebuilder/types'
import { withBase } from './dataUrl'

/**
 * Serializable "project package" shared by the dev projects catalog, the project
 * workspace, and the Index Lab. Static packages live in public/data/projects/*.json;
 * user-imported and lab-exported packages persist in localStorage with `local: true`.
 */
export type ProjectKind = 'map-story' | 'raster-story' | 'index-preset' | 'research-pack'
export type ProjectTheme = 'cyan' | 'amber' | 'emerald' | 'blue' | 'slate'

export interface ProjectLayerDef {
  id: string
  label: string
  type: 'raster' | 'boundary' | 'point' | 'line' | 'base'
  checked: boolean
  locked?: boolean
  /** Binds the layer to a real element of the scored lab map instead of a narrative chip. */
  role?: 'score' | 'points'
}

export interface ProjectPortalRasterLayerDef {
  id: string
  layerName: string
  mapPath?: string
  /** Exact numeric grid polygons with a source colour ramp; replaces WMS for this layer. */
  vectorManifest?: string
}

export interface ProjectPortalContextLayerDef {
  id: string
  layerName: string
  mapPath?: string
  /** Local GeoJSON assembled at build time; when set, replaces the portal WMS tile layer. */
  data?: string
  /** Optional exact feature match within a shared local GeoJSON collection. */
  featureProperty?: string
  featureValue?: string | number
  idProperty?: string
  geometry?: 'polygon' | 'point'
  /** SVG icon used for local point features. */
  icon?: string
  labelProperty?: string
  opacity: number
  legendColor: string
  legendLabel: string
  legendShape?: 'circle' | 'square' | 'line' | 'dashed-line'
  fillOpacity?: number
  lineColor?: string
  lineOpacity?: number
  lineWidth?: number
}

export interface ProjectPortalMapDef {
  endpoint: string
  defaultMapPath: string
  bounds: [number, number, number, number]
  center: [number, number]
  zoom: number
  rasterLayers: ProjectPortalRasterLayerDef[]
  contextLayers: ProjectPortalContextLayerDef[]
  /** Layer id rendered from the local BCMoH Northern Health boundary. */
  localBoundaryLayerId?: string
}

export interface ProjectLabRecipe {
  /** Optional preset provenance, for display only — weights below are authoritative. */
  presetKey?: string
  boundarySource: string
  boundaryLevel: string
  weights: Record<string, number>
  normalization?: string
  aggregation?: string
  missingData?: ScoreMethodSettings['missingData']
  sensitivity?: boolean
  visualOutput?: ScoreMethodSettings['visualOutput']
  mapColorScale?: ScoreMethodSettings['mapColorScale']
  paletteOverride?: string
  mapSurface?: 'source' | 'boundary'
  /** `report` opens the walkability source surface on the report-fidelity Mobility Index. */
  walkabilitySurface?: WalkabilitySurfaceModel
  selectedNetworks?: string[] | 'all'
  accessThreshold?: Partial<ScoreMethodSettings['accessThreshold']>
  healthyPlanPriority?: Partial<ScoreMethodSettings['healthyPlanPriority']>
  bcEnviroScreenComponentWeights?: Partial<ScoreMethodSettings['bcEnviroScreenComponentWeights']>
  bcEnviroScreenFormula?: ScoreMethodSettings['bcEnviroScreenFormula']
  climateHealth?: {
    region?: ScoreMethodSettings['climateHealth']['region']
    categoryWeights?: Partial<ScoreMethodSettings['climateHealth']['categoryWeights']>
  }
}

export interface ProjectExplorerCategoryDef {
  id: string
  label: string
  color: string
}

export type ProjectExplorerSummaryMetric = 'records' | 'locations' | 'year-range'
export type ProjectExplorerSummaryIcon = 'book-open' | 'map-pin' | 'calendar'
export interface ProjectExplorerSummaryItemDef {
  metric: ProjectExplorerSummaryMetric
  label: string
  icon: ProjectExplorerSummaryIcon
}

export type ProjectExplorerFeatureDef =
  | {
      type: 'summary-stats'
      items: ProjectExplorerSummaryItemDef[]
    }
  | {
      type: 'timeline'
      title: string
      granularity: 'decade'
      showLabel: string
      hideLabel: string
    }
  | { type: 'category-filter'; title: string }
  | {
      type: 'aggregate-boundary'
      title: string
      data: string
      idProperty: string
      featureId: string
      description: string
    }
  | {
      type: 'aggregate-records'
      triggerTemplate: string
      modalTitle: string
      modalDescription: string
    }
  | { type: 'search'; placeholder: string; fields: Array<'title' | 'author' | 'tags'> }
  | { type: 'ranked-list'; title: string; limit: number }
  | { type: 'map-legend'; title: string; description: string }
  | { type: 'location-popup'; maxCategories: number }

export interface ProjectMapExplorerWorkspaceDef {
  type: 'map-explorer'
  schema: 'map-explorer-v1'
  data: {
    categories: ProjectExplorerCategoryDef[]
    aggregateLocationIds: string[]
  } & (
    | {
        adapter: 'research-records-v1'
        baseUrl: string
        files: { overview: string; records: string; locations: string; timeline: string }
      }
    | { adapter: 'geojson-points-v1'; url: string }
  )
  map: {
    center: [number, number]
    zoom: number
    minZoom: number
    maxZoom: number
  }
  labels: {
    recordSingular: string
    recordPlural: string
    locationSingular: string
    locationPlural: string
    yearPlural: string
    loading: string
    unavailable: string
  }
  features: ProjectExplorerFeatureDef[]
}

export interface ProjectLinkedMapsWorkspaceDef {
  type: 'linked-maps'
  schema: 'linked-maps-v1'
  data: string
  initial: string[]
}

export type ProjectWorkspaceDef =
  | ProjectLinkedMapsWorkspaceDef
  | ProjectMapExplorerWorkspaceDef
  | ProjectStoryWorkspaceDef
  | ProjectAreaExplorerWorkspaceDef

export interface ProjectGlobeMap {
  airports: { code: string; city: string; location: [number, number] }[]
}

function normalizeGlobeMap(value: unknown): ProjectGlobeMap | undefined {
  const rows = (value as { airports?: unknown } | null)?.airports
  if (!Array.isArray(rows) || rows.length < 2) return
  const airports: ProjectGlobeMap['airports'] = []
  const codes = new Set<string>()
  for (const item of rows) {
    const { code, city, location } = item ?? {}
    // Codes double as COBE CSS anchor identifiers. Coordinates use latitude first.
    if (
      typeof code !== 'string' ||
      !/^[A-Z]{3}$/.test(code) ||
      codes.has(code) ||
      typeof city !== 'string' ||
      !city.trim() ||
      !Array.isArray(location) ||
      location.length !== 2
    )
      return
    const [lat, lon] = location
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) return
    codes.add(code)
    airports.push({ code, city, location: [lat, lon] })
  }
  return { airports }
}

export interface ProjectPackage {
  version: 1
  slug: string
  title: string
  kind: ProjectKind
  theme: ProjectTheme
  owner: string
  created?: string
  updated: string
  region: string
  status: string
  summary: string
  sourceNote: string
  angledLegendLabels?: boolean
  details?: string[]
  image?: { src: string; alt: string }
  links?: Array<{ label: string; href: string }>
  catalogMetrics: Array<{ label: string; value: string }>
  layers: ProjectLayerDef[]
  legend: Array<{ label: string; color: string }>
  scenes: ProjectSceneDef[]
  files: Array<{ label: string; detail: string }>
  lab?: ProjectLabRecipe
  globeMap?: ProjectGlobeMap
  portalMap?: ProjectPortalMapDef
  workspace?: ProjectWorkspaceDef
  /** Runtime flag: package came from this device (import or lab export), not the manifest. */
  local?: boolean
  /**
   * Present on catalog summaries built from index.json metadata, where
   * `layers`/`scenes` are empty: the real counts for catalog display.
   */
  catalogCounts?: { layers: number; scenes: number }
}

const MANIFEST_URL = '/data/projects/index.json'
const LOCAL_STORAGE_KEY = 'pgmaps.projects.local'
const MAX_LOCAL_PROJECTS = 30

const PROJECT_KINDS: ProjectKind[] = ['map-story', 'raster-story', 'index-preset', 'research-pack']
const PROJECT_THEMES: ProjectTheme[] = ['cyan', 'amber', 'emerald', 'blue', 'slate']

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asArray<T>(value: unknown, isItem: (item: unknown) => item is T): T[] {
  return Array.isArray(value) ? value.filter(isItem) : []
}

function isLabeledValue(item: unknown): item is { label: string; value: string } {
  const candidate = item as { label?: unknown; value?: unknown }
  return typeof candidate?.label === 'string' && typeof candidate?.value === 'string'
}

function isLayerDef(item: unknown): item is ProjectLayerDef {
  const candidate = item as ProjectLayerDef
  return (
    typeof candidate?.id === 'string' &&
    typeof candidate?.label === 'string' &&
    typeof candidate?.type === 'string' &&
    typeof candidate?.checked === 'boolean'
  )
}

function isSceneDef(item: unknown): item is ProjectSceneDef {
  const candidate = item as ProjectSceneDef
  return (
    typeof candidate?.label === 'string' &&
    typeof candidate?.title === 'string' &&
    typeof candidate?.text === 'string' &&
    typeof candidate?.focus === 'string' &&
    Array.isArray(candidate?.visibleLayerIds) &&
    candidate.visibleLayerIds.every((layerId) => typeof layerId === 'string')
  )
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function normalizeStoryCategory(value: unknown): ProjectStoryCategoryDef | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const category = value as Partial<ProjectStoryCategoryDef>
  const colors = Object.fromEntries(
    Object.entries(category.colors ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  )
  return typeof category.property === 'string' &&
    typeof category.fallback === 'string' &&
    Object.keys(colors).length > 0
    ? { property: category.property, colors, fallback: category.fallback }
    : undefined
}

function normalizeSceneHighlights(value: unknown): ProjectSceneHighlightDef[] | undefined {
  const highlights = asArray(value, (item): item is ProjectSceneHighlightDef => {
    const candidate = item as Partial<ProjectSceneHighlightDef>
    return (
      typeof candidate?.layerId === 'string' &&
      typeof candidate.property === 'string' &&
      Array.isArray(candidate.values) &&
      candidate.values.some((entry) => typeof entry === 'string')
    )
  }).map((highlight) => ({
    layerId: highlight.layerId,
    property: highlight.property,
    values: highlight.values.filter((entry): entry is string => typeof entry === 'string'),
    color: typeof highlight.color === 'string' ? highlight.color : undefined,
    dimOpacity: isFiniteNumber(highlight.dimOpacity) ? clamp01(highlight.dimOpacity) : undefined,
    label: typeof highlight.label === 'string' ? highlight.label : undefined,
  }))
  return highlights.length > 0 ? highlights : undefined
}

function normalizeSceneLayerOverrides(value: unknown): Record<string, ProjectSceneLayerOverrideDef> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const entries = Object.entries(value as Record<string, unknown>).flatMap(([layerId, raw]) => {
    if (typeof raw !== 'object' || raw === null) return []
    const override = raw as Partial<ProjectSceneLayerOverrideDef>
    const normalized: ProjectSceneLayerOverrideDef = {
      fillOpacity: isFiniteNumber(override.fillOpacity) ? clamp01(override.fillOpacity) : undefined,
      lineOpacity: isFiniteNumber(override.lineOpacity) ? clamp01(override.lineOpacity) : undefined,
      lineWidth: isFiniteNumber(override.lineWidth) ? Math.max(0, override.lineWidth) : undefined,
      category: normalizeStoryCategory(override.category),
    }
    const hasValue = Object.values(normalized).some((entry) => entry !== undefined)
    return hasValue ? ([[layerId, normalized]] as Array<[string, ProjectSceneLayerOverrideDef]>) : []
  })
  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

function normalizeSceneCallout(value: unknown): ProjectSceneDef['callout'] {
  if (typeof value !== 'object' || value === null) return undefined
  const candidate = value as Record<string, unknown>
  if (typeof candidate.label !== 'string' || typeof candidate.value !== 'string') return undefined
  return {
    label: candidate.label,
    value: candidate.value,
    detail: typeof candidate.detail === 'string' ? candidate.detail : undefined,
  }
}

function normalizeSceneInteraction(value: unknown): ProjectSceneInteractionDef | undefined {
  if (!value || typeof value !== 'object') return undefined
  const block = value as Record<string, unknown>
  if (!['choices', 'bars', 'hierarchy'].includes(String(block.type)) || typeof block.title !== 'string')
    return undefined
  const items: ProjectSceneInteractionDef['items'] = []
  for (const raw of Array.isArray(block.items) ? block.items : []) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    if (typeof item.label !== 'string' || typeof item.sceneLabel !== 'string') continue
    if (block.type === 'bars' && (!isFiniteNumber(item.share) || item.share < 0 || item.share > 1)) continue
    items.push({
      label: item.label,
      sceneLabel: item.sceneLabel,
      group: typeof item.group === 'string' ? item.group : undefined,
      detail: typeof item.detail === 'string' ? item.detail : undefined,
      share: isFiniteNumber(item.share) && item.share >= 0 && item.share <= 1 ? item.share : undefined,
    })
  }
  if (!items.length) return undefined
  return {
    type: block.type as ProjectSceneInteractionDef['type'],
    title: block.title,
    description: typeof block.description === 'string' ? block.description : undefined,
    items,
  }
}

function normalizeSceneDef(value: unknown): ProjectSceneDef | null {
  if (!isSceneDef(value)) return null
  const camera = value.camera
  const hasCamera = Boolean(camera && isCoordinatePair(camera.center) && isFiniteNumber(camera.zoom))
  const sceneLegend = asArray((value as { legend?: unknown }).legend, isLegendItem).map(normalizeSceneLegendItem)
  return {
    label: value.label,
    title: value.title,
    text: value.text,
    focus: value.focus,
    visibleLayerIds: value.visibleLayerIds,
    kicker: typeof value.kicker === 'string' ? value.kicker : undefined,
    highlights: normalizeSceneHighlights((value as { highlights?: unknown }).highlights),
    layerOverrides: normalizeSceneLayerOverrides((value as { layerOverrides?: unknown }).layerOverrides),
    legend: sceneLegend.length > 0 ? sceneLegend : undefined,
    callout: normalizeSceneCallout((value as { callout?: unknown }).callout),
    interaction: normalizeSceneInteraction((value as { interaction?: unknown }).interaction),
    presentation: ['docked', 'floating', 'slideshow'].includes(value.presentation ?? '')
      ? value.presentation
      : undefined,
    paragraphs: Array.isArray(value.paragraphs)
      ? value.paragraphs.filter(
          (paragraph): paragraph is string => typeof paragraph === 'string' && paragraph.trim().length > 0,
        )
      : undefined,
    mapActions: normalizeSceneMapActions(value.mapActions),
    comparison: normalizeSceneComparison(value.comparison),
    camera: hasCamera
      ? {
          center: camera!.center,
          zoom: camera!.zoom,
          bearing: isFiniteNumber(camera!.bearing) ? camera!.bearing : undefined,
          pitch: isFiniteNumber(camera!.pitch) ? camera!.pitch : undefined,
        }
      : undefined,
    placeIds: Array.isArray(value.placeIds)
      ? value.placeIds.filter((placeId): placeId is string => typeof placeId === 'string')
      : undefined,
  }
}

function normalizeSceneMapActions(value: unknown): ProjectSceneDef['mapActions'] {
  if (!Array.isArray(value)) return undefined
  const actions: NonNullable<ProjectSceneDef['mapActions']> = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const raw = item as Record<string, unknown>
    if (typeof raw.label !== 'string' || !raw.label.trim() || !Array.isArray(raw.visibleLayerIds)) continue
    const camera = raw.camera as Record<string, unknown> | undefined
    actions.push({
      label: raw.label,
      visibleLayerIds: [...new Set(raw.visibleLayerIds.filter((id): id is string => typeof id === 'string'))],
      camera:
        camera && isCoordinatePair(camera.center) && isFiniteNumber(camera.zoom)
          ? {
              center: camera.center,
              zoom: Math.max(0, Math.min(22, camera.zoom)),
              bearing: isFiniteNumber(camera.bearing) ? camera.bearing : undefined,
              pitch: isFiniteNumber(camera.pitch) ? Math.max(0, Math.min(85, camera.pitch)) : undefined,
            }
          : undefined,
    })
  }
  return actions.length > 0 ? actions : undefined
}

function normalizeSceneComparison(value: unknown): ProjectSceneDef['comparison'] {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  if (
    typeof raw.leftLabel !== 'string' ||
    !raw.leftLabel.trim() ||
    typeof raw.rightLabel !== 'string' ||
    !raw.rightLabel.trim()
  )
    return undefined
  const ids = (value: unknown) =>
    Array.isArray(value)
      ? [...new Set(value.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))]
      : []
  const leftLayerIds = ids(raw.leftLayerIds)
  const rightLayerIds = ids(raw.rightLayerIds)
  if (!leftLayerIds.length || !rightLayerIds.length) return undefined
  return { leftLayerIds, rightLayerIds, leftLabel: raw.leftLabel, rightLabel: raw.rightLabel }
}

function isCoordinatePair(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 && isFiniteNumber(value[0]) && isFiniteNumber(value[1])
}

function isProjectDataUrl(value: unknown): value is string {
  return typeof value === 'string' && ((value.startsWith('/') && !value.startsWith('//')) || isHttpsUrl(value))
}

function normalizeStoryOptions(value: unknown): ProjectStoryOptionsDef {
  const raw = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  return {
    layout: raw.layout === 'scrolly' || raw.layout === 'slides' || raw.layout === 'sidecar' ? raw.layout : 'panel',
    sidecarVariant:
      raw.sidecarVariant === 'floating' || raw.sidecarVariant === 'slideshow' ? raw.sidecarVariant : 'docked',
    storyTheme: raw.storyTheme === 'ink' ? 'ink' : 'paper',
    storyCover: raw.storyCover !== false,
    chapterNavigation: raw.chapterNavigation !== false,
    sectionUrl: raw.sectionUrl === true,
    narrativeSide: raw.narrativeSide === 'right' ? 'right' : 'left',
    narrativeWidth: raw.narrativeWidth === 'large' ? 'large' : 'medium',
    sceneTransition: raw.sceneTransition === 'fly' || raw.sceneTransition === 'jump' ? raw.sceneTransition : 'ease',
    sceneTransitionMs: isFiniteNumber(raw.sceneTransitionMs)
      ? Math.max(0, Math.min(5000, Math.round(raw.sceneTransitionMs)))
      : 1150,
    mobileSheet: raw.mobileSheet === 'collapsed' || raw.mobileSheet === 'full' ? raw.mobileSheet : 'half',
    mobilePeekSceneText: raw.mobilePeekSceneText === true,
    mobilePeekTicker: raw.mobilePeekTicker === true,
    legendCollapsed: raw.legendCollapsed === 'always' || raw.legendCollapsed === 'never' ? raw.legendCollapsed : 'auto',
    mapControls: raw.mapControls === 'hidden' ? 'hidden' : 'auto',
    cameraFit: raw.cameraFit === 'off' ? 'off' : 'auto',
    slidesSwipeHint:
      raw.slidesSwipeHint === true || raw.slidesSwipeHint === 'fullscreen'
        ? 'fullscreen'
        : raw.slidesSwipeHint === 'pane'
          ? 'pane'
          : 'off',
  }
}

function normalizeStoryWorkspace(value: Record<string, unknown>): ProjectStoryWorkspaceDef | undefined {
  if (value.type !== 'story-map' || value.schema !== 'story-map-v1') return undefined
  const map = value.map as Record<string, unknown> | undefined
  if (!map || !isCoordinatePair(map.center) || !isFiniteNumber(map.zoom)) return undefined

  const layers = asArray(value.layers, (item): item is ProjectStoryLayerDef => {
    const layer = item as Partial<ProjectStoryLayerDef>
    const format = layer?.format ?? 'geojson'
    return (
      typeof layer?.id === 'string' &&
      isProjectDataUrl(layer.data) &&
      ['geojson', 'pmtiles', 'climate-grid'].includes(format) &&
      (format !== 'pmtiles' || typeof layer.sourceLayer === 'string') &&
      (format !== 'climate-grid' || isStoryClimate(layer.climate)) &&
      typeof layer.idProperty === 'string' &&
      typeof layer.labelProperty === 'string' &&
      typeof layer.fillColor === 'string' &&
      isFiniteNumber(layer.fillOpacity) &&
      typeof layer.lineColor === 'string' &&
      isFiniteNumber(layer.lineOpacity) &&
      isFiniteNumber(layer.lineWidth)
    )
  }).map((layer) => {
    const category = normalizeStoryCategory(layer.category)
    const attributes = layer.attributes
    const hasAttributes = Boolean(
      attributes &&
      isProjectDataUrl(attributes.data) &&
      typeof attributes.boundaryProperty === 'string' &&
      typeof attributes.attributeProperty === 'string',
    )
    return {
      ...layer,
      format: layer.format ?? ('geojson' as const),
      climate: layer.format === 'climate-grid' ? layer.climate : undefined,
      sourceLayer: layer.format === 'pmtiles' ? layer.sourceLayer : undefined,
      attributes: hasAttributes
        ? {
            data: attributes!.data,
            boundaryProperty: attributes!.boundaryProperty,
            attributeProperty: attributes!.attributeProperty,
            recordsProperty: typeof attributes!.recordsProperty === 'string' ? attributes!.recordsProperty : undefined,
          }
        : undefined,
      geometry: layer.geometry === 'point' ? ('point' as const) : ('polygon' as const),
      selectionTitleProperty:
        typeof layer.selectionTitleProperty === 'string' ? layer.selectionTitleProperty : undefined,
      selectionDetailProperty:
        typeof layer.selectionDetailProperty === 'string' ? layer.selectionDetailProperty : undefined,
      fillOpacity: Math.max(0, Math.min(1, layer.fillOpacity)),
      lineOpacity: Math.max(0, Math.min(1, layer.lineOpacity)),
      lineWidth: Math.max(0, layer.lineWidth),
      circleRadius: isFiniteNumber(layer.circleRadius) ? Math.max(1, layer.circleRadius) : undefined,
      category,
    }
  })

  const places = asArray(value.places, (item): item is ProjectStoryPlaceDef => {
    const place = item as Partial<ProjectStoryPlaceDef>
    return typeof place?.id === 'string' && typeof place.label === 'string' && isCoordinatePair(place.coordinates)
  })
  const rawDocument = value.document as Record<string, unknown> | undefined
  const document =
    ['arcgis-story-document-v1', 'pgmaps-editorial-v1'].includes(String(rawDocument?.schema)) &&
    isProjectDataUrl(rawDocument?.data)
      ? {
          schema: rawDocument!.schema as 'arcgis-story-document-v1' | 'pgmaps-editorial-v1',
          data: rawDocument!.data as string,
          basemap:
            rawDocument!.basemap === 'pgmaps'
              ? ('pgmaps' as const)
              : rawDocument!.basemap === 'pgmaps-dark'
                ? ('pgmaps-dark' as const)
                : ('source' as const),
        }
      : undefined
  if (rawDocument !== undefined && !document) return undefined
  if (layers.length === 0 && !document) return undefined

  const basemap = map.basemap
  return {
    type: value.type,
    schema: value.schema,
    map: {
      center: map.center,
      zoom: map.zoom,
      minZoom: isFiniteNumber(map.minZoom) ? map.minZoom : 3,
      maxZoom: isFiniteNumber(map.maxZoom) ? map.maxZoom : 14,
      basemap: basemap === 'light' || basemap === 'dark' ? basemap : 'auto',
    },
    accent: typeof value.accent === 'string' ? value.accent : '#0e7490',
    options: normalizeStoryOptions(value.options),
    document,
    layers,
    places,
  }
}

function isStoryClimate(value: unknown): value is ProjectStoryClimateDef {
  const c = value as Partial<ProjectStoryClimateDef> | null
  return Boolean(
    c &&
    typeof c.product === 'string' &&
    c.product.trim() &&
    typeof c.horizon === 'string' &&
    /^\d{4}-\d{4}$/.test(c.horizon) &&
    [null, 'p10', 'p50', 'p90'].includes(c.percentile as never) &&
    ['annual', 'spring', 'summer', 'autumn', 'winter'].includes(c.season ?? '') &&
    ['absolute', 'source-delta'].includes(c.measure ?? '') &&
    (c.measure === 'absolute'
      ? c.baseline === null
      : typeof c.baseline === 'string' && /^\d{4}-\d{4}$/.test(c.baseline)) &&
    Array.isArray(c.domain) &&
    c.domain.length === 2 &&
    c.domain.every(isFiniteNumber) &&
    c.domain[0] < c.domain[1] &&
    Array.isArray(c.colors) &&
    c.colors.length >= 2 &&
    c.colors.length <= 9 &&
    c.colors.every((color) => typeof color === 'string' && /^#[\da-f]{6}$/i.test(color)) &&
    (c.breaks === undefined ||
      (Array.isArray(c.breaks) &&
        c.breaks.length === c.colors.length - 1 &&
        c.breaks.every((edge, index) => isFiniteNumber(edge) && (index === 0 || edge > c.breaks![index - 1])))) &&
    typeof c.units === 'string' &&
    c.units.trim() &&
    (c.minZoom === undefined || (isFiniteNumber(c.minZoom) && c.minZoom >= 0 && c.minZoom <= 22)),
  )
}

function isLegendItem(item: unknown): item is { label: string; color: string } {
  const candidate = item as { label?: unknown; color?: unknown }
  return typeof candidate?.label === 'string' && typeof candidate?.color === 'string'
}

/** A scene legend entry keeps the layer it names, so the panel can list it under that layer. */
function normalizeSceneLegendItem(item: { label: string; color: string }): {
  label: string
  color: string
  layerId?: string
} {
  const layerId = (item as { layerId?: unknown }).layerId
  return typeof layerId === 'string' && layerId
    ? { label: item.label, color: item.color, layerId }
    : { label: item.label, color: item.color }
}

function isFileItem(item: unknown): item is { label: string; detail: string } {
  const candidate = item as { label?: unknown; detail?: unknown }
  return typeof candidate?.label === 'string' && typeof candidate?.detail === 'string'
}

function isLinkItem(item: unknown): item is { label: string; href: string } {
  const candidate = item as { label?: unknown; href?: unknown }
  return typeof candidate?.label === 'string' && typeof candidate?.href === 'string'
}

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function normalizeExplorerFeature(value: unknown): ProjectExplorerFeatureDef | null {
  if (typeof value !== 'object' || value === null) return null
  const candidate = value as Record<string, unknown>

  switch (candidate.type) {
    case 'summary-stats': {
      const items = asArray(candidate.items, (item): item is ProjectExplorerSummaryItemDef => {
        const entry = item as Record<string, unknown>
        return (
          ['records', 'locations', 'year-range'].includes(asString(entry.metric)) &&
          typeof entry.label === 'string' &&
          ['book-open', 'map-pin', 'calendar'].includes(asString(entry.icon))
        )
      })
      return items.length > 0 ? { type: 'summary-stats', items } : null
    }
    case 'timeline':
      return {
        type: 'timeline',
        title: asString(candidate.title, 'Timeline'),
        granularity: 'decade',
        showLabel: asString(candidate.showLabel, 'Show Timeline'),
        hideLabel: asString(candidate.hideLabel, 'Hide Timeline'),
      }
    case 'category-filter':
      return { type: 'category-filter', title: asString(candidate.title, 'Categories') }
    case 'aggregate-boundary':
      if (!isProjectDataUrl(candidate.data) || !asString(candidate.featureId).trim()) return null
      return {
        type: 'aggregate-boundary',
        title: asString(candidate.title, 'Regional boundary'),
        data: candidate.data,
        idProperty: asString(candidate.idProperty, 'id'),
        featureId: asString(candidate.featureId),
        description: asString(candidate.description),
      }
    case 'aggregate-records':
      return {
        type: 'aggregate-records',
        triggerTemplate: asString(candidate.triggerTemplate, '{count} records tagged to the whole region'),
        modalTitle: asString(candidate.modalTitle, 'Regional Records'),
        modalDescription: asString(
          candidate.modalDescription,
          '{count} records tagged to the region without a specific location',
        ),
      }
    case 'search': {
      const allowedFields = ['title', 'author', 'tags']
      const fields = asArray(candidate.fields, (item): item is 'title' | 'author' | 'tags' =>
        allowedFields.includes(asString(item)),
      )
      return {
        type: 'search',
        placeholder: asString(candidate.placeholder, 'Search…'),
        fields: fields.length > 0 ? fields : ['title', 'author', 'tags'],
      }
    }
    case 'ranked-list':
      return {
        type: 'ranked-list',
        title: asString(candidate.title, 'Locations'),
        limit: isFiniteNumber(candidate.limit) ? Math.max(1, Math.floor(candidate.limit)) : 30,
      }
    case 'map-legend':
      return {
        type: 'map-legend',
        title: asString(candidate.title, 'Legend'),
        description: asString(candidate.description),
      }
    case 'location-popup':
      return {
        type: 'location-popup',
        maxCategories: isFiniteNumber(candidate.maxCategories) ? Math.max(1, Math.floor(candidate.maxCategories)) : 5,
      }
    default:
      return null
  }
}

function normalizeExplorerData(value: unknown): ProjectMapExplorerWorkspaceDef['data'] | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const data = value as Record<string, unknown>
  const categories = asArray(data.categories, (item): item is ProjectExplorerCategoryDef => {
    const entry = item as Partial<ProjectExplorerCategoryDef>
    return typeof entry?.id === 'string' && typeof entry.label === 'string' && typeof entry.color === 'string'
  })
  if (categories.length === 0) return undefined
  const aggregateLocationIds = asArray(data.aggregateLocationIds, (item): item is string => typeof item === 'string')

  if (data.adapter === 'geojson-points-v1') {
    const url = data.url
    if (!(typeof url === 'string' && url.startsWith('/data/')) && !isHttpsUrl(url)) return undefined
    return { adapter: data.adapter, url, categories, aggregateLocationIds }
  }
  if (data.adapter !== 'research-records-v1' || !isHttpsUrl(data.baseUrl)) return undefined
  const files = data.files as Record<string, unknown> | undefined
  return {
    adapter: data.adapter,
    baseUrl: data.baseUrl.endsWith('/') ? data.baseUrl : `${data.baseUrl}/`,
    files: {
      overview: asString(files?.overview, 'overview.json'),
      records: asString(files?.records, 'records.json'),
      locations: asString(files?.locations, 'locations.json'),
      timeline: asString(files?.timeline, 'timeline.json'),
    },
    categories,
    aggregateLocationIds,
  }
}

function normalizeWorkspace(value: unknown): ProjectWorkspaceDef | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const candidate = value as Record<string, unknown>
  if (candidate.type === 'linked-maps') {
    const { schema, data, initial } = candidate
    if (
      schema !== 'linked-maps-v1' ||
      typeof data !== 'string' ||
      !/^\/data\/linked-maps\/[a-z0-9-]+\.json(?:\.gz)?$/.test(data) ||
      !Array.isArray(initial) ||
      initial.length === 0 ||
      initial.length > 16 ||
      !initial.every((id) => typeof id === 'string' && /^[a-z0-9-]+$/.test(id)) ||
      new Set(initial).size !== initial.length
    )
      return undefined
    return { type: 'linked-maps', schema, data, initial }
  }
  const storyWorkspace = normalizeStoryWorkspace(candidate)
  if (storyWorkspace) return storyWorkspace
  if (candidate.type === 'area-explorer') return normalizeAreaExplorerWorkspace(candidate)
  if (candidate.type !== 'map-explorer' || candidate.schema !== 'map-explorer-v1') return undefined

  const data = normalizeExplorerData(candidate.data)
  if (!data) return undefined
  const map = candidate.map as Record<string, unknown> | undefined
  const labels = candidate.labels as Record<string, unknown> | undefined
  const center = map?.center
  if (
    !Array.isArray(center) ||
    center.length !== 2 ||
    !isFiniteNumber(center[0]) ||
    !isFiniteNumber(center[1]) ||
    !isFiniteNumber(map?.zoom)
  ) {
    return undefined
  }

  const features = Array.isArray(candidate.features)
    ? candidate.features
        .map(normalizeExplorerFeature)
        .filter((item): item is ProjectExplorerFeatureDef => item !== null)
    : []
  if (features.length === 0) return undefined

  return {
    type: candidate.type,
    schema: candidate.schema,
    data,
    map: {
      center: [center[0], center[1]],
      zoom: map.zoom,
      minZoom: isFiniteNumber(map.minZoom) ? map.minZoom : 4,
      maxZoom: isFiniteNumber(map.maxZoom) ? map.maxZoom : 15,
    },
    labels: {
      recordSingular: asString(labels?.recordSingular, 'record'),
      recordPlural: asString(labels?.recordPlural, 'records'),
      locationSingular: asString(labels?.locationSingular, 'location'),
      locationPlural: asString(labels?.locationPlural, 'locations'),
      yearPlural: asString(labels?.yearPlural, 'years'),
      loading: asString(labels?.loading, 'Loading data…'),
      unavailable: asString(labels?.unavailable, 'Data unavailable'),
    },
    features,
  }
}

/** Accepts a parsed JSON value and returns a well-formed package, or null if it isn't one. */
export function normalizeProjectPackage(raw: unknown): ProjectPackage | null {
  if (typeof raw !== 'object' || raw === null) return null
  const candidate = raw as Record<string, unknown>
  const slug = asString(candidate.slug).trim()
  const title = asString(candidate.title).trim()
  if (!slug || !title) return null

  const kind = PROJECT_KINDS.includes(candidate.kind as ProjectKind) ? (candidate.kind as ProjectKind) : 'index-preset'
  const theme = PROJECT_THEMES.includes(candidate.theme as ProjectTheme) ? (candidate.theme as ProjectTheme) : 'slate'

  const image = candidate.image as { src?: unknown; alt?: unknown } | undefined
  const lab = candidate.lab as ProjectLabRecipe | undefined
  const hasLab =
    typeof lab === 'object' &&
    lab !== null &&
    typeof lab.boundarySource === 'string' &&
    typeof lab.boundaryLevel === 'string' &&
    typeof lab.weights === 'object' &&
    lab.weights !== null

  const globeMap = normalizeGlobeMap(candidate.globeMap)
  if (candidate.globeMap !== undefined && !globeMap) return null
  const portalMap = candidate.portalMap as ProjectPortalMapDef | undefined
  const hasPortalMap =
    typeof portalMap === 'object' &&
    portalMap !== null &&
    typeof portalMap.endpoint === 'string' &&
    Array.isArray(portalMap.bounds) &&
    Array.isArray(portalMap.rasterLayers) &&
    portalMap.rasterLayers.every(
      (layer) =>
        typeof layer?.id === 'string' &&
        typeof layer.layerName === 'string' &&
        (layer.vectorManifest === undefined ||
          (typeof layer.vectorManifest === 'string' && layer.vectorManifest.trim().length > 0)),
    )

  return {
    version: 1,
    slug,
    title,
    kind,
    theme,
    owner: asString(candidate.owner, 'PGMaps'),
    created: typeof candidate.created === 'string' ? candidate.created : undefined,
    updated: asString(candidate.updated, '—'),
    region: asString(candidate.region, 'Prince George'),
    status: asString(candidate.status, 'Draft'),
    summary: asString(candidate.summary),
    sourceNote: asString(candidate.sourceNote),
    angledLegendLabels: typeof candidate.angledLegendLabels === 'boolean' ? candidate.angledLegendLabels : undefined,
    details: asArray(candidate.details, (item): item is string => typeof item === 'string'),
    image: typeof image?.src === 'string' ? { src: image.src, alt: asString(image.alt, title) } : undefined,
    links: asArray(candidate.links, isLinkItem),
    catalogMetrics: asArray(candidate.catalogMetrics, isLabeledValue),
    layers: asArray(candidate.layers, isLayerDef),
    legend: asArray(candidate.legend, isLegendItem),
    scenes: Array.isArray(candidate.scenes)
      ? candidate.scenes.map(normalizeSceneDef).filter((scene): scene is ProjectSceneDef => scene !== null)
      : [],
    files: asArray(candidate.files, isFileItem),
    lab: hasLab ? lab : undefined,
    globeMap,
    portalMap: hasPortalMap ? portalMap : undefined,
    workspace: normalizeWorkspace(candidate.workspace),
    local: candidate.local === true,
  }
}

type ProjectManifestEntry = {
  file: string
  revision?: string
  /** Catalog metadata embedded by generate-project-index.mjs (newer indexes). */
  catalog?: Record<string, unknown>
}

let manifestPromise: Promise<ProjectManifestEntry[]> | null = null
/** Full-package fetches, keyed by file — a project page fetches exactly one. */
const packagePromises = new Map<string, Promise<ProjectPackage | null>>()

async function loadProjectManifest(): Promise<ProjectManifestEntry[]> {
  manifestPromise ??= (async () => {
    const requestToken = Date.now().toString(36)
    const manifestUrl = new URL(withBase(MANIFEST_URL), window.location.href)
    manifestUrl.searchParams.set('_project_index', requestToken)
    const manifestResponse = await fetch(manifestUrl, { cache: 'no-store' })
    if (!manifestResponse.ok) throw new Error(`Project manifest failed to load (${manifestResponse.status})`)
    const manifest = (await manifestResponse.json()) as { projects?: unknown }
    if (!Array.isArray(manifest.projects)) return []
    return manifest.projects.flatMap((entry): ProjectManifestEntry[] => {
      if (typeof entry === 'string') return [{ file: entry }]
      if (!entry || typeof entry !== 'object') return []
      const candidate = entry as { file?: unknown; revision?: unknown; catalog?: unknown }
      if (typeof candidate.file !== 'string') return []
      return [
        {
          file: candidate.file,
          revision: typeof candidate.revision === 'string' ? candidate.revision : undefined,
          catalog:
            candidate.catalog && typeof candidate.catalog === 'object'
              ? (candidate.catalog as Record<string, unknown>)
              : undefined,
        },
      ]
    })
  })()
  try {
    return await manifestPromise
  } catch (error) {
    // Don't cache a failed fetch — a retry (e.g. after a flaky reload) should refetch.
    manifestPromise = null
    throw error
  }
}

function fetchStaticProjectPackage(entry: ProjectManifestEntry): Promise<ProjectPackage | null> {
  let pending = packagePromises.get(entry.file)
  if (!pending) {
    pending = (async () => {
      try {
        const projectUrl = new URL(withBase(`/data/projects/${entry.file}`), window.location.href)
        projectUrl.searchParams.set('v', entry.revision ?? Date.now().toString(36))
        const response = await fetch(projectUrl)
        if (!response.ok) return null
        return normalizeProjectPackage(await response.json())
      } catch {
        return null
      }
    })()
    packagePromises.set(entry.file, pending)
  }
  return pending
}

function catalogEntryToSummary(entry: ProjectManifestEntry): ProjectPackage | null {
  if (!entry.catalog) return null
  const pkg = normalizeProjectPackage(entry.catalog)
  if (!pkg) return null
  const counts = entry.catalog as { layerCount?: unknown; sceneCount?: unknown }
  return {
    ...pkg,
    catalogCounts: {
      layers: typeof counts.layerCount === 'number' ? counts.layerCount : pkg.layers.length,
      scenes: typeof counts.sceneCount === 'number' ? counts.sceneCount : pkg.scenes.length,
    },
  }
}

/**
 * Catalog listing without the fan-out: summaries come straight from the
 * manifest's embedded metadata, so no per-project files are fetched. Entries
 * from an older index without metadata fall back to fetching their package.
 */
export async function loadProjectCatalogSummaries(): Promise<ProjectPackage[]> {
  const entries = await loadProjectManifest()
  const summaries = await Promise.all(
    entries.map(async (entry) => catalogEntryToSummary(entry) ?? (await fetchStaticProjectPackage(entry))),
  )
  return summaries.filter((pkg): pkg is ProjectPackage => pkg !== null)
}

export async function loadStaticProjectPackages(): Promise<ProjectPackage[]> {
  const entries = await loadProjectManifest()
  const packages = await Promise.all(entries.map(fetchStaticProjectPackage))
  return packages.filter((pkg): pkg is ProjectPackage => pkg !== null)
}

/** Schema and legacy storage key stay host-owned; transport/storage behavior is shared. */
export const projectPackageCodec = createProjectCodec<ProjectPackage>(
  (value) => {
    const project = normalizeProjectPackage(value)
    if (!project) throw new Error('The file is not a PGMaps project package.')
    return project
  },
  {
    id: (project) => project.slug,
    prepareExport: (project) => {
      const clean = { ...project }
      delete clean.local
      return clean
    },
  },
)
function localProjectStore() {
  return createProjectCollectionStore(
    projectPackageCodec,
    {
      getItem: (key) => window.localStorage.getItem(key),
      setItem: (key, value) => window.localStorage.setItem(key, value),
    },
    LOCAL_STORAGE_KEY,
    { limit: MAX_LOCAL_PROJECTS },
  )
}
/** Async adapter for callers using the reusable repository ports. Storage failures reject. */
export function createLocalProjectRepository(): ProjectRepository<ProjectPackage> {
  const repository = createProjectRepository(projectPackageCodec, localProjectStore())
  return { ...repository, save: (project, options) => repository.save({ ...project, local: true }, options) }
}
export function loadLocalProjectPackages(): ProjectPackage[] {
  try {
    return localProjectStore()
      .read()
      .map((project) => ({ ...project, local: true }))
  } catch {
    return []
  }
}
function persistLocalProjectPackages(packages: ProjectPackage[]): ProjectPackage[] {
  const trimmed = packages.slice(0, MAX_LOCAL_PROJECTS)
  try {
    return localProjectStore().write(trimmed)
  } catch {
    // Preserve the legacy session-only fallback for synchronous PGMaps imports.
    return trimmed
  }
}

export function saveLocalProjectPackage(pkg: ProjectPackage): ProjectPackage[] {
  const entry = { ...pkg, local: true }
  const existing = loadLocalProjectPackages().filter((candidate) => candidate.slug !== entry.slug)
  return persistLocalProjectPackages([entry, ...existing])
}

export function removeLocalProjectPackage(slug: string): ProjectPackage[] {
  return persistLocalProjectPackages(loadLocalProjectPackages().filter((pkg) => pkg.slug !== slug))
}

export async function findProjectPackageBySlug(slug: string): Promise<ProjectPackage | null> {
  const local = loadLocalProjectPackages().find((pkg) => pkg.slug === slug)
  if (local) return local
  try {
    const entries = await loadProjectManifest()
    const entry = entries.find((candidate) => candidate.catalog?.slug === slug)
    if (entry) return fetchStaticProjectPackage(entry)
    // Older index without embedded metadata: no slug→file mapping, so resolve
    // the slug the expensive way.
    const packages = await loadStaticProjectPackages()
    return packages.find((pkg) => pkg.slug === slug) ?? null
  } catch {
    return null
  }
}

function clampWeight(value: number): number {
  return Math.max(-100, Math.min(100, Math.round(value)))
}

/** Expands a package's sparse weight map into the full SCORE_METRICS-ordered map. */
export function projectLabWeights(recipe: ProjectLabRecipe): ScoreMetricWeightMap {
  const weights = {} as ScoreMetricWeightMap
  for (const metric of SCORE_METRICS) {
    const value = recipe.weights[metric.key]
    weights[metric.key] = typeof value === 'number' && Number.isFinite(value) ? clampWeight(value) : 0
  }
  return weights
}

/**
 * Builds the Index Lab search params for a package's recipe. The lab hydrates its full
 * control state from these at mount, and the `project` param lets it pin the package as
 * the comparison baseline.
 */
export function buildProjectLabParams(pkg: ProjectPackage): URLSearchParams | null {
  if (!pkg.lab) return null
  const weights = projectLabWeights(pkg.lab)
  const params = new URLSearchParams()
  params.set('src', pkg.lab.boundarySource)
  params.set('level', pkg.lab.boundaryLevel)
  params.set('w', encodeWeightsToParams(weights))
  const dataSources = getScoreDataSourcesForWeights(weights)
  if (dataSources.length) params.set('ds', dataSources.join(','))
  if (pkg.lab.normalization) params.set('norm', pkg.lab.normalization)
  if (pkg.lab.aggregation) params.set('agg', pkg.lab.aggregation)
  if (pkg.lab.missingData) params.set('missing', pkg.lab.missingData)
  if (typeof pkg.lab.sensitivity === 'boolean') params.set('sens', pkg.lab.sensitivity ? 'on' : 'off')
  if (pkg.lab.visualOutput) params.set('vis', pkg.lab.visualOutput)
  if (pkg.lab.mapColorScale) params.set('cscale', pkg.lab.mapColorScale)
  if (pkg.lab.paletteOverride) params.set('pal', pkg.lab.paletteOverride)
  if (pkg.lab.mapSurface) params.set('surface', pkg.lab.mapSurface)
  const surfaceToken = encodeWalkabilitySurfaceTuning(walkabilitySurfaceTuningFor(pkg.lab.walkabilitySurface))
  if (surfaceToken) params.set('wsurf', surfaceToken)
  if (pkg.lab.selectedNetworks === 'all') {
    params.set('networks', 'all')
  } else if (Array.isArray(pkg.lab.selectedNetworks) && pkg.lab.selectedNetworks.length > 0) {
    params.set('networks', pkg.lab.selectedNetworks.join(','))
  }
  if (typeof pkg.lab.accessThreshold?.minimumAccess === 'number') {
    params.set('accessMin', String(pkg.lab.accessThreshold.minimumAccess))
  }
  if (typeof pkg.lab.accessThreshold?.minimumHits === 'number') {
    params.set('accessHits', String(pkg.lab.accessThreshold.minimumHits))
  }
  if (pkg.lab.healthyPlanPriority?.demographicMetric) {
    params.set('hpDemo', pkg.lab.healthyPlanPriority.demographicMetric)
  }
  if (pkg.lab.healthyPlanPriority?.environmentMetric) {
    params.set('hpEnv', pkg.lab.healthyPlanPriority.environmentMetric)
  }
  const bcWeights = pkg.lab.bcEnviroScreenComponentWeights
  if (typeof bcWeights?.exposures === 'number') params.set('bcExp', String(bcWeights.exposures))
  if (typeof bcWeights?.environmentalEffects === 'number') params.set('bcEff', String(bcWeights.environmentalEffects))
  if (typeof bcWeights?.sensitivePopulations === 'number') params.set('bcSens', String(bcWeights.sensitivePopulations))
  if (typeof bcWeights?.socioeconomicFactors === 'number') params.set('bcSoc', String(bcWeights.socioeconomicFactors))
  if (pkg.lab.bcEnviroScreenFormula) {
    params.set('bcFormulaMode', pkg.lab.bcEnviroScreenFormula.mode)
    if (pkg.lab.bcEnviroScreenFormula.mode === 'custom') {
      params.set('bcFormula', pkg.lab.bcEnviroScreenFormula.expression)
    }
  }
  const climateHealth = pkg.lab.climateHealth
  if (climateHealth?.region) params.set('chRegion', climateHealth.region)
  if (typeof climateHealth?.categoryWeights?.exposure === 'number') {
    params.set('chExp', String(climateHealth.categoryWeights.exposure))
  }
  if (typeof climateHealth?.categoryWeights?.sensitivity === 'number') {
    params.set('chSens', String(climateHealth.categoryWeights.sensitivity))
  }
  if (typeof climateHealth?.categoryWeights?.adaptiveCapacity === 'number') {
    params.set('chAc', String(climateHealth.categoryWeights.adaptiveCapacity))
  }
  params.set('project', pkg.slug)
  return params
}

export function buildProjectLabUrl(pkg: ProjectPackage): string | null {
  const params = buildProjectLabParams(pkg)
  return params ? `/score-builder?${params.toString()}` : null
}

/** Human-readable weight bars derived from the recipe, for the project side panels. */
export function projectRecipeBars(pkg: ProjectPackage): Array<{ label: string; value: number; tone: string }> {
  if (!pkg.lab) return []
  return SCORE_METRICS.filter((metric) => (pkg.lab!.weights[metric.key] ?? 0) !== 0)
    .map((metric) => {
      const value = clampWeight(pkg.lab!.weights[metric.key] ?? 0)
      return {
        label: metric.label,
        value,
        tone: value > 0 ? 'bg-orange-500' : 'bg-emerald-600',
      }
    })
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
}

function shareBoundaryLevel(share: ScoreBuilderShareState): string {
  switch (share.boundarySource) {
    case 'economicRegion':
      return 'economicRegion'
    case 'bcHealth':
      return share.healthBoundaryLevel
    case 'cityCommunity':
      return share.communityBoundaryLevel ?? 'communityPolygon'
    case 'cityPG':
      return share.cityBoundaryLevel ?? 'elementarySchoolCatchment'
    case 'regionalDistrict':
      return share.regionalDistrictBoundaryLevel ?? 'regionalDistrict'
    case 'bcMunicipality':
      return share.municipalityBoundaryLevel ?? 'municipality'
    case 'watershed':
      return share.watershedBoundaryLevel ?? 'watershedGroup'
    case 'bcDrainage':
      return share.drainageBoundaryLevel ?? 'oceanDrainageArea'
    case 'bcWildfire':
      return share.fireZoneBoundaryLevel ?? 'fireCentre'
    default:
      return share.censusBoundaryLevel
  }
}

function slugify(label: string): string {
  const base = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  const suffix = Math.random().toString(36).slice(2, 6)
  return `${base || 'custom-index'}-${suffix}`
}

/** Promotes the lab's current share state into a portable project package. */
export function buildProjectPackageFromShareState(
  share: ScoreBuilderShareState,
  label: string,
  description?: string,
): ProjectPackage {
  const nonZeroWeights = Object.fromEntries(
    Object.entries(share.weights).filter(
      ([key, value]) => typeof value === 'number' && value !== 0 && SCORE_METRICS.some((metric) => metric.key === key),
    ),
  ) as Record<string, number>
  const matchingPreset = SCORE_PRESETS.find((preset) => {
    return SCORE_METRICS.every((metric) => (preset.weights[metric.key] ?? 0) === (share.weights[metric.key] ?? 0))
  })
  const boundaryLevel = shareBoundaryLevel(share)
  const hasCustomMetrics = (share.customMetricRecipes?.length ?? 0) > 0

  return {
    version: 1,
    slug: slugify(label),
    title: label,
    kind: 'index-preset',
    theme: 'slate',
    owner: 'Local export',
    updated: new Date().toISOString().slice(0, 10),
    region: 'Prince George',
    status: 'Draft',
    summary: description || 'Custom index exported from the PGMaps Index Lab.',
    sourceNote: hasCustomMetrics
      ? 'Exported from Index Lab. Custom uploaded metrics are not portable and were left out of the recipe.'
      : 'Exported from Index Lab with the full weight, boundary, and method configuration.',
    catalogMetrics: [
      { label: 'Boundary', value: boundaryLevel.toUpperCase() },
      { label: 'Metrics', value: String(Object.keys(nonZeroWeights).length) },
      { label: 'Lab', value: 'Yes' },
    ],
    layers: [
      { id: 'base', label: 'Muted streets', type: 'base', checked: true, locked: true },
      { id: 'score-surface', label: 'Score surface', type: 'raster', checked: true, role: 'score' },
      { id: 'points', label: 'Facility points', type: 'point', checked: true, role: 'points' },
    ],
    legend: [
      { label: 'Lower score', color: '#dbeafe' },
      { label: 'Mid score', color: '#fde68a' },
      { label: 'Higher score', color: '#fb923c' },
      { label: 'Highest score', color: '#b91c1c' },
    ],
    scenes: [
      {
        label: 'Overview',
        title: 'Scored regions',
        text: 'The exported index scored across the selected boundary level.',
        focus: 'Score surface',
        visibleLayerIds: ['base', 'score-surface', 'points'],
      },
      {
        label: 'Recipe',
        title: 'Editable recipe',
        text: 'Open the package in Index Lab to adjust weights, boundary level, and method settings.',
        focus: 'Index Lab handoff',
        visibleLayerIds: ['base', 'score-surface'],
      },
    ],
    files: [{ label: 'Project package', detail: 'Recipe, layers, scenes, and notes' }],
    lab: {
      presetKey: matchingPreset?.key,
      boundarySource: share.boundarySource,
      boundaryLevel,
      weights: nonZeroWeights,
      normalization: share.methodSettings?.normalization,
      aggregation: share.methodSettings?.aggregation,
      missingData: share.methodSettings?.missingData,
      sensitivity: share.methodSettings?.sensitivity,
      visualOutput: share.methodSettings?.visualOutput,
      mapColorScale: share.methodSettings?.mapColorScale,
      paletteOverride: share.methodSettings?.paletteOverride ?? undefined,
      mapSurface: share.mapSurface,
      selectedNetworks: share.selectedNetworks,
      accessThreshold: share.methodSettings?.accessThreshold,
      healthyPlanPriority: share.methodSettings?.healthyPlanPriority,
      bcEnviroScreenComponentWeights: share.methodSettings?.bcEnviroScreenComponentWeights,
      bcEnviroScreenFormula: share.methodSettings?.bcEnviroScreenFormula,
      climateHealth:
        share.methodSettings?.aggregation === 'climateHealthCategories'
          ? share.methodSettings.climateHealth
          : undefined,
    },
  }
}

export function downloadProjectPackage(pkg: ProjectPackage): void {
  downloadProjectJson(exportProjectJson(pkg, projectPackageCodec))
}

export async function importProjectPackageFile(file: File): Promise<ProjectPackage> {
  const pkg = parseProjectJson(await file.text(), projectPackageCodec)
  saveLocalProjectPackage(pkg)
  return { ...pkg, local: true }
}
