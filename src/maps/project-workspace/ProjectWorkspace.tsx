import { LegendList } from '@/components/ui/legend-list'
import * as plots from '@/lib/plotExport'
import { FigureMenu } from '@/components/FigureMenu'
import { buildPortalWmsTileUrl } from '@/lib/mapApps/projectMaps'
import {
  changeProjectLayer,
  checkedProjectLayers,
  initialPortalOpacity,
  portalOpacity,
  portalStack,
} from '@/lib/mapApps/projectPortal'
import NativeEditorialStory from '@/maps/project-story/editorial/NativeEditorialStory'
import {
  BookOpen,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  FileText,
  FolderKanban,
  FolderOpen,
  Footprints,
  Layers,
  Map as MapIcon,
  PanelRight,
  Settings2,
  SlidersHorizontal,
} from 'lucide-react'
import { lazy, useCallback, useEffect, useId, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import {
  DESKTOP_SIDEBAR_MAX_WIDTH,
  DESKTOP_SIDEBAR_MIN_WIDTH,
  MapSectionLayout,
} from '@/components/layout/MapSectionLayout'
import { ProjectBackButton } from '@/components/projects/ProjectBackButton'
import { ProjectHeader } from '@/components/projects/ProjectHeader'
import { Button } from '@/components/ui/button'
import { MapMarker, MapPopup, MarkerContent, MarkerTooltip, Map as PgMap } from '@/components/ui/map'
import { MapPopupCard } from '@/components/ui/map-popup-card'
import type { CategoricalRasterStatus } from '@/components/ui/map-categorical-raster'
import { MapFillLayer, MapRasterLayer } from '@/components/ui/map-layers'
import { LegendItem, MapGradientLegendItem, MapLegendPanel } from '@/components/ui/map-panels'
import { Slider } from '@/components/ui/slider'
import { StatGroup } from '@/components/ui/stat-group'
import { TabBar, type TabOption } from '@/components/ui/tab-bar'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useIsMobile } from '@/hooks/useIsMobile'
import { fetchJson } from '@/lib/fetchJson'
import {
  buildProjectLabUrl,
  projectRecipeBars,
  type ProjectLayerDef,
  type ProjectPackage,
  type ProjectPortalContextLayerDef,
  type ProjectPortalMapDef,
  type ProjectPortalRasterLayerDef,
} from '@/lib/projectPackages'
import { useLoadedProjectWebMCP } from '@/lib/projectWebMCP'
import { cn } from '@/lib/utils'
const ProjectLinkedMaps = lazy(() => import('@/maps/project-linked/ProjectLinkedMaps'))
const ProjectMapExplorer = lazy(() =>
  import('@/maps/project-explorer/ProjectMapExplorer').then((m) => ({ default: m.ProjectMapExplorer })),
)
const ProjectAreaExplorer = lazy(() =>
  import('@/maps/project-areas/ProjectAreaExplorer').then((m) => ({ default: m.ProjectAreaExplorer })),
)
const EditorialStory = lazy(() => import('@/maps/project-story/editorial/EditorialStory'))
const ProjectStoryMap = lazy(() =>
  import('@/maps/project-story/ProjectStoryMap').then((m) => ({ default: m.ProjectStoryMap })),
)
const ProjectScoreMapPreview = lazy(() =>
  import('@/maps/scorebuilder/ProjectScoreMapPreview').then((m) => ({ default: m.ProjectScoreMapPreview })),
)

import { KIND_LABELS, iconClass, scenesAddToLayers } from './projectPresentation'
import {
  ProjectPortalVectorAnchor,
  ProjectPortalVectorStack,
  ProjectPortalVectorLayer,
  ProjectPortalVectorLegend,
  type ProjectVectorPick,
} from './ProjectPortalVectorLayer'
import { withBase } from '@/lib/dataUrl'
const ProjectGlobe = lazy(() => import('./ProjectGlobe'))
const ClimateVulnerability = lazy(() => import('./ClimateVulnerability'))
const EmergencyWaitTimes = lazy(() => import('./wait-times/EmergencyWaitTimes'))
const SurgerySpecialists = lazy(() => import('./wait-times/SurgerySpecialists'))
const BcPower = lazy(() => import('./bc-power/BcPower'))
const FalloutSites = lazy(() => import('./FalloutSites'))
const MspFacilityPayments = lazy(() => import('./MspFacilityPayments'))

