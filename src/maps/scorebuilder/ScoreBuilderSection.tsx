import { indexExportMetrics } from '@/lib/mapApps/labReport'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { LABS_HOME_PATH } from './lib/labs'
import { ChevronLeft, Redo2, Undo2 } from 'lucide-react'
import {
  DESKTOP_SIDEBAR_MAX_WIDTH,
  DESKTOP_SIDEBAR_MIN_WIDTH,
  MapSectionLayout,
} from '@/components/layout/MapSectionLayout'
import { defineTableSource, useMapTable } from '@/components/map/useMapTable'
import type { MapRef } from '@/components/ui/map'
import { Notification } from '@/components/ui/notification'
import { correlationImageLegend, densityImageLegend, indexImageLegend } from '@/lib/mapApps/labMapImage'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { ScoreBuilderBuildView } from './components/ScoreBuilderBuildView'
import { IndexLabHeader } from './components/IndexLabHeader'
import { ScoreBuilderEquationBar } from './components/ScoreBuilderEquationBar'
import { RecipesDialog } from './components/RecipesDialog'
import { indexEntryForRecipe } from './lib/indexCatalogue'
import { LensLabSidebar } from './components/LensLabSidebar'
import { ScoreBuilderLeftPanel } from './components/ScoreBuilderLeftPanel'
import { ScoreBuilderMap } from './components/ScoreBuilderMap'
import { ScoreBuilderCoverageNotice } from './components/ScoreBuilderCoverageNotice'
import { BELOW_MAP_TOOLBAR, MapTableToolbar } from '@/components/ui/map-toolbar'
import { ScoreBuilderMapLegend } from './components/ScoreBuilderMapLegend'
import { ScoreBuilderMobileRegionCard } from './components/ScoreBuilderMobileRegionCard'
import { ScoreBuilderRegionInsightDialog } from './components/ScoreBuilderRegionInsightDialog'
import { ScoreBuilderRightPanel } from './components/ScoreBuilderRightPanel'
import { ScoreBuilderSettingsDialog } from './components/ScoreBuilderSettingsDialog'
import { ScoreBuilderSidebar } from './components/ScoreBuilderSidebar'
import { ScoreBuilderWalkabilitySurfacePanel } from './components/ScoreBuilderWalkabilitySurfacePanel'
import { BcEnviroScreenMapControls } from './components/BcEnviroScreenMapControls'
import { RelativeLensControl } from './components/RelativeLensControl'
import { useAreaScoreUses } from './hooks/useAreaScoreUses'
import { useCommutingData } from './hooks/useCommutingData'
import { useRelativeLens } from './hooks/useRelativeLens'
import { COMMUTE_LEVELS } from './lib/commuteLens'
import { isCommuteMode, type RelativeLensMode } from './lib/relativeLens'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useScoreBuilderDatasets } from './hooks/useScoreBuilderDatasets'
import { useScoreBuilderMapColors } from './hooks/useScoreBuilderMapColors'
import { useScoreBuilderMetricRows } from './hooks/useScoreBuilderMetricRows'
import { useScoreBuilderPointRecords } from './hooks/useScoreBuilderPointRecords'
import { showsIndexMonitors } from './lib/indexMonitors'
import { useScoreBuilderResults } from './hooks/useScoreBuilderResults'
import { useScoreBuilderState } from './hooks/useScoreBuilderState'
import { useUserDatasets } from './hooks/useUserDatasets'
import { useWalkabilityMiZonal } from './hooks/useWalkabilityMiZonal'
import { useFoodRiskPoints } from './hooks/useFoodRiskPoints'
import { useLabSpatialPattern } from './hooks/useLabSpatialPattern'
import { SpatialPatternPanel } from './components/SpatialPatternPanel'
import { CollapsibleSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { CLUSTER_LABELS } from './lib/spatialPatternView'
import {
  exportMapImage,
  exportScoredRegions,
  type MapImageLegend,
  type ScoreBuilderExportFormat,
} from './lib/exportRegions'
import { exportPdfReport } from './lib/exportPdfReport'
import { indexLabColumns, lensLabColumns } from './lib/regionTable'
import { captureBaselineSnapshot, compareAgainstBaseline, type BaselineSnapshot } from './lib/baselineComparison'
import {
  BC_ENVIRO_SCREEN_DEFAULT_COLOR_BINS,
  BC_ENVIRO_SCREEN_DEFAULT_MAP_VARIABLE,
  buildBcEnviroScreenMapView,
  type BcEnviroScreenMapVariable,
} from './lib/bcEnviroScreenMapView'
import { buildProjectPackageFromShareState, downloadProjectPackage } from '@/lib/projectPackages'
import {
  formatMetricValue,
  formatRegionCount,
  formatScore,
  getMetricLabel,
  latestObservationMonth,
  metricHasCoverage,
} from './lib/metrics'
import { getScoreLab, labExportDetails, type ScoreLabKind } from './lib/labs'
import { regionsBounds } from './lib/spatial'
import { MINIMUM_DATA_COVERAGE, type ScoredBoundaryRegion, type ScoreMetricKey } from './types'
import { useAtomValue } from '@effect/atom-react'
import { AsyncResult } from 'effect/reactivity'
import { ToolState } from '@/lib/state/web/ToolState'
import { projectSlugAtom, projectTitleAtom } from './state/reads'
import { labBindings } from './state/web'

/** Each lab keeps its own panel layout; the lens labs have a single sidebar. */
function layoutStorageKey(lab: ScoreLabKind): string {
  return lab === 'index' ? 'pgmaps.indexLab.layout' : `pgmaps.${lab}Lab.layout`
}

interface StoredLayoutPrefs {
  showSidebar?: boolean
  showRightSidebar?: boolean
  sidebarWidth?: number
  rightSidebarWidth?: number
}

/** The lens labs have no score to report, so they skip the PDF report. */
const LENS_EXPORT_FORMATS: readonly ScoreBuilderExportFormat[] = ['csv', 'geojson', 'png']
/** Below this share of ranked regions the map reads as broken, so the coverage notice explains it. */
const COVERAGE_NOTICE_SHARE = 0.25

const DEFAULT_SIDEBAR_WIDTH = 300
const DEFAULT_RIGHT_SIDEBAR_WIDTH = 380
/** Both side panels only fit alongside a useful map from Tailwind's `xl` breakpoint up. */
const BOTH_PANELS_MEDIA_QUERY = '(min-width: 1280px)'

type LabViewMode = 'build' | 'explore'

function initialLabViewMode(lab: ScoreLabKind): LabViewMode {
  // Only the Index Lab has a Build view; the lens labs are map-first.
  if (lab !== 'index' || typeof window === 'undefined') return 'explore'
  const params = new URLSearchParams(window.location.search)
  const explicit = params.get('view')
  if (explicit === 'build' || explicit === 'explore') return explicit
  // The map-first Explore view is the default; Build is an explicit opt-in via `view=build`.
  return 'explore'
}

function clampStoredWidth(width: number | undefined, fallback: number): number {
  if (typeof width !== 'number' || !Number.isFinite(width)) return fallback
  return Math.min(DESKTOP_SIDEBAR_MAX_WIDTH, Math.max(DESKTOP_SIDEBAR_MIN_WIDTH, Math.round(width)))
}

function readLayoutPrefs(lab: ScoreLabKind): StoredLayoutPrefs {
  try {
    const raw = window.localStorage.getItem(layoutStorageKey(lab))
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    return typeof parsed === 'object' && parsed !== null ? (parsed as StoredLayoutPrefs) : {}
  } catch {
    return {}
  }
}

function writeLayoutPrefs(lab: ScoreLabKind, prefs: StoredLayoutPrefs) {
  try {
    window.localStorage.setItem(layoutStorageKey(lab), JSON.stringify(prefs))
  } catch {
    // Private browsing or full storage — layout prefs just won't persist.
  }
}

/**
 * Composition root for the Index Lab (score builder) and its two lens labs. All three
 * run the same data pipeline; `lab` fixes what the map shows:
 * - `index` — the composite score, with the Build view, equation bar, and ranked regions;
 * - `density` — one metric painted across the study area (Density Lab);
 * - `correlate` — the relationship between two metrics (Correlation Lab).
 *
 * Responsibilities are split across dedicated hooks:
 * - `useScoreBuilderState` — all control state (boundary, weights, sources, presets,
 *   examples, modes, selection) behind a reducer, plus URL/share synchronisation;
 * - `useScoreBuilderDatasets` — raw dataset fetching gated on the enabled sources;
 * - `useScoreBuilderPointRecords` — per-domain point/line/buffer record collections;
 * - `useScoreBuilderMetricRows` — region aggregation into metric rows and ranges;
 * - `useScoreBuilderResults` — scoring, ranking, filtering, and derived analysis;
 * - `useScoreBuilderMapColors` — map fill colors for the active lens.
 */
function ScoreBuilderPage({ lab = 'index' }: { lab?: ScoreLabKind }) {
  const sb = useScoreBuilderState(lab)
  const { state } = sb
  const isDesktop = !useIsMobile()
  const isIndexLab = lab === 'index'
  const labInfo = getScoreLab(lab)

  // Build/Explore split: same state, two layouts. The choice is linkable via `view=`.
  const [, setSearchParams] = useSearchParams()
  const [viewMode, setViewModeState] = useState<LabViewMode>(() => initialLabViewMode(lab))
  const setViewMode = useCallback(
    (mode: LabViewMode) => {
      setViewModeState(mode)
      // Built on the address as it stands: the router's params can lag it.
      const next = new URLSearchParams(window.location.search)
      next.set('view', mode)
      setSearchParams(next, { replace: true })
    },
    [setSearchParams],
  )

  // Panel visibility: explicit user choice (localStorage) wins; otherwise default to open,
  // except the right panel below `xl` where both panels would crowd out the map. A lens
  // lab's sidebar holds all of its controls, so it opens even on a deep link.
  const [showSidebar, setShowSidebar] = useState(
    () => readLayoutPrefs(lab).showSidebar ?? (lab !== 'index' || !sb.initializedFromUrlWeights),
  )
  const [showRightSidebar, setShowRightSidebar] = useState(() => {
    const stored = readLayoutPrefs(lab).showRightSidebar
    if (stored != null) return stored
    if (typeof window !== 'undefined' && !window.matchMedia(BOTH_PANELS_MEDIA_QUERY).matches) return false
    return !sb.initializedFromUrlWeights
  })
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [recipesOpen, setRecipesOpen] = useState(false)
  const [bcEnviroScreenMapVariable, setBcEnviroScreenMapVariable] = useState<BcEnviroScreenMapVariable>(
    BC_ENVIRO_SCREEN_DEFAULT_MAP_VARIABLE,
  )
  const [bcEnviroScreenColorBins, setBcEnviroScreenColorBins] = useState(BC_ENVIRO_SCREEN_DEFAULT_COLOR_BINS)
  const [sidebarWidth, setSidebarWidth] = useState(() =>
    clampStoredWidth(readLayoutPrefs(lab).sidebarWidth, DEFAULT_SIDEBAR_WIDTH),
  )
  const [rightSidebarWidth, setRightSidebarWidth] = useState(() =>
    clampStoredWidth(readLayoutPrefs(lab).rightSidebarWidth, DEFAULT_RIGHT_SIDEBAR_WIDTH),
  )

  // Persist panel widths after drags settle rather than on every pointer move.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const prefs = readLayoutPrefs(lab)
      if (prefs.sidebarWidth === sidebarWidth && prefs.rightSidebarWidth === rightSidebarWidth) return
      writeLayoutPrefs(lab, { ...prefs, sidebarWidth, rightSidebarWidth })
    }, 400)
    return () => window.clearTimeout(timer)
  }, [lab, rightSidebarWidth, sidebarWidth])

  const toggleSidebar = useCallback(() => {
    setShowSidebar((current) => {
      writeLayoutPrefs(lab, { ...readLayoutPrefs(lab), showSidebar: !current })
      return !current
    })
  }, [lab])
  const toggleRightSidebar = useCallback(() => {
    setShowRightSidebar((current) => {
      writeLayoutPrefs(lab, { ...readLayoutPrefs(lab), showRightSidebar: !current })
      return !current
    })
  }, [lab])

  const datasets = useScoreBuilderDatasets({
    enabledSourceSet: sb.enabledSourceSet,
    boundarySource: state.boundarySource,
    selectedRegionLevel: sb.selectedRegionLevel,
    customMetricRecipes: state.customMetricRecipes,
    climateHealthRegion:
      state.methodSettings.aggregation === 'climateHealthCategories' ? state.methodSettings.climateHealth.region : null,
  })

  // User-uploaded datasets (Dexie/IndexedDB) join the recipe pipeline as `user.*` sources.
  const userDatasets = useUserDatasets()
  const datasetCollections = useMemo(
    () => ({ ...datasets.datasetCollections, ...userDatasets.collections }),
    [datasets.datasetCollections, userDatasets.collections],
  )
  const datasetProfiles = useMemo(
    () => ({ ...datasets.datasetProfiles, ...userDatasets.profiles }),
    [datasets.datasetProfiles, userDatasets.profiles],
  )

  // Two metrics are expensive, so they only compute when something shows them: a weight
  // in the Index Lab, or the lens metric of the Density and Correlation labs.
  const lensMetrics = useMemo<ScoreMetricKey[]>(
    () =>
      state.densityMode
        ? [state.densityMetric]
        : state.correlateMode
          ? [state.correlateMetricX, state.correlateMetricY]
          : [],
    [state.correlateMetricX, state.correlateMetricY, state.correlateMode, state.densityMetric, state.densityMode],
  )
  const metricIsShown = (metric: ScoreMetricKey) => (state.weights[metric] ?? 0) !== 0 || lensMetrics.includes(metric)

  const points = useScoreBuilderPointRecords({
    enabledSourceSet: sb.enabledSourceSet,
    datasets,
    selectedNetworks: state.selectedNetworks,
    parkBufferAccessNeeded: metricIsShown('parkAccessGap1Mile'),
  })

  // Keep the control state in sync with the networks present in the monitor data.
  const { onNetworksLoaded } = sb
  useEffect(() => {
    onNetworksLoaded(points.allNetworks)
  }, [onNetworksLoaded, points.allNetworks])

  // The MI-surface zonal aggregation is expensive, so it only runs when the user
  // actually weights the metric (turning the raster into a scored, ranked input).
  const walkabilityMiByRegion = useWalkabilityMiZonal(metricIsShown('walkabilityMiSurface'), datasets.regions)

  const { regionMetricRows, metricRanges, metricValueLists } = useScoreBuilderMetricRows({
    regions: datasets.regions,
    points,
    customMetricRecipes: state.customMetricRecipes,
    censusCategoryData: datasets.censusCategoryData,
    datasetCollections,
    healthyPlanPgEnabled: sb.enabledSourceSet.has('healthyPlanPg'),
    activeMetricDefinitions: sb.activeMetricDefinitions,
    walkabilityMiByRegion,
    bcEnviroScreenRowsByLhaCode: datasets.bcEnviroScreen.rowsByLhaCode,
    climateHealthRowsByDauid: datasets.climateHealthRowsByDauid,
    publishedIndexRowsByCode: datasets.publishedIndexRowsByCode,
    areaMeasureRowsByCode: datasets.areaMeasureRowsByCode,
    leaveOutUnmeasured: !isIndexLab,
  })

  const results = useScoreBuilderResults({
    control: state,
    selectedRegionLevel: sb.selectedRegionLevel,
    activeMetricDefinitions: sb.activeMetricDefinitions,
    regionMetricRows,
    metricRanges,
    metricValueLists,
  })

  const { correlationResult, correlationTopPairs, mapRegionFillColors } = useScoreBuilderMapColors({
    correlateMode: state.correlateMode,
    correlateMetricX: state.correlateMetricX,
    correlateMetricY: state.correlateMetricY,
    correlateVisStyle: state.correlateVisStyle,
    densityMode: state.densityMode,
    densityMetric: state.densityMetric,
    regionMetricRows,
    metricRanges,
    scoredRegions: results.scoredRegions,
    scorePaletteProfile: results.scorePaletteProfile,
    visualOutput: state.methodSettings.visualOutput,
    mapColorScale: state.methodSettings.mapColorScale,
    scoreSpread: results.scoreSpread,
    canUseWalkabilitySourceSurface: sb.canUseWalkabilitySourceSurface,
    showWalkabilitySourceSurface: sb.showWalkabilitySourceSurface,
  })

  const bcEnviroScreenMapActive =
    state.methodSettings.aggregation === 'bcEnviroScreenProduct' && !state.correlateMode && !state.densityMode
  const bcEnviroScreenMapView = useMemo(
    () =>
      bcEnviroScreenMapActive
        ? buildBcEnviroScreenMapView(
            results.unfilteredScoredRegions,
            bcEnviroScreenMapVariable,
            bcEnviroScreenColorBins,
          )
        : null,
    [bcEnviroScreenColorBins, bcEnviroScreenMapActive, bcEnviroScreenMapVariable, results.unfilteredScoredRegions],
  )
  // The spatial pattern of what the map shows. It runs only while its section is open or
  // the map shows clusters, and never inside the scoring passes.
  const [spatialPanelOpen, setSpatialPanelOpen] = useState(false)
  const spatial = useLabSpatialPattern({
    lab,
    regions: datasets.regions,
    regionMetricRows,
    scoredRegions: results.scoredRegions,
    correlationPoints: correlationResult.points,
    densityMetric: state.densityMetric,
    correlateMetricX: state.correlateMetricX,
    correlateMetricY: state.correlateMetricY,
    correlateVisStyle: state.correlateVisStyle,
    correlateClusterVariable: state.correlateClusterVariable,
    clusterMap: state.clusterMap,
    clusterFdr: state.clusterFdr,
    panelOpen: spatialPanelOpen,
    boundarySurface: !sb.showWalkabilitySourceSurface,
  })

  // The "compare to" lens: only on the Index Lab's own score map (not the density, correlation
  // or cluster views, nor the walkability source surface, which recolour the map themselves).
  const [relativeLensMode, setRelativeLensMode] = useState<RelativeLensMode>('off')
  const relativeLensAvailable =
    isIndexLab &&
    !state.densityMode &&
    !state.correlateMode &&
    !spatial.clusterShown &&
    !sb.showWalkabilitySourceSurface
  // Commuting flows are per census subdivision: offered where the regions map to one.
  const commuteAvailable = COMMUTE_LEVELS.has(results.scoredRegions[0]?.region.level ?? '')
  const effectiveLensMode =
    !relativeLensAvailable || (isCommuteMode(relativeLensMode) && !commuteAvailable) ? 'off' : relativeLensMode
  const commuting = useCommutingData(isCommuteMode(effectiveLensMode))
  const lens = useRelativeLens({
    mode: effectiveLensMode,
    regions: results.scoredRegions,
    weights: state.weights,
    pinnedId: state.selectedRegionId,
    commuting: commuting.data,
  })
  const relativeLens = useMemo(
    () => (lens.classes ? { featureState: lens.featureState, classes: lens.classes } : null),
    [lens.classes, lens.featureState],
  )

  const resolvedMapRegionFillColors =
    spatial.fillColors ?? bcEnviroScreenMapView?.regionFillColors ?? mapRegionFillColors

  // Drop stale selection/insight ids once their regions leave the scored set.
  const { selectRegion, closeRegionInsight } = sb
  useEffect(() => {
    if (state.selectedRegionId && !results.selectedRegion) selectRegion(null)
  }, [results.selectedRegion, selectRegion, state.selectedRegionId])

  useEffect(() => {
    if (state.regionInsightRegionId && !results.regionInsightRegion) closeRegionInsight()
  }, [closeRegionInsight, results.regionInsightRegion, state.regionInsightRegionId])

  const excludedRegionCount = Math.max(0, results.unfilteredScoredRegions.length - results.scoredRegions.length)
  const activeRecipeLabel = results.activeExample?.label || results.activePreset?.label || 'Custom index'

  // Scenario A/B: a user-pinned snapshot of the ranking that later edits are diffed against.
  const [baseline, setBaseline] = useState<BaselineSnapshot | null>(null)
  const pinBaseline = useCallback(() => {
    setBaseline(captureBaselineSnapshot(results.scoredRegions, activeRecipeLabel))
  }, [activeRecipeLabel, results.scoredRegions])
  const clearBaseline = useCallback(() => setBaseline(null), [])
  const baselineComparison = useMemo(
    () => (baseline ? compareAgainstBaseline(baseline, results.scoredRegions) : null),
    [baseline, results.scoredRegions],
  )

  // Deep links from a project package carry a `project` param (read once at mount — the
  // URL-persistence effect strips it). Once the recipe's data is fully scored, pin the
  // project as the baseline so edits are compared against the published version.
  const projectContextSlug = useAtomValue(projectSlugAtom)
  const projectContextTitle = AsyncResult.getOrElse(useAtomValue(projectTitleAtom), () => null)
  const projectBaselinePinned = useRef(false)
  useEffect(() => {
    if (!projectContextSlug || !projectContextTitle || projectBaselinePinned.current) return
    if (datasets.loading || results.scoredRegions.length === 0) return
    projectBaselinePinned.current = true
    // One-shot pin after the async scoring settles; the ref guard prevents any cascade.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBaseline(captureBaselineSnapshot(results.scoredRegions, `Project: ${projectContextTitle}`))
  }, [datasets.loading, projectContextSlug, projectContextTitle, results.scoredRegions])

  const tableColumns = useMemo(
    () =>
      lab === 'index'
        ? indexLabColumns(sb.activeMetricDefinitions, state.weights)
        : lensLabColumns(
            sb.activeMetricDefinitions,
            lab === 'density' ? [state.densityMetric] : [state.correlateMetricX, state.correlateMetricY],
          ),
    [
      lab,
      sb.activeMetricDefinitions,
      state.correlateMetricX,
      state.correlateMetricY,
      state.densityMetric,
      state.weights,
    ],
  )
  const tableSources = useMemo(
    () => [
      defineTableSource<ScoredBoundaryRegion>({
        id: 'regions',
        label: 'Regions',
        color: '#6366f1',
        shape: 'fill',
        // What the map draws. The sidebar's search narrows its own list, and the table has its own search.
        rows: results.scoredRegions,
        columns: tableColumns,
        getRowId: (entry) => entry.region.id,
        getRowBounds: (entry) => entry.region.bounds,
        status: datasets.loading ? 'loading' : 'ready',
        emptyMessage: 'No regions match these filters.',
        exportFileName: lab === 'index' ? 'index-lab-regions' : `${lab}-lab-regions`,
      }),
    ],
    [datasets.loading, lab, results.scoredRegions, tableColumns],
  )
  const table = useMapTable({
    sources: tableSources,
    selectedRowId: state.selectedRegionId,
    // A map click toggles, and a table row only ever means "show this one".
    onSelectRow: (entry: ScoredBoundaryRegion) => {
      if (state.selectedRegionId !== entry.region.id) sb.handleMapRegionClick(entry.region.id)
    },
    // ScoreBuilderMap fits the selected region, which also covers a click on the map.
    flyOnSelect: false,
    // The phone action strip and the desktop map panels both start in the standard corner.
    inlineButton: true,
  })

  const mapInstanceRef = useRef<MapRef | null>(null)
  const handleMapInstance = useCallback((map: MapRef | null) => {
    mapInstanceRef.current = map
  }, [])

  const activeRecipe = results.activeExample ?? results.activePreset
  // Another method can turn a score round, so the reading only stands while the recipe's own is on.
  const highScore =
    activeRecipe?.methodSettings?.aggregation === state.methodSettings.aggregation
      ? indexEntryForRecipe(activeRecipe.key)?.high
      : undefined
  const activeRecipeQuestion = results.activeExample
    ? results.activeExample.question
    : (results.activePreset?.description ?? 'Custom index built in the PGMaps Index Lab.')
  const activeRecipeDescription = highScore ? `High score: ${highScore}. ${activeRecipeQuestion}` : activeRecipeQuestion

  const handleExportProjectPackage = useCallback(
    (label: string) => {
      const pkg = buildProjectPackageFromShareState(
        sb.buildShareState(),
        label.trim() || activeRecipeLabel,
        activeRecipeDescription,
      )
      downloadProjectPackage(pkg)
    },
    [activeRecipeDescription, activeRecipeLabel, sb],
  )

  // Exports carry what the view shows; every other metric would be a column of zeros
  // from a switched-off source.
  const exportMetrics = useMemo(
    () =>
      isIndexLab
        ? indexExportMetrics(sb.activeMetricDefinitions, state.methodSettings, state.weights)
        : sb.activeMetricDefinitions.filter((metric) => lensMetrics.includes(metric.key)),
    [isIndexLab, lensMetrics, sb.activeMetricDefinitions, state.methodSettings, state.weights],
  )

  // Regions the lens cannot measure, drawn in the no-data colour.
  const noDataCount = useMemo(
    () =>
      results.scoredRegions.filter((entry) => lensMetrics.some((metric) => !Number.isFinite(entry.metrics[metric])))
        .length,
    [lensMetrics, results.scoredRegions],
  )

  const mapImageLegend = useMemo<MapImageLegend | null>(() => {
    if (spatial.imageLegend) return spatial.imageLegend
    if (lab === 'correlate')
      return correlationImageLegend(
        state.correlateMetricX,
        state.correlateMetricY,
        state.correlateVisStyle === 'residual',
        noDataCount > 0,
      )
    if (lab === 'density') return densityImageLegend(state.densityMetric, metricRanges, noDataCount > 0)
    if (bcEnviroScreenMapActive || sb.canUseWalkabilitySourceSurface) return null
    return indexImageLegend(results.scorePaletteProfile, state.methodSettings, results.scoreSpread)
  }, [
    bcEnviroScreenMapActive,
    lab,
    metricRanges,
    noDataCount,
    results.scorePaletteProfile,
    results.scoreSpread,
    sb.canUseWalkabilitySourceSurface,
    spatial.imageLegend,
    state.correlateMetricX,
    state.correlateMetricY,
    state.correlateVisStyle,
    state.densityMetric,
    state.methodSettings,
  ])

  const [exportError, setExportError] = useState<string | null>(null)
  const handleExport = useCallback(
    (format: ScoreBuilderExportFormat) => {
      setExportError(null)
      const reportFailure = (cause: unknown) =>
        setExportError(cause instanceof Error ? cause.message : 'The export failed. Try again.')
      const { stem, subtitle } = labExportDetails(lab)
      if (format === 'png') {
        const map = mapInstanceRef.current
        if (!map) {
          setExportError('The map is not ready yet. Try again in a moment.')
          return
        }
        exportMapImage(map, {
          title: isIndexLab ? activeRecipeLabel : labInfo.title,
          subtitle,
          legend: mapImageLegend,
          filename: `${stem}-map.png`,
        }).catch(reportFailure)
        return
      }
      if (format === 'pdf') {
        exportPdfReport({
          map: mapInstanceRef.current,
          title: activeRecipeLabel,
          description: activeRecipeDescription,
          equationPreview: results.equationPreview,
          methodSettings: state.methodSettings,
          scoredRegions: results.scoredRegions,
          activeMetricCount: exportMetrics.length,
          scoreSpread: results.scoreSpread,
        }).catch(reportFailure)
        return
      }
      exportScoredRegions(format, results.scoredRegions, {
        metrics: exportMetrics,
        aggregation: state.methodSettings.aggregation,
        includeScores: isIndexLab,
        filenameStem: `${stem}-regions`,
        clusters: spatial.exportColumns,
      })
    },
    [
      activeRecipeDescription,
      activeRecipeLabel,
      exportMetrics,
      isIndexLab,
      lab,
      labInfo.title,
      mapImageLegend,
      results.equationPreview,
      results.scoreSpread,
      results.scoredRegions,
      spatial.exportColumns,
      state.methodSettings,
    ],
  )

  const { handleShareUrl } = sb
  const labQuery = useCallback(async () => {
    // The address bar holds the whole equation, but for a metric the reader made.
    if (state.customMetricRecipes.length) await handleShareUrl()
    return window.location.search.slice(1)
  }, [handleShareUrl, state.customMetricRecipes])
  const areaScoreUses = useAreaScoreUses({
    title: activeRecipeLabel,
    regions: results.scoredRegions,
    boundarySource: state.boundarySource,
    regionLevel: sb.selectedRegionLevel,
    labQuery,
    onError: setExportError,
  })

  const studyAreaBounds = useMemo(() => regionsBounds(datasets.regions), [datasets.regions])
  const foodRisk = useFoodRiskPoints({
    restaurants: datasets.restaurants,
    weights: state.weights,
    aggregation: state.methodSettings.aggregation,
    scoreMapShown:
      isIndexLab && state.showPoints && !state.densityMode && !state.correlateMode && !spatial.clusterShown,
  })

  const unrankedRegions = useMemo(() => {
    if (results.scoredRegions.length === results.unfilteredScoredRegions.length) return []
    const ranked = new Set(results.scoredRegions.map((entry) => entry.region.id))
    return results.unfilteredScoredRegions.filter(
      (entry) => !ranked.has(entry.region.id) && entry.dataCoverageScore < MINIMUM_DATA_COVERAGE,
    )
  }, [results.scoredRegions, results.unfilteredScoredRegions])

  const regionTooltips = useMemo(() => {
    const tooltips: Record<string, string> = {}
    for (const entry of results.scoredRegions) {
      const rows: Array<readonly [string, string]> = isIndexLab
        ? []
        : lensMetrics.map(
            (metric) => [getMetricLabel(metric), formatMetricValue(metric, entry.metrics[metric], true)] as const,
          )
      if (spatial.clusterShown) {
        const cluster = spatial.summary?.clusterById.get(entry.region.id) ?? 'none'
        rows.push(['Cluster', CLUSTER_LABELS[cluster]])
      }
      tooltips[entry.region.id] = mapTooltipHtml({
        title: entry.region.name,
        lines: isIndexLab ? [`#${entry.rank} · score ${formatScore(entry.score)}`] : [],
        rows,
      })
    }
    return tooltips
  }, [isIndexLab, lensMetrics, results.scoredRegions, spatial.clusterShown, spatial.summary])

  const lensCoverage = useMemo(() => {
    if (isIndexLab || datasets.loading) return null
    const total = results.unfilteredScoredRegions.length
    const covered = results.unfilteredScoredRegions.filter((entry) =>
      lensMetrics.every((metric) => metricHasCoverage(metric, entry.counts)),
    ).length
    return { covered, total }
  }, [datasets.loading, isIndexLab, lensMetrics, results.unfilteredScoredRegions])

  const mapMonitors = !isIndexLab || showsIndexMonitors(state.weights) ? points.filteredMonitors : []
  const sensorDataDate = useMemo(
    () => latestObservationMonth(points.filteredMonitors.map((monitor) => monitor.dateObserved)),
    [points.filteredMonitors],
  )

  const studyAreaKey = `${state.boundarySource}|${sb.selectedRegionLevel}`
  const [dismissedCoverageNotice, setDismissedCoverageNotice] = useState<string | null>(null)
  const rankedCount = results.scoredRegions.length
  const lowCoverageCount = results.lowCoverageExcludedCount
  const showCoverageNotice =
    !datasets.loading &&
    lowCoverageCount > 0 &&
    (rankedCount === 0 ||
      (dismissedCoverageNotice !== studyAreaKey &&
        rankedCount / (rankedCount + lowCoverageCount) < COVERAGE_NOTICE_SHARE))

  const openRecipes = useCallback(() => setRecipesOpen(true), [])
  const openSettings = useCallback(() => setSettingsOpen(true), [])

  const regionNames = useMemo(
    () => new Map(datasets.regions.map((region) => [region.id, region.name])),
    [datasets.regions],
  )
  const spatialGlobal = spatial.summary?.global
  const spatialPatternSection = sb.showWalkabilitySourceSurface ? null : (
    <div className="border-b border-border" data-score-builder-section-id="spatialPattern">
      <CollapsibleSection
        open={spatialPanelOpen}
        onOpenChange={setSpatialPanelOpen}
        label={<span className="text-sm font-semibold">Spatial pattern</span>}
        summary={spatialGlobal ? `Moran's I ${spatialGlobal.I.toFixed(2)}` : "Moran's I"}
        className="bg-transparent px-1"
        contentClassName="px-3 pb-4"
      >
        <SpatialPatternPanel
          variableLabel={spatial.variableLabel}
          summary={spatial.summary}
          regionNames={regionNames}
          mapCounts={spatial.mapCounts}
          fdr={state.clusterFdr}
          onFdrChange={sb.setClusterFdr}
          clusterMap={
            lab === 'correlate'
              ? undefined
              : {
                  on: state.clusterMap,
                  onChange: sb.setClusterMap,
                  valueLabel: lab === 'density' ? 'Density' : 'Score',
                }
          }
          variablePicker={
            lab === 'correlate' ? (
              <SegmentedControl
                label="Spatial pattern of"
                size="sm"
                value={state.correlateClusterVariable}
                onChange={sb.setCorrelateClusterVariable}
                options={[
                  { value: 'y', label: 'Metric Y' },
                  { value: 'x', label: 'Metric X' },
                  { value: 'residual', label: 'Residuals' },
                ]}
              />
            ) : undefined
          }
        />
      </CollapsibleSection>
    </div>
  )

  const desktopLeftPanel = (
    <ScoreBuilderLeftPanel
      boundarySource={state.boundarySource}
      onBoundarySourceChange={sb.setBoundarySource}
      selectedRegionLevel={sb.selectedRegionLevel}
      onRegionLevelChange={sb.handleRegionLevelChange}
      weights={state.weights}
      metrics={sb.activeMetricDefinitions}
      onAddMetric={sb.handleAddMetric}
      onWeightChange={sb.handleWeightChange}
      enabledDataSources={state.enabledDataSources}
      onToggleDataSource={sb.toggleDataSource}
      onEnableDataSource={sb.enableDataSource}
      networkCounts={points.networkCounts}
      selectedNetworks={state.selectedNetworks}
      onToggleNetwork={sb.toggleNetwork}
      onSelectAllNetworks={sb.selectAllNetworks}
      onClearNetworks={sb.clearNetworks}
      showPoints={state.showPoints}
      onTogglePoints={sb.togglePoints}
      regionCount={results.scoredRegions.length}
      canUseWalkabilitySourceSurface={sb.canUseWalkabilitySourceSurface}
      mapSurface={state.mapSurface}
      onMapSurfaceChange={sb.handleMapSurfaceChange}
      customMetricRecipes={state.customMetricRecipes}
      datasetProfiles={datasetProfiles}
      onCreateCustomMetric={sb.handleCreateCustomMetric}
      onRemoveCustomMetric={sb.handleRemoveCustomMetric}
      userDatasets={userDatasets.summaries}
      onUploadUserDataset={userDatasets.uploadDataset}
      onRemoveUserDataset={userDatasets.removeDataset}
    />
  )

  const desktopRightPanel = (
    <ScoreBuilderRightPanel
      metrics={sb.activeMetricDefinitions}
      loading={datasets.loading}
      dataErrors={datasets.dataErrors}
      weights={state.weights}
      activePresetKey={results.activePresetKey}
      hasActiveBoundarySurface={!sb.showWalkabilitySourceSurface}
      scoreSpread={results.scoreSpread}
      populationEquitySummary={results.populationEquitySummary}
      regions={results.scoredRegions}
      filteredRegions={results.filteredRegions}
      selectedRegion={results.selectedRegion}
      selectedRegionDrivers={results.selectedRegionDrivers}
      searchQuery={state.searchQuery}
      onSearchQueryChange={sb.setSearchQuery}
      onRegionSelect={sb.selectRegion}
      onClearRegionSelection={sb.clearRegionSelection}
      onOpenRegionInsight={sb.handleOpenRegionInsight}
      comparisonIds={state.comparisonIds}
      comparisonRegions={results.comparisonRegions}
      onToggleComparison={sb.toggleComparison}
      onClearComparison={sb.clearComparison}
      onExport={handleExport}
      uses={areaScoreUses}
      onShareUrl={sb.handleShareUrl}
      activeExampleKey={results.resolvedExampleKey}
      baseline={baseline}
      baselineComparison={baselineComparison}
      onPinBaseline={pinBaseline}
      onClearBaseline={clearBaseline}
      spatialPattern={spatialPatternSection}
    />
  )

  const mobileSidebar = (
    <ScoreBuilderSidebar
      className="h-full w-full border-0 shadow-none"
      loading={datasets.loading}
      dataErrors={datasets.dataErrors}
      activeRecipeLabel={activeRecipeLabel}
      activeRecipeDescription={activeRecipeDescription}
      boundarySource={state.boundarySource}
      onBoundarySourceChange={sb.setBoundarySource}
      selectedRegionLevel={sb.selectedRegionLevel}
      onRegionLevelChange={sb.handleRegionLevelChange}
      metrics={sb.activeMetricDefinitions}
      weights={state.weights}
      equationModel={results.equationModel}
      methodSettings={state.methodSettings}
      onMethodSettingsChange={sb.setMethodSettings}
      onWeightChange={sb.handleWeightChange}
      onAddMetric={sb.handleAddMetric}
      enabledDataSources={state.enabledDataSources}
      onToggleDataSource={sb.toggleDataSource}
      onEnableDataSource={sb.enableDataSource}
      showPoints={state.showPoints}
      onTogglePoints={sb.togglePoints}
      canUseWalkabilitySourceSurface={sb.canUseWalkabilitySourceSurface}
      mapSurface={state.mapSurface}
      onMapSurfaceChange={sb.handleMapSurfaceChange}
      scoreSpread={results.scoreSpread}
      populationEquitySummary={results.populationEquitySummary}
      regions={results.scoredRegions}
      filteredRegions={results.filteredRegions}
      selectedRegion={results.selectedRegion}
      selectedRegionDrivers={results.selectedRegionDrivers}
      searchQuery={state.searchQuery}
      onSearchQueryChange={sb.setSearchQuery}
      onRegionSelect={sb.selectRegion}
      onClearRegionSelection={sb.clearRegionSelection}
      onOpenRegionInsight={sb.handleOpenRegionInsight}
      comparisonIds={state.comparisonIds}
      comparisonRegions={results.comparisonRegions}
      onToggleComparison={sb.toggleComparison}
      onClearComparison={sb.clearComparison}
      onExport={handleExport}
      uses={areaScoreUses}
      onShareUrl={sb.handleShareUrl}
      baseline={baseline}
      baselineComparison={baselineComparison}
      onPinBaseline={pinBaseline}
      onClearBaseline={clearBaseline}
      onOpenRecipes={openRecipes}
      onOpenSettings={openSettings}
      onOpenBuild={() => setViewMode('build')}
      spatialPattern={spatialPatternSection}
    />
  )

  const lensSidebarProps = {
    dataErrors: datasets.dataErrors,
    regionCount: results.scoredRegions.length,
    metrics: sb.activeMetricDefinitions,
    boundarySource: state.boundarySource,
    onBoundarySourceChange: sb.setBoundarySource,
    selectedRegionLevel: sb.selectedRegionLevel,
    onRegionLevelChange: sb.handleRegionLevelChange,
    enabledDataSources: state.enabledDataSources,
    onToggleDataSource: sb.toggleDataSource,
    onEnableDataSource: sb.enableDataSource,
    showPoints: state.showPoints,
    onTogglePoints: sb.togglePoints,
    lensCoverage,
    // Desktop exports live in the header, which the phone layout does not show.
    onExport: isDesktop ? undefined : handleExport,
    exportFormats: LENS_EXPORT_FORMATS,
    selectedRegion: results.selectedRegion,
    onRegionSelect: sb.selectRegion,
    onClearRegionSelection: sb.clearRegionSelection,
    className: isDesktop ? 'border-r border-border shadow-xl' : 'border-0 shadow-none',
    showDescription: !isDesktop,
    spatialPattern: spatialPatternSection,
  }
  const lensSidebar =
    lab === 'density' ? (
      <LensLabSidebar
        {...lensSidebarProps}
        lab="density"
        densityMetric={state.densityMetric}
        onDensityMetricChange={sb.setDensityMetric}
        densitySummary={results.densitySummary}
        densityLeaders={results.densityLeaders}
      />
    ) : (
      <LensLabSidebar
        {...lensSidebarProps}
        lab="correlate"
        correlateMetricX={state.correlateMetricX}
        correlateMetricY={state.correlateMetricY}
        onCorrelateMetricXChange={sb.setCorrelateMetricX}
        onCorrelateMetricYChange={sb.setCorrelateMetricY}
        correlateVisStyle={state.correlateVisStyle}
        onCorrelateVisStyleChange={sb.setCorrelateVisStyle}
        correlationResult={correlationResult}
        residualPattern={spatial.residualPattern}
        correlationTopPairs={correlationTopPairs}
        onApplyTopPair={sb.applyCorrelatePair}
      />
    )

  // On a phone the sheet peeks the selected region and, in a lens lab, its lens values.
  const selectedRegion = results.selectedRegion
  const mobilePeekSubtitle = (() => {
    if (!selectedRegion) {
      const count = formatRegionCount(results.scoredRegions.length)
      return isIndexLab ? `${count} · avg ${results.scoreSpread.average.toFixed(1)}` : count
    }
    if (lab === 'density') {
      return `${selectedRegion.region.name} · ${formatMetricValue(state.densityMetric, selectedRegion.metrics[state.densityMetric], true)}`
    }
    if (lab === 'correlate') {
      const x = formatMetricValue(state.correlateMetricX, selectedRegion.metrics[state.correlateMetricX], true)
      const y = formatMetricValue(state.correlateMetricY, selectedRegion.metrics[state.correlateMetricY], true)
      return `${selectedRegion.region.name} · ${x} / ${y}`
    }
    return `#${selectedRegion.rank} ${selectedRegion.region.name}`
  })()

  const buildView = (
    <ScoreBuilderBuildView
      weights={state.weights}
      metrics={sb.activeMetricDefinitions}
      enabledDataSources={state.enabledDataSources}
      onEnableDataSource={sb.enableDataSource}
      onWeightChange={sb.handleWeightChange}
      onAddMetric={sb.handleAddMetric}
      equationModel={results.equationModel}
      methodSettings={state.methodSettings}
      onMethodSettingsChange={sb.setMethodSettings}
      boundarySource={state.boundarySource}
      onBoundarySourceChange={sb.setBoundarySource}
      selectedRegionLevel={sb.selectedRegionLevel}
      onRegionLevelChange={sb.handleRegionLevelChange}
      equationPreview={results.equationPreview}
      scoreSpread={results.scoreSpread}
      scoredRegions={results.scoredRegions}
      metricRanges={metricRanges}
      loading={datasets.loading}
      activeRecipeLabel={activeRecipeLabel}
      activeRecipeDescription={activeRecipeDescription}
      baseline={baseline}
      baselineComparison={baselineComparison}
      onPinBaseline={pinBaseline}
      onClearBaseline={clearBaseline}
      monitors={mapMonitors}
      showPoints={state.showPoints}
      regionFillColors={mapRegionFillColors}
      onSwitchToExplore={() => setViewMode('explore')}
      onOpenRecipes={openRecipes}
      onOpenSettings={openSettings}
      onUndo={sb.undo}
      onRedo={sb.redo}
      canUndo={sb.canUndo}
      canRedo={sb.canRedo}
      customMetricRecipes={state.customMetricRecipes}
      datasetProfiles={datasetProfiles}
      onCreateCustomMetric={sb.handleCreateCustomMetric}
      onRemoveCustomMetric={sb.handleRemoveCustomMetric}
      userDatasets={userDatasets.summaries}
      onUploadUserDataset={userDatasets.uploadDataset}
      onRemoveUserDataset={userDatasets.removeDataset}
    />
  )

  return (
    <>
      {viewMode === 'build' && buildView}
      {viewMode === 'explore' && (
        <div className="flex h-full min-h-0 flex-col">
          {/* Same header strip as the Build view, so the toggle and actions stay put on swap. */}
          {isDesktop &&
            (isIndexLab ? (
              <IndexLabHeader
                mode="explore"
                onSwitchToBuild={() => setViewMode('build')}
                title={activeRecipeLabel}
                description={activeRecipeDescription}
                onOpenRecipes={openRecipes}
                onOpenSettings={openSettings}
                history={{ onUndo: sb.undo, onRedo: sb.redo, canUndo: sb.canUndo, canRedo: sb.canRedo }}
                onExport={handleExport}
              />
            ) : (
              <IndexLabHeader
                title={labInfo.title}
                description={labInfo.description}
                onExport={handleExport}
                exportFormats={LENS_EXPORT_FORMATS}
              />
            ))}
          <div className="min-h-0 flex-1">
            <MapSectionLayout
              table={table}
              showDesktopSidebar={showSidebar}
              onToggleDesktopSidebar={toggleSidebar}
              desktopSidebarWidth={sidebarWidth}
              onDesktopSidebarWidthChange={setSidebarWidth}
              mobileInitialSheetState="collapsed"
              mobilePeekTitle={isIndexLab ? activeRecipeLabel : labInfo.title}
              mobilePeekSubtitle={mobilePeekSubtitle}
              sidebar={!isIndexLab ? lensSidebar : isDesktop ? desktopLeftPanel : mobileSidebar}
              rightSidebar={isDesktop && isIndexLab ? desktopRightPanel : undefined}
              showDesktopRightSidebar={showRightSidebar}
              onToggleDesktopRightSidebar={toggleRightSidebar}
              desktopRightSidebarWidth={rightSidebarWidth}
              onDesktopRightSidebarWidthChange={setRightSidebarWidth}
            >
              <div className="relative flex h-full min-h-0 flex-col">
                {isDesktop && isIndexLab && (
                  <ScoreBuilderEquationBar
                    model={results.equationModel}
                    region={results.selectedRegion}
                    onMethodSettingsChange={sb.setMethodSettings}
                    weights={state.weights}
                    metrics={sb.activeMetricDefinitions}
                    enabledDataSources={state.enabledDataSources}
                    onEnableDataSource={sb.enableDataSource}
                    methodSettings={state.methodSettings}
                    boundarySource={state.boundarySource}
                    selectedRegionLevel={sb.selectedRegionLevel}
                    equationPreview={results.equationPreview}
                    onWeightChange={sb.handleWeightChange}
                    onAddMetric={sb.handleAddMetric}
                  />
                )}

                <div className="relative min-h-0 flex-1">
                  <ScoreBuilderMap
                    regions={results.scoredRegions}
                    selectedRegionId={state.selectedRegionId}
                    monitors={mapMonitors}
                    showPoints={state.showPoints}
                    onRegionClick={sb.handleMapRegionClick}
                    regionFillColors={resolvedMapRegionFillColors}
                    walkabilitySourceSurface={sb.showWalkabilitySourceSurface}
                    sourceGridWeights={state.weights}
                    walkabilitySurfaceTuning={state.walkabilitySurfaceTuning}
                    loading={datasets.loading}
                    onMapInstance={handleMapInstance}
                    studyAreaBounds={studyAreaBounds}
                    unrankedRegions={unrankedRegions}
                    regionTooltips={regionTooltips}
                    table={table}
                    foodRiskPoints={foodRisk?.collection ?? null}
                    relativeLens={relativeLens}
                    onRegionHover={relativeLens ? lens.onRegionHover : undefined}
                  />

                  {isDesktop && <MapTableToolbar table={table.action} />}

                  {/* Keep cards below the measured actions, clear of the sidebar's handle and out of the zoom column. */}
                  <div
                    className={`pointer-events-none absolute ${isDesktop ? 'left-10' : 'left-2'} z-20 flex max-h-[calc(100%_-_var(--map-toolbar-bottom,0px)_-_1rem)] w-[min(18rem,calc(100%_-_4rem))] flex-col gap-2 overflow-y-auto empty:hidden max-md:left-[var(--pgmaps-toolbar-left)] max-md:max-w-[calc(100%_-_var(--pgmaps-toolbar-left)_-_var(--pgmaps-toolbar-right)_-_3rem)] [&>*]:pointer-events-auto [&>*]:shrink-0 ${BELOW_MAP_TOOLBAR}`}
                  >
                    {showCoverageNotice && (
                      <ScoreBuilderCoverageNotice
                        excludedCount={lowCoverageCount}
                        rankedCount={rankedCount}
                        onShowAnyway={() => sb.toggleScoreFilter('requireCoverage')}
                        onDismiss={rankedCount > 0 ? () => setDismissedCoverageNotice(studyAreaKey) : undefined}
                        className="static w-full translate-x-0"
                      />
                    )}

                    {bcEnviroScreenMapActive && !spatial.clusterShown && (
                      <BcEnviroScreenMapControls
                        variable={bcEnviroScreenMapVariable}
                        onVariableChange={setBcEnviroScreenMapVariable}
                        colorBins={bcEnviroScreenColorBins}
                        onColorBinsChange={setBcEnviroScreenColorBins}
                        isDesktop={isDesktop}
                        inline
                      />
                    )}

                    {relativeLensAvailable && (
                      <RelativeLensControl
                        mode={effectiveLensMode}
                        onModeChange={setRelativeLensMode}
                        classes={lens.classes}
                        commuteAvailable={commuteAvailable}
                        commuteFocus={lens.commuteFocus}
                        commuteStatus={commuting.loading ? 'loading' : commuting.missing ? 'missing' : 'ready'}
                        activeName={lens.activeRegion?.region.name ?? null}
                        pinned={lens.pinned}
                      />
                    )}
                  </div>

                  {exportError && (
                    <Notification
                      id="score-builder-export-error"
                      tone="error"
                      title="Export failed"
                      message={exportError}
                      onDismiss={() => setExportError(null)}
                      dismissLabel="Dismiss export error"
                    />
                  )}

                  {sb.showWalkabilitySourceSurface && (
                    <ScoreBuilderWalkabilitySurfacePanel
                      tuning={state.walkabilitySurfaceTuning}
                      onChange={sb.setWalkabilitySurfaceTuning}
                      metricWeights={state.weights}
                      isDesktop={isDesktop}
                    />
                  )}

                  {/* Phone strip: back to Labs, plus undo/redo in the Index Lab. Build, Recipes, and Settings live in the sheet. */}
                  {!isDesktop && (
                    <MapTableToolbar
                      table={table.action}
                      data-score-builder-mobile-actions="true"
                      actions={[
                        {
                          id: 'labs',
                          label: 'Labs',
                          ariaLabel: 'Back to Labs',
                          icon: ChevronLeft,
                          to: LABS_HOME_PATH,
                          iconOrder: 3,
                          menuOrder: 6,
                        },
                        isIndexLab && {
                          id: 'undo',
                          label: 'Undo',
                          icon: Undo2,
                          iconOrder: 2,
                          menuOrder: 5,
                          disabled: !sb.canUndo,
                          onSelect: sb.undo,
                        },
                        isIndexLab && {
                          id: 'redo',
                          label: 'Redo',
                          icon: Redo2,
                          iconOrder: 1,
                          menuOrder: 4,
                          disabled: !sb.canRedo,
                          onSelect: sb.redo,
                        },
                      ]}
                    />
                  )}

                  {!isDesktop && isIndexLab && results.selectedRegion && (
                    <ScoreBuilderMobileRegionCard
                      region={results.selectedRegion}
                      drivers={results.selectedRegionDrivers}
                      enabledDataSources={state.enabledDataSources}
                      pinned={state.comparisonIds.includes(results.selectedRegion.region.id)}
                      onOpenInsight={() => sb.handleOpenRegionInsight(results.selectedRegion!.region.id)}
                      onToggleComparison={() => sb.toggleComparison(results.selectedRegion!.region.id)}
                      onClose={sb.clearRegionSelection}
                    />
                  )}

                  {/* While the compare lens recolours the map, its panel is the key: one legend at a time. */}
                  {!relativeLens && (
                    <ScoreBuilderMapLegend
                      correlateMode={state.correlateMode}
                      correlateMetricX={state.correlateMetricX}
                      correlateMetricY={state.correlateMetricY}
                      correlateVisStyle={state.correlateVisStyle}
                      correlationResult={correlationResult}
                      densityMode={state.densityMode}
                      densityMetric={state.densityMetric}
                      densityRange={metricRanges[state.densityMetric]}
                      showWalkabilitySourceSurface={sb.showWalkabilitySourceSurface}
                      canUseWalkabilitySourceSurface={sb.canUseWalkabilitySourceSurface}
                      methodSettings={state.methodSettings}
                      scorePaletteProfile={results.scorePaletteProfile}
                      scoreSpread={results.scoreSpread}
                      enabledDataSourceCount={state.enabledDataSources.length}
                      regionCount={datasets.regions.length}
                      thinCoverageCount={results.thinCoverageCount}
                      lowCoverageExcludedCount={results.lowCoverageExcludedCount}
                      bcEnviroScreenMapView={bcEnviroScreenMapView}
                      sensorDataDate={sensorDataDate}
                      clusterLegend={spatial.legend}
                      foodRiskCounts={foodRisk?.counts ?? null}
                      showMonitors={state.showPoints && mapMonitors.length > 0}
                      noDataCount={noDataCount}
                    />
                  )}
                </div>
              </div>
            </MapSectionLayout>
          </div>
        </div>
      )}

      <RecipesDialog
        open={recipesOpen}
        onOpenChange={setRecipesOpen}
        boundarySource={state.boundarySource}
        activePresetKey={results.activePresetKey}
        onApplyPreset={sb.handleApplyPreset}
        activeExampleKey={results.resolvedExampleKey}
        onApplyExample={sb.applyExample}
        savedIndexes={sb.savedIndexes}
        onSaveIndex={sb.saveCurrentIndex}
        onApplySavedIndex={sb.applySavedIndex}
        onDeleteSavedIndex={sb.deleteSavedIndex}
        onExportProjectPackage={handleExportProjectPackage}
        activeRecipeLabel={activeRecipeLabel}
      />

      <ScoreBuilderRegionInsightDialog
        open={state.regionInsightOpen}
        onOpenChange={sb.handleRegionInsightOpenChange}
        region={results.regionInsightRegion}
        weights={state.weights}
        methodSettings={state.methodSettings}
        isMobile={!isDesktop}
        metrics={sb.activeMetricDefinitions}
      />

      <ScoreBuilderSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        weights={state.weights}
        methodSettings={state.methodSettings}
        onMethodSettingsChange={sb.setMethodSettings}
        componentSummaries={results.componentSummaries}
        activePresetKey={results.activePresetKey}
        equationModel={results.equationModel}
        scoreFilters={state.scoreFilters}
        onToggleScoreFilter={sb.toggleScoreFilter}
        scoreBands={results.scoreBands}
        scenarioComparison={results.scenarioComparison}
        regions={results.scoredRegions}
        totalRegionCount={results.unfilteredScoredRegions.length}
        excludedRegionCount={excludedRegionCount}
        scoreSpread={results.scoreSpread}
        robustnessResults={results.robustnessResults}
      />
    </>
  )
}

/**
 * The score builder and its labs, each mount in its own registry (`docs/state-atoms.md`,
 * **Registries**), started from the address it opens on (`labBindings`).
 */
export default function ScoreBuilderSection({ lab = 'index' }: { lab?: ScoreLabKind }) {
  const [searchParams] = useSearchParams()
  const [initialValues] = useState(() => labBindings(searchParams, lab))
  return (
    <ToolState initialValues={initialValues}>
      <ScoreBuilderPage lab={lab} />
    </ToolState>
  )
}
