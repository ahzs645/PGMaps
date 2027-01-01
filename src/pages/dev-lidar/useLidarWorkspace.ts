import { regionalSource, regionalLayers } from './regional/layers'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useIsMobile } from '@/hooks/useIsMobile'
import type { ColorSchemeType } from 'maplibre-gl-lidar'
import { useLidarBasemap, useLidarTerrain3d } from './lidarFrame'
import { transectProfileAtom } from './state/web'
import { DEFAULT_POINT_RAMP, type PointRampChoice } from './pointCloudRamp'
import { useAtomSet } from '@effect/atom-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import type { LidarPreferences, LidarRouteMemory } from './LidarRoutes'
import { useLidarSummary } from './useLidarSummary'
import { type TransectControl } from './NativeTransect'
import { REVIEW_WORKFLOWS, type ReviewWorkflow } from './reviewWorkflows'
import { defaultRoofOrigin, roofCentre, type RoofFeature, type RoofInspection } from './roofInspection'
import { isSpeciesMode, speciesLegend } from './species'
import { type BenchmarkPreview } from './TreeBenchmarks'
import { inProfile, revealCrown, sliceOverlay } from './treeInspection'
import type { IsolatedPoint } from './treeIsolation'
import { treeFeatures } from './treeIsolation'
import type { RasterKey } from './types'
import { useTreeInspection } from './useTreeInspection'
import { useTreeCrop, useTreeIsolation } from './useTreeIsolation'

import {
  analysisPresentation,
  featureCentre,
  INITIAL_ANALYSIS,
  sortedWorkflowFeatures,
  type AnalysisMode,
} from './analysisWorkflows'
import { heatmapLegend, isHeatmapMode } from './canopyHeatmaps'
import { FOREST_PALETTES, isForestMode } from './forestry'
import { useWorkflowData } from './useWorkflowData'