type ControllerTab = 'layers' | 'project' | 'factors'
const CONTROLLER_TABS: readonly TabOption<ControllerTab>[] = [
  { value: 'layers', label: 'Layers' },
  { value: 'project', label: 'Project' },
]
const CONTROLLER_TABS_WITH_FACTORS: readonly TabOption<ControllerTab>[] = [
  ...CONTROLLER_TABS,
  { value: 'factors', label: 'Factors' },
]

/** The walkability factor controls a score package's map offers, as the preview reports them. */
interface ProjectFactors {
  available: boolean
  model: string
}

/** Heading over the factor controls, which the map preview portals in below it. */
function FactorsSection({ model, hostRef }: { model: string; hostRef: (element: HTMLDivElement | null) => void }) {
  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <Footprints className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
        <div className="min-w-0">
          <div className="text-sm font-semibold text-foreground">Walkability MI factors</div>
          <div className="truncate text-xs text-muted-foreground">{model}</div>
        </div>
      </div>
      <div ref={hostRef} />
    </div>
  )
}

const HEALTH_AUTHORITY_BOUNDARIES_URL = withBase('/data/boundaries/BCMoH/simplified/health_authorities.json')
const NORTHERN_HEALTH_FILTER = ['==', ['get', 'HLTH_AUTHORITY_NAME'], 'Northern']

function buildPortalWmsLegendUrl(portal: ProjectPortalMapDef, layerName: string, mapPath?: string) {
  const params = new URLSearchParams({
    MAP: mapPath ?? portal.defaultMapPath,
    SERVICE: 'WMS',
    VERSION: '1.1.1',
    REQUEST: 'GetLegendGraphic',
    LAYER: layerName,
    FORMAT: 'image/png',
    STYLE: 'default',
  })
  return `${portal.endpoint}?${params.toString()}`
}

function ProjectPortalPointLayer({ layer }: { layer: ProjectPortalContextLayerDef }) {
  const [collection, setCollection] = useState<GeoJSON.FeatureCollection<GeoJSON.Point> | null>(null)

  useEffect(() => {
    if (!layer.data) return
    const controller = new AbortController()
    fetchJson<GeoJSON.FeatureCollection<GeoJSON.Point>>(layer.data, controller.signal)
      .then(setCollection)
      .catch(() => setCollection(null))
    return () => controller.abort()
  }, [layer.data])

  if (!collection) return null

  return collection.features.map((feature, index) => {
    const [longitude, latitude] = feature.geometry.coordinates
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return null
    const properties = feature.properties ?? {}
    const label = String(properties[layer.labelProperty ?? 'name'] ?? 'Hospital')
    const key = String(properties[layer.idProperty ?? 'id'] ?? feature.id ?? index)

    return (
      <MapMarker key={key} longitude={longitude} latitude={latitude} anchor="center">
        <MarkerContent>
          <div className="flex size-8 items-center justify-center drop-shadow-md" aria-label={label}>
            <img src={layer.icon} alt="" className="size-8" />
          </div>
        </MarkerContent>
        <MarkerTooltip className="px-2 py-1 text-xs font-semibold">{label}</MarkerTooltip>
      </MapMarker>
    )
  })
}

function layerIcon(layer: ProjectLayerDef) {
  if (layer.type === 'raster') return <MapIcon className="h-3.5 w-3.5" />
  if (layer.type === 'boundary') return <PanelRight className="h-3.5 w-3.5" />
  if (layer.type === 'point') return <FolderOpen className="h-3.5 w-3.5" />
  if (layer.type === 'line') return <SlidersHorizontal className="h-3.5 w-3.5" />
  return <Layers className="h-3.5 w-3.5" />
}

