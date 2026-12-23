import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import type { PlanRoad } from '@/lib/forestry/planRoad'
import { CandidateBlock, CandidateBlocks } from './CandidateBlock'
import { resolvePick, selection, impactRevision } from '../forestry-plan/selection'
import type { Note, PickedBlock } from '../forestry-plan/selection'
import { usePlanWorkspace, useWorkspaceTool } from '@/components/forestry/PlanWorkspace'
import { practicePlan, scenarios } from '../forestry-plan/scenarios'
import { useAtom, useAtomSet, useAtomValue } from '@effect/atom-react'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Maximize, Minimize, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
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
import { PanelCorner } from '@/components/ui/panel-corner'
import { StyledSelect } from '@/components/ui/form-field'
import { InlineAlert, MapSidebarShell } from '@/components/ui/map-panels'
import { useMapSketch } from '@/components/ui/map-sketch'
import { ProjectionSlot } from '@/components/ui/movable-content'
import { PlaybackControls } from '@/components/ui/playback-controls'
import { StepMarker } from '@/components/ui/step-section'
import { TabBar } from '@/components/ui/tab-bar'
import {
  TilePane,
  TilePaneClose,
  TiledWorkspace,
  tilePaneKey,
  useTilePanels,
  useTileView,
} from '@/components/ui/tiled-workspace'
import { TileLayoutPicker, readSavedTileLayouts, resolveTileLayout } from '@/components/ui/tile-layout-picker'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { sketchPolygon } from '@/lib/geo/mapSketch'
import { cn } from '@/lib/utils'
import { defaults, installPacks } from '@/lib/legal/library'
import { useLibrary } from '@/components/legal/CaseReview'
import { SaveExportDialog } from './SaveExportDialog'
import type { BlockPlanningExport } from './exports'
import { addBlock, addDisturbance, addShape, setArea, setTitle } from './edits'
import { myDefaults } from '@/lib/forestry/myDefaults/web'
import { importBaseline, importBlocks, importedSales, importUnit } from './imports'
import { UnitFinder } from './UnitFinder'
import { readPlanFiles } from './readFiles'
import { PLAN_FILE_ACCEPT } from './fileTypes'
import { PLANNING_EDITORS, PLANNING_STEPS, type PlanningCommand, type PlanningEditor } from './interface/commands'
import {
  DEFAULT_PLANNING_HEADER_TOOLS,
  GUIDED_INTERFACE_NAME,
  planningInterfaces,
  type PlanningInterface,
  type PlanningWidget,
} from './interface/layouts'
import { openPlanFile } from './migrate'
import { MethodResults } from './patchMethods/Results'
import { usePatchMethods, type CompareMode } from './patchMethods/usePatchMethods'
import { PeriodTable } from './PeriodTable'
import { baselineFootprintId, blockFootprintId, emptyPlan, periodYears, type Plan } from './plan'
import { crossingMapFeatures } from './crossings/mapFeatures'
import { PlanMap, planLayerSwitches, type PlanLayerKey } from './PlanMap'
import {
  GalleryLayerGroup,
  galleryLayerSwitches,
  type GalleryLayersEntry,
} from '@/components/layer-gallery/GalleryLayerGroup'
import { LayerGalleryDialog } from '@/components/layer-gallery/LayerGalleryDialog'
import { useGalleryIdentify } from '@/components/layer-gallery/useGalleryIdentify'
import { useLayerGallery } from '@/components/layer-gallery/useLayerGallery'
import { BaseMapGroup, LayerSwitchGroup, type BasemapChoice } from '@/components/map-layers/LayerTree'
import { MapLayersPane } from '@/components/map-layers/MapLayersPane'
import { IMAGERY_BASEMAPS, useStoredImageryBasemap } from '@/components/ui/map-satellite-imagery'
import { projectWriter, type ProjectInfo } from './store'
import { planAtom } from './state/plan'
import { reviewViewAtom, VIEW_OF } from './state/reviewView'
import { shownAtom, shownChoiceAtom, shownFor } from './state/shown'
import { ToolState } from '@/lib/state/web/ToolState'
import { plannerWorkers } from './state/web'
import { AreaStep } from './steps/AreaStep'
import { BlocksStep } from './steps/BlocksStep'
import { CompareStep } from './steps/CompareStep'
import { ReviewStep } from './steps/ReviewStep'
import { SchedulesStep } from './steps/SchedulesStep'
import { REVIEW_SECTIONS, type Drawing, type ImportKind, type ReviewSection, type StepProps } from './steps/types'
import { TrendChart, TrendOptions, trendTitle, type TrendLook } from './TrendChart'
import { wholeUnit } from './targetReading'
import { shownResult, usePlanAnalysis } from './usePlanAnalysis'
import { useOldForestMap } from './useOldForestMap'
import { PLANNING_WORKSPACE, STAND_VIEWS, planningColumns, presetStandView, type PlanningPane } from './workspace'

/** Long enough to read two sentences. */
const NOTICE_MS = 8000
const failure = (e: unknown) => (e instanceof Error ? e.message : 'The file could not be read.')

export interface BlockPlannerProps {
  layouts: PlanningInterface[]
  initialInterface: PlanningInterface
  layoutsFallback: boolean
  initialProject: ProjectInfo
  initialPlan: Plan
  /** Roads designed for the project, drawn on the map and read for streams. */
  initialRoads: PlanRoad[]
  /** What changed to open the stored plan, or why it could not be opened. */
  initialNotes: string[]
  storageBroken: boolean
}

/**
 * The planner's state lives in its own atom registry (`docs/state-atoms.md`), mounted here in the
 * page's lazy chunk so Effect never reaches the shell, and started with the plan read from this browser.
 */
