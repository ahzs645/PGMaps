/**
 * Timber volume (`/dev/forestry/timber-volume`): for any area, which sources can estimate its timber
 * volume, the estimate from each with its definition and support beside it, the best available one
 * and why, and a volume-per-hectare map of the view. Built on the shared workspace kit, in the road
 * designer's Ribbon and Guided interfaces. Guide: `docs/forestry-timber-volume.md`.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Maximize, Minimize, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { strToU8, zipSync } from 'fflate'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { PlanBlockOffer, usePlanBlockRequested } from '@/components/forestry/PlanBlockOffer'
import exampleUrl from '../dev-lidar/volume/vri.generated.json?url'
import { takeHandedArea } from '@/components/forestry-volume/handoff'
import type { CommandPresentation } from '@/components/interfaces/CommandButton'
import { CustomizeRibbonPane } from '@/components/interfaces/CustomizeRibbonPane'
import { InterfaceChooser, InterfaceSwitch } from '@/components/interfaces/InterfaceChooser'
import { RibbonPaneColumns, RibbonPaneHost, useNarrowTaskViews } from '@/components/interfaces/RibbonTaskPane'
import { ThemeModeButton } from '@/components/interfaces/ThemeModeButton'
import { WorkspaceHeader } from '@/components/interfaces/WorkspaceHeader'
import { WorkspaceTools } from '@/components/interfaces/WorkspaceTools'
import { workspaceNotice } from '@/components/interfaces/WorkspaceNotice'
import { useRibbonPreferences } from '@/components/interfaces/ribbonPreferences'
import { useWorkflowPlacement } from '@/components/interfaces/useWorkflowPlacement'
import { useWorkspaceLayout } from '@/components/interfaces/useWorkspaceLayout'
import { workspaceFrameProps } from '@/components/interfaces/workspaceFrame'
import type { CommandState } from '@/components/interfaces/workspaceKit'
import { MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { useElementFullscreen } from '@/components/ui/fullscreen-panel'
import { StyledSelect } from '@/components/ui/form-field'
import { MapSidebarShell } from '@/components/ui/map-panels'
import { useMapSketch } from '@/components/ui/map-sketch'
import { PanelCorner } from '@/components/ui/panel-corner'
import { StepMarker } from '@/components/ui/step-section'
import { TabBar } from '@/components/ui/tab-bar'
import { TilePane, TiledWorkspace, tilePaneKey, useTilePanels } from '@/components/ui/tiled-workspace'
import { TileLayoutPicker, readSavedTileLayouts, resolveTileLayout } from '@/components/ui/tile-layout-picker'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { joinShapes, type Shape } from '@/lib/geo/albersOverlay'
import { sketchPolygon } from '@/lib/geo/mapSketch'
import { shapeSignature } from '@/lib/geo/shapeSignature'
import type { VriUtilizationRule } from '@/lib/forestry/vriVolume'
import { saveFileAs } from '@/lib/saveFile'
import { cn } from '@/lib/utils'
import {
  estimatesCsv,
  fieldPlotsCsv,
  fieldTreesCsv,
  piecesGeoJson,
  volumePlanSummary,
  volumeReadme,
} from './exportFiles'
import { VOLUME_STEPS, type VolumeCommand, type VolumeEditor } from './interface/commands'
import {
  DEFAULT_VOLUME_HEADER_TOOLS,
  GUIDED_INTERFACE_NAME,
  volumeInterfaces,
  type VolumeInterface,
  type VolumeWidget,
} from './interface/layouts'
import { EstimatesPane, MethodsPane } from './Panes'
import { AreaStep, SettingsStep, SourcesStep, UTILIZATION_OPTIONS } from './Steps'
import { useTimberVolume } from './useTimberVolume'
import { timberVolumeBindings } from './state/web'
import { ToolState } from '@/lib/state/web/ToolState'
import { HEAT_MAP_MIN_ZOOM, VolumeMap, type HeatMapStatus } from './VolumeMap'
import { VOLUME_COLUMNS, VOLUME_WORKSPACE, type VolumePane } from './workspace'

interface ToolProps {
  layouts: VolumeInterface[]
  initialInterface: VolumeInterface
  layoutsFallback: boolean
}

/** The tool's lazy entry: its reads' registry (`docs/state-atoms.md`, **Registries**) round the page. */
export default function TimberVolumeTool(props: ToolProps) {
  return (
    <ToolState initialValues={timberVolumeBindings}>
      <TimberVolumePage {...props} />
    </ToolState>
  )
}