function ProjectPortalMapPreview({
  project,
  portal,
  visibleLayerIds,
  rasterOpacity,
  className,
}: {
  project: ProjectPackage
  portal: ProjectPortalMapDef
  visibleLayerIds: Set<string>
  rasterOpacity: number
  className?: string
}) {
  const { rasters: activeRasterLayers, context: activeContextLayers, top } = portalStack(portal, visibleLayerIds)
  const activeRasterLayer = top ?? null
  const showLocalBoundary = Boolean(portal.localBoundaryLayerId) && visibleLayerIds.has(portal.localBoundaryLayerId!)
  const [vectorAttempt, setVectorAttempt] = useState(0)
  const vectorAnchor = `portal-climate-${useId().replace(/:/g, '')}`
  const [vectorStatuses, setVectorStatuses] = useState<Record<string, CategoricalRasterStatus>>({})
  const [vectorPick, setVectorPick] = useState<ProjectVectorPick | null>(null)
  const onVectorStatus = useCallback((id: string, status: CategoricalRasterStatus) => {
    setVectorStatuses((previous) =>
      previous[id]?.state === status.state && previous[id]?.message === status.message
        ? previous
        : { ...previous, [id]: status },
    )
  }, [])

  return (
    <div className={cn('relative overflow-hidden bg-slate-100 dark:bg-slate-950', className)}>
      <PgMap
        className="h-full w-full"
        center={portal.center}
        zoom={portal.zoom}
        minZoom={3}
        maxZoom={11}
        showStyleLoadingOverlay={false}
      >
        <ProjectPortalVectorAnchor id={vectorAnchor} />
        <ProjectPortalVectorStack
          layerIds={activeRasterLayers.filter((layer) => layer.vectorManifest).map((layer) => layer.id)}
        >
          {activeRasterLayers.map((layer) =>
            layer.vectorManifest ? (
              <ProjectPortalVectorLayer
                key={`${layer.id}-${vectorAttempt}`}
                layer={layer}
                opacity={rasterOpacity / 100}
                onStatus={onVectorStatus}
                onPick={setVectorPick}
                beforeId={vectorAnchor}
              />
            ) : (
              <MapRasterLayer
                key={layer.id}
                tiles={[buildPortalWmsTileUrl(portal, layer.layerName, layer.mapPath)]}
                opacity={rasterOpacity / 100}
                tileSize={256}
                minZoom={3}
                maxZoom={11}
                attribution="Nechako Watershed Portal, ClimateData.ca"
              />
            ),
          )}
        </ProjectPortalVectorStack>

        {activeContextLayers.map((layer) =>
          layer.data && layer.geometry === 'point' ? (
            <ProjectPortalPointLayer key={`${layer.id}-${layer.layerName}`} layer={layer} />
          ) : layer.data ? (
            <MapFillLayer
              key={`${layer.id}-${layer.layerName}`}
              data={typeof layer.data === 'string' ? withBase(layer.data) : layer.data}
              idProperty={layer.idProperty}
              filter={
                layer.featureProperty && layer.featureValue !== undefined
                  ? ['==', ['get', layer.featureProperty], layer.featureValue]
                  : undefined
              }
              fillColor={layer.legendColor}
              fillOpacity={layer.fillOpacity ?? layer.opacity}
              lineColor={layer.lineColor ?? layer.legendColor}
              lineOpacity={layer.lineOpacity ?? 1}
              lineWidth={layer.lineWidth ?? 1.5}
            />
          ) : (
            <MapRasterLayer
              key={`${layer.id}-${layer.layerName}`}
              tiles={[buildPortalWmsTileUrl(portal, layer.layerName, layer.mapPath)]}
              opacity={layer.opacity}
              tileSize={256}
              minZoom={3}
              maxZoom={12}
              attribution="Nechako Watershed Portal"
            />
          ),
        )}

        {showLocalBoundary && (
          <MapFillLayer
            data={HEALTH_AUTHORITY_BOUNDARIES_URL}
            filter={NORTHERN_HEALTH_FILTER}
            fillColor="#06b6d4"
            fillOpacity={0.07}
            lineColor="#0f172a"
            lineWidth={1.5}
            lineOpacity={0.68}
          />
        )}

        {vectorPick && visibleLayerIds.has(vectorPick.layerId) && (
          <MapPopup
            longitude={vectorPick.longitude}
            latitude={vectorPick.latitude}
            onClose={() => setVectorPick(null)}
            closeOnClick={false}
          >
            <MapPopupCard
              title={vectorPick.label}
              subtitle="Original consultant grid cell"
              className="max-w-60"
              onClose={() => setVectorPick(null)}
            >
              <div
                data-testid="project-vector-value"
                data-value={vectorPick.value}
                title={String(vectorPick.value)}
                className="text-base font-semibold"
              >
                {vectorPick.value.toLocaleString(undefined, { maximumFractionDigits: 3 })} {vectorPick.units}
              </div>
            </MapPopupCard>
          </MapPopup>
        )}

        <ProjectPortalMapLegend
          project={project}
          portal={portal}
          visibleLayerIds={visibleLayerIds}
          activeRasterLayer={activeRasterLayer}
          vectorStatus={activeRasterLayer ? vectorStatuses[activeRasterLayer.id] : undefined}
          vectorAttempt={vectorAttempt}
          onVectorRetry={() => setVectorAttempt((attempt) => attempt + 1)}
        />
      </PgMap>
    </div>
  )
}