export default function BlockPlanner(props: BlockPlannerProps) {
  const { state } = useLocation()
  const [launch] = useState(() => {
    const requested = state?.projectId === props.initialProject.id ? state?.pick : undefined
    const picked = resolvePick(props.initialPlan, requested)
    const years = periodYears(props.initialPlan.area.startYear)
    const candidate: unknown = state?.candidateBlock
    const candidates: unknown[] | undefined =
      Array.isArray(state?.candidateBlocks) && state.candidateBlocks.length ? state.candidateBlocks : undefined
    const step: PlanningEditor | undefined =
      candidate || candidates
        ? 'blocks'
        : PLANNING_EDITORS.includes(state?.forestryStep)
          ? state.forestryStep
          : undefined
    const shown = shownFor(props.initialPlan)
    if (picked && step !== 'review') {
      shown.schedule = picked.schedule.id
      const year = picked.year ?? shown.year
      shown.year = years.find((y) => y >= year) ?? years[years.length - 1]
    }
    return {
      stale: (state?.projectId && state.projectId !== props.initialProject.id) || (requested && !picked),
      step,
      section: REVIEW_SECTIONS.find((s) => s === state?.reviewSection),
      candidate,
      candidates,
      selected: picked?.block.id,
      shown,
      impact: Boolean(picked?.active && state?.impact),
    }
  })
  if (launch.stale)
    return (
      <div className="mx-auto max-w-lg space-y-3 p-6">
        <p role="alert">
          The selected project or block changed in another tab. Return to Forestry to choose the current version.
        </p>
        <Button variant="outline" size="sm" asChild>
          <Link to="/dev/forestry">Forestry tools</Link>
        </Button>
      </div>
    )
  return (
    <ToolState
      initialValues={[
        [planAtom, props.initialPlan],
        [shownChoiceAtom, launch.shown],
        [reviewViewAtom, launch.section ? VIEW_OF[launch.section] : 'summary'],
        ...plannerWorkers,
      ]}
    >
      <BlockPlannerPage {...props} launch={launch} />
    </ToolState>
  )
}

