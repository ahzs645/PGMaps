import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { MapGradientLegendItem, MapLegendPanel, MapSteppedLegend } from '@/components/ui/map-panels'
import { RecordDialog } from '@/components/ui/record-dialog'
import { DEFAULT_LOCALE } from '@/lib/format'
import { buildProjectLabParams, type ProjectPackage } from '@/lib/projectPackages'
import { cn } from '@/lib/utils'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useWalkabilityMiBands } from '@/maps/pgdata/useWalkabilityMiBands'
import { toWalkabilityMiLegendBands } from '@/maps/pgdata/walkabilityMiBands'
import { scoreScale } from './lib/scoreScale'
import { showsIndexMonitors } from './lib/indexMonitors'
import { SCORE_METRICS } from './constants'
import { ScoreBuilderMap } from './components/ScoreBuilderMap'
import { BcEnviroScreenMapControls } from './components/BcEnviroScreenMapControls'
import { BcEnviroScreenMapLegend } from './components/BcEnviroScreenMapLegend'
import { BcEnviroScreenRegionProfile } from './components/BcEnviroScreenRegionProfile'
import {
  ScoreBuilderWalkabilitySurfacePanel,
  walkabilitySurfaceModelLabel,
} from './components/ScoreBuilderWalkabilitySurfacePanel'
import {
  createInitialScoreBuilderState,
  getSelectedRegionLevel,
  showsWalkabilitySourceSurface,
} from './hooks/scoreBuilderReducer'
import { useScoreBuilderDatasets } from './hooks/useScoreBuilderDatasets'
import { useScoreBuilderMetricRows } from './hooks/useScoreBuilderMetricRows'
import { useScoreBuilderPointRecords } from './hooks/useScoreBuilderPointRecords'
import { useScoreBuilderResults } from './hooks/useScoreBuilderResults'
import { useWalkabilityMiZonal } from './hooks/useWalkabilityMiZonal'
import { useFoodRiskPoints } from './hooks/useFoodRiskPoints'
import { IndexPointLegend } from './components/IndexPointLegend'
import {
  BC_ENVIRO_SCREEN_DEFAULT_COLOR_BINS,
  BC_ENVIRO_SCREEN_DEFAULT_MAP_VARIABLE,
  createBcEnviroScreenMapViewCache,
  type BcEnviroScreenMapVariable,
} from './lib/bcEnviroScreenMapView'
import { regionsBounds } from './lib/spatial'
import { ToolState } from '@/lib/state/web/ToolState'
import { datasetBindings } from './state/web'

const TRANSPARENT_FILL = 'rgba(0, 0, 0, 0)'

/**
 * Scored map for a project package with a lab recipe. Reuses the score builder data
 * pipeline with a fixed control state derived from the package. BC EnviroScreen
 * packages additionally expose the historical variable/bin controls and LHA profiles.
 *
 * A host that passes `factorsHost` gives the walkability factor controls a place of
 * its own (the project workspace's Factors tab): they are portalled there instead of
 * floating over the map, and their state stays here so switching tabs keeps it.
 * `onFactorsChange` reports whether the package draws that surface at all, and the
 * model it currently follows, so the host can offer or drop the tab.
 */
interface ProjectScoreMapPreviewProps {
  project: ProjectPackage
  showScoreSurface: boolean
  showPoints: boolean
  /** Where the factor controls go; `undefined` keeps the floating panel, `null` hides them. */
  factorsHost?: HTMLElement | null
  onFactorsChange?: (factors: { available: boolean; model: string }) => void
  className?: string
}

export function ProjectScoreMapPreview(props: ProjectScoreMapPreviewProps) {
  // The datasets read through atoms (the monitors, the food records, BC EnviroScreen), so the
  // preview has a registry of its own, given the browser's readers (`docs/state-atoms.md`).
  const [initialValues] = useState(datasetBindings)
  return (
    <ToolState initialValues={initialValues}>
      <ProjectScoreMapPreviewContent {...props} />
    </ToolState>
  )
}