function ProjectPortalMapLegend({
  project,
  portal,
  visibleLayerIds,
  activeRasterLayer,
  vectorStatus,
  vectorAttempt,
  onVectorRetry,
}: {
  project: ProjectPackage
  portal: ProjectPortalMapDef
  visibleLayerIds: Set<string>
  activeRasterLayer: ProjectPortalRasterLayerDef | null
  vectorStatus?: CategoricalRasterStatus
  vectorAttempt: number
  onVectorRetry: () => void
}) {
  const activeRasterLabel = activeRasterLayer
    ? (project.layers.find((layer) => layer.id === activeRasterLayer.id)?.label ?? activeRasterLayer.layerName)
    : null
  const showLocalBoundary = Boolean(portal.localBoundaryLayerId) && visibleLayerIds.has(portal.localBoundaryLayerId!)
  const { context: activeContextLayers } = portalStack(portal, visibleLayerIds)

  return (
    <MapLegendPanel
      title="Legend"
      width="sm"
      collapsible
      defaultCollapsed="mobile"
      className="max-h-[min(28rem,calc(100%-2rem))] overflow-auto"
    >
      <div className="space-y-3">
        {activeRasterLayer ? (
          <div>
            <div className="mb-1 text-xs font-semibold text-foreground">{activeRasterLabel}</div>
            {activeRasterLayer.vectorManifest ? (
              <ProjectPortalVectorLegend
                key={`${activeRasterLayer.id}-${vectorAttempt}`}
                layer={activeRasterLayer}
                status={vectorStatus}
                onRetry={onVectorRetry}
              />
            ) : (
              <>
                <img
                  src={buildPortalWmsLegendUrl(portal, activeRasterLayer.layerName, activeRasterLayer.mapPath)}
                  alt={`${activeRasterLabel} legend`}
                  className="max-h-24 w-full rounded border bg-white object-contain p-1"
                />
                <div className="mt-1 text-xs leading-snug text-muted-foreground">
                  Portal WMS raster, ClimateData.ca source layer.
                </div>
              </>
            )}
          </div>
        ) : (
          <div>
            <div className="mb-1 text-xs font-semibold text-foreground">{KIND_LABELS[project.kind]}</div>
            <MapGradientLegendItem
              colors={project.legend.map((item) => item.color)}
              minLabel={project.legend[0]?.label ?? 'Lower'}
              maxLabel={project.legend[project.legend.length - 1]?.label ?? 'Higher'}
            />
          </div>
        )}

        <LegendList className="border-t pt-2 text-xs">
          {showLocalBoundary && (
            <LegendItem color="#0f172a" label="Northern Health" value="local BCMoH" swatchShape="line" />
          )}
          {activeContextLayers.map((layer) => (
            <LegendItem
              key={`${layer.id}-${layer.layerName}`}
              color={layer.legendColor}
              label={layer.legendLabel}
              swatchShape={layer.legendShape}
              swatch={layer.icon ? <img src={layer.icon} alt="" className="size-4" aria-hidden="true" /> : undefined}
            />
          ))}
          {!showLocalBoundary && activeContextLayers.length === 0 && (
            <div className="text-xs leading-snug text-muted-foreground">Toggle layers to update the map stack.</div>
          )}
        </LegendList>
      </div>
    </MapLegendPanel>
  )
}

function ProjectWorkspaceMap({
  project,
  visibleLayerIds,
  rasterOpacity,
  factorsHost,
  onFactorsChange,
  className,
}: {
  project: ProjectPackage
  visibleLayerIds: Set<string>
  rasterOpacity: number
  factorsHost: HTMLElement | null
  onFactorsChange: (factors: ProjectFactors) => void
  className?: string
}) {
  if (project.portalMap) {
    return (
      <ProjectPortalMapPreview
        project={project}
        portal={project.portalMap}
        visibleLayerIds={visibleLayerIds}
        rasterOpacity={rasterOpacity}
        className={className}
      />
    )
  }

  if (project.lab) {
    const showScoreSurface = project.layers.some((layer) => layer.role === 'score' && visibleLayerIds.has(layer.id))
    const showPoints = project.layers.some((layer) => layer.role === 'points' && visibleLayerIds.has(layer.id))
    return (
      <ProjectScoreMapPreview
        project={project}
        showScoreSurface={showScoreSurface}
        showPoints={showPoints}
        factorsHost={factorsHost}
        onFactorsChange={onFactorsChange}
        className={className}
      />
    )
  }

  return (
    <div className={cn('flex items-center justify-center bg-muted/30 text-sm text-muted-foreground', className)}>
      This package has no map recipe.
    </div>
  )
}