function BlockPlannerPage({
  layouts,
  initialInterface,
  layoutsFallback,
  initialPlan,
  initialProject,
  initialRoads,
  initialNotes,
  storageBroken,
  launch,
}: BlockPlannerProps & {
  launch: {
    step?: PlanningEditor
    section?: ReviewSection
    candidate: unknown
    candidates?: unknown[]
    selected?: string
    impact: boolean
  }
}) {
  const navigate = useNavigate()
  const location = useLocation()
  const [staged, setStaged] = useState(Boolean(launch.candidate || launch.candidates))
  function dismiss() {
    setStaged(false)
    navigate(location.pathname + location.search + location.hash, { replace: true, state: null })
  }
  // --- The plan and what is shown ------------------------------------------------------------
  const [plan, setPlan] = useAtom(planAtom)
  const edit = useCallback((change: (plan: Plan) => Plan) => setPlan((current) => change(current)), [setPlan])
  const [notes, setNotes] = useState(initialNotes)
  const [saveError, setSaveError] = useState(
    storageBroken
      ? 'The stored project could not be opened. Return to Forestry to recover it or open another project.'
      : '',
  )
  const saving = !storageBroken
  const [writer] = useState(() => projectWriter(initialProject))
  const [project, setProject] = useState(initialProject)
  const [roads, setRoads] = useState(initialRoads)
  const [switching, setSwitching] = useState(false)
  const lastSaved = useRef(initialPlan)
  const timer = useRef<number | undefined>(undefined)
  const pending = useRef<Plan | null>(null)
  const [selectedBlock, setSelectedBlock] = useState<string | null>(
    launch.selected ?? initialPlan.blocks[0]?.id ?? null,
  )
  const setShownState = useAtomSet(shownChoiceAtom)
  const shown = useAtomValue(shownAtom)
  const years = periodYears(plan.area.startYear)
  const setShown = useCallback(
    (next: { schedule?: string; year?: number }) => setShownState((current) => ({ ...current, ...next })),
    [setShownState],
  )
  const [fitKey, setFitKey] = useState(0)
  const [comparison, setComparison] = useState<CompareMode>(launch.impact ? 'impact' : 'schedules')
  const [playing, setPlaying] = useState(false)
  const analysis = usePlanAnalysis()
  // The old forest layer is the session's: never written to the plan or its record.
  const [oldForestMapOn, setOldForestMapOn] = useState(false)
  const oldForestMap = useOldForestMap(plan, shown, oldForestMapOn)
  // The map's Layers pane: which plan layers are drawn, the basemap and the layer gallery's reference layers. All
  // display only and this browser's (the gallery and basemap) or the session's (the plan layers), never the plan file.
  const [layersOpen, setLayersOpen] = useState(false)
  const [hiddenLayers, setHiddenLayers] = useState<ReadonlySet<PlanLayerKey>>(() => new Set())
  const [basemap, setBasemap] = useStoredImageryBasemap('pgmaps-block-planning-basemap')
  const gallery = useLayerGallery('block-planning')
  const [galleryOpen, setGalleryOpen] = useState(false)
  const galleryIdentify = useGalleryIdentify(gallery.entries)
  const result = shownResult(analysis)
  // While the next year is calculated the last patches stay drawn, so playing the years never blanks the map.
  // A result left from another plan does not: its patches name openings this plan has not got.
  const lastPatches = result?.shown.patches
  const patches = useMemo(() => {
    const ids = new Set([
      ...plan.baseline.map((d) => baselineFootprintId(d.id)),
      ...plan.blocks.map((b) => blockFootprintId(b.id)),
    ])
    return lastPatches?.every((p) => (p.properties?.footprintIds as string[]).every((id) => ids.has(id)))
      ? lastPatches
      : undefined
  }, [lastPatches, plan.baseline, plan.blocks])

  // The toolbar awaits its save. Also start one on page hide or when a router
  // navigation unmounts the planner before the debounce has fired.
  const flushPending = useCallback(() => {
    window.clearTimeout(timer.current)
    const draft = pending.current
    if (!draft) return
    pending.current = null
    void writer
      .save(draft, following.current)
      .then(() => {
        lastSaved.current = draft
        setSaveError('')
      })
      .catch((e) => setSaveError(failure(e) + ' Save a plan file to keep a copy.'))
  }, [writer])
  useEffect(() => {
    window.addEventListener('pagehide', flushPending)
    return () => {
      window.removeEventListener('pagehide', flushPending)
      flushPending()
    }
  }, [flushPending])
  useEffect(() => {
    pending.current = null
    if (!saving || switching || plan === lastSaved.current) return
    pending.current = plan
    timer.current = window.setTimeout(flushPending, 400)
    return () => window.clearTimeout(timer.current)
  }, [plan, saving, switching, flushPending])

  // Examples, opened plan files and blank plans have their own checks and autosave slot.
  async function replacePlan(next: Plan, name: string, nextNotes: string[] = []) {
    if (switching) return false
    setSwitching(true)
    window.clearTimeout(timer.current)
    pending.current = null
    try {
      if (!saving) throw Error('Browser storage is unavailable. Reopen Forestry to retry.')
      if (plan !== lastSaved.current) await writer.save(plan)
      const created = await writer.create({ name, plan: next, rows: [] })
      lastSaved.current = next
      setProject(created)
      setRoads([])
      setPlan(next)
      setComparison('schedules')
      setNotes(nextNotes)
      setSaveError('')
      setSelectedBlock(next.blocks[0]?.id ?? null)
      setShownState(shownFor(next))
      setFitKey((k) => k + 1)
      return true
    } catch (e) {
      setSaveError(failure(e))
      return false
    } finally {
      setSwitching(false)
    }
  }

  // --- Drawing ---------------------------------------------------------------------------------
  const sketch = useMapSketch()
  const [drawing, setDrawing] = useState<Drawing | null>(null)
  const startDrawing = (kind: Drawing) => {
    if (drawing === kind) {
      sketch.clear()
      setDrawing(null)
      return
    }
    if (kind === 'shape' && !selectedBlock) return
    setDrawing(kind)
    setPhonePane('map')
    setSheetRequest({ key: 0, collapsed: false })
    sketch.start('polygon')
  }
  // Escape leaves the drawing, as its Cancel does.
  const clearSketch = sketch.clear
  useEffect(() => {
    if (!drawing) return
    const leave = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      clearSketch()
      setDrawing(null)
    }
    window.addEventListener('keydown', leave)
    return () => window.removeEventListener('keydown', leave)
  }, [drawing, clearSketch])
  useEffect(() => {
    if (sketch.state.mode !== 'complete' || !drawing) return
    const geometry = sketchPolygon(sketch.state.points)
    sketch.clear()
    setDrawing(null)
    if (!geometry) return
    if (drawing === 'block') {
      const made = addBlock(plan, '', geometry)
      setPlan(made.plan)
      setSelectedBlock(made.id)
      setNotice({ text: `Added a block, to cut in ${plan.area.startYear}. Change the year under Schedules.` })
    } else if (drawing === 'shape' && selectedBlock) {
      setPlan(addShape(plan, selectedBlock, '', geometry).plan)
    } else if (drawing === 'disturbance') {
      setPlan(
        addDisturbance(plan, {
          name: `Disturbance ${plan.baseline.length + 1}`,
          kind: 'harvest',
          year: plan.area.startYear - 5,
          yearBasis: 'editor-default',
          geometry,
        }).plan,
      )
    }
    // Commit once, when the sketch completes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sketch.state.mode])

  // --- Files -----------------------------------------------------------------------------------
  const planFileInput = useRef<HTMLInputElement>(null)
  const importInput = useRef<HTMLInputElement>(null)
  const [importKind, setImportKind] = useState<ImportKind>('blocks')
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  async function openPlan(file: File) {
    try {
      const opened = openPlanFile(JSON.parse(await file.text()))
      if (opened.plan.packs.length) await installPacks(opened.plan.packs)
      if (!(await replacePlan(opened.plan, file.name.replace(/\.json$/i, '') || file.name, opened.notes))) return
      setNotice({ text: `Opened ${file.name}.` })
    } catch (e) {
      setNotice({ text: failure(e), error: true })
    }
  }
  async function importFiles(kind: ImportKind, files: File[]) {
    if (!files.length) return
    try {
      const { data, name, left, closed, widestGap } = await readPlanFiles(files, kind === 'blocks')
      const file = { name }
      if (kind === 'blocks') {
        const made = importBlocks(plan, data, name, myDefaults().area?.kind === 'bcts')
        setPlan(made.plan)
        setSelectedBlock(made.added[0] ?? selectedBlock)
        setNotice({
          text: [
            `Added ${made.added.length} block(s) from ${name}.`,
            made.assumed &&
              `${made.assumed === made.added.length ? 'No' : made.assumed + ' had no'} harvest year in the file, so ${plan.area.startYear} is assumed. Change it under Schedules.`,
            closed &&
              `${closed} came from a line, closed at its ends${widestGap && widestGap >= 1 ? ` (up to ${Math.round(widestGap)} m apart)` : ''}. Check the corners.`,
            left && `Left out ${left} line(s) or point(s).`,
            importedSales(made.plan, made.added),
          ]
            .filter(Boolean)
            .join(' '),
        })
      } else if (kind === 'baseline') {
        const made = importBaseline(plan, data, file.name, plan.area.startYear - 5)
        setPlan(made.plan)
        setNotice({
          text:
            `Added ${made.added} past disturbance(s) from ${file.name}.` +
            (made.assumed ? ` ${made.assumed} had no year; ${plan.area.startYear - 5} is assumed and marked.` : ''),
        })
      } else if (kind === 'unit') {
        const unit = importUnit(data, file.name)
        setPlan((p) => setArea(p, { unit }))
        setNotice({ text: `Loaded the unit boundary from ${file.name}. Read past disturbances from DataBC in step 1.` })
      } else {
        const { readZones } = await import('./riparian')
        const zones = readZones(data, file.name)
        setPlan((p) => ({ ...p, zones }))
        setNotice({ text: `Loaded riparian zones from ${file.name}.` })
      }
      setFitKey((k) => k + 1)
    } catch (e) {
      setNotice({ text: failure(e), error: true })
    }
  }
  // What went well is said and then makes way. A failure stays until it is dismissed.
  useEffect(() => {
    if (!notice || notice.error) return
    const id = window.setTimeout(() => setNotice(null), NOTICE_MS)
    return () => window.clearTimeout(id)
  }, [notice])
  const [exportOpen, setExportOpen] = useState(false)
  const [exportStart, setExportStart] = useState<BlockPlanningExport | undefined>()
  const library = useLibrary(defaults)
  // The schedule on the map's crossings, each by its own standing; recomputed with the plan.
  const crossingMap = useMemo(() => crossingMapFeatures(plan, shown.schedule, library), [plan, shown.schedule, library])

  // --- Interface -------------------------------------------------------------------------------
  const {
    active,
    selectLayout: selectInterface,
    layoutSelection,
    setLayoutSelection,
    collapsed,
    setCollapsed,
  } = useWorkspaceLayout(initialInterface, {
    defaultPane: 'map' as PlanningPane,
    storeInterface: planningInterfaces.storeInterface,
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
  } = useWorkflowPlacement(active, false, (initialPlan.blocks.length ? 'compare' : 'area') as PlanningEditor)
  // Reveal the requested editor in guided and ribbon layouts, once per visit.
  const launched = useRef(false)
  useEffect(() => {
    if (launch.step && !launched.current) {
      launched.current = true
      setCollapsed(false)
      selectWorkflow(launch.step)
    }
  }, [launch.step, selectWorkflow, setCollapsed])
  const methodsActive = comparison !== 'schedules' && step === 'compare'
  const methods = usePatchMethods(methodsActive ? comparison : 'schedules', selectedBlock)
  const methodTitle = methods.impact ? 'Block impact' : 'Joining distance test'
  const methodMap = methodsActive ? methods.map : undefined
  const workspaceRoot = useElementFullscreen<HTMLDivElement>()
  const narrowViews = useNarrowTaskViews(paneHost, taskPaneDocked)
  const singleView = useMediaQuery('(max-width: 767px)') || narrowViews
  const [savedLayouts, setSavedLayouts] = useState(() => readSavedTileLayouts(PLANNING_WORKSPACE))
  const workspaceLayout = resolveTileLayout(PLANNING_WORKSPACE, layoutSelection, savedLayouts)
  const [hiddenPanes, setHiddenPanes, restorePreset] = useTilePanels(
    PLANNING_WORKSPACE,
    workspaceLayout.storageId,
    workspaceLayout.base,
  )
  const [trendLook, setTrendLook] = useState<TrendLook>({ view: 'targets', form: 'lines' })
  const [phonePane, setPhonePane] = useState<PlanningPane>('map')
  /** The size class picked on the graph, whose patches the map lights. */
  const [sizeClass, setSizeClass] = useState<number | null>(null)
  const requestedStandView = presetStandView(workspaceLayout.base)
  const [standView, chooseStandView] = useTileView(
    PLANNING_WORKSPACE.namespace,
    workspaceLayout.storageId,
    'stand',
    STAND_VIEWS,
    requestedStandView ?? 'overview',
  )
  // A graph-only layout keeps the trend chart visible. Method comparisons can require a table.
  const methodsInTrend = methodsActive && (singleView || workspaceLayout.base !== 'graphs')
  const standSlot = useId()
  const standTiled = singleView ? phonePane === 'stand' : !hiddenPanes.includes('stand')
  const standBlock = plan.blocks.find((block) => block.id === selectedBlock) ?? plan.blocks[0]
  // A sidebar action snaps the mobile sheet. Switching view tabs preserves the user's sheet height.
  const [sheetRequest, setSheetRequest] = useState({ key: 0, collapsed: false })
  const toggleStand = () => {
    if (singleView) {
      setPhonePane(standTiled ? 'map' : 'stand')
      setSheetRequest((previous) => ({ key: previous.key + 1, collapsed: !standTiled }))
      return
    }
    if (!standTiled) setHiddenPanes(hiddenPanes.filter((id) => id !== 'stand'))
    else {
      // A custom layout may have just the stand. Keep the map available when closing its last pane.
      const onlyStand = hiddenPanes.length === PLANNING_WORKSPACE.panes.length - 1
      setHiddenPanes([...hiddenPanes.filter((id) => !onlyStand || id !== 'map'), 'stand'])
    }
  }
  const selectLayout = (value: string, saved = savedLayouts) => {
    const next = resolveTileLayout(PLANNING_WORKSPACE, value, saved)
    setLayoutSelection(value)
    if (!value.startsWith('saved:')) {
      restorePreset(next.base)
      const view = presetStandView(next.base)
      if (view) chooseStandView(view, next.storageId)
    }
  }

  // Playback steps through the periods, each once its patches are drawn; it stops at the last.
  const waiting = analysis.status === 'running'
  useEffect(() => {
    if (!playing || waiting) return
    const timer = window.setTimeout(() => {
      setShownState((current) => {
        const i = years.indexOf(current.year)
        if (i >= years.length - 1) {
          setPlaying(false)
          return current
        }
        return { ...current, year: years[i + 1] }
      })
    }, 900)
    return () => window.clearTimeout(timer)
  }, [playing, waiting, shown.year, years, setShownState])

  const { active: galleryIdentifying, setActive: setGalleryIdentifying } = galleryIdentify
  // A drawing takes the map's clicks: *What's here?* stands down for it.
  useEffect(() => {
    if (drawing && galleryIdentifying) setGalleryIdentifying(false)
  }, [drawing, galleryIdentifying, setGalleryIdentifying])

  const yearIndex = years.indexOf(shown.year)
  function runCommand(id: PlanningCommand) {
    switch (id) {
      case 'controls':
        return setCollapsed(!collapsed)
      case 'newPlan':
        void replacePlan(emptyPlan(), 'New block plan')
        return
      case 'openSample':
        void practicePlan('princeGeorge').then((plan) =>
          replacePlan(plan, scenarios.princeGeorge, ['Opened the Wansa example plan.']),
        )
        return
      case 'open':
        return planFileInput.current?.click()
      case 'export':
        setExportStart(undefined)
        return setExportOpen(true)
      case 'patchMethods':
        setComparison('methods')
        setCollapsed(false)
        return selectWorkflow('compare')
      case 'area':
      case 'blocks':
      case 'schedules':
      case 'compare':
      case 'review':
        if (id === 'compare') setComparison('schedules')
        setCollapsed(false)
        return selectWorkflow(id)
      case 'drawBlock':
        selectWorkflow('blocks', { reveal: false })
        return startDrawing('block')
      case 'drawShape':
        selectWorkflow('blocks', { reveal: false })
        return startDrawing('shape')
      case 'drawDisturbance':
        selectWorkflow('area', { reveal: false })
        return startDrawing('disturbance')
      case 'importBlocks':
      case 'importBaseline':
      case 'importZones':
        setImportKind(id === 'importBlocks' ? 'blocks' : id === 'importBaseline' ? 'baseline' : 'zones')
        return importInput.current?.click()
      case 'fitAll':
        return setFitKey((k) => k + 1)
      case 'oldForestMap':
        return setOldForestMapOn(!oldForestMapOn)
      case 'mapLayers':
        return setLayersOpen(!layersOpen)
      case 'layerGallery':
        setLayersOpen(true)
        return setGalleryOpen(true)
      case 'previousPeriod':
        return setShown({ year: years[Math.max(0, yearIndex - 1)] })
      case 'nextPeriod':
        return setShown({ year: years[Math.min(years.length - 1, yearIndex + 1)] })
      case 'customizeRibbon':
        return setCustomizingRibbon(true)
      case 'chooseInterface':
        return setChoosingInterface(true)
      case 'fullscreen':
        return workspaceRoot.toggle()
    }
  }
  const empty = !plan.blocks.length && !plan.baseline.length && !roads.length
  const commandStates: Partial<Record<PlanningCommand, CommandState>> = {
    controls: { pressed: !collapsed },
    area: { pressed: step === 'area' },
    blocks: { pressed: step === 'blocks' },
    schedules: { pressed: step === 'schedules' },
    compare: { pressed: step === 'compare' && comparison === 'schedules' },
    patchMethods: { pressed: methodsActive && comparison === 'methods' },
    review: { pressed: step === 'review' },
    drawBlock: {
      pressed: drawing === 'block',
      label: drawing === 'block' ? 'Finish block' : undefined,
      disabled: drawing !== null && drawing !== 'block',
      reason: 'Finish or cancel the drawing on the map first.',
    },
    drawShape: {
      pressed: drawing === 'shape',
      disabled: !selectedBlock || (drawing !== null && drawing !== 'shape'),
      reason: selectedBlock ? 'Finish or cancel the drawing on the map first.' : 'Select a block first.',
    },
    drawDisturbance: {
      pressed: drawing === 'disturbance',
      disabled: drawing !== null && drawing !== 'disturbance',
      reason: 'Finish or cancel the drawing on the map first.',
    },
    fitAll: { disabled: empty, reason: 'The plan has nothing to frame yet.' },
    oldForestMap: {
      pressed: oldForestMapOn,
      disabled: !plan.checks?.oldForest && !oldForestMapOn,
      reason: 'Calculate old and old interior forest in Compare first.',
    },
    mapLayers: { pressed: layersOpen },
    layerGallery: { pressed: galleryOpen },
    previousPeriod: { disabled: yearIndex <= 0 },
    nextPeriod: { disabled: yearIndex >= years.length - 1 },
    customizeRibbon: { hidden: !toolbar },
    chooseInterface: { hidden: layouts.length < 2 },
    fullscreen: { label: workspaceRoot.fullscreen ? 'Exit full screen' : undefined, pressed: workspaceRoot.fullscreen },
  }
  const interfaceSwitch = <InterfaceSwitch current={active} state={commandStates.chooseInterface} onRun={runCommand} />
  const scheduleName = plan.schedules.find((s) => s.id === shown.schedule)?.name ?? ''
  const widgets: Partial<Record<PlanningWidget, ReactNode>> = {
    projectInfo: (
      <div className="lp-project-field">
        <h1>Block planning</h1>
        <span className="truncate text-xs text-muted-foreground">
          {plan.area.ndu ? `${plan.area.district} · ${plan.area.ndu}` : 'No reporting unit yet'}
        </span>
      </div>
    ),
    schedulePicker: (
      <StyledSelect
        aria-label="Schedule on the map"
        className="h-7 w-44 text-xs"
        value={shown.schedule}
        onValueChange={(schedule) => setShown({ schedule })}
        options={plan.schedules.map((s) => ({ value: s.id, label: s.name }))}
      />
    ),
    periodPicker: (
      <StyledSelect
        aria-label="Year on the map"
        className="h-7 w-24 text-xs"
        value={String(shown.year)}
        onValueChange={(year) => setShown({ year: Number(year) })}
        options={years.map((y) => ({ value: String(y), label: String(y) }))}
      />
    ),
    presets: singleView ? null : (
      <TileLayoutPicker
        config={PLANNING_WORKSPACE}
        selection={layoutSelection}
        onSelect={selectLayout}
        saved={savedLayouts}
        onSaved={setSavedLayouts}
        hiddenPanels={hiddenPanes}
        onHiddenPanels={setHiddenPanes}
        viewsEdited={!!requestedStandView && requestedStandView !== standView}
        size={toolbar ? 'ribbon' : 'toolbar'}
        showButtonLabel={!!toolbar}
        selectLabel="Block planning layout"
        dialogTestId="block-planning-layouts-dialog"
      />
    ),
    interfaceSwitch,
  }
  const presentations: Partial<Record<PlanningCommand, CommandPresentation>> = {
    controls: {
      ariaLabel: `${collapsed ? 'Show' : 'Hide'} planning steps`,
      captionFrom: 'xl',
      shortLabel: 'Steps',
      expanded: !collapsed,
      icon: collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />,
    },
    open: { captionFrom: 'lg', shortLabel: 'Open' },
    export: { captionFrom: 'lg', emphasis: 'primary' },
    fullscreen: {
      ariaLabel: `${workspaceRoot.fullscreen ? 'Exit full screen' : 'Full screen'} block planning workspace`,
      icon: workspaceRoot.fullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />,
    },
  }
  // A notice is dismissed; a failed save stays until the plan saves.
  // The mobile workspace notice would cover the action row of the review sheet.
  const [historyOpen, setHistoryOpen] = useState(false)
  const status = historyOpen
    ? undefined
    : saveError
      ? workspaceNotice({ text: saveError, error: true })
      : workspaceNotice(notice, { dismiss: () => setNotice(null) })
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
        // A side guide sits under the header, which keeps the way back and the switcher.
        leading={toolbar.dock === 'top' && <ForestryBackLink onReturn={() => void continuePlan()} />}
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
        title="Block planning"
        back={<ForestryBackLink onReturn={() => void continuePlan()} />}
        place={plan.area.ndu && `${plan.area.district} · ${plan.area.ndu}`}
        status={`${scheduleName} · ${shown.year}`}
        notice={status}
        tools={active.headerTools ?? DEFAULT_PLANNING_HEADER_TOOLS}
        widgets={widgets}
        states={commandStates}
        presentations={presentations}
        onCommand={runCommand}
      />
    </div>
  )
  // A side guide keeps the header, so the plan's name and Save stay in view.
  const sideGuide = toolbar?.dock === 'side'
  const topChrome = toolbar && !sideGuide ? headerChrome : header

  // --- Steps -----------------------------------------------------------------------------------
  const stepProps: StepProps = {
    onHistoryOpenChange: setHistoryOpen,
    plan,
    roads,
    reviewSection: launch.section,
    edit,
    selectedBlock,
    selectBlock: setSelectedBlock,
    drawing,
    startDrawing,
    importFiles,
    shown,
    setShown,
    analysis,
    oldForestMapOn,
    setOldForestMapOn,
    sizeClass,
    setSizeClass,
    onCommand: runCommand,
    openExport: (output) => {
      setExportStart(output)
      setExportOpen(true)
    },
  }
  const stepStatus = (id: PlanningEditor): 'done' | 'current' | 'todo' => {
    const done = {
      area: !!plan.area.district && !!plan.area.ndu,
      blocks: plan.blocks.length > 0,
      schedules: plan.schedules.length > 1 && plan.blocks.length > 0,
      compare: analysis.status === 'ready',
      review:
        Boolean(plan.history?.length) ||
        Object.keys(plan.reviews).length > 0 ||
        Boolean(plan.rangeReviews?.length || plan.landscape.rationale),
    }[id]
    return id === step ? 'current' : done ? 'done' : 'todo'
  }
  const chosen = useMemo(
    () => (selectedBlock ? selection(plan, selectedBlock, shown.schedule) : null),
    [plan, selectedBlock, shown.schedule],
  )
  const [leaving, setLeaving] = useState(false)
  // In the combined workspace, the block on screen here is the one the other tools open on.
  const workspace = usePlanWorkspace()
  const following = useRef<PickedBlock | undefined>(undefined)
  const pick = workspace && saving ? chosen?.pick : undefined
  useEffect(() => {
    following.current = pick
    if (pick && plan === lastSaved.current) void writer.remember(pick).catch(() => undefined)
    // The revision covers the block, its schedule and its footprint.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pick?.revision, pick?.blockId, pick?.scheduleId, writer])
  useWorkspaceTool(
    {
      leave: async () => {
        if (!saving || switching) return
        window.clearTimeout(timer.current)
        pending.current = null
        if (plan !== lastSaved.current) await writer.save(plan, chosen?.pick)
        else if (chosen) await writer.remember(chosen.pick)
        lastSaved.current = plan
      },
      pick: ({ blockId, scheduleId }) => {
        setSelectedBlock(blockId)
        setShown({ schedule: scheduleId })
      },
      open: (tab) => selectWorkflow(tab === 'legal' ? 'review' : 'blocks'),
    },
    step === 'review' ? 'legal' : 'blocks',
  )
  async function continuePlan(destination: 'checks' | 'eca' | 'impact' = 'checks') {
    if (leaving || switching) return
    if (!saving || (destination === 'checks' && !chosen && plan === lastSaved.current)) {
      navigate('/dev/forestry')
      return
    }
    setLeaving(true)
    window.clearTimeout(timer.current)
    pending.current = null
    try {
      // Do not let navigation cancel the planner's pending 400 ms save.
      let impact: Note | undefined
      if (chosen && destination === 'impact' && methods.impact && methods.answer) {
        const { before, after } = methods.answer
        const scope = plan.baseline.length ? '' : ' No past disturbances supplied.'
        impact = {
          pick: chosen.pick,
          tool: 'impact',
          landscape: impactRevision(plan, chosen.pick.scheduleId),
          date: new Date().toLocaleString(),
          summary:
            methods.options[methods.base].name +
            ' · ' +
            shown.year +
            ' without → with block · ' +
            before.number +
            ' → ' +
            after.number +
            ' patches · ' +
            before.total.toFixed(2) +
            ' → ' +
            after.total.toFixed(2) +
            ' ha young forest.' +
            scope,
        }
      }
      const { id: projectId } = await writer.save(plan, chosen?.pick, impact)
      lastSaved.current = plan
      if (destination === 'eca' && chosen)
        navigate('/dev/forestry/eca/', { state: { forestryRequest: { projectId, pick: chosen.pick, tool: 'eca' } } })
      else navigate('/dev/forestry', { state: { projectId, pick: chosen?.pick } })
    } catch (e) {
      setSaveError(failure(e) + ' Save a plan file before leaving or use the site menu to leave without saving.')
      setLeaving(false)
    }
  }
  const arriving = {
    projectId: project.id,
    projectName: project.name,
    plan,
    close: dismiss,
    add: (next: Plan, id: string) => {
      setPlan(next)
      setSelectedBlock(id)
      setShown({ schedule: next.reviewSchedule })
      setFitKey((k) => k + 1)
      selectWorkflow('blocks')
      dismiss()
    },
  }
  const steps = (
    <MapSidebarShell
      title="Planning steps"
      headerClassName="sr-only"
      density="compact"
      data-testid="block-planning-steps"
    >
      {switching && (
        <p role="status" className="p-2 text-sm">
          Opening project…
        </p>
      )}
      {staged && saving && !!launch.candidate && <CandidateBlock candidate={launch.candidate} {...arriving} />}
      {staged && saving && launch.candidates && <CandidateBlocks candidates={launch.candidates} {...arriving} />}
      {!staged && chosen && !drawing && (
        <div className="flex flex-wrap items-center justify-between gap-1 border-b px-3 py-2">
          <span className="min-w-0 flex-1 truncate text-xs font-medium" title={project.name}>
            {chosen.block.name} · {chosen.year ?? 'Uncut'}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={!saving || leaving || switching}
            onClick={() => void continuePlan()}
          >
            Block checks
          </Button>
          {methodsActive && methods.impact && methods.answer && chosen.active && (
            <Button size="sm" disabled={!saving || leaving || switching} onClick={() => void continuePlan('impact')}>
              Keep impact &amp; return
            </Button>
          )}
        </div>
      )}
      {notes.length > 0 && (
        <InlineAlert tone="info" title="Opened with changes">
          <ul className="list-disc pl-4">
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <button type="button" className="mt-1 text-xs underline" onClick={() => setNotes([])}>
            Dismiss
          </button>
        </InlineAlert>
      )}
      {drawing && (
        <InlineAlert
          tone="info"
          title={
            drawing === 'disturbance'
              ? 'Drawing a past disturbance'
              : drawing === 'shape'
                ? 'Drawing another shape'
                : 'Drawing a block'
          }
        >
          Click the map to place corners; click the first corner or double-click to finish. Backspace takes the last
          corner back.{' '}
          <button type="button" className="underline" onClick={() => startDrawing(drawing)}>
            Cancel
          </button>
        </InlineAlert>
      )}
      <div hidden={inRibbon} className="sticky top-0 z-10 border-b border-border bg-background/95 p-1.5 backdrop-blur">
        <TabBar
          label="Planning steps"
          stretch
          stacked
          idPrefix="planning-steps"
          value={step}
          onChange={(value) => selectWorkflow(value as PlanningEditor)}
          activeClassName="font-semibold"
          options={PLANNING_STEPS.map((s) => ({
            value: s.id,
            label: s.label,
            marker: <StepMarker step={s.number} status={stepStatus(s.id)} className="h-4 w-4 text-3xs" />,
          }))}
          getTabProps={(option) => ({ title: PLANNING_STEPS.find((s) => s.id === option.value)?.title })}
        />
      </div>
      {PLANNING_STEPS.map((s) => (
        <section key={s.id} hidden={step !== s.id} aria-label={s.title} data-planning-step={s.id} className="space-y-1">
          {s.id === 'area' && <AreaStep {...stepProps} />}
          {s.id === 'blocks' && (
            <BlocksStep
              {...stepProps}
              onEca={chosen && chosen.active && saving && !leaving ? () => void continuePlan('eca') : undefined}
            />
          )}
          {s.id === 'schedules' && (
            <SchedulesStep
              {...stepProps}
              placement={{ slot: standSlot, tiled: standTiled, toggle: toggleStand, view: standView }}
            />
          )}
          {s.id === 'compare' && (
            <CompareStep
              {...stepProps}
              methods={methods}
              comparison={comparison}
              setComparison={setComparison}
              inlineResults={!singleView && (hiddenPanes.includes('trend') || !methodsInTrend)}
            />
          )}
          {s.id === 'review' && <ReviewStep {...stepProps} />}
        </section>
      ))}
    </MapSidebarShell>
  )

  // --- Views -----------------------------------------------------------------------------------
  const emptyPlanShown = !plan.blocks.length && !plan.baseline.length
  const resultsPlaceholder =
    analysis.status === 'not-ready' ? (
      <div className="space-y-2">
        <InlineAlert tone="info">
          {emptyPlanShown ? 'The patches show here once a plan has a reporting unit and blocks.' : analysis.reason}
        </InlineAlert>
        {emptyPlanShown && (
          <Button size="sm" onClick={() => runCommand('openSample')}>
            Open the example
          </Button>
        )}
      </div>
    ) : analysis.status === 'failed' ? (
      <InlineAlert tone="error">{analysis.error}</InlineAlert>
    ) : (
      <InlineAlert loading>Calculating the young-forest patches…</InlineAlert>
    )
  const comparisonTitle = methodTitle + ' · ' + scheduleName + ' · ' + shown.year
  const panes = {
    map: (
      <TilePane title={`${methodMap ? methodMap.title : 'Map'} · ${scheduleName} · ${shown.year}`}>
        {() => (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1">
            <div className="relative min-h-0 flex-1 overflow-hidden rounded-md">
              <PlanMap
                plan={plan}
                roads={roads}
                schedule={shown.schedule}
                year={shown.year}
                patches={patches}
                patchesYear={result?.shown.year}
                methodMap={methodMap}
                numbered={step === 'compare'}
                editing={step === 'blocks'}
                sizeClass={trendLook.view === 'targets' || !wholeUnit(plan) ? sizeClass : null}
                selectedBlock={selectedBlock}
                onSelectBlock={setSelectedBlock}
                sketch={sketch}
                drawing={drawing}
                fitKey={fitKey}
                oldForest={oldForestMapOn ? oldForestMap : null}
                crossings={crossingMap}
                layers={{
                  hidden: hiddenLayers,
                  basemap,
                  gallery: gallery.entries,
                  identify: galleryIdentify,
                  open: layersOpen,
                  onOpenChange: setLayersOpen,
                }}
              />
            </div>
            <PlaybackControls
              frame={Math.max(0, yearIndex)}
              frameCount={years.length}
              onFrameChange={(i) => setShown({ year: years[i] })}
              playing={playing}
              // The page steps the years (above), once each year's patches are ready: the control's own timer never fires.
              intervalMs={2 ** 31 - 1}
              onPlayingChange={(on) => {
                if (on && yearIndex === years.length - 1) setShown({ year: years[0] })
                setPlaying(on)
              }}
              frameLabel={String(shown.year)}
              label="Projection year"
            />
          </div>
        )}
      </TilePane>
    ),
    stand: standTiled && (
      <TilePane
        title="Stand dynamics"
        heading={
          <StyledSelect
            aria-label="Stand view"
            className="h-8 w-40 min-w-0 text-xs font-medium"
            options={STAND_VIEWS}
            value={standView}
            onValueChange={chooseStandView}
          />
        }
        actions={
          <>
            {standBlock && (
              <StyledSelect
                aria-label="Block in stand tile"
                className="h-8 w-24 text-xs"
                value={standBlock.id}
                onValueChange={setSelectedBlock}
                options={plan.blocks.map((block) => ({ value: block.id, label: block.name }))}
              />
            )}
            {!singleView && (
              <TilePaneClose label="stand dynamics" title="Return stand dynamics to Schedules" onClose={toggleStand} />
            )}
          </>
        }
      >
        {() => (
          <div
            className="min-h-0 flex-1 overflow-auto p-2 [container-type:size] max-md:pb-[calc(0.5rem_+_var(--map-mobile-sheet-visible-height,0px))]"
            data-testid="block-planning-stand"
          >
            {standBlock ? (
              <ProjectionSlot id={standSlot} />
            ) : (
              <InlineAlert tone="info">Draw or import a block to view stand dynamics.</InlineAlert>
            )}
          </div>
        )}
      </TilePane>
    ),
    trend: (
      <TilePane
        title={methodsInTrend ? comparisonTitle : trendTitle(plan, trendLook.view)}
        actions={
          !methodsInTrend &&
          result &&
          wholeUnit(plan) && (
            <TrendOptions
              look={trendLook}
              setLook={setTrendLook}
              years={years}
              year={shown.year}
              setYear={(next) => setShown({ year: next })}
            />
          )
        }
      >
        {() =>
          methodsInTrend ? (
            <div className="min-h-0 flex-1 overflow-auto p-3">
              {(singleView || !hiddenPanes.includes('trend')) && <MethodResults methods={methods} />}
            </div>
          ) : result ? (
            <TrendChart
              plan={plan}
              result={result}
              settled={analysis.status === 'ready'}
              year={shown.year}
              edit={edit}
              look={trendLook}
              onShow={(next) => {
                setPlaying(false)
                setShown(next)
              }}
              sizeClass={sizeClass}
              onSizeClass={setSizeClass}
            />
          ) : (
            <div className="space-y-2 p-2">
              {resultsPlaceholder}
              {(!plan.area.district || !plan.area.ndu) && <UnitFinder plan={plan} edit={edit} />}
            </div>
          )
        }
      </TilePane>
    ),
    table: (
      <TilePane title={methodsActive ? 'Planner · periods and schedules' : 'Periods and schedules'}>
        {() =>
          result ? (
            <PeriodTable plan={plan} result={result} year={shown.year} />
          ) : (
            <div className="p-2">{resultsPlaceholder}</div>
          )
        }
      </TilePane>
    ),
  }
  const phoneOptions = PLANNING_WORKSPACE.panes.map((p) => ({
    value: p.id,
    label: {
      map: 'Map',
      trend: methodsActive ? (methods.impact ? 'Impact' : 'Methods') : 'Graphs',
      table: 'Periods',
      stand: 'Stand',
    }[p.id],
    ariaLabel: methodsActive && p.id === 'trend' ? methodTitle : p.label,
  }))
  const body = (
    <MapSectionLayout
      className="bg-transparent"
      sidebar={inRibbon ? null : <div className="contents" ref={attachEditor} />}
      disableSidebar={inRibbon}
      showDesktopSidebar={!collapsed}
      onToggleDesktopSidebar={() => setCollapsed(!collapsed)}
      desktopSidebarWidth={400}
      mobileInitialSheetState="full"
      mobileSnapTo={drawing || sheetRequest.collapsed ? 'collapsed' : 'full'}
      mobileSnapKey={drawing ? 'drawing' : sheetRequest.key}
      mobilePeekTitle="Block planning"
    >
      <div
        className="lp-canvas-body flex h-full min-h-0 flex-col gap-2 p-2 md:pt-0"
        data-testid="block-planning-workspace"
      >
        {singleView && (
          <TabBar
            label="Visible view"
            value={phonePane}
            onChange={(v) => setPhonePane(v as PlanningPane)}
            options={phoneOptions}
            stretch
          />
        )}
        <div className="flex min-h-0 flex-1">
          <TiledWorkspace
            columns={planningColumns(!singleView && standTiled && hiddenPanes.includes('map'))}
            hidden={singleView ? [] : hiddenPanes}
            focusedPane={singleView ? phonePane : undefined}
            storageKey={(split) => tilePaneKey(PLANNING_WORKSPACE.namespace, workspaceLayout.storageId, split)}
            contents={panes}
          />
        </div>
      </div>
    </MapSectionLayout>
  )

  const planLayers = planLayerSwitches(
    plan,
    roads,
    crossingMap,
    hiddenLayers,
    (key, visible) =>
      setHiddenLayers((current) => {
        if (current.has(key) === !visible) return current
        const next = new Set(current)
        if (visible) next.delete(key)
        else next.add(key)
        return next
      }),
    methodMap?.title,
  )
  const basemapChoice: BasemapChoice = {
    value: basemap,
    options: IMAGERY_BASEMAPS,
    onChange: (value) => setBasemap(value as typeof basemap),
  }
  const galleryLayers: GalleryLayersEntry = {
    state: gallery,
    identify: galleryIdentify,
    identifyDisabled: drawing ? 'Finish or cancel the drawing on the map first.' : undefined,
    onBrowse: () => setGalleryOpen(true),
  }

  return (
    <RibbonPaneHost.Provider value={{ slot: paneHost, docked: taskPaneDocked, onDockChange: setTaskPaneDocked }}>
      <div
        ref={workspaceRoot.ref}
        {...workspaceFrameProps(active)}
        data-fullscreen={workspaceRoot.fullscreen || undefined}
        data-testid="block-planning-interface"
        className={cn(
          'lp-workspace relative flex h-full min-h-0 flex-col gap-2 overflow-hidden pt-1.5',
          toolbar && !sideGuide && 'max-md:!pt-[calc(env(safe-area-inset-top)+var(--app-navbar-offset,4rem))]',
          '[&[data-fullscreen]]:fixed [&[data-fullscreen]]:inset-0 [&[data-fullscreen]]:z-menu [&[data-fullscreen]]:h-dvh [&[data-fullscreen]]:bg-background',
        )}
      >
        {topChrome}
        {layoutsFallback && (
          <p role="status" className="shrink-0 truncate px-3 text-2xs text-warning">
            Workspace layouts could not be loaded: using the built-in {GUIDED_INTERFACE_NAME}.
          </p>
        )}
        <SaveExportDialog
          open={exportOpen}
          onOpenChange={setExportOpen}
          plan={plan}
          result={analysis.status === 'ready' ? analysis.result : undefined}
          running={analysis.status === 'running'}
          library={library}
          onTitle={(title) => edit((p) => setTitle(p, title))}
          methods={methodsActive ? methods : undefined}
          onShow={(schedule, year) => {
            setPlaying(false)
            setComparison('schedules')
            setShown({ schedule, year })
            setExportOpen(false)
          }}
          startAt={exportStart}
        />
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
          ref={planFileInput}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label="Open a plan file"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void openPlan(file)
          }}
        />
        <input
          ref={importInput}
          type="file"
          accept={PLAN_FILE_ACCEPT}
          multiple
          hidden
          aria-label="Import a shapefile or GeoJSON file"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? [])
            e.target.value = ''
            void importFiles(importKind, files)
          }}
        />
        <div className={sideGuide ? 'lp-guided-frame' : 'lp-canvas-frame'}>
          {sideGuide && (
            <div className={active.panelFrame?.resizeCorners ? 'lp-guide-window' : 'contents'}>
              {headerChrome}
              {active.panelFrame?.resizeCorners && (
                <PanelCorner
                  storageKey={tilePaneKey(PLANNING_WORKSPACE.namespace, 'interface', 'guide-corner')}
                  label="planning guide"
                />
              )}
            </div>
          )}
          <RibbonPaneColumns
            viewsLabel="block planning views"
            docked={taskPaneDocked}
            storageKey={tilePaneKey(PLANNING_WORKSPACE.namespace, 'interface', `task-column:${active.id}`)}
            slotRef={setPaneHost}
          >
            <div className="flex h-full min-h-0 min-w-0 flex-1">{body}</div>
          </RibbonPaneColumns>
        </div>
        {createPortal(steps, editorHost)}
        {layersOpen && (
          <MapLayersPane
            onClose={() => setLayersOpen(false)}
            label="Plan map layers"
            overlays={[...planLayers, ...galleryLayerSwitches(galleryLayers)]}
            testId="block-planning-layers"
          >
            <LayerSwitchGroup
              name="Plan"
              title="The plan for the schedule and year shown; hiding a layer changes no figure"
              icon={null}
              layers={planLayers}
            />
            <GalleryLayerGroup
              gallery={galleryLayers}
              title="Reference layers from the layer gallery, drawn under the map’s labels and the plan"
              testId="block-planning-gallery-layers"
              addTestId="block-planning-gallery-add"
            />
            <BaseMapGroup basemap={basemapChoice} />
          </MapLayersPane>
        )}
        <LayerGalleryDialog
          open={galleryOpen}
          onOpenChange={setGalleryOpen}
          gallery={gallery}
          note="They are drawn on the plan's map under its labels, for reference only, and never reach a calculation or a review."
        />
      </div>
    </RibbonPaneHost.Provider>
  )
}
