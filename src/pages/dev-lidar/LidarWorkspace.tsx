import { MapTableBridge, useMapTable } from '@/components/map/useMapTable'
import { useAtom } from '@effect/atom-react'
import { settledSuccess } from '@/lib/state/results'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { roofTilesAtom, roofTilesVisibleAtom } from './state/web/roofs'
import { useLidarTerrain3dOn } from './lidarFrame'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { ResizableSplit } from '@/components/ui/resizable-split'
import { NativeLidarMap } from './NativeLidarMap'
import { NativeTransect } from './NativeTransect'
import { useNavigate } from 'react-router-dom'
import { toolPath } from './workspaceTools'
import { useWebMCPTools } from '@/lib/webmcp'
import { publishedSurvey, surveyTools } from './survey'
import { useTransectProfile } from './state/web'
import { TreeBenchmarks } from './TreeBenchmarks'
import { pointKey } from './treeInspection'
import { TreeInspector } from './TreeInspector'

import { LidarLegend } from './LidarLegend'
import { LidarMapToolbar } from './LidarMapToolbar'
import { LidarSidebar, LidarSidebarTabs } from './LidarSidebar'
import { LidarToolLibrary } from './LidarToolLibrary'
import { useLayerGallery } from '@/components/layer-gallery/useLayerGallery'
import { LidarFrameProvider, LidarToolLayout, type LidarFrame } from './LidarToolLayout'
import { lidarTableSources } from './lidarTable'
import { useLidarWorkspace } from './useLidarWorkspace'
import { standLayerGroups } from './stand/layerGroups'
import { plotPath, standPlot, type StandReturn } from './stand/plots'
import { StandPlotPopup } from './stand/StandPlotPopup'
import { StandViewPicker } from './stand/StandViewPicker'
import { isStandView, STAND_TOOL } from './stand/views'
import { ModelComparisonWorkspace } from './comparisons/ModelComparisonWorkspace'
import { InventoryWorkspace } from './inventory/InventoryWorkspace'
import { lazy, Suspense, useMemo, useState, type CSSProperties } from 'react'
import type { LidarControl } from 'maplibre-gl-lidar'
import { VolumeWorkspace } from './volume/VolumeWorkspace'

const CoverageWorkspace = lazy(() =>
  import('./lidarbc/CoverageWorkspace').then((m) => ({ default: m.CoverageWorkspace })),
)
const ChmMapsWorkspace = lazy(() => import('./chmMaps/ChmMapsWorkspace').then((m) => ({ default: m.ChmMapsWorkspace })))
const ForsiteWorkspace = lazy(() => import('./inventory/property/ForsiteWorkspace'))
const CatalogueWorkspace = lazy(() =>
  import('./stacCatalogue/CatalogueWorkspace').then((m) => ({ default: m.CatalogueWorkspace })),
)
const OcclusionWorkspace = lazy(() => import('./occlusion/OcclusionWorkspace'))
const TileChmWorkspace = lazy(() => import('./tileChm/TileChmWorkspace').then((m) => ({ default: m.TileChmWorkspace })))
const TerrainWorkspace = lazy(() => import('./terrain/TerrainWorkspace'))
const ImportWorkspace = lazy(() => import('./imports/ImportWorkspace').then((m) => ({ default: m.ImportWorkspace })))
const RoofTilesLayer = lazy(() => import('./buildings/RoofTilesLayer').then((m) => ({ default: m.RoofTilesLayer })))

/** The transect the map draws, read here alone so the workspace does not re-render for each profile. */
function TransectPane(props: Omit<Parameters<typeof NativeTransect>[0], 'profile'>) {
  return <NativeTransect profile={useTransectProfile()} {...props} />
}

const NO_FEATURES: never[] = []