function ProjectScoreMapPreviewContent({
  project,
  showScoreSurface,
  showPoints,
  factorsHost,
  onFactorsChange,
  className,
}: ProjectScoreMapPreviewProps) {
  const isDesktop = !useIsMobile()
  const [bcEnviroScreenMapVariable, setBcEnviroScreenMapVariable] = useState<BcEnviroScreenMapVariable>(
    BC_ENVIRO_SCREEN_DEFAULT_MAP_VARIABLE,
  )
  const [bcEnviroScreenColorBins, setBcEnviroScreenColorBins] = useState(BC_ENVIRO_SCREEN_DEFAULT_COLOR_BINS)
  const [selectedRegionId, setSelectedRegionId] = useState<string | null>(null)
  const control = useMemo(() => {
    const params = buildProjectLabParams(project) ?? new URLSearchParams()
    return createInitialScoreBuilderState(params)
  }, [project])
  // The walkability raster stays editable here, as on the MISC walkability tab; it starts
  // from the package's model (report fidelity for the Pedestrian Network Study).
  const [surfaceTuning, setSurfaceTuning] = useState(() => control.walkabilitySurfaceTuning)
  const selectedRegionLevel = getSelectedRegionLevel(control)
  const enabledSourceSet = useMemo(() => new Set(control.enabledDataSources), [control.enabledDataSources])

  const datasets = useScoreBuilderDatasets({
    enabledSourceSet,
    boundarySource: control.boundarySource,
    selectedRegionLevel,
    customMetricRecipes: control.customMetricRecipes,
    climateHealthRegion:
      control.methodSettings.aggregation === 'climateHealthCategories'
        ? control.methodSettings.climateHealth.region
        : null,
  })
  const selectedNetworks = useMemo(() => {
    if (!control.pendingNetworkSelectAll) return control.selectedNetworks
    return Array.from(new Set(datasets.monitors.map((monitor) => monitor.network))).sort()
  }, [control.pendingNetworkSelectAll, control.selectedNetworks, datasets.monitors])
  const previewControl = useMemo(
    () =>
      control.pendingNetworkSelectAll ? { ...control, selectedNetworks, pendingNetworkSelectAll: false } : control,
    [control, selectedNetworks],
  )

  const points = useScoreBuilderPointRecords({
    enabledSourceSet,
    datasets,
    selectedNetworks,
    parkBufferAccessNeeded: (control.weights.parkAccessGap1Mile ?? 0) !== 0,
  })

  const walkabilityMiByRegion = useWalkabilityMiZonal(
    (control.weights.walkabilityMiSurface ?? 0) !== 0,
    datasets.regions,
  )

  const { regionMetricRows, metricRanges, metricValueLists } = useScoreBuilderMetricRows({
    regions: datasets.regions,
    points,
    customMetricRecipes: control.customMetricRecipes,
    censusCategoryData: datasets.censusCategoryData,
    datasetCollections: datasets.datasetCollections,
    healthyPlanPgEnabled: enabledSourceSet.has('healthyPlanPg'),
    activeMetricDefinitions: SCORE_METRICS,
    walkabilityMiByRegion,
    bcEnviroScreenRowsByLhaCode: datasets.bcEnviroScreen.rowsByLhaCode,
    climateHealthRowsByDauid: datasets.climateHealthRowsByDauid,
    publishedIndexRowsByCode: datasets.publishedIndexRowsByCode,
    areaMeasureRowsByCode: datasets.areaMeasureRowsByCode,
    // The preview draws a score, which needs a value for every area.
    leaveOutUnmeasured: false,
  })

  const results = useScoreBuilderResults({
    control: previewControl,
    selectedRegionLevel,
    activeMetricDefinitions: SCORE_METRICS,
    regionMetricRows,
    metricRanges,
    metricValueLists,
  })

  const bcEnviroScreenMapActive =
    showScoreSurface && previewControl.methodSettings.aggregation === 'bcEnviroScreenProduct'
  const bcEnviroScreenMapViewCache = useMemo(
    () => (bcEnviroScreenMapActive ? createBcEnviroScreenMapViewCache(results.unfilteredScoredRegions) : null),
    [bcEnviroScreenMapActive, results.unfilteredScoredRegions],
  )
  const bcEnviroScreenMapView = useMemo(
    () => bcEnviroScreenMapViewCache?.get(bcEnviroScreenMapVariable, bcEnviroScreenColorBins) ?? null,
    [bcEnviroScreenColorBins, bcEnviroScreenMapViewCache, bcEnviroScreenMapVariable],
  )

  const palette = results.scorePaletteProfile
  const scale = useMemo(
    () => scoreScale(palette, previewControl.methodSettings, results.scoreSpread),
    [palette, previewControl.methodSettings, results.scoreSpread],
  )
  const regionFillColors = useMemo(() => {
    if (bcEnviroScreenMapView) return bcEnviroScreenMapView.regionFillColors
    return Object.fromEntries(
      results.scoredRegions.map((entry) => [
        entry.region.id,
        showScoreSurface ? scale.color(entry.score) : TRANSPARENT_FILL,
      ]),
    )
  }, [bcEnviroScreenMapView, results.scoredRegions, scale, showScoreSurface])
  const selectedRegion = useMemo(
    () => results.scoredRegions.find((entry) => entry.region.id === selectedRegionId) ?? null,
    [results.scoredRegions, selectedRegionId],
  )
  const drawsWalkabilitySourceSurface = showsWalkabilitySourceSurface(previewControl)
  const showWalkabilitySourceSurface = showScoreSurface && drawsWalkabilitySourceSurface
  // The tab stays while the score layer is switched off: the controls still
  // describe the surface the reader can switch back on.
  const factorsModel = walkabilitySurfaceModelLabel(surfaceTuning)
  useEffect(() => {
    onFactorsChange?.({ available: drawsWalkabilitySourceSurface, model: factorsModel })
  }, [drawsWalkabilitySourceSurface, factorsModel, onFactorsChange])
  // Served from the fetch cache the raster already populated, so this is free
  // whenever the surface it describes is on screen.
  const miBands = useWalkabilityMiBands(showWalkabilitySourceSurface)

  const handleRegionClick = useCallback(
    (regionId: string) => {
      if (bcEnviroScreenMapActive) setSelectedRegionId(regionId)
    },
    [bcEnviroScreenMapActive],
  )

  const mapMonitors = showsIndexMonitors(previewControl.weights) ? points.filteredMonitors : []
  const foodRisk = useFoodRiskPoints({
    restaurants: datasets.restaurants,
    weights: previewControl.weights,
    aggregation: previewControl.methodSettings.aggregation,
    scoreMapShown: showPoints && !bcEnviroScreenMapActive,
  })

  return (
    <div className={cn('relative overflow-hidden bg-slate-100 dark:bg-slate-950', className)}>
      <ScoreBuilderMap
        regions={results.scoredRegions}
        selectedRegionId={bcEnviroScreenMapActive ? selectedRegionId : null}
        monitors={mapMonitors}
        showPoints={showPoints}
        onRegionClick={handleRegionClick}
        regionFillColors={regionFillColors}
        walkabilitySourceSurface={showWalkabilitySourceSurface}
        sourceGridWeights={previewControl.weights}
        walkabilitySurfaceTuning={surfaceTuning}
        loading={datasets.loading}
        studyAreaBounds={
          bcEnviroScreenMapActive || control.boundarySource === 'bcHealth' || selectedRegionLevel === 'bcDaSimplified'
            ? regionsBounds(results.scoredRegions.map((entry) => entry.region))
            : null
        }
        foodRiskPoints={foodRisk?.collection ?? null}
      />

      {factorsHost === undefined
        ? showWalkabilitySourceSurface && (
            <ScoreBuilderWalkabilitySurfacePanel
              tuning={surfaceTuning}
              onChange={setSurfaceTuning}
              metricWeights={previewControl.weights}
              isDesktop={isDesktop}
            />
          )
        : factorsHost &&
          drawsWalkabilitySourceSurface &&
          createPortal(
            <ScoreBuilderWalkabilitySurfacePanel
              tuning={surfaceTuning}
              onChange={setSurfaceTuning}
              metricWeights={previewControl.weights}
              variant="inline"
            />,
            factorsHost,
          )}

      {bcEnviroScreenMapActive && (
        <BcEnviroScreenMapControls
          variable={bcEnviroScreenMapVariable}
          onVariableChange={setBcEnviroScreenMapVariable}
          colorBins={bcEnviroScreenColorBins}
          onColorBinsChange={setBcEnviroScreenColorBins}
          isDesktop={isDesktop}
        />
      )}

      <MapLegendPanel title={project.title} width="sm" collapsible defaultCollapsed="mobile">
        <div className="space-y-2">
          {/*
            The score palette only describes the boundary surface. When the
            walkability source raster is drawn instead, the boundary fills are
            transparent, so the legend has to describe the Mobility Index bands
            the raster is actually painted with.
          */}
          {bcEnviroScreenMapView ? (
            <BcEnviroScreenMapLegend
              view={bcEnviroScreenMapView}
              note={`${bcEnviroScreenMapView.binCount} equal-interval classes across ${bcEnviroScreenMapView.valueCount} LHAs. Click an LHA for its full score and indicator profile.`}
            />
          ) : showWalkabilitySourceSurface ? (
            <>
              <MapSteppedLegend bands={toWalkabilityMiLegendBands(miBands)} angledLabels={project.angledLegendLabels} />
              <div className="text-xs leading-snug text-muted-foreground">
                {surfaceTuning.enabled
                  ? 'Mobility Index surface from the 44 report factors'
                  : 'Mobility Index surface derived from the project recipe'}
                , over {results.scoredRegions.length.toLocaleString(DEFAULT_LOCALE)} scored regions.
              </div>
            </>
          ) : (
            <>
              <MapGradientLegendItem
                colors={[...palette.colors]}
                minLabel={scale.min.toFixed(0) + ' · ' + palette.legend.low}
                maxLabel={palette.legend.high + ' · ' + scale.max.toFixed(0)}
              />
              <div className="text-xs leading-snug text-muted-foreground">
                {results.scoredRegions.length.toLocaleString(DEFAULT_LOCALE)} regions scored with the project recipe.
              </div>
            </>
          )}
          <IndexPointLegend counts={foodRisk?.counts} monitors={showPoints && mapMonitors.length > 0} />
        </div>
      </MapLegendPanel>

      {selectedRegion?.bcEnviroScreen && (
        <RecordDialog
          onClose={() => setSelectedRegionId(null)}
          closeLabel="Close LHA profile"
          title={`Selected LHA: ${selectedRegion.region.name}`}
          subtitle="Composite scores and provincial indicator percentiles from the current reconstruction release."
          className="max-h-[min(90dvh,760px)] sm:max-h-[min(90dvh,760px)] sm:max-w-3xl"
          bodyClassName="bg-background"
        >
          <BcEnviroScreenRegionProfile region={selectedRegion} />
        </RecordDialog>
      )}
    </div>
  )
}