function LayerToggle({ layer, visible, onToggle }: { layer: ProjectLayerDef; visible: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={layer.locked}
      className="flex w-full items-center gap-3 rounded-md border bg-background px-3 py-2 text-left transition-colors hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-70"
    >
      <span
        className={cn(
          'flex h-5 w-5 shrink-0 items-center justify-center rounded border',
          visible ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-muted',
        )}
      >
        {visible && <Check className="h-3.5 w-3.5" />}
      </span>
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
        {layerIcon(layer)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-foreground">{layer.label}</span>
        <span className="block text-xs capitalize text-muted-foreground">{layer.type}</span>
      </span>
      {visible ? (
        <Eye className="h-4 w-4 text-muted-foreground" />
      ) : (
        <EyeOff className="h-4 w-4 text-muted-foreground" />
      )}
    </button>
  )
}

/** The layer toggles and raster opacity, shared by the desktop controller and the phone sheet. */
function LayerStackControls({
  project,
  visibleLayerIds,
  onLayerToggle,
  rasterOpacity,
  onRasterOpacityChange,
}: {
  project: ProjectPackage
  visibleLayerIds: Set<string>
  onLayerToggle: (layerId: string) => void
  rasterOpacity: number
  onRasterOpacityChange: (value: number) => void
}) {
  return (
    <>
      <div>
        <div className="mb-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Layers className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            Map Stack
          </div>
          <span className="text-xs text-muted-foreground">
            {visibleLayerIds.size}/{project.layers.length}
          </span>
        </div>
        <div className="space-y-2">
          {project.layers.map((layer) => (
            <LayerToggle
              key={layer.id}
              layer={layer}
              visible={visibleLayerIds.has(layer.id)}
              onToggle={() => onLayerToggle(layer.id)}
            />
          ))}
        </div>
      </div>

      {project.portalMap && (
        <div className="rounded-lg border bg-background p-3">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="text-sm font-semibold text-foreground">Raster Opacity</div>
            <div className="text-xs font-medium text-muted-foreground">{rasterOpacity}%</div>
          </div>
          <Slider
            value={[rasterOpacity]}
            {...portalOpacity}
            onValueChange={(value) => onRasterOpacityChange(value[0] ?? rasterOpacity)}
            aria-label="Raster opacity"
          />
        </div>
      )}
    </>
  )
}

function ProjectController({
  project,
  activeTab,
  onTabChange,
  visibleLayerIds,
  onLayerToggle,
  rasterOpacity,
  onRasterOpacityChange,
  factors,
  factorsHostRef,
  styleHostRef,
  className,
}: {
  project: ProjectPackage
  activeTab: ControllerTab
  onTabChange: (tab: ControllerTab) => void
  visibleLayerIds: Set<string>
  onLayerToggle: (layerId: string) => void
  rasterOpacity: number
  onRasterOpacityChange: (value: number) => void
  factors: ProjectFactors
  factorsHostRef: (element: HTMLDivElement | null) => void
  styleHostRef?: (element: HTMLDivElement | null) => void
  className?: string
}) {
  const recipeBars = projectRecipeBars(project)

  return (
    <aside className={cn('flex min-h-0 flex-col rounded-lg border bg-card shadow-sm', className)}>
      <div className="border-b p-3">
        <TabBar
          label="Project controls"
          idPrefix="project-controller"
          value={activeTab}
          options={factors.available ? CONTROLLER_TABS_WITH_FACTORS : CONTROLLER_TABS}
          onChange={onTabChange}
          className="[&>[role=tab]]:flex-1 [&>[role=tab]]:justify-center"
        />
      </div>

      <div
        role="tabpanel"
        id={`project-controller-panel-${activeTab}`}
        aria-labelledby={`project-controller-tab-${activeTab}`}
        className="min-h-0 flex-1 overflow-auto p-4"
      >
        {activeTab === 'layers' && (
          <div className="space-y-4">
            <LayerStackControls
              project={project}
              visibleLayerIds={visibleLayerIds}
              onLayerToggle={onLayerToggle}
              rasterOpacity={rasterOpacity}
              onRasterOpacityChange={onRasterOpacityChange}
            />
            {styleHostRef && <div ref={styleHostRef} />}
          </div>
        )}

        {activeTab === 'factors' && <FactorsSection model={factors.model} hostRef={factorsHostRef} />}

        {activeTab === 'project' && (
          <div className="space-y-4">
            {recipeBars.length > 0 && (
              <div>
                <div className="mb-2 text-sm font-semibold text-foreground">Recipe</div>
                <FigureMenu
                  className="space-y-2"
                  build={() =>
                    plots.bars(
                      'Recipe',
                      'Weight',
                      recipeBars.map((item) => item.label),
                      [{ name: 'Weight', values: recipeBars.map((item) => item.value) }],
                      false,
                      undefined,
                      true,
                    )
                  }
                >
                  {recipeBars.map((item) => (
                    <div key={item.label} className="rounded-md border bg-background p-2.5">
                      <div className="mb-1.5 flex items-center justify-between gap-3">
                        <span className="truncate text-xs font-medium text-foreground">{item.label}</span>
                        <span className="text-xs font-semibold text-muted-foreground">
                          {item.value > 0 ? '+' : ''}
                          {item.value}
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn('h-full rounded-full', item.tone)}
                          style={{ width: `${Math.max(8, Math.min(100, Math.abs(item.value)))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </FigureMenu>
              </div>
            )}

            <div>
              <div className="mb-2 text-sm font-semibold text-foreground">Project Files</div>
              <div className="space-y-2">
                {project.files.map((file) => (
                  <div key={file.label} className="flex items-start gap-3 rounded-md border bg-background px-3 py-2">
                    <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-foreground">{file.label}</div>
                      <div className="text-xs leading-5 text-muted-foreground">{file.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  )
}

function clampPanelWidth(width: number, fallback: number) {
  if (!Number.isFinite(width)) return fallback
  return Math.min(DESKTOP_SIDEBAR_MAX_WIDTH, Math.max(DESKTOP_SIDEBAR_MIN_WIDTH, Math.round(width)))
}

function LoadedProjectWorkspace({ project, onBack }: { project: ProjectPackage; onBack: () => void }) {
  const isMobile = useIsMobile()
  const [selectedTab, setActiveTab] = useState<ControllerTab>(project.globeMap ? 'layers' : 'project')
  const [routesHost, setRoutesHost] = useState<HTMLDivElement | null>(null)
  const [styleHost, setStyleHost] = useState<HTMLDivElement | null>(null)
  const [activeSceneIndex, setActiveSceneIndex] = useState(0)
  // The factor controls live in the map preview (lazy, with the score pipeline)
  // and are portalled into whichever host the layout shows.
  const [factors, setFactors] = useState<ProjectFactors>({ available: false, model: '' })
  const [desktopFactorsHost, setDesktopFactorsHost] = useState<HTMLDivElement | null>(null)
  const [mobileFactorsHost, setMobileFactorsHost] = useState<HTMLDivElement | null>(null)
  const onFactorsChange = useCallback(
    (next: ProjectFactors) =>
      setFactors((current) => (current.available === next.available && current.model === next.model ? current : next)),
    [],
  )
  const activeTab: ControllerTab = selectedTab === 'factors' && !factors.available ? 'project' : selectedTab
  const showScenes = scenesAddToLayers(project)
  const [rasterOpacity, setRasterOpacity] = useState(() => initialPortalOpacity(project.portalMap))
  const [visibleLayerIds, setVisibleLayerIds] = useState(() => checkedProjectLayers(project.layers))
  const wide = useMediaQuery('(min-width: 1100px)')
  const [rightOpen, setShowRightSidebar] = useState<boolean>()
  const showRightSidebar = rightOpen ?? (!project.globeMap || wide)
  const [sidebarWidth, setSidebarWidth] = useState(() => clampPanelWidth(320, 320))
  const [rightSidebarWidth, setRightSidebarWidth] = useState(() => clampPanelWidth(360, 360))

  const activeScene = project.scenes[activeSceneIndex] ?? project.scenes[0]
  const labUrl = buildProjectLabUrl(project)

  function applyScene(index: number) {
    const scene = project.scenes[index]
    if (!scene) return
    setActiveSceneIndex(index)
    setVisibleLayerIds(new Set(scene.visibleLayerIds))
  }

  function setLayerVisibility(layerId: string, action: 'show' | 'hide' | 'toggle') {
    setVisibleLayerIds((current) => changeProjectLayer(project.layers, current, layerId, action))
  }

  function toggleLayer(layerId: string) {
    setLayerVisibility(layerId, 'toggle')
  }

  useLoadedProjectWebMCP({
    project,
    activeSceneIndex,
    visibleLayerIds,
    rasterOpacity,
    applyScene,
    setLayerVisibility,
    setRasterOpacity,
  })

  const leftSidebar = (
    <aside className="flex h-full min-h-0 flex-col border-r bg-background">
      <div className="border-b p-3">
        <div className="flex items-start gap-1">
          <ProjectBackButton onBack={onBack} iconOnly className="-ml-2 shrink-0" />
          <ProjectHeader
            title={project.title}
            subtitle={project.region}
            icon={FolderKanban}
            iconClassName={iconClass(project)}
          />
        </div>

        <p className="mt-3 text-xs leading-5 text-muted-foreground">{project.summary}</p>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-3">
        <StatGroup
          variant="tiles"
          size="sm"
          align="start"
          columns={2}
          className="mb-4"
          items={[
            { label: 'Owner', value: project.owner, compact: true },
            {
              label: project.created ? 'Created' : 'Updated',
              value: project.created ?? project.updated,
              compact: true,
            },
            { label: 'Type', value: KIND_LABELS[project.kind], compact: true },
            { label: 'Status', value: project.status, compact: true },
          ]}
        />

        {project.globeMap && <div ref={setRoutesHost} />}
        {showScenes && (
          <div className="mb-4">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <BookOpen className="h-3.5 w-3.5" />
              Story Scenes
            </div>
            <div className="space-y-2">
              {project.scenes.map((scene, index) => (
                <button
                  key={scene.label}
                  type="button"
                  onClick={() => applyScene(index)}
                  className={cn(
                    'w-full rounded-md border bg-background p-3 text-left transition-colors hover:border-primary/50 hover:bg-muted/50',
                    index === activeSceneIndex && 'border-primary bg-primary/5',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-foreground">{scene.label}</span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <div className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">{scene.text}</div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {labUrl && (
        <div className="border-t p-3">
          <Button asChild size="sm" className="w-full">
            <Link to={labUrl}>
              <Settings2 className="h-4 w-4" />
              Open in Index Lab
            </Link>
          </Button>
        </div>
      )}
    </aside>
  )

  const rightSidebar = (
    <ProjectController
      project={project}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      visibleLayerIds={visibleLayerIds}
      onLayerToggle={toggleLayer}
      rasterOpacity={rasterOpacity}
      onRasterOpacityChange={setRasterOpacity}
      factors={factors}
      factorsHostRef={setDesktopFactorsHost}
      styleHostRef={project.globeMap && !isMobile ? setStyleHost : undefined}
      className="h-full rounded-none border-0 border-l shadow-none"
    />
  )

  const mobileSidebar = (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {labUrl && (
        <div className="flex justify-end border-b p-3">
          <Button asChild size="sm" variant="outline">
            <Link to={labUrl}>
              <Settings2 className="h-4 w-4" />
              Index Lab
            </Link>
          </Button>
        </div>
      )}

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        {project.globeMap && (
          <>
            <ProjectBackButton onBack={onBack} />
            <div ref={setRoutesHost} />
          </>
        )}
        {showScenes && (
          <div>
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <BookOpen className="h-3.5 w-3.5" />
              Story Scenes
            </div>
            <div className="grid grid-cols-2 gap-2">
              {project.scenes.map((scene, index) => (
                <button
                  key={scene.label}
                  type="button"
                  onClick={() => applyScene(index)}
                  className={cn(
                    'rounded-md border bg-background px-3 py-2 text-left text-sm font-semibold text-foreground transition-colors',
                    index === activeSceneIndex ? 'border-primary bg-primary/5' : 'hover:bg-muted/50',
                  )}
                >
                  {scene.label}
                </button>
              ))}
            </div>
            {activeScene && (
              <div className="mt-2 rounded-md border bg-muted/20 p-3">
                <div className="text-sm font-semibold text-foreground">{activeScene.title}</div>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{activeScene.text}</p>
              </div>
            )}
          </div>
        )}

        <LayerStackControls
          project={project}
          visibleLayerIds={visibleLayerIds}
          onLayerToggle={toggleLayer}
          rasterOpacity={rasterOpacity}
          onRasterOpacityChange={setRasterOpacity}
        />

        {project.globeMap && <div ref={setStyleHost} />}
        {factors.available && <FactorsSection model={factors.model} hostRef={setMobileFactorsHost} />}
      </div>
    </div>
  )

  return (
    <div className="h-[100dvh] min-h-0 md:h-[calc(100vh-3.5rem)]">
      <MapSectionLayout
        sidebar={isMobile ? mobileSidebar : leftSidebar}
        desktopSidebarWidth={sidebarWidth}
        onDesktopSidebarWidthChange={setSidebarWidth}
        mobileInitialSheetState="collapsed"
        mobileCollapsedVisibleHeight={68}
        mobileSheetContentClassName="pb-0"
        mobilePeek={
          <div className="min-w-0 text-left">
            <div className="truncate text-xs font-semibold text-foreground">{project.title}</div>
            <div className="truncate text-xs text-muted-foreground">
              {(showScenes && activeScene?.title) || project.region}
            </div>
          </div>
        }
        showMobilePeek
        rightSidebar={rightSidebar}
        showDesktopRightSidebar={showRightSidebar}
        onToggleDesktopRightSidebar={() => setShowRightSidebar(!showRightSidebar)}
        desktopRightSidebarWidth={rightSidebarWidth}
        onDesktopRightSidebarWidthChange={setRightSidebarWidth}
      >
        <div className="relative h-full min-h-0">
          {project.globeMap ? (
            <ProjectGlobe
              config={project.globeMap}
              visibleLayerIds={visibleLayerIds}
              routesHost={routesHost}
              styleHost={styleHost}
            />
          ) : (
            <ProjectWorkspaceMap
              project={project}
              visibleLayerIds={visibleLayerIds}
              rasterOpacity={rasterOpacity}
              factorsHost={isMobile ? mobileFactorsHost : desktopFactorsHost}
              onFactorsChange={onFactorsChange}
              className="h-full min-h-0"
            />
          )}
        </div>
      </MapSectionLayout>
    </div>
  )
}

function ConfiguredProjectWorkspace({ project, onBack }: { project: ProjectPackage; onBack: () => void }) {
  const workspace = project.workspace
  if (!workspace) return null

  if (workspace.type === 'linked-maps') {
    return <ProjectLinkedMaps key={project.slug} project={project} config={workspace} onBack={onBack} />
  }

  if (workspace.type === 'story-map') {
    return (
      <div className="h-[100dvh] bg-background md:h-[calc(100vh-3.5rem)]">
        {workspace.document ? (
          workspace.document.schema === 'pgmaps-editorial-v1' ? (
            <NativeEditorialStory project={project} onBack={onBack} documentUrl={workspace.document.data} />
          ) : (
            <EditorialStory project={project} onBack={onBack} documentUrl={workspace.document.data} />
          )
        ) : (
          <ProjectStoryMap project={project} config={workspace} onBack={onBack} />
        )}
      </div>
    )
  }

  if (workspace.type === 'area-explorer') {
    return (
      <div className="h-[100dvh] bg-background md:h-[calc(100vh-3.5rem)]">
        <ProjectAreaExplorer project={project} config={workspace} onBack={onBack} />
      </div>
    )
  }

  return (
    <div className="h-[100dvh] bg-background md:h-[calc(100vh-3.5rem)]">
      <ProjectMapExplorer title={project.title} config={workspace} onBack={onBack} />
    </div>
  )
}

function WaitTimes({ onBack }: { onBack: () => void }) {
  const [params] = useSearchParams()
  const View = params.get('view') === 'specialist' ? SurgerySpecialists : EmergencyWaitTimes
  return <View onBack={onBack} />
}

export default function ProjectWorkspace(props: { project: ProjectPackage; onBack: () => void }) {
  const { project, onBack } = props
  if (project.researchMap === 'climate-vulnerability')
    return <ClimateVulnerability title={project.title} onBack={onBack} />
  if (project.researchMap === 'wait-times') return <WaitTimes onBack={onBack} />
  if (project.researchMap === 'bc-power') return <BcPower layers={project.layers} onBack={onBack} />
  if (project.researchMap === 'fallout') return <FalloutSites title={project.title} onBack={onBack} />
  if (project.researchMap === 'msp') return <MspFacilityPayments title={project.title} onBack={onBack} />
  return project.workspace ? <ConfiguredProjectWorkspace {...props} /> : <LoadedProjectWorkspace {...props} />
}
