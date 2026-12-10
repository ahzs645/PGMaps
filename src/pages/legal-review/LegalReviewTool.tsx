import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Maximize, Minimize, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { CommandButton, type CommandPresentation } from '@/components/interfaces/CommandButton'
import { CustomizeRibbonPane } from '@/components/interfaces/CustomizeRibbonPane'
import { InterfaceChooser } from '@/components/interfaces/InterfaceChooser'
import { RibbonPaneColumns, RibbonPaneHost } from '@/components/interfaces/RibbonTaskPane'
import { ThemeModeButton } from '@/components/interfaces/ThemeModeButton'
import { WorkspaceHeader } from '@/components/interfaces/WorkspaceHeader'
import { WorkspaceTools } from '@/components/interfaces/WorkspaceTools'
import { useRibbonPreferences } from '@/components/interfaces/ribbonPreferences'
import { useWorkflowPlacement } from '@/components/interfaces/useWorkflowPlacement'
import { useWorkspaceLayout } from '@/components/interfaces/useWorkspaceLayout'
import { workspaceFrameProps } from '@/components/interfaces/workspaceFrame'
import { layoutIcons, type CommandState } from '@/components/interfaces/workspaceKit'
import { useLibrary } from '@/components/legal/CaseReview'
import '@/components/legal/legal-page.css'
import { MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { Button } from '@/components/ui/button'
import { useElementFullscreen } from '@/components/ui/fullscreen-panel'
import { StyledSelect } from '@/components/ui/form-field'
import { InlineAlert, MapSidebarShell } from '@/components/ui/map-panels'
import { useMapSketch } from '@/components/ui/map-sketch'
import { PanelCorner } from '@/components/ui/panel-corner'
import { StepMarker } from '@/components/ui/step-section'
import { TabBar } from '@/components/ui/tab-bar'
import { TilePane, TiledWorkspace, tilePaneKey, useTilePanels } from '@/components/ui/tiled-workspace'
import { TileLayoutPicker, readSavedTileLayouts, resolveTileLayout } from '@/components/ui/tile-layout-picker'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { sketchPolygon } from '@/lib/geo/mapSketch'
import { defaults } from '@/lib/legal/library'
import { REVIEW_SCOPES, type ReviewScopeId } from '@/lib/legal/review/scopes'
import { cn } from '@/lib/utils'
import { CaseReleases } from './CaseReleases'
import { ExportDialog } from './ExportDialog'
import { FindingsTable } from './FindingsTable'
import { REVIEW_STEPS, type ReviewCommand, type ReviewEditor } from './interface/commands'
import {
  DEFAULT_REVIEW_HEADER_TOOLS,
  GUIDED_INTERFACE_NAME,
  reviewInterfaces,
  type ReviewInterface,
  type ReviewWidget,
} from './interface/layouts'
import { addPitProject, bcReviewDay, pitFootprints } from './gravelPit'
import { PIT_SOURCE_REVIEW_DATE } from './pit/types'
import { ReviewMap } from './ReviewMap'
import { replayOn, scenarioById, scenarioReview, type LegalScenario } from '@/lib/legal/scenarios/scenarios'
import {
  addCase,
  caseScopeLabel,
  approvalFootprintOf,
  landscapeOf,
  addScenarioCase,
  caseScenario,
  emptyReviewFile,
  importCases,
  parseReviewFile,
  removeCase,
  scenarioReviewFile,
  summarize,
  saveCaseGroundRead,
  updateCase,
  type ReviewFile,
} from './reviewFile'
import { CaseReviewStep } from './steps/CaseReviewStep'
import { CasesStep } from './steps/CasesStep'
import { ReleasesStep } from './steps/ReleasesStep'
import { storeReview } from './store'
import { REVIEW_COLUMNS, REVIEW_WORKSPACE, type ReviewPane } from './workspace'

const failure = (e: unknown) => (e instanceof Error ? e.message : 'The file could not be read.')
/**
 * A line in the header's status. An `info` notice belongs to the review it describes (`at`) and goes once the review
 * changes again (an answer, a case edited, added or removed); an `error` stays until another notice replaces it or the
 * reviewer dismisses it. No timer clears either.
 */
type Notice = { text: string; tone: 'info'; at: ReviewFile; undo?: () => void } | { text: string; tone: 'error' }
const nameOf = (file: ReviewFile, id: string) => file.cases.find((c) => c.id === id)?.name ?? 'the case'
const SCOPE_COMMAND: Partial<Record<ReviewCommand, ReviewScopeId>> = {
  addBlock: 'block',
  addCrossing: 'crossing',
  addView: 'view',
  addRoad: 'road',
}
/** Why a scope takes no cases yet: the profile lists no releases for it. */
const UNAVAILABLE: Partial<Record<ReviewScopeId, string>> = Object.fromEntries(
  (Object.keys(REVIEW_SCOPES) as ReviewScopeId[])
    .filter((id) => !REVIEW_SCOPES[id].releases.length)
    .map((id) => [id, `The forestry profile lists no ${REVIEW_SCOPES[id].label.toLowerCase()} releases yet.`]),
)

export interface LegalReviewToolProps {
  layouts: ReviewInterface[]
  initialInterface: ReviewInterface
  layoutsFallback: boolean
  initialFile: ReviewFile
  initialNotes: string[]
  storageBroken: boolean
}

/**
 * The legal review tool: cases (blocks, crossings, views, roads, the landscape), each reviewed by the shared legal
 * review against the releases its scope starts with, on the map and in one findings table. Arranged by the shared
 * interface kit (`docs/workspace-interfaces.md`) like the road designer, visual quality and the block planner.
 */
export default function LegalReviewTool({
  layouts,
  initialInterface,
  layoutsFallback,
  initialFile,
  initialNotes,
  storageBroken,
}: LegalReviewToolProps) {
  const navigate = useNavigate()
  // --- The review --------------------------------------------------------------------------------
  const [file, setFile] = useState(initialFile)
  const [notes, setNotes] = useState(initialNotes)
  const [selected, setSelected] = useState<string | null>(initialFile.cases[0]?.id ?? null)
  const [scope, setScope] = useState<ReviewScopeId>('block')
  const [fitKey, setFitKey] = useState(0)
  const [saveError, setSaveError] = useState(
    storageBroken
      ? 'The stored review could not be opened, so nothing is saved in this browser until you open or start one.'
      : '',
  )
  const [saving, setSaving] = useState(!storageBroken)
  const [notice, setNotice] = useState<Notice | null>(null)
  const inform = (text: string, at: ReviewFile, undo?: () => void) => setNotice({ text, tone: 'info', at, undo })
  const fail = (e: unknown) => setNotice({ text: failure(e), tone: 'error' })
  const shownNotice = notice && (notice.tone === 'error' || notice.at === file) ? notice : null
  const library = useLibrary(defaults)
  const summaries = useMemo(() => summarize(file, library), [file, library])
  const current = file.cases.find((c) => c.id === selected)

  useEffect(() => {
    if (!saving) return
    const timer = window.setTimeout(() => {
      storeReview(file)
        .then(() => setSaveError(''))
        .catch(() => setSaveError('This browser did not keep the review. Save the review file to keep a copy.'))
    }, 400)
    return () => window.clearTimeout(timer)
  }, [file, saving])

  const replaceFile = (next: ReviewFile, nextNotes: string[] = []) => {
    setFile(next)
    setNotes(nextNotes)
    setSaving(true)
    setSelected(next.cases[0]?.id ?? null)
    setFitKey((k) => k + 1)
  }
  const confirmReplace = () =>
    !file.cases.length ||
    window.confirm('Replace the review in this browser? Save the review file first to keep a copy.')
  const add = useCallback(
    (s: ReviewScopeId) => {
      try {
        const made = addCase(file, s, { library })
        setFile(made.file)
        setSelected(made.id)
        inform(`Added ${nameOf(made.file, made.id)}.`, made.file)
      } catch (e) {
        fail(e)
      }
    },
    [file, library],
  )

  function updatePitField(id: string, field: 'recordReferences' | 'pitAnswers', key: string, value: string) {
    setFile((file) => {
      const c = file.cases.find((item) => item.id === id)
      if (!c?.pitPart) return file
      const entries = { ...c[field] }
      if (value) entries[key] = value
      else delete entries[key]
      return updateCase(file, id, { [field]: entries })
    })
  }

  // --- Example scenarios ------------------------------------------------------------------------
  const [scenariosOpen, setScenariosOpen] = useState(!initialFile.cases.length)
  const scenariosEl = useRef<HTMLDivElement | null>(null)
  const addWells = (date: string) => {
    try {
      const made = addPitProject(file, library, date)
      setFile(made.file)
      setSelected(made.id)
      setFitKey((k) => k + 1)
      return made.id
    } catch (e) {
      fail(e)
    }
  }
  const addScenario = useCallback(
    (s: LegalScenario, date?: string) => {
      try {
        const made = addScenarioCase(file, s, library, date)
        setFile(made.file)
        setSelected(made.id)
        setFitKey((k) => k + 1)
        inform(
          `Added the example scenario “${s.title}” on ${date ?? s.date}.` +
            (made.dropped.length ? ` Not asked on that date: ${made.dropped.join(', ')}.` : ''),
          made.file,
        )
        return made.id
      } catch (e) {
        fail(e)
        return null
      }
    },
    [file, library],
  )
  /** A case moved to another of its scenario's dates: rebuilt from the scenario while it holds only its answers. */
  const replay = (id: string, date: string) => {
    const c = file.cases.find((x) => x.id === id)
    const s = caseScenario(c)
    if (!c || !s) return
    const untouched =
      JSON.stringify(scenarioReview(s, library, c.review.date).review.sets) === JSON.stringify(c.review.sets)
    const next = updateCase(file, id, { review: replayOn(s, c.review, date, library, untouched) })
    setFile(next)
    inform(`Reviewing “${c.name}” on ${date}.`, next)
  }
  // A link from the legal rules workbench names a scenario: add it as a case and open its review.
  const [params, setParams] = useSearchParams()
  const [pendingStep, setPendingStep] = useState<ReviewEditor | null>(null)
  const linked = useRef(false)
  useEffect(() => {
    if (linked.current) return
    linked.current = true
    const scenario = params.get('scenario') ?? ''
    const wells = scenario === 'wells-gravel-pit'
    const s = scenarioById(scenario)
    if (!s && !wells) return
    const next = new URLSearchParams(params)
    next.delete('scenario')
    setParams(next, { replace: true })
    let id: string | null | undefined
    if (wells) {
      const matching = (part: 'pit' | 'access') =>
        file.cases.find(
          (c) =>
            c.pitPart === part &&
            c.review.date === PIT_SOURCE_REVIEW_DATE &&
            approvalFootprintOf(c) === approvalFootprintOf({ shape: pitFootprints[part] }),
        )
      id = (matching('access') && matching('pit')?.id) || addWells(PIT_SOURCE_REVIEW_DATE)
    } else if (s) {
      const existing = file.cases.find((c) => c.scenario === s.id && c.review.date === s.date)
      id = existing?.id ?? addScenario(s)
    }
    if (!id) return
    setSelected(id)
    setPendingStep('review')
    // Read the address once, as the tool opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // --- Drawing a block ---------------------------------------------------------------------------
  const sketch = useMapSketch()
  const [drawing, setDrawing] = useState(false)
  // While drawing, the command finishes the block once it has three corners (the effect below adds the case);
  // before that it cancels, and says so.
  const cancelDrawing = () => {
    sketch.clear()
    setDrawing(false)
  }
  const toggleDrawing = () => {
    if (drawing && sketch.canFinish) return sketch.finish()
    if (drawing) return cancelDrawing()
    setDrawing(true)
    sketch.start('polygon')
  }
  useEffect(() => {
    if (sketch.state.mode !== 'complete' || !drawing) return
    const geometry = sketchPolygon(sketch.state.points)
    sketch.clear()
    setDrawing(false)
    if (!geometry) return
    try {
      const made = addCase(file, 'block', { library, shape: geometry })
      setFile(made.file)
      setSelected(made.id)
      inform(`Added ${nameOf(made.file, made.id)}, drawn on the map.`, made.file)
    } catch (e) {
      fail(e)
    }
    // Commit once, when the sketch completes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sketch.state.mode])

  // --- Files -------------------------------------------------------------------------------------
  const openInput = useRef<HTMLInputElement>(null)
  const importInput = useRef<HTMLInputElement>(null)
  async function openFile(f: File) {
    try {
      const opened = parseReviewFile(JSON.parse(await f.text()))
      if (!confirmReplace()) return
      replaceFile(opened.file, opened.notes)
      inform(`Opened ${f.name}.`, opened.file)
    } catch (e) {
      fail(e)
    }
  }
  async function importFile(f: File) {
    try {
      const made = importCases(file, JSON.parse(await f.text()), scope, { library })
      if (!made.added.length)
        return setNotice({ text: `${f.name} holds no feature with a readable WGS84 shape.`, tone: 'error' })
      setFile(made.file)
      setSelected(made.added[0] ?? selected)
      setFitKey((k) => k + 1)
      const noun = REVIEW_SCOPES[scope].label.toLowerCase()
      inform(
        (made.added.length === 1
          ? `Added ${nameOf(made.file, made.added[0])} from ${f.name}.`
          : `Added ${made.added.length} ${noun} cases from ${f.name}.`) +
          (made.skipped
            ? ` ${made.skipped} ${made.skipped === 1 ? 'feature' : 'features'} without a readable WGS84 shape ${made.skipped === 1 ? 'was' : 'were'} left out.`
            : ''),
        made.file,
      )
    } catch (e) {
      fail(e)
    }
  }
  const [exportOpen, setExportOpen] = useState(false)

  // --- Interface ---------------------------------------------------------------------------------
  const {
    active,
    selectLayout: selectInterface,
    layoutSelection,
    setLayoutSelection,
    collapsed,
    setCollapsed,
  } = useWorkspaceLayout(initialInterface, {
    defaultPane: 'map' as ReviewPane,
    storeInterface: reviewInterfaces.storeInterface,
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
  } = useWorkflowPlacement(active, false, (initialFile.cases.length ? 'review' : 'cases') as ReviewEditor)
  const workspaceRoot = useElementFullscreen<HTMLDivElement>()
  const phone = useMediaQuery('(max-width: 767px)')
  const [savedLayouts, setSavedLayouts] = useState(() => readSavedTileLayouts(REVIEW_WORKSPACE))
  const workspaceLayout = resolveTileLayout(REVIEW_WORKSPACE, layoutSelection, savedLayouts)
  const [hiddenPanes, setHiddenPanes, restorePreset] = useTilePanels(
    REVIEW_WORKSPACE,
    workspaceLayout.storageId,
    workspaceLayout.base,
  )
  const [phonePane, setPhonePane] = useState<ReviewPane>('map')
  const selectLayout = (value: string, saved = savedLayouts) => {
    const next = resolveTileLayout(REVIEW_WORKSPACE, value, saved)
    setLayoutSelection(value)
    if (!value.startsWith('saved:')) restorePreset(next.base)
  }

  useEffect(() => {
    if (!pendingStep) return
    setCollapsed(false)
    selectWorkflow(pendingStep)
    setPendingStep(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingStep])

  // A new step, or another case under review, starts at the top of the steps' scroll box (the sidebar's in Guided mode,
  // the task pane's in Ribbon, the sheet's on a phone). Choosing a case in Cases leaves the list where it is.
  const stepsTop = useRef<HTMLDivElement>(null)
  const shownCase = step === 'cases' ? null : selected
  useEffect(() => {
    let scroller = stepsTop.current?.closest<HTMLElement>('[data-map-sidebar-scroll]')
    while (scroller) {
      scroller.scrollTop = 0
      scroller = scroller.parentElement?.closest<HTMLElement>('[data-map-sidebar-scroll]')
    }
  }, [step, shownCase])

  function runCommand(id: ReviewCommand) {
    const added = SCOPE_COMMAND[id]
    if (added) {
      selectWorkflow('cases', { reveal: false })
      return add(added)
    }
    switch (id) {
      case 'controls':
        return setCollapsed(!collapsed)
      case 'newReview':
        if (confirmReplace()) replaceFile(emptyReviewFile())
        return
      case 'open':
        return openInput.current?.click()
      case 'scenarios':
        setCollapsed(false)
        selectWorkflow('cases')
        setScenariosOpen(true)
        window.requestAnimationFrame(() => scenariosEl.current?.scrollIntoView({ block: 'start' }))
        return
      case 'export':
        return setExportOpen(true)
      case 'cases':
      case 'review':
      case 'releases':
        setCollapsed(false)
        return selectWorkflow(id)
      case 'drawBlock':
        selectWorkflow('cases', { reveal: false })
        return toggleDrawing()
      case 'importShapes':
        return importInput.current?.click()
      case 'fitAll':
        return setFitKey((k) => k + 1)
      case 'openWorkbench':
        return navigate('/dev/legal-rules')
      case 'customizeRibbon':
        return setCustomizingRibbon(true)
      case 'chooseInterface':
        return setChoosingInterface(true)
      case 'fullscreen':
        return workspaceRoot.toggle()
    }
  }
  const anyShape = file.cases.some((c) => c.shape)
  const scopeState = (s: ReviewScopeId): CommandState =>
    UNAVAILABLE[s] ? { disabled: true, reason: UNAVAILABLE[s] } : {}
  const commandStates: Partial<Record<ReviewCommand, CommandState>> = {
    controls: { pressed: !collapsed },
    cases: { pressed: step === 'cases' },
    scenarios: { pressed: step === 'cases' && scenariosOpen },
    review: { pressed: step === 'review' },
    releases: { pressed: step === 'releases' },
    addBlock: scopeState('block'),
    addCrossing: scopeState('crossing'),
    addView: scopeState('view'),
    addRoad: scopeState('road'),
    importShapes: scopeState(scope),
    drawBlock: { pressed: drawing, label: drawing ? (sketch.canFinish ? 'Finish block' : 'Cancel block') : undefined },
    fitAll: { disabled: !anyShape, reason: 'No case has a shape to frame yet.' },
    customizeRibbon: { hidden: !toolbar },
    chooseInterface: { hidden: layouts.length < 2 },
    fullscreen: { label: workspaceRoot.fullscreen ? 'Exit full screen' : undefined, pressed: workspaceRoot.fullscreen },
  }
  /** A step's own copy of a registry command (Draw block, Import GeoJSON…), with the page's state and handler. */
  const sidebarCommand = (id: ReviewCommand, presentation?: CommandPresentation) => (
    <CommandButton id={id} surface="sidebar" state={commandStates[id]} presentation={presentation} onRun={runCommand} />
  )
  // The drawing's hint and its Finish and Cancel sit on the map, where they show in every interface: the sidebar is
  // folded away on a phone while drawing and starts collapsed in the Ribbon.
  const touch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
  const tap = touch ? 'Tap' : 'Click'
  const drawingBar = drawing && (
    <div
      role="status"
      data-testid="legal-review-drawing"
      className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-md border border-border bg-background/95 p-2 text-xs shadow-sm backdrop-blur"
    >
      <span className="min-w-48 flex-1">
        <strong className="font-medium">Drawing a block.</strong>{' '}
        {sketch.canFinish
          ? `${tap} the first corner${touch ? '' : ' or double-click'}, or Finish block, to add it as a new case.`
          : `${tap} the map to place its corners.`}
        {!touch && ' Backspace takes the last corner back.'}
      </span>
      <span className="ml-auto flex items-center gap-1">
        {sketch.canFinish && sidebarCommand('drawBlock')}
        <Button type="button" size="sm" variant="ghost" onClick={cancelDrawing}>
          Cancel
        </Button>
      </span>
    </div>
  )
  /** A findings row's Review (or Enter): the case chosen and its review open. */
  const openReview = (id: string) => {
    setSelected(id)
    setCollapsed(false)
    selectWorkflow('review')
  }
  const InterfaceIcon = layoutIcons[active.icon]
  const interfaceSwitch = (surface: 'header' | 'toolbar') => (
    <CommandButton
      id="chooseInterface"
      surface={surface}
      state={commandStates.chooseInterface}
      presentation={{
        ariaLabel: `${active.shortName ?? active.name}, switch workspace interface`,
        title: `Switch workspace · ${active.name}`,
        captionFrom: 'lg',
        caption: active.shortName ?? active.name,
        icon: (
          <InterfaceIcon className={surface === 'toolbar' ? 'size-4' : 'size-4 lg:mr-1 lg:size-3'} aria-hidden="true" />
        ),
      }}
      onRun={runCommand}
    />
  )
  const widgets: Partial<Record<ReviewWidget, ReactNode>> = {
    projectInfo: (
      <div className="lp-project-field">
        <h1>Legal review</h1>
        <span className="truncate text-xs text-muted-foreground">
          {file.title || `${file.cases.length} case${file.cases.length === 1 ? '' : 's'}`}
        </span>
      </div>
    ),
    casePicker: (
      <StyledSelect
        aria-label="Case"
        className="h-7 w-48 text-xs"
        value={selected ?? ''}
        onValueChange={(id) => setSelected(id || null)}
        options={[
          ...(file.cases.length ? [] : [{ value: '', label: 'No cases yet' }]),
          ...file.cases.map((c) => ({ value: c.id, label: `${c.name} · ${caseScopeLabel(c)}` })),
        ]}
      />
    ),
    scopePicker: (
      <StyledSelect
        aria-label="Scope of new cases"
        className="h-7 w-32 text-xs"
        value={scope}
        onValueChange={(v) => setScope(v as ReviewScopeId)}
        options={(Object.keys(REVIEW_SCOPES) as ReviewScopeId[])
          .filter((id) => !UNAVAILABLE[id])
          .map((id) => ({ value: id, label: REVIEW_SCOPES[id].label }))}
      />
    ),
    presets: phone ? null : (
      <TileLayoutPicker
        config={REVIEW_WORKSPACE}
        selection={layoutSelection}
        onSelect={selectLayout}
        saved={savedLayouts}
        onSaved={setSavedLayouts}
        hiddenPanels={hiddenPanes}
        onHiddenPanels={setHiddenPanes}
        size={toolbar ? 'ribbon' : 'toolbar'}
        showButtonLabel={!!toolbar}
        selectLabel="Legal review layout"
        dialogTestId="legal-review-layouts-dialog"
      />
    ),
    interfaceSwitch: interfaceSwitch(toolbar ? 'toolbar' : 'header'),
  }
  const presentations: Partial<Record<ReviewCommand, CommandPresentation>> = {
    controls: {
      ariaLabel: `${collapsed ? 'Show' : 'Hide'} review steps`,
      captionFrom: 'xl',
      shortLabel: 'Steps',
      expanded: !collapsed,
      icon: collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />,
    },
    open: { captionFrom: 'lg', shortLabel: 'Open' },
    scenarios: { captionFrom: 'xl', shortLabel: 'Examples' },
    export: { captionFrom: 'lg', emphasis: 'primary' },
    fullscreen: {
      ariaLabel: `${workspaceRoot.fullscreen ? 'Exit full screen' : 'Full screen'} legal review workspace`,
      icon: workspaceRoot.fullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />,
    },
  }
  const status: { text: string; tone: Notice['tone']; undo?: () => void; dismiss?: () => void } | null = shownNotice
    ? {
        ...shownNotice,
        undo: shownNotice.tone === 'info' ? shownNotice.undo : undefined,
        dismiss: shownNotice.tone === 'error' ? () => setNotice(null) : undefined,
      }
    : saveError
      ? { text: saveError, tone: 'error' }
      : null
  /** The notice with its Undo or Dismiss; `phone` is the copy under the steps' tabs, where a phone shows it. */
  const statusLineFor = (phone = false) =>
    status && (
      <span className="flex min-w-0 items-center gap-1">
        <span
          role={status.tone === 'error' ? 'alert' : 'status'}
          className={cn('truncate text-2xs', status.tone === 'error' ? 'text-danger' : 'text-foreground')}
          title={status.text}
          data-testid={phone ? 'legal-review-notice-phone' : 'legal-review-notice'}
        >
          {status.text}
        </span>
        {status.undo && (
          <Button
            type="button"
            size="2xs"
            variant="outline"
            className="shrink-0"
            onClick={status.undo}
            data-testid={phone ? 'legal-review-undo-phone' : 'legal-review-undo'}
          >
            Undo
          </Button>
        )}
        {status.dismiss && (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className="shrink-0 text-muted-foreground"
            aria-label="Dismiss the message"
            title="Dismiss"
            onClick={status.dismiss}
          >
            <X className="size-3.5" aria-hidden="true" />
          </Button>
        )}
      </span>
    )
  const statusLine = statusLineFor()
  const headerChrome = toolbar ? (
    <>
      <WorkspaceTools
        key={active.id}
        toolbar={toolbar}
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
              {statusLine && (
                <div className="hidden min-w-0 max-w-[26rem] shrink items-center overflow-hidden lg:flex">
                  {statusLine}
                </div>
              )}
              {interfaceSwitch('toolbar')}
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
        // On a phone the site's floating menu covers the header's start, so the menu stands in for the way back and
        // the title (as the road designer's brand does), and the review's title is in the More panel.
        heading={
          <div className="flex min-w-0 items-center gap-1">
            <span className="hidden md:contents">
              <ForestryBackLink />
            </span>
            <h1 className="truncate text-sm font-semibold max-md:sr-only">Legal review</h1>
          </div>
        }
        crumb={
          file.title && (
            <span className="hidden min-w-0 truncate text-sm text-muted-foreground md:inline">{file.title}</span>
          )
        }
        status={
          statusLine || (
            <span className="truncate text-2xs text-muted-foreground">
              {current ? `${current.name} · ${current.review.date}` : 'No case chosen'}
            </span>
          )
        }
        projectInfo={<span className="text-xs">Legal review{file.title ? ` · ${file.title}` : ''}</span>}
        tools={active.headerTools ?? DEFAULT_REVIEW_HEADER_TOOLS}
        widgets={widgets}
        states={commandStates}
        presentations={presentations}
        onCommand={runCommand}
      />
    </div>
  )
  const sideGuide = toolbar?.dock === 'side'
  const topChrome = toolbar && !sideGuide ? headerChrome : header

  // --- Steps -------------------------------------------------------------------------------------
  const stepStatus = (id: ReviewEditor): 'done' | 'current' | 'todo' => {
    const done = {
      cases: file.cases.length > 0,
      review: summaries.some((s) => !s.pitPart && s.open === 0 && !s.error),
      releases: false,
    }[id]
    return id === step ? 'current' : done ? 'done' : 'todo'
  }
  const steps = (
    <MapSidebarShell title="Review steps" headerClassName="sr-only" density="compact" data-testid="legal-review-steps">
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
      <div
        ref={stepsTop}
        hidden={inRibbon}
        className="sticky top-0 z-10 border-b border-border bg-background/95 p-1.5 backdrop-blur"
      >
        <TabBar
          label="Review steps"
          stretch
          stacked
          idPrefix="legal-review-steps"
          value={step}
          onChange={(value) => selectWorkflow(value as ReviewEditor)}
          activeClassName="font-semibold"
          options={REVIEW_STEPS.map((s) => ({
            value: s.id,
            label: s.label,
            marker: <StepMarker step={s.number} status={stepStatus(s.id)} className="h-4 w-4 text-3xs" />,
          }))}
          getTabProps={(option) => ({ title: REVIEW_STEPS.find((s) => s.id === option.value)?.title })}
        />
        {/* A phone's header shows no notice, so it sits here, under the tabs that stay at the top of the sheet. */}
        {status && <div className="px-1 pt-1 md:hidden">{statusLineFor(true)}</div>}
      </div>
      {REVIEW_STEPS.map((s) => (
        <section
          key={s.id}
          hidden={step !== s.id}
          aria-label={s.title}
          data-legal-review-step={s.id}
          className="space-y-1"
        >
          {s.id === 'cases' && (
            <CasesStep
              file={file}
              summaries={summaries}
              selected={selected}
              onSelect={setSelected}
              scope={scope}
              onScope={setScope}
              onAdd={add}
              shapeCommands={sidebarCommand}
              onRename={(id, name) => setFile((f) => updateCase(f, id, { name: name.slice(0, 200) }))}
              onNote={(id, note) => setFile((f) => updateCase(f, id, { note: note.slice(0, 4000) || undefined }))}
              onRemove={(id) => {
                const idx = file.cases.findIndex((c) => c.id === id)
                const target = idx >= 0 ? file.cases[idx] : undefined
                const next = removeCase(file, id)
                setFile(next)
                if (selected === id) setSelected(next.cases[Math.min(idx, next.cases.length - 1)]?.id ?? null)
                if (target) {
                  inform(`Removed “${target.name}”.`, next, () => {
                    setFile((cur) => {
                      if (cur.cases.some((c) => c.id === target.id)) return cur
                      const restored = [...cur.cases]
                      restored.splice(Math.min(idx, restored.length), 0, target)
                      return { ...cur, cases: restored }
                    })
                    setSelected(target.id)
                    setNotice(null)
                  })
                }
              }}
              onReview={() => selectWorkflow('review')}
              onTitle={(title) => setFile((f) => ({ ...f, title: title.slice(0, 200) || undefined }))}
              unavailable={UNAVAILABLE}
              scenariosOpen={scenariosOpen}
              onScenariosOpen={setScenariosOpen}
              onAddPit={() => {
                if (addWells(bcReviewDay())) selectWorkflow('review')
              }}
              onAddScenario={(sc, date) => {
                if (addScenario(sc, date)) selectWorkflow('review')
              }}
              onLoadAllScenarios={() => {
                if (!confirmReplace()) return
                const next = scenarioReviewFile(library)
                replaceFile(next)
                inform('Opened every example scenario as a new review.', next)
              }}
              scenariosRef={(el) => {
                scenariosEl.current = el
              }}
            />
          )}
          {s.id === 'review' && (
            <CaseReviewStep
              legalCase={current}
              library={library}
              onChange={(id, review) => setFile((f) => updateCase(f, id, { review }))}
              scenario={caseScenario(current)}
              onReplay={replay}
              onReference={(id, key, value) => updatePitField(id, 'recordReferences', key, value)}
              onPitAnswer={(id, key, value) => updatePitField(id, 'pitAnswers', key, value)}
              onGroundRead={(read) => setFile((f) => saveCaseGroundRead(f, read))}
              landscape={current ? landscapeOf(file, current, library) : undefined}
              shapeCommands={sidebarCommand}
              caseIndex={current ? file.cases.findIndex((c) => c.id === current.id) : undefined}
              caseCount={file.cases.length}
              onStepCase={(delta) => {
                if (!file.cases.length) return
                const idx = current ? file.cases.findIndex((c) => c.id === current.id) : 0
                const next = file.cases[(idx + delta + file.cases.length) % file.cases.length]
                if (next) setSelected(next.id)
              }}
              onAddCase={(scope) => {
                if (!current?.shape) return
                try {
                  const name = `${current.name} · ${REVIEW_SCOPES[scope].label.toLowerCase()}`
                  const made = addCase(file, scope, {
                    library,
                    shape: current.shape,
                    date: current.review.date,
                    name,
                  })
                  setFile(made.file)
                  setSelected(made.id)
                  inform(
                    `Added ${nameOf(made.file, made.id)} on the same shape and date. Read its ground under From the map.`,
                    made.file,
                  )
                } catch (e) {
                  fail(e)
                }
              }}
            />
          )}
          {s.id === 'releases' && (
            <ReleasesStep
              legalCase={current}
              library={library}
              onChange={(id, review) => setFile((f) => updateCase(f, id, { review }))}
            />
          )}
        </section>
      ))}
    </MapSidebarShell>
  )

  // --- Views -------------------------------------------------------------------------------------
  const panes = {
    map: (
      <TilePane title="Map · cases">
        {() => (
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-md">
            <ReviewMap
              file={file}
              summaries={summaries}
              selected={selected}
              onSelect={setSelected}
              sketch={sketch}
              fitKey={fitKey}
              drawingBar={drawingBar}
            />
          </div>
        )}
      </TilePane>
    ),
    summary: (
      <TilePane title="Findings by case">
        {() => <FindingsTable summaries={summaries} selected={selected} onSelect={setSelected} onOpen={openReview} />}
      </TilePane>
    ),
    packages: (
      <TilePane title={current ? `Releases · ${current.name}` : 'Releases'}>
        {() => (
          <div className="min-h-0 flex-1 overflow-auto rounded-md">
            <CaseReleases
              legalCase={current}
              library={library}
              onChange={(id, review) => setFile((f) => updateCase(f, id, { review }))}
              testId="legal-review-release-pane"
            />
          </div>
        )}
      </TilePane>
    ),
  }
  const body = (
    <MapSectionLayout
      className="bg-transparent"
      sidebar={inRibbon ? null : <div className="contents" ref={attachEditor} />}
      disableSidebar={inRibbon}
      showDesktopSidebar={!collapsed}
      onToggleDesktopSidebar={() => setCollapsed(!collapsed)}
      desktopSidebarWidth={420}
      mobileInitialSheetState="full"
      mobileSnapTo={drawing ? 'collapsed' : 'full'}
      mobileSnapKey={drawing ? 'drawing' : 'steps'}
      mobilePeekTitle="Legal review"
    >
      <div className="flex h-full min-h-0 flex-col gap-2 p-2 md:pt-0" data-testid="legal-review-workspace">
        {phone && (
          <TabBar
            label="Visible view"
            value={phonePane}
            onChange={(v) => setPhonePane(v as ReviewPane)}
            options={REVIEW_WORKSPACE.panes.map((p) => ({ value: p.id, label: p.label }))}
            stretch
          />
        )}
        <div className="flex min-h-0 flex-1">
          <TiledWorkspace
            columns={REVIEW_COLUMNS}
            hidden={phone ? [] : hiddenPanes}
            focusedPane={phone ? phonePane : undefined}
            storageKey={(split) => tilePaneKey(REVIEW_WORKSPACE.namespace, workspaceLayout.storageId, split)}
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
        data-testid="legal-review-interface"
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
        <ExportDialog open={exportOpen} onOpenChange={setExportOpen} file={file} selected={current} library={library} />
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
          ref={openInput}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label="Open a review file"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void openFile(f)
          }}
        />
        <input
          ref={importInput}
          type="file"
          accept=".geojson,.json,application/json"
          hidden
          aria-label="Import a GeoJSON file of shapes"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void importFile(f)
          }}
        />
        <div className={sideGuide ? 'lp-guided-frame' : 'lp-canvas-frame'}>
          {sideGuide && (
            <div className={active.panelFrame?.resizeCorners ? 'lp-guide-window' : 'contents'}>
              {headerChrome}
              {active.panelFrame?.resizeCorners && (
                <PanelCorner
                  storageKey={tilePaneKey(REVIEW_WORKSPACE.namespace, 'interface', 'guide-corner')}
                  label="review guide"
                />
              )}
            </div>
          )}
          <RibbonPaneColumns
            viewsLabel="legal review views"
            docked={taskPaneDocked}
            storageKey={tilePaneKey(REVIEW_WORKSPACE.namespace, 'interface', `task-column:${active.id}`)}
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