function TimberVolumePage({ layouts, initialInterface, layoutsFallback }: ToolProps) {
  const state = useTimberVolume()
  const fromPlan = usePlanBlockRequested()
  const [heatMap, setHeatMap] = useState(true)
  const [heat, setHeat] = useState<HeatMapStatus | null>(null)
  const [mapShows, setMapShows] = useState('vri')
  const [fitKey, setFitKey] = useState(0)
  const viewRef = useRef<(() => [number, number, number, number] | null) | null>(null)
  const onHeatStatus = useCallback((s: HeatMapStatus) => setHeat(s), [])

  // --- Drawing ----------------------------------------------------------------------------------------
  const sketch = useMapSketch()
  const [drawing, setDrawing] = useState(false)
  const toggleDrawing = () => {
    if (drawing) {
      setDrawing(false)
      if (sketch.canFinish) sketch.finish()
      else sketch.clear()
      return
    }
    setDrawing(true)
    setPhonePane('map')
    sketch.start('polygon')
  }
  useEffect(() => {
    if (sketch.state.mode !== 'complete' || !drawing) return
    const geometry = sketchPolygon(sketch.state.points)
    sketch.clear()
    setDrawing(false)
    if (geometry) state.addArea(geometry)
    // Commit once, when the sketch completes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sketch.state.mode])

  const useView = () => {
    const b = viewRef.current?.()
    if (!b) return
    const [w, s, e, n] = b
    state.addArea(
      {
        type: 'Polygon',
        coordinates: [
          [
            [w, s],
            [e, s],
            [e, n],
            [w, n],
            [w, s],
          ],
        ],
      },
      'Map view',
    )
  }
  const loadExample = async () => {
    // Fetched, never imported: the snapshot is too large to bundle or type as a JSON module.
    const saved = (await fetch(exampleUrl).then((r) => {
      if (!r.ok) throw Error('The 093G086 example could not be loaded.')
      return r.json()
    })) as { stands: { features: { geometry: GeoJSON.Geometry }[] } }
    state.addArea(joinShapes(saved.stands.features.map((f) => f.geometry as Shape)), '093G086 LiDAR volume example')
    setFitKey((k) => k + 1)
  }
  // An area handed from another map's *Timber volume of an area* tool, taken once.
  useEffect(() => {
    if (fromPlan) return
    const handed = takeHandedArea()
    if (handed) state.addArea(handed.shape, handed.name)
    // Once, on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // A new area is framed once it arrives.
  const areaCount = state.areas.length
  useEffect(() => {
    if (areaCount) setFitKey((k) => k + 1)
  }, [areaCount])

  const exportZip = () => {
    if (!state.area) return state.setNotice({ text: 'Choose an area first.', error: true })
    const area = state.area
    void saveFileAs({
      suggestedName: `timber-volume_${area.name.replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 50)}`,
      type: { mime: 'application/zip', extension: 'zip', description: 'ZIP archive' },
      rememberFolderAs: 'pgmaps-timber-volume',
      content: () =>
        new Blob(
          [
            zipSync({
              'estimates.csv': strToU8(estimatesCsv(area.name, state.estimates)),
              'vri-pieces.geojson': strToU8(piecesGeoJson(state.vriPieces)),
              'README.txt': strToU8(volumeReadme(area.name, state.estimates, state.best)),
              ...(state.fieldCompiled
                ? {
                    'field-trees.csv': strToU8(fieldTreesCsv(state.fieldCompiled.trees)),
                    'field-plots.csv': strToU8(fieldPlotsCsv(state.fieldCompiled.plots)),
                  }
                : {}),
            }),
          ],
          { type: 'application/zip' },
        ),
    }).then(
      (r) =>
        r.outcome !== 'cancelled' &&
        state.setNotice({ text: `${r.outcome === 'saved' ? 'Saved' : 'Downloaded'} ${r.fileName}.` }),
      (e) => state.setNotice({ text: e instanceof Error ? e.message : 'The export failed.', error: true }),
    )
  }

  // --- Interface ------------------------------------------------------------------------------------
  const {
    active,
    selectLayout: selectInterface,
    layoutSelection,
    setLayoutSelection,
    collapsed,
    setCollapsed,
  } = useWorkspaceLayout(initialInterface, {
    defaultPane: 'map' as VolumePane,
    storeInterface: volumeInterfaces.storeInterface,
  })
  const [choosingInterface, setChoosingInterface] = useState(false)
  const [customizingRibbon, setCustomizingRibbon] = useState(false)
  const [paneHost, setPaneHost] = useState<HTMLDivElement | null>(null)
  const [taskPaneDocked, setTaskPaneDocked] = useState(false)
  const ribbonPreferences = useRibbonPreferences(active)
  const toolbar = ribbonPreferences.toolbar
  const {
    groupName,
    workflow: step,
    inRibbon,
    selectGroup,
    folded,
    toggleFold,
    minimized,
    toggleMinimized,
    selectWorkflow,
    editorHost,
    attachEditor,
  } = useWorkflowPlacement(active, false, 'area' as VolumeEditor)
  const workspaceRoot = useElementFullscreen<HTMLDivElement>()
  const narrowViews = useNarrowTaskViews(paneHost, taskPaneDocked)
  const singleView = useMediaQuery('(max-width: 767px)') || narrowViews
  const [savedLayouts, setSavedLayouts] = useState(() => readSavedTileLayouts(VOLUME_WORKSPACE))
  const workspaceLayout = resolveTileLayout(VOLUME_WORKSPACE, layoutSelection, savedLayouts)
  const [hiddenPanes, setHiddenPanes, restorePreset] = useTilePanels(
    VOLUME_WORKSPACE,
    workspaceLayout.storageId,
    workspaceLayout.base,
  )
  const [phonePane, setPhonePane] = useState<VolumePane>('map')
  const selectLayout = (value: string, saved = savedLayouts) => {
    const next = resolveTileLayout(VOLUME_WORKSPACE, value, saved)
    setLayoutSelection(value)
    if (!value.startsWith('saved:')) restorePreset(next.base)
  }
  const fileInput = useRef<HTMLInputElement>(null)

  function runCommand(id: VolumeCommand) {
    switch (id) {
      case 'controls':
        return setCollapsed(!collapsed)
      case 'area':
      case 'sources':
      case 'settings':
        setCollapsed(false)
        return selectWorkflow(id)
      case 'importFiles':
        return fileInput.current?.click()
      case 'drawArea':
        selectWorkflow('area', { reveal: false })
        return toggleDrawing()
      case 'clearAreas':
        return state.clearAreas()
      case 'heatMap':
        return setHeatMap(!heatMap)
      case 'fitArea':
        return setFitKey((k) => k + 1)
      case 'export':
        return exportZip()
      case 'customizeRibbon':
        return setCustomizingRibbon(true)
      case 'chooseInterface':
        return setChoosingInterface(true)
      case 'fullscreen':
        return workspaceRoot.toggle()
    }
  }
  const commandStates: Partial<Record<VolumeCommand, CommandState>> = {
    controls: { pressed: !collapsed },
    area: { pressed: step === 'area' },
    sources: { pressed: step === 'sources' },
    settings: { pressed: step === 'settings' },
    drawArea: { pressed: drawing, label: drawing ? 'Finish area' : undefined },
    clearAreas: { disabled: !state.areas.length, reason: 'There are no areas yet.' },
    heatMap: { pressed: heatMap },
    fitArea: { disabled: !state.areas.length, reason: 'There are no areas to frame yet.' },
    export: { disabled: !state.estimates.length, reason: 'Choose an area with an estimate first.' },
    customizeRibbon: { hidden: !toolbar },
    chooseInterface: { hidden: layouts.length < 2 },
    fullscreen: { label: workspaceRoot.fullscreen ? 'Exit full screen' : undefined, pressed: workspaceRoot.fullscreen },
  }
  const interfaceSwitch = <InterfaceSwitch current={active} state={commandStates.chooseInterface} onRun={runCommand} />
  const widgets: Partial<Record<VolumeWidget, ReactNode>> = {
    projectInfo: (
      <div className="lp-project-field">
        <h1>Timber volume</h1>
        <span className="truncate text-xs text-muted-foreground">
          {state.area ? state.area.name : `${state.areas.length} area${state.areas.length === 1 ? '' : 's'}`}
        </span>
      </div>
    ),
    areaPicker: (
      <StyledSelect
        aria-label="Area"
        className="h-7 w-48 text-xs"
        value={state.selected ?? ''}
        onValueChange={(id) => state.setSelected(id || null)}
        options={[
          ...(state.areas.length ? [] : [{ value: '', label: 'No area yet' }]),
          ...(state.areas.length > 1 ? [{ value: 'all', label: `All ${state.areas.length} areas` }] : []),
          ...state.areas.map((a) => ({ value: a.id, label: a.name })),
        ]}
      />
    ),
    utilizationPicker: (
      <StyledSelect
        aria-label="Utilization"
        className="h-7 w-44 text-xs"
        value={String(state.rules.utilization)}
        onValueChange={(v) =>
          state.setRules((r) => ({
            ...r,
            utilization: (v === 'species' ? 'species' : Number(v)) as VriUtilizationRule,
          }))
        }
        options={UTILIZATION_OPTIONS}
      />
    ),
    presets: singleView ? null : (
      <TileLayoutPicker
        config={VOLUME_WORKSPACE}
        selection={layoutSelection}
        onSelect={selectLayout}
        saved={savedLayouts}
        onSaved={setSavedLayouts}
        hiddenPanels={hiddenPanes}
        onHiddenPanels={setHiddenPanes}
        size={toolbar ? 'ribbon' : 'toolbar'}
        showButtonLabel={!!toolbar}
        selectLabel="Timber volume layout"
        dialogTestId="timber-volume-layouts-dialog"
      />
    ),
    interfaceSwitch,
  }
  const presentations: Partial<Record<VolumeCommand, CommandPresentation>> = {
    controls: {
      ariaLabel: `${collapsed ? 'Show' : 'Hide'} volume steps`,
      captionFrom: 'xl',
      shortLabel: 'Steps',
      expanded: !collapsed,
      icon: collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />,
    },
    importFiles: { captionFrom: 'lg', shortLabel: 'Import' },
    heatMap: { captionFrom: 'xl', shortLabel: 'Heat map' },
    export: { captionFrom: 'lg', emphasis: 'primary' },
    fullscreen: {
      ariaLabel: `${workspaceRoot.fullscreen ? 'Exit full screen' : 'Full screen'} timber volume workspace`,
      icon: workspaceRoot.fullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />,
    },
  }
  const status = workspaceNotice(state.notice, { dismiss: () => state.setNotice(null) })
  const headerChrome = toolbar ? (
    <>
      <WorkspaceTools
        key={active.id}
        toolbar={toolbar}
        notice={status}
        groupName={groupName}
        folded={folded}
        onToggleFold={toggleFold}
        minimized={minimized}
        onToggleMinimized={toggleMinimized}
        onGroupChange={selectGroup}
        onReorderTabs={(labels) => ribbonPreferences.reorderTabs(labels)}
        editorsAvailable
        editorHost={editorHost}
        editorMount={inRibbon ? attachEditor : undefined}
        disabled={false}
        states={commandStates}
        leading={toolbar.dock === 'top' && <ForestryBackLink />}
        narrowMenu={toolbar.dock === 'top' ? ['chooseInterface'] : undefined}
        switcher={
          toolbar.dock === 'top' && (
            <>
              {interfaceSwitch}
              <ThemeModeButton />
            </>
          )
        }
        widgets={widgets}
        onCommand={runCommand}
      />
      {customizingRibbon && ribbonPreferences.defaults && (
        <CustomizeRibbonPane
          toolbar={toolbar}
          defaults={ribbonPreferences.defaults}
          states={commandStates}
          currentTab={groupName}
          onClose={() => setCustomizingRibbon(false)}
          onApply={(draft) => {
            ribbonPreferences.save(draft)
            setCustomizingRibbon(false)
          }}
        />
      )}
    </>
  ) : null
  const header = (
    <div className="px-3">
      <WorkspaceHeader
        title="Timber volume"
        back={<ForestryBackLink />}
        place={state.area?.name}
        status={
          state.best ? `Best available: ${state.best.estimate.label}` : state.area ? 'See estimates' : 'No area chosen'
        }
        notice={status}
        tools={active.headerTools ?? DEFAULT_VOLUME_HEADER_TOOLS}
        widgets={widgets}
        states={commandStates}
        presentations={presentations}
        onCommand={runCommand}
      />
    </div>
  )
  const sideGuide = toolbar?.dock === 'side'
  const topChrome = toolbar && !sideGuide ? headerChrome : header

  // --- Steps ------------------------------------------------------------------------------------------
  const stepStatus = (id: VolumeEditor): 'done' | 'current' | 'todo' => {
    const done = { area: state.areas.length > 0, sources: state.estimates.length > 0, settings: false }[id]
    return id === step ? 'current' : done ? 'done' : 'todo'
  }
  const steps = (
    <MapSidebarShell title="Volume steps" headerClassName="sr-only" density="compact" data-testid="timber-volume-steps">
      <div hidden={inRibbon} className="sticky top-0 z-10 border-b border-border bg-background/95 p-1.5 backdrop-blur">
        <TabBar
          label="Volume steps"
          stretch
          stacked
          idPrefix="timber-volume-steps"
          value={step}
          onChange={(value) => selectWorkflow(value as VolumeEditor)}
          activeClassName="font-semibold"
          options={VOLUME_STEPS.map((s) => ({
            value: s.id,
            label: s.label,
            marker: <StepMarker step={s.number} status={stepStatus(s.id)} className="h-4 w-4 text-3xs" />,
          }))}
          getTabProps={(option) => ({ title: VOLUME_STEPS.find((s) => s.id === option.value)?.title })}
        />
      </div>
      {VOLUME_STEPS.map((s) => (
        <section key={s.id} hidden={step !== s.id} aria-label={s.title} data-timber-volume-step={s.id}>
          {s.id === 'area' && (
            <AreaStep
              state={state}
              drawing={drawing}
              onDraw={toggleDrawing}
              onUseView={useView}
              onExample={() =>
                loadExample().catch((e) =>
                  state.setNotice({
                    text: e instanceof Error ? e.message : 'The example could not be loaded.',
                    error: true,
                  }),
                )
              }
            />
          )}
          {s.id === 'sources' && <SourcesStep state={state} />}
          {s.id === 'settings' && <SettingsStep state={state} />}
        </section>
      ))}
    </MapSidebarShell>
  )

  // --- Views ------------------------------------------------------------------------------------------
  const heatNote =
    heatMap && heat
      ? heat.belowMinZoom
        ? `Zoom in to level ${HEAT_MAP_MIN_ZOOM} for the volume heat map.`
        : heat.error
          ? `Heat map: ${heat.error}`
          : heat.loading
            ? 'Reading inventory stands for the view…'
            : heat.truncated
              ? `Heat map: the first ${heat.stands.toLocaleString()} stands of the view; zoom in for the rest.`
              : null
      : null
  const panes = {
    map: (
      <TilePane title="Volume map · m³/ha">
        {() => (
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-md">
            <VolumeMap
              state={state}
              sketch={sketch}
              heatMap={heatMap}
              onHeatStatus={onHeatStatus}
              mapShows={mapShows}
              onMapShows={setMapShows}
              fitKey={fitKey}
              viewRef={viewRef}
            />
            {heatNote && (
              <p
                role="status"
                className="pointer-events-none absolute bottom-2 left-2 z-10 max-w-[70%] rounded-md bg-background/90 px-2 py-1 text-2xs shadow-sm"
              >
                {heatNote}
              </p>
            )}
          </div>
        )}
      </TilePane>
    ),
    results: <TilePane title="Estimates">{() => <EstimatesPane state={state} />}</TilePane>,
    methods: <TilePane title="Methods for this area">{() => <MethodsPane state={state} />}</TilePane>,
  }
  const body = (
    <MapSectionLayout
      className="bg-transparent"
      sidebar={inRibbon ? null : <div className="contents" ref={attachEditor} />}
      disableSidebar={inRibbon}
      showDesktopSidebar={!collapsed}
      onToggleDesktopSidebar={() => setCollapsed(!collapsed)}
      desktopSidebarWidth={380}
      mobileInitialSheetState="full"
      mobileSnapTo={drawing || state.area?.planFootprint ? 'collapsed' : 'full'}
      mobileSnapKey={drawing ? 'drawing' : 'steps'}
      mobilePeekTitle="Timber volume"
    >
      <div className="flex h-full min-h-0 flex-col gap-2 p-2 md:pt-0" data-testid="timber-volume-workspace">
        {singleView && (
          <TabBar
            label="Visible view"
            value={phonePane}
            onChange={(v) => setPhonePane(v as VolumePane)}
            options={VOLUME_WORKSPACE.panes.map((p) => ({ value: p.id, label: p.label }))}
            stretch
          />
        )}
        <div className="flex min-h-0 flex-1">
          <TiledWorkspace
            columns={VOLUME_COLUMNS}
            hidden={singleView ? [] : hiddenPanes}
            focusedPane={singleView ? phonePane : undefined}
            storageKey={(split) => tilePaneKey(VOLUME_WORKSPACE.namespace, workspaceLayout.storageId, split)}
            contents={panes}
          />
        </div>
      </div>
    </MapSectionLayout>
  )

  return (
    <RibbonPaneHost.Provider value={{ slot: paneHost, docked: taskPaneDocked, onDockChange: setTaskPaneDocked }}>
      <div
        ref={workspaceRoot.ref}
        {...workspaceFrameProps(active)}
        data-fullscreen={workspaceRoot.fullscreen || undefined}
        data-testid="timber-volume-interface"
        className={cn(
          'lp-workspace relative flex h-full min-h-0 flex-col gap-2 overflow-hidden pt-1.5',
          toolbar && !sideGuide && 'max-md:!pt-[calc(env(safe-area-inset-top)+var(--app-navbar-offset,4rem))]',
          '[&[data-fullscreen]]:fixed [&[data-fullscreen]]:inset-0 [&[data-fullscreen]]:z-menu [&[data-fullscreen]]:h-dvh [&[data-fullscreen]]:bg-background',
        )}
      >
        {topChrome}
        <PlanBlockOffer
          action="Estimate volume"
          detail="This sends the boundary to DataBC for inventory and, when enabled, requests biomass tiles for the area."
          onUse={(block) => {
            if (drawing) throw Error('Finish or cancel the drawing before adding the block.')
            const key = shapeSignature(block.geometry)
            const existing = state.areas.find((a) => a.planFootprint === key)
            if (existing) state.setSelected(existing.id)
            else state.addArea(block.geometry, block.name, key)
            setPhonePane('results')
          }}
          applied={(block) => state.area?.planFootprint === shapeSignature(block.geometry)}
          result={() => (state.bestSettled ? volumePlanSummary(state.best) : null)}
        />
        {layoutsFallback && (
          <p role="status" className="shrink-0 truncate px-3 text-2xs text-warning">
            Workspace layouts could not be loaded: using the built-in {GUIDED_INTERFACE_NAME}.
          </p>
        )}
        {choosingInterface && (
          <InterfaceChooser
            layouts={layouts}
            current={active}
            onCancel={() => setChoosingInterface(false)}
            onChoose={(next) => {
              setChoosingInterface(false)
              setCustomizingRibbon(false)
              selectInterface(next)
            }}
          />
        )}
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          aria-label="Import blocks or volume files"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            if (files.length) void state.importFiles(files)
          }}
        />
        <div className={sideGuide ? 'lp-guided-frame' : 'lp-canvas-frame'}>
          {sideGuide && (
            <div className={active.panelFrame?.resizeCorners ? 'lp-guide-window' : 'contents'}>
              {headerChrome}
              {active.panelFrame?.resizeCorners && (
                <PanelCorner
                  storageKey={tilePaneKey(VOLUME_WORKSPACE.namespace, 'interface', 'guide-corner')}
                  label="volume guide"
                />
              )}
            </div>
          )}
          <RibbonPaneColumns
            viewsLabel="timber volume views"
            docked={taskPaneDocked}
            storageKey={tilePaneKey(VOLUME_WORKSPACE.namespace, 'interface', `task-column:${active.id}`)}
            slotRef={setPaneHost}
          >
            <div className="flex h-full min-h-0 min-w-0 flex-1">{body}</div>
          </RibbonPaneColumns>
        </div>
        {createPortal(steps, editorHost)}
      </div>
    </RibbonPaneHost.Provider>
  )
}