import type { WorkflowOptions } from './analysisWorkflows'
import { useLidarNavigation } from './useLidarNavigation'
import { toolForMode, type LidarToolId } from './workspaceTools'
import {
  isModeShown,
  pinnedFeatures,
  pinnedOptions,
  pinnedUnderActive,
  setPinned,
  type StandOverlay,
  type StandOverlays,
} from './stand/modes'
import type { StandLayer } from './stand/mapLayers'
import { isStandView } from './stand/views'
export type PanelTab = 'layers' | 'analysis' | 'results' | 'buildings' | 'methods' | 'files'
export function useLidarWorkspace({ analysisBase, cloudBase }: { analysisBase: string; cloudBase: string }) {
  const navigation = useLidarNavigation()
  const tool = navigation.tool
  const isLibrary = !tool
  const memory = useOutletContext<LidarRouteMemory>()
  const [remembered, setRemembered] = useState(() => memory?.read()?.remembered ?? new Map<string, WorkflowOptions>())
  const [lastModes, setLastModes] = useState(() => memory?.read()?.lastModes ?? new Map<LidarToolId, AnalysisMode>())
  const [owner, setOwner] = useState<string | undefined>()
  const [firstTreeFocus, setFirstTreeFocus] = useState(
    () => navigation.tool?.id === 'trees' && !memory?.read()?.lastModes.has('trees'),
  )
  const [treesRequested, setTreesRequested] = useState(false)
  const usePublishedData = !!tool && tool.id !== 'data' && tool.id !== 'explorer' && tool.id !== 'occlusion'
  const { summary, error, retrySummary } = useLidarSummary(analysisBase, usePublishedData)
  const [raster, setNativeRaster] = useState<RasterKey>(() => memory?.read()?.raster ?? 'height')
  const [regionalId, setRegionalId] = useState('')
  const [showTops, setShowTops] = useState(false)
  const setRaster = (key: RasterKey) => {
    setNativeRaster(key)
    setRegionalId('')
  }
  const [trees, setTrees] = useState(false)
  const [buildings, setBuildings] = useState(false)
  const [cloud, setCloud] = useState(false)
  const [reference, setReference] = useState(false)
  const [minTreeHeight, setMinTreeHeight] = useState(5)
  const [focus, setFocus] = useState<LidarPreferences['focus']>(
    () => memory?.read()?.focus ?? { index: -1, revision: 0 },
  )
  const [sceneGround, setSceneGround] = useState<number | null>(null)
  const [color, setColor] = useState<ColorSchemeType>('elevation')
  const [pointRamp, setPointRamp] = useState<PointRampChoice>(DEFAULT_POINT_RAMP)
  const [tab, setTab] = useState<PanelTab>('layers')
  /** The desktop sidebar. On phones the controls live in the layout's bottom sheet instead. */
  const [panelOpen, setPanelOpen] = useState(() => memory?.read()?.panelOpen ?? true)
  /** Bumped to fold the phone sheet to its peek, so a choice shows on the map. */
  const [sheetCollapse, setSheetCollapse] = useState(0)
  const [toolsOpen, setToolsOpen] = useState(false)
  // The map choices every tool's map follows, and the transect the map draws: atoms (`state/frame.ts`,
  // `state/web.ts`). The rest stays the page's own state: its input transitions below adjust it during
  // render, which an atom cannot take (a write there would update other components mid-render).
  const [basemap, setBasemap] = useLidarBasemap()
  const [terrain3d, setTerrain3d] = useLidarTerrain3d()
  const [labels, setLabels] = useState(() => memory?.read()?.labels ?? true)
  const [hillshade, setHillshade] = useState(false)
  const [surfaceVisible, setSurfaceVisible] = useState(false)
  const [surfaceOpacity, setSurfaceOpacity] = useState(0.65)
  const [analysisOptions, setAnalysisOptions] = useState(INITIAL_ANALYSIS)
  const [workflowsRequested, setWorkflowsRequested] = useState(false)
  const [meshVisible, setMeshVisible] = useState(true)
  const [pickedReturn, setPickedReturn] = useState<IsolatedPoint | null>(null)
  const [transectControl, setTransectControl] = useState<TransectControl>(() => ({
    active: false,
    width: memory?.read()?.transectWidth ?? 2,
    revision: 0,
  }))
  const setTransectProfile = useAtomSet(transectProfileAtom)
  const [benchmarkPreview, setBenchmarkPreview] = useState<BenchmarkPreview | null>(null)
  // The stand map's Layers list (`stand/`): analyses kept on whatever view is open, the open view's own analysis
  // switched off, and the overlays chosen there, which a change of view leaves alone.
  const [pinned, setPinnedModes] = useState(() => memory?.read()?.pinned ?? [])
  const [activeHidden, setActiveHidden] = useState(false)
  const [overlays, setOverlays] = useState<StandOverlays>(() => memory?.read()?.overlays ?? {})
  const [plotsVisible, setPlotsVisible] = useState(() => memory?.read()?.plotsVisible ?? true)
  const [openPlot, setOpenPlot] = useState<string | null>(null)
  const [treeView, setTreeView] = useState<'top' | '3d'>(() => memory?.read()?.treeView ?? 'top')
  useEffect(() => {
    memory?.save({
      remembered,
      lastModes,
      focus,
      labels,
      raster,
      panelOpen,
      treeView,
      transectWidth: transectControl.width,
      pinned,
      overlays,
      plotsVisible,
    })
  }, [
    memory,
    remembered,
    lastModes,
    focus,
    labels,
    raster,
    panelOpen,
    treeView,
    transectControl.width,
    pinned,
    overlays,
    plotsVisible,
  ])
  const focusBenchmark = useCallback((centre: [number, number], ground: number) => {
    setSceneGround(ground)
    setCloud(false)
    setFocus((p) => ({ index: -1, revision: p.revision + 1, center: centre, zoom: 19 }))
  }, [])
  const workflowProducts = useWorkflowData(
    usePublishedData && workflowsRequested,
    analysisBase,
    summary?.source_sha256 ?? '',
  )
  const treeProduct = useTreeIsolation(treesRequested, analysisBase, summary?.source_sha256 ?? '')
  const rowsFor = useCallback(
    (options: WorkflowOptions) =>
      options.mode === 'trees'
        ? treeProduct.data
          ? treeFeatures(treeProduct.data, options)
          : []
        : workflowProducts.data
          ? sortedWorkflowFeatures(
              workflowProducts.data.workflows,
              options,
              workflowProducts.data.forestry,
              workflowProducts.data.species,
              workflowProducts.data.speciesContext,
            )
          : [],
    [workflowProducts.data, treeProduct.data],
  )
  const workflowRows = useMemo(() => rowsFor(analysisOptions), [rowsFor, analysisOptions])
  const modeState = useMemo(
    () => ({ active: analysisOptions.mode, hidden: activeHidden, pinned }),
    [analysisOptions.mode, activeHidden, pinned],
  )
  const heatmaps = workflowProducts.data?.heatmaps ?? null
  const standLayers = useMemo(
    (): StandLayer[] =>
      isStandView(tool?.id)
        ? pinnedUnderActive(modeState).map((mode) => {
            const options = pinnedOptions(mode, remembered.get(mode))
            return { mode, options, features: pinnedFeatures(options, rowsFor), heatmaps }
          })
        : [],
    [tool?.id, modeState, remembered, rowsFor, heatmaps],
  )
  const selectedWorkflow =
    workflowRows.find((f) => f.properties.id === analysisOptions.selectedId) ?? workflowRows[0] ?? null
  const selectedCrown = useMemo(
    () => treeProduct.data?.crowns.features.find((f) => f.properties.id === selectedWorkflow?.properties.id) ?? null,
    [treeProduct.data, selectedWorkflow?.properties.id],
  )
  const treeCrop = useTreeCrop(
    treeProduct.data,
    selectedCrown,
    analysisOptions.mode === 'trees' && analysisOptions.treeShowPoints && !transectControl.active,
    analysisBase,
    new URL('ept.json', cloudBase).href,
  )
  const activeTreeCrop = treeCrop.crop?.id === selectedCrown?.properties.id ? treeCrop.crop : null
  const inspection = useTreeInspection(
    treeProduct.data,
    activeTreeCrop,
    analysisBase,
    new URL('ept.json', cloudBase).href,
  )
  const visibleTreeCrop = useMemo(
    () =>
      activeTreeCrop
        ? {
            ...activeTreeCrop,
            points: activeTreeCrop.points.filter((p) =>
              inProfile(p, activeTreeCrop, inspection.state.settings, inspection.state.assignments),
            ),
          }
        : null,
    [activeTreeCrop, inspection.state.settings, inspection.state.assignments],
  )
  const {
    mode: profileMode,
    angle: profileAngle,
    width: profileWidth,
    offset: profileOffset,
  } = inspection.state.settings
  const cutOverlay = useMemo(
    () =>
      sliceOverlay(activeTreeCrop, {
        mode: profileMode,
        angle: profileAngle,
        width: profileWidth,
        offset: profileOffset,
      }),
    [activeTreeCrop, profileMode, profileAngle, profileWidth, profileOffset],
  )
  const treeContext = useMemo(
    () => [analysisOptions.mode, selectedCrown, transectControl.active, analysisOptions.treeShowPoints],
    [analysisOptions.mode, selectedCrown, transectControl.active, analysisOptions.treeShowPoints],
  )
  const [previousTreeContext, setPreviousTreeContext] = useState<unknown>(null)
  if (previousTreeContext !== treeContext) {
    setPreviousTreeContext(treeContext)
    if (
      analysisOptions.mode === 'trees' &&
      selectedCrown &&
      !transectControl.active &&
      analysisOptions.treeShowPoints
    ) {
      setSceneGround(selectedCrown.properties.ground_m)
      setCloud(false)
      setSurfaceVisible(false)
      if (firstTreeFocus) {
        setFirstTreeFocus(false)
        setFocus((previous) => ({
          index: -1,
          revision: previous.revision + 1,
          center: selectedCrown.properties.centre,
          zoom: treeView === '3d' ? 19 : 20,
        }))
      }
    }
  }
  const model = useMemo(() => {
    const records = workflowProducts.data?.models.records
    if (!records?.length) return null
    return (
      records.find((row) => row.id === analysisOptions.selectedId) ??
      records.reduce((a, b) => (a.area_m2 > b.area_m2 ? a : b))
    )
  }, [workflowProducts.data, analysisOptions.selectedId])
  const sidebar = useRef<HTMLElement>(null)
  const isMobile = useIsMobile()
  const showPanel = isMobile || panelOpen
  const closeOnMobile = useCallback(() => {
    if (isMobile) setSheetCollapse((n) => n + 1)
  }, [isMobile])

  useEffect(() => {
    const content = sidebar.current?.parentElement?.querySelector<HTMLElement>('[data-map-sidebar-scroll]')
    if (content) content.scrollTop = 0
  }, [tab])

  const go = (index: number) => {
    setSceneGround(null)
    setFocus((previous) => ({ index, revision: previous.revision + 1 }))
  }
  const selectRaster = (key: RasterKey) => {
    setAnalysisOptions((previous) => ({ ...previous, mode: null }))
    setRaster(key)
    setCloud(false)
    setSurfaceVisible(true)
    closeOnMobile()
  }
  const openTools = () => {
    setCloud(true)
    setToolsOpen(true)
    closeOnMobile()
  }
  const review = (workflow: ReviewWorkflow) => {
    setRegionalId('')
    setShowTops(false)
    setAnalysisOptions((previous) => ({ ...previous, mode: null }))
    setBasemap(workflow.basemap)
    setRaster(workflow.raster)
    setSurfaceVisible(workflow.surfaceVisible)
    setSurfaceOpacity(workflow.surfaceOpacity)
    setTrees(workflow.trees)
    setBuildings(workflow.buildings)
    setCloud(workflow.cloud)
    setLabels(workflow.labels)
    setReference(false)
    setToolsOpen(false)
    setColor('elevation')
    setMinTreeHeight(5)
    go(summary?.highlights.findIndex((place) => place.label === workflow.highlight) ?? -1)
    setSceneGround(workflow.cloud ? defaultRoofOrigin : null)
    closeOnMobile()
  }
  const inspectRoof = (feature: RoofFeature, mode: '2d' | '3d', record: RoofInspection | null) => {
    review(REVIEW_WORKFLOWS.find((workflow) => workflow.id === (mode === '3d' ? 'structure' : 'roofs'))!)
    setSceneGround(mode === '3d' && record ? record.terrain_median_m : null)
    setFocus((previous) => ({
      index: -1,
      revision: previous.revision + 1,
      center: roofCentre(feature),
      zoom: mode === '3d' ? 18 : 19,
    }))
  }
  const applyAnalysis = (mode: AnalysisMode) => {
    setRegionalId('')
    setShowTops(overlays.tops ?? false)
    setActiveHidden(false)
    setWorkflowsRequested(true)
    setAnalysisOptions((previous) => ({
      ...(remembered.get(mode) ?? previous),
      mode,
      selectedId: remembered.get(mode)?.selectedId ?? null,
      treeShowPoints: mode === 'trees',
      treeOnlySelected: false,
    }))
    setTransectControl((previous) => ({ ...previous, active: false }))
    const presentation = analysisPresentation(mode)
    setSurfaceVisible(overlays.surface ?? presentation.surfaceVisible)
    setSurfaceOpacity(presentation.surfaceOpacity)
    setCloud(presentation.cloud)
    setTrees(overlays.trees ?? presentation.trees)
    setBuildings(overlays.buildings ?? presentation.buildings)
    setReference(overlays.reference ?? presentation.reference)
    setToolsOpen(presentation.toolsOpen)
    setMinTreeHeight(presentation.minTreeHeight)
    setColor(presentation.color)
    setMeshVisible(true)
    setTab('analysis')
    closeOnMobile()
  }
  const selectWorkflow = (id: string) => {
    const restoreCrown =
      analysisOptions.mode === 'trees' ? treeProduct.data?.crowns.features.find((f) => f.properties.id === id) : null
    setAnalysisOptions((previous) =>
      restoreCrown
        ? revealCrown(previous, restoreCrown)
        : {
            ...previous,
            selectedId: id,
            ...(previous.mode === 'trees' ? { treeShowPoints: true, treeOnlySelected: false } : {}),
          },
    )
    const selectedModel = workflowProducts.data?.models.records.find((row) => row.id === id)
    const feature =
      workflowRows.find((row) => row.properties.id === id) ??
      (restoreCrown
        ? { ...restoreCrown, properties: { ...restoreCrown.properties, focus: restoreCrown.properties.centre } }
        : null)
    if (analysisOptions.mode === 'models' && selectedModel) {
      setSceneGround(selectedModel.ground_m)
      setFocus((previous) => ({ index: -1, revision: previous.revision + 1, center: selectedModel.centre, zoom: 19 }))
    } else if (feature) {
      if (analysisOptions.mode === 'trees' && analysisOptions.treeShowPoints) {
        const crown = treeProduct.data?.crowns.features.find((f) => f.properties.id === id)
        if (crown) setSceneGround(crown.properties.ground_m)
      }
      setFocus((previous) => ({
        index: -1,
        revision: previous.revision + 1,
        center: featureCentre(feature),
        zoom: analysisOptions.mode === 'trees' ? 20 : analysisOptions.mode === 'clearance' ? 19 : 17.5,
      }))
    }
    closeOnMobile()
  }
  // These are React input transitions, so adjust owned state before commit instead
  // of first rendering a previous tool's controls and resetting them in an effect.
  const [recordedOptions, setRecordedOptions] = useState({ options: analysisOptions, toolId: tool?.id, owner })
  if (
    recordedOptions.options !== analysisOptions ||
    recordedOptions.toolId !== tool?.id ||
    recordedOptions.owner !== owner
  ) {
    setRecordedOptions({ options: analysisOptions, toolId: tool?.id, owner })
    if (owner === tool?.id && analysisOptions.mode) {
      const mode = analysisOptions.mode
      setRemembered((current) => new Map(current).set(mode, analysisOptions))
      const ownerTool = toolForMode(mode)
      if (ownerTool) setLastModes((current) => new Map(current).set(ownerTool.id, mode))
    }
  }
  const routeContext = useMemo(
    () => [summary, tool?.id, navigation.mode, navigation.panel],
    [summary, tool?.id, navigation.mode, navigation.panel],
  )
  const [enteredRouteContext, setEnteredRouteContext] = useState<unknown>(null)
  if (summary && enteredRouteContext !== routeContext) {
    setEnteredRouteContext(routeContext)
    setRegionalId('')
    setShowTops(overlays.tops ?? false)
    setActiveHidden(false)
    setOpenPlot(null)
    setOwner(tool?.id)
    setPickedReturn(null)
    setBenchmarkPreview(null)
    setSceneGround(null)
    // The overview has no analysis of its own: it opens on the canopy surface.
    setSurfaceVisible(overlays.surface ?? tool?.id === 'stand')
    setTrees(overlays.trees ?? false)
    setBuildings(overlays.buildings ?? false)
    setReference(overlays.reference ?? false)
    setToolsOpen(false)
    if (tool?.id === 'trees' || tool?.id === 'transects' || pinned.includes('trees')) setTreesRequested(true)
    if (pinned.length) setWorkflowsRequested(true)
    if (navigation.mode) applyAnalysis(navigation.mode)
    else {
      setAnalysisOptions((p) => ({ ...p, mode: null }))
      setCloud(tool?.id === 'transects')
      setTransectControl((p) => ({ ...p, active: tool?.id === 'transects' }))
      setTab(tool?.id === 'transects' || tool?.id === 'stand' ? 'layers' : 'analysis')
    }
    if (navigation.panel === 'buildings' && tool?.id === 'buildings') setTab('buildings')
  }
  useDocumentTitle(`${tool?.title ?? 'Tools'} · LiDAR · PGMaps`)
  const openTool = (id?: LidarToolId) => {
    const mode = id ? lastModes.get(id) : undefined
    if (mode) navigation.openMode(mode)
    else navigation.openTool(id)
  }
  const startAnalysis = (mode: AnalysisMode) => {
    if (!tool?.modes.includes(mode)) return
    if (navigation.mode === mode) applyAnalysis(mode)
    else navigation.openMode(mode)
  }
  const displayedSurface = isSpeciesMode(analysisOptions.mode)
    ? analysisOptions.speciesOpacity > 0
    : isHeatmapMode(analysisOptions.mode)
      ? analysisOptions.heatOpacity > 0
      : surfaceVisible
  const toggleDisplayedSurface = () => {
    if (isSpeciesMode(analysisOptions.mode))
      setAnalysisOptions((previous) => ({ ...previous, speciesOpacity: previous.speciesOpacity > 0 ? 0 : 0.72 }))
    else if (isHeatmapMode(analysisOptions.mode))
      setAnalysisOptions((previous) => ({ ...previous, heatOpacity: previous.heatOpacity > 0 ? 0 : 0.8 }))
    else setSurfaceVisible((previous) => !previous)
  }
  /** Shows or hides an analysis from the Layers list. The open view's own stays selectable; the rest are drawn under it. */
  const showMode = (mode: AnalysisMode, on: boolean) => {
    setPinnedModes((current) => setPinned(current, mode, on))
    if (on) {
      if (mode === 'trees') setTreesRequested(true)
      setWorkflowsRequested(true)
    }
    if (mode !== analysisOptions.mode) return
    setActiveHidden(!on && !isHeatmapMode(mode))
    if (isHeatmapMode(mode)) setAnalysisOptions((p) => ({ ...p, heatOpacity: on ? p.heatOpacity || 0.8 : 0 }))
    else if (on && isSpeciesMode(mode)) setAnalysisOptions((p) => ({ ...p, speciesOpacity: p.speciesOpacity || 0.72 }))
  }
  const showOverlay = (overlay: StandOverlay, on: boolean) => {
    setOverlays((current) => ({ ...current, [overlay]: on }))
    const set = {
      surface: setSurfaceVisible,
      trees: setTrees,
      buildings: setBuildings,
      reference: setReference,
      tops: setShowTops,
    }[overlay]
    set(on)
  }
  const forestLegend = isSpeciesMode(analysisOptions.mode)
    ? speciesLegend(analysisOptions)
    : isHeatmapMode(analysisOptions.mode)
      ? heatmapLegend(analysisOptions)
      : isForestMode(analysisOptions.mode)
        ? FOREST_PALETTES[analysisOptions.mode]
        : null
  const regionalAvailable = summary?.source_sha256 === regionalSource
  const regional =
    regionalAvailable && !analysisOptions.mode ? (regionalLayers.find((l) => l.id === regionalId) ?? null) : null
  const selectRegional = (id: string) => {
    selectRaster('height')
    setRegionalId(id)
    setSceneGround(null)
    setToolsOpen(false)
  }
  const legend = regional ?? summary?.rasters[raster]

  return {
    summary,
    error,
    retrySummary,
    raster,
    setRaster,
    trees,
    setTrees,
    buildings,
    setBuildings,
    cloud,
    setCloud,
    reference,
    setReference,
    minTreeHeight,
    setMinTreeHeight,
    focus,
    setFocus,
    sceneGround,
    setSceneGround,
    color,
    setColor,
    tab,
    setTab,
    panelOpen,
    setPanelOpen,
    sheetCollapse,
    closeOnMobile,
    toolsOpen,
    setToolsOpen,
    pointRamp,
    setPointRamp,
    basemap,
    setBasemap,
    terrain3d,
    setTerrain3d,
    labels,
    setLabels,
    hillshade,
    setHillshade,
    surfaceVisible,
    setSurfaceVisible,
    surfaceOpacity,
    setSurfaceOpacity,
    analysisOptions,
    setAnalysisOptions,
    workflowsRequested,
    setWorkflowsRequested,
    meshVisible,
    setMeshVisible,
    pickedReturn,
    setPickedReturn,
    transectControl,
    setTransectControl,
    setTransectProfile,
    benchmarkPreview,
    setBenchmarkPreview,
    treeView,
    setTreeView,
    focusBenchmark,
    workflowProducts,
    treeProduct,
    workflowRows,
    selectedWorkflow,
    selectedCrown,
    treeCrop,
    activeTreeCrop,
    inspection,
    visibleTreeCrop,
    cutOverlay,
    model,
    sidebar,
    isMobile,
    showPanel,
    go,
    selectRaster,
    regional,
    regionalAvailable,
    selectRegional,
    showTops: regionalAvailable && showTops,
    setShowTops,
    modeState,
    modeShown: (mode: AnalysisMode) => isModeShown(mode, modeState, analysisOptions),
    showMode,
    showOverlay,
    standLayers,
    plotsVisible,
    setPlotsVisible,
    openPlot,
    setOpenPlot,
    openTools,
    review,
    inspectRoof,
    startAnalysis,
    selectWorkflow,
    displayedSurface,
    toggleDisplayedSurface,
    forestLegend,
    legend,
    analysisBase,
    cloudBase,
    openTool,
    navigation,
    tool,
    isLibrary,
  }
}
export type LidarController = ReturnType<typeof useLidarWorkspace>
