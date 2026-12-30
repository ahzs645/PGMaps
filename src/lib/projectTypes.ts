import type { StoryLanguages } from '@pgmaps/geo-toolkit/stories/storyLanguage'
import type { ProjectStoryWorkspaceDef, ProjectSceneDef } from '@pgmaps/geo-toolkit/projects/storyTypes'
import type { ScoreMethodSettings } from '@/maps/scorebuilder/types'
import type { WalkabilitySurfaceModel } from '@/maps/scorebuilder/lib/walkabilitySurface'
import type { ProjectAreaExplorerWorkspaceDef } from './projectAreaExplorer'
import type { ProjectGlobeMap } from './mapApps/projectMaps'

/**
 * Serializable "project package" shared by the dev projects catalog, the project
 * workspace, and the Index Lab. Static packages live in public/data/projects/*.json;
 * user-imported and lab-exported packages persist in localStorage with `local: true`.
 */
export const RESEARCH_MAPS = ['bc-power', 'fallout', 'msp', 'climate-vulnerability', 'wait-times'] as const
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

export type ProjectExplorerSummaryMetric = 'records' | 'locations' | 'year-range' | 'groups'
export type ProjectExplorerSummaryIcon = 'book-open' | 'map-pin' | 'calendar' | 'globe'
export interface ProjectExplorerSummaryItemDef {
  metric: ProjectExplorerSummaryMetric
  label: string
  icon: ProjectExplorerSummaryIcon
}

export type ExplorerLineOverlay = {
  id: string
  label: string
  color: string
  credit: string
  visible: boolean
} & (
  | { format: 'geojson'; data: string }
  | { format: 'vector'; tiles: string; sourceLayer: string; minimum: { field: string; value: number } }
)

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
  | { type: 'line-overlays'; title: string; layers: ExplorerLineOverlay[] }
  | { type: 'point-table'; title: string; limit: number; groupLabel: string }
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
    | { adapter: 'iea-hubs-v1'; baseUrl: string; files: { records: string } }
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

export interface ProjectPackage extends StoryLanguages {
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
  /** Built-in research maps with controls specific to their source data. */
  researchMap?: (typeof RESEARCH_MAPS)[number]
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