export function LidarWorkspace(props: { analysisBase: string; cloudBase: string }) {
  const navigate = useNavigate()
  const controller = useLidarWorkspace(props)
  // The map's point-cloud control, for the toolbar's point cloud panel.
  const [pointControl, setPointControl] = useState<LidarControl | null>(null)
  const {
    tool,
    summary,
    error,
    retrySummary,
    raster,
    trees,
    buildings,
    cloud,
    setCloud,
    reference,
    minTreeHeight,
    focus,
    sceneGround,
    setSceneGround,
    color,
    pointRamp,
    basemap,
    openTool,
    panelOpen,
    setPanelOpen,
    sheetCollapse,
    sidebar,
    labels,
    setLabels,
    hillshade,
    setHillshade,
    surfaceVisible,
    surfaceOpacity,
    analysisOptions,
    meshVisible,
    pickedReturn,
    setPickedReturn,
    transectControl,
    setTransectControl,
    setTransectProfile,
    benchmarkPreview,
    setBenchmarkPreview,
    treeView,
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
    isMobile,
    selectWorkflow,
    analysisBase,
    cloudBase,
    navigation,
  } = controller
  // The map draws no crowns during a benchmark preview, so the table offers none either.
  const mappedRows = useMemo(
    () => (analysisOptions.mode === 'trees' && benchmarkPreview ? [] : workflowRows),
    [analysisOptions.mode, benchmarkPreview, workflowRows],
  )
  const models = workflowProducts.data?.models.records
  const tableSources = useMemo(
    () => lidarTableSources(analysisOptions.mode, mappedRows, models ?? []),
    [analysisOptions.mode, mappedRows, models],
  )
  const toolId = tool?.id
  const terrainRaised = useLidarTerrain3dOn()
  const [tilesVisible, setTilesVisible] = useAtom(roofTilesVisibleAtom)
  // The preview belongs to the map. The Analyze panel unmounts on every sidebar tab change.
  const [tileResult] = useOwnedRun(roofTilesAtom)
  const roofTiles = analysisOptions.mode === 'models' ? settledSuccess(tileResult) : undefined
  const showingTiles = tilesVisible && !terrainRaised && roofTiles
  // Import & data provides only the user's current selection, after consent.
  useWebMCPTools(summary && (!toolId || isStandView(toolId)) ? surveyTools(publishedSurvey(summary)) : [])
  const mapOverlays = useMemo(
    () => [
      ...(roofTiles
        ? [
            {
              id: 'lidar-roof-tiles',
              label: 'Roof candidates · 3D Tiles',
              checked: tilesVisible && !terrainRaised,
              disabled: terrainRaised,
              onCheckedChange: setTilesVisible,
              description: terrainRaised
                ? 'Switch to a flat basemap to view these tiles.'
                : 'Modelled ground at zero for every patch.',
            },
          ]
        : []),
      {
        id: 'labels',
        label: 'Basemap labels',
        checked: labels,
        onCheckedChange: setLabels,
        disabled: basemap === 'none',
      },
      {
        id: 'hillshade',
        label: 'Regional hillshade',
        description: 'Relief from the regional DEM',
        checked: hillshade,
        onCheckedChange: setHillshade,
      },
    ],
    [basemap, labels, setLabels, hillshade, setHillshade, roofTiles, terrainRaised, tilesVisible, setTilesVisible],
  )
  // Reference layers from the layer gallery, shared by every LiDAR map and kept in this browser.
  const gallery = useLayerGallery('lidar')
  const frame = useMemo<LidarFrame | null>(
    () => (toolId ? { toolId, openTool, gallery } : null),
    [toolId, openTool, gallery],
  )
  const table = useMapTable({
    sources: tableSources,
    selectedRowId:
      analysisOptions.mode === 'models' ? analysisOptions.selectedId : (selectedWorkflow?.properties.id ?? null),
    onSelectRow: (row, source) => selectWorkflow(source.getRowId(row)),
    // The camera URL is written outside the router, and `selectWorkflow` moves the camera.
    url: false,
    flyOnSelect: false,
    inlineButton: true,
    buttonSize: 'field',
    buttonTouchSize: 'sm',
  })
  if (!tool || !frame)
    return (
      <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background text-foreground">
        <LidarToolLibrary valid={navigation.valid} />
      </div>
    )
  const inspectorPane = tool.id === 'transects' || (tool.id === 'trees' && analysisOptions.mode === 'trees')
  // The explorer is another page: leave it the address of this view, camera included, to come back to.
  const openPlot = (id: string) => {
    const state: StandReturn = { standMap: window.location.pathname + window.location.search }
    navigate(plotPath(id), { state })
  }
  const plot = standPlot(controller.openPlot)
  const mapPane = summary && (
    <div
      className="relative h-full min-h-0 flex-1 overflow-hidden"
      // Stacked over an inspector on a phone, the map pane no longer reaches the bottom sheet, so
      // its legend, scale and status must not lift themselves clear of it.
      style={
        inspectorPane
          ? ({ '--map-mobile-sheet-visible-height': '0px', '--map-safe-bottom-offset': '0px' } as CSSProperties)
          : undefined
      }
    >
      <NativeLidarMap
        treeCrop={
          analysisOptions.mode === 'trees' && !transectControl.active && !cloud && analysisOptions.treeShowPoints
            ? (benchmarkPreview?.crop ?? visibleTreeCrop)
            : null
        }
        inspectionView={tool?.id === 'transects' ? 'top' : analysisOptions.mode === 'trees' ? treeView : undefined}
        pointStatus={
          benchmarkPreview ? 'Deterministic benchmark display sample · method A · grey points unassigned' : undefined
        }
        pointAppearance={{
          picked: pickedReturn ? pointKey(pickedReturn) : null,
          assignments: benchmarkPreview?.assignments ?? inspection.state.assignments,
          colour: benchmarkPreview ? 'segment' : inspection.state.settings.colour,
          pointSize: inspection.state.settings.pointSize,
        }}
        inspectionOverlay={
          analysisOptions.mode === 'trees' && !transectControl.active
            ? (benchmarkPreview?.features ?? cutOverlay)
            : null
        }
        pickedReturn={analysisOptions.mode === 'trees' ? pickedReturn : null}
        transectControl={tool?.id === 'transects' ? transectControl : undefined}
        onTransectProfile={setTransectProfile}
        heatmaps={workflowProducts.data?.heatmaps ?? null}
        workflowOptions={analysisOptions}
        workflowFeatures={controller.modeState.hidden ? NO_FEATURES : mappedRows}
        selectedWorkflowId={selectedWorkflow?.properties.id ?? null}
        onWorkflowSelect={selectWorkflow}
        buildingModel={analysisOptions.mode === 'models' && meshVisible && !showingTiles ? model : null}
        modelActive={analysisOptions.mode === 'models'}
        summary={summary}
        analysisBase={analysisBase}
        cloudUrl={new URL('ept.json', cloudBase).href}
        regional={controller.regional}
        showTops={controller.showTops}
        raster={raster}
        trees={trees}
        buildings={buildings}
        reference={reference}
        cloud={cloud}
        minTreeHeight={minTreeHeight}
        focus={focus}
        color={color}
        pointRamp={pointRamp}
        onPointControl={setPointControl}
        basemap={basemap}
        mapOverlays={mapOverlays}
        layerGroups={standLayerGroups(controller)}
        standLayers={controller.standLayers}
        plots={controller.plotsVisible}
        onPlotSelect={controller.setOpenPlot}
        surfaceVisible={surfaceVisible}
        surfaceOpacity={surfaceOpacity}
        labels={labels}
        hillshade={hillshade}
        sceneGround={sceneGround}
      >
        <MapTableBridge table={table} />
        {plot && controller.plotsVisible && (
          <StandPlotPopup key={plot.id} plot={plot} onOpen={openPlot} onClose={() => controller.setOpenPlot(null)} />
        )}
        {showingTiles && (
          <Suspense fallback={null}>
            <RoofTilesLayer product={showingTiles} />
          </Suspense>
        )}
      </NativeLidarMap>
      <LidarMapToolbar controller={controller} pointControl={pointControl}>
        {table.button}
      </LidarMapToolbar>
      <LidarLegend controller={controller} className={inspectorPane ? 'max-lg:hidden' : undefined} />
    </div>
  )
  let workspace
  if (tool.id === 'data')
    workspace = (
      <Suspense
        fallback={
          <InlineAlert loading className="m-4">
            Opening import workspace…
          </InlineAlert>
        }
      >
        <ImportWorkspace
          basemap={basemap}
          cloudBase={cloudBase}
          onOpenExplorer={() => navigate(toolPath('explorer') + '#file=1')}
        />
      </Suspense>
    )
  else if (tool.id === 'coverage')
    workspace = (
      <Suspense
        fallback={
          <InlineAlert loading className="m-4">
            Opening BC coverage…
          </InlineAlert>
        }
      >
        <CoverageWorkspace basemap={basemap} />
      </Suspense>
    )
  else if (tool.id === 'catalogue')
    workspace = (
      <Suspense
        fallback={
          <InlineAlert loading className="m-4">
            Opening the LiDAR catalogue…
          </InlineAlert>
        }
      >
        <CatalogueWorkspace basemap={basemap} />
      </Suspense>
    )
  else if (tool.id === 'maps')
    workspace = (
      <Suspense
        fallback={
          <InlineAlert loading className="m-4">
            Opening canopy against the maps…
          </InlineAlert>
        }
      >
        <ChmMapsWorkspace summary={summary} error={error} analysisBase={props.analysisBase} onRetry={retrySummary} />
      </Suspense>
    )
  else if (tool.id === 'occlusion')
    workspace = (
      <Suspense
        fallback={
          <InlineAlert loading className="m-4">
            Opening canopy occlusion…
          </InlineAlert>
        }
      >
        <OcclusionWorkspace />
      </Suspense>
    )
  else if (tool.id === 'tiles')
    workspace = (
      <Suspense
        fallback={
          <InlineAlert loading className="m-4">
            Opening canopy from your tiles…
          </InlineAlert>
        }
      >
        <TileChmWorkspace basemap={basemap} />
      </Suspense>
    )
  else if (tool.id === 'terrain')
    workspace = (
      <Suspense
        fallback={
          <InlineAlert loading className="m-4">
            Opening terrain and watersheds…
          </InlineAlert>
        }
      >
        <TerrainWorkspace basemap={basemap} />
      </Suspense>
    )
  else if (tool.id === 'forsite')
    workspace = (
      <Suspense
        fallback={
          <InlineAlert loading className="m-4">
            Opening workshop…
          </InlineAlert>
        }
      >
        <ForsiteWorkspace basemap={basemap} />
      </Suspense>
    )
  else if (tool.id === 'inventory')
    workspace = <InventoryWorkspace basemap={basemap} sourceSha={summary?.source_sha256} />
  else if (tool.id === 'volume') workspace = <VolumeWorkspace summary={summary} error={error} basemap={basemap} />
  else if (tool.id === 'compare')
    workspace = <ModelComparisonWorkspace summary={summary} error={error} basemap={basemap} onRetry={retrySummary} />
  else if (!summary)
    workspace = (
      <LidarToolLayout
        toolId={tool.id}
        sidebar={
          <div className="space-y-3 p-4">
            {error ? (
              <>
                <InlineAlert tone="error" title="Could not load the LiDAR analysis">
                  {error}
                </InlineAlert>
                <Button size="sm" variant="outline" onClick={retrySummary}>
                  Retry
                </Button>
              </>
            ) : (
              <InlineAlert loading>Loading the completed LiDAR analysis…</InlineAlert>
            )}
          </div>
        }
      >
        <div className="flex flex-1 items-center justify-center bg-muted/30 p-6" />
      </LidarToolLayout>
    )
  else
    workspace = (
      <LidarToolLayout
        toolId={tool.id}
        label={
          analysisOptions.mode === 'trees'
            ? 'Linked tree workspace'
            : analysisOptions.mode === 'models'
              ? 'Experimental 3D model'
              : cloud
                ? '3D LiDAR'
                : 'Processed map'
        }
        title={STAND_TOOL.title}
        subtitle={tool.description}
        mobilePeekSubtitle={`${tool.id === 'stand' ? 'Overview' : tool.title} · drag up for controls`}
        metadata={
          <>
            {isStandView(tool.id) && <StandViewPicker view={tool.id} openTool={openTool} />}
            <LidarSidebarTabs controller={controller} />
          </>
        }
        sidebar={<LidarSidebar controller={controller} openPlot={openPlot} />}
        sidebarRef={sidebar}
        sidebarOpen={panelOpen}
        onSidebarOpenChange={setPanelOpen}
        collapseSheetKey={sheetCollapse}
        table={table}
        reserveMobileSheet={tool.id === 'trees' || tool.id === 'transects'}
      >
        {inspectorPane ? (
          <ResizableSplit
            direction="row"
            splitQuery="(min-width: 1024px)"
            storageKey="lidar:inspector"
            className="min-h-0 flex-1 overflow-y-auto lg:overflow-hidden"
            panes={[
              {
                id: 'lidar-map',
                label: 'map',
                size: 56,
                min: 240,
                stackedHeight: 340,
                content: mapPane,
              },
              {
                id: 'lidar-inspector',
                label: tool.id === 'transects' ? 'transect' : 'tree inspector',
                size: 44,
                min: 300,
                stackedHeight: 480,
                content:
                  tool.id === 'transects' ? (
                    <div
                      className="h-full min-h-0 overflow-y-auto overscroll-contain border-l bg-background"
                      aria-label="Transect workspace"
                    >
                      <TransectPane
                        data={treeProduct.data}
                        base={analysisBase}
                        control={transectControl}
                        onControl={setTransectControl}
                      />
                    </div>
                  ) : (
                    <div className="h-full min-h-0">
                      <TreeInspector
                        showTransect={false}
                        isMobile={isMobile}
                        controller={inspection}
                        crop={activeTreeCrop}
                        crown={selectedCrown}
                        ids={workflowRows.map((f) => f.properties.id)}
                        error={treeProduct.error || treeCrop.error}
                        status={
                          analysisOptions.treeShowPoints
                            ? treeCrop.status
                            : 'Select a crown on the map or list to load its original returns.'
                        }
                        onSelect={selectWorkflow}
                        onRetry={treeProduct.error ? treeProduct.retry : treeCrop.retry}
                        picked={pickedReturn}
                        onPick={setPickedReturn}
                        onTransect={(active) => {
                          setTransectControl((s) => ({ ...s, active }))
                          setCloud(active)
                          if (active) setSceneGround(null)
                        }}
                        transect={
                          <TransectPane
                            data={treeProduct.data}
                            base={analysisBase}
                            control={transectControl}
                            onControl={setTransectControl}
                          />
                        }
                        benchmark={
                          <TreeBenchmarks
                            source={treeProduct.data}
                            onPreview={setBenchmarkPreview}
                            onPick={setPickedReturn}
                            picked={pickedReturn}
                            onFocus={focusBenchmark}
                          />
                        }
                      />
                    </div>
                  ),
              },
            ]}
          />
        ) : (
          mapPane
        )}
      </LidarToolLayout>
    )
  return <LidarFrameProvider value={frame}>{workspace}</LidarFrameProvider>
}
