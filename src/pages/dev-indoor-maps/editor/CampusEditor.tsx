import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { useAtom, useAtomSet, useAtomValue } from '@effect/atom-react'
import { StepToolGate } from '@/components/interfaces/StepToolGate'
import { StepWorkspace, useStepWorkspace } from '@/components/interfaces/StepWorkspace'
import type { Opened } from '@/components/interfaces/stepTool'
import { workspaceNotice } from '@/components/interfaces/WorkspaceNotice'
import { TilePane } from '@/components/ui/tiled-workspace'
import AccessEditor, { useAccessFile } from '../AccessEditor'
import { isApplePlatform } from '@/lib/platform'
import { plural } from '../EditorChanges'
import { OfficeTableImport } from '../OfficeTableImport'
import OrganizationEditor, { useOfficeFile } from '../OrganizationEditor'
import PathEditor, { useChoosePath, usePathFile } from '../PathEditor'
import type { PlacesPage } from '../PlaceParts'
import LogosEditor from '../LogosEditor'
import PlacesEditor, { usePlacesFile } from '../PlacesEditor'
import PlanEditor from '../PlanEditor'
import type { DisplayStorey } from '../mapFloors'
import { accessPreviewAtom, accessToolAtom } from '../state/access'
import { editorMapAtom, editorRunAtom, layersOpenAtom, pickListAtom } from '../state/editorView'
import { pathsAtom, pathToolAtom } from '../state/paths'
import { placePreviewAtom } from '../state/places'
import { placeToolAtom } from '../state/placeTool'
import { logosAtom } from '../state/logos'
import { letGo } from '../state/planTool'
import { planOpenAtom, planPreviewAtom, planPreviewIdle } from '../state/plan'
import { organizationsAtom } from '../state/review'
import { canFinish, usePlanActions } from '../usePlanActions'
import { useLogoFile } from '../useLogoFile'
import { usePlanFile } from '../usePlanFile'
import type { XY } from '../walking'
import { ChangesView } from './ChangesView'
import { ChosenPlace } from './ChosenPlace'
import { copyText } from './copyText'
import { nudgeBy, type KeyRequest } from './editorKeys'
import { usesFloors } from './layers'
import { useEditorParts } from './parts'
import { metresText, positionText } from './positions'
import type { EditorStep } from './steps'
import { EDITOR_TOOL, type EditorCommand } from './tool'
import { useEditorKeys } from './useEditorKeys'

const FloorPlanDialog = lazy(() => import('../FloorPlanDialog'))
const loadSearch = () => import('./EditorSearch')
const EditorSearch = lazy(loadSearch)
const ProblemPane = lazy(() => import('./ProblemPane'))
const ShortcutsDialog = lazy(() => import('./ShortcutsDialog'))

type Props = {
  step: EditorStep
  onStep: (step: EditorStep) => void
  back: ReactNode
  /** The campus map, which goes on from the page as it was. */
  map: ReactNode
  /** The page's last request to see the panel or the map, on a phone. */
  sheet: { state: 'collapsed' | 'half'; id: number }
  offices: Omit<ComponentProps<typeof OrganizationEditor>, 'file'>
  places: PlacesPage
  /** Whether a floor was asked for. Until then the buildings stay whole. */
  floorOpen: boolean
  /** Stands in for the office editor: what a visitor sees, or a person's own entry. */
  visitor?: ReactNode
  walk: ReactNode
  checkWalks: ComponentProps<typeof AccessEditor>['checkWalks']
  /** Opens a person's entry, with their room on the map. */
  onPerson: (slug: string) => void
  /** Brings a place on a floor into view, in the drawing's own metres. */
  onLook: (storey: DisplayStorey, at: XY) => void
  /** Goes a floor up or down. */
  onFloor: (by: 1 | -1) => void
  /** The room chosen now, if it is on a floor. */
  chosen?: { name: string; storey: DisplayStorey; at: XY; clear: () => void }
}

/** The campus map's editor in the shared workspace: paths, doors, offices and places, and a walk to try them. */
export default function CampusEditor(props: Props) {
  return <StepToolGate tool={EDITOR_TOOL}>{(opened) => <Editor {...props} opened={opened} />}</StepToolGate>
}

function Editor({
  opened,
  step,
  onStep,
  back,
  map,
  sheet,
  offices,
  places,
  floorOpen,
  visitor,
  walk,
  checkWalks,
  onPerson,
  onLook,
  onFloor,
  chosen,
}: Props & { opened: Opened<typeof EDITOR_TOOL> }) {
  const workspace = useStepWorkspace(EDITOR_TOOL, opened, step)
  const [tool, setTool] = useAtom(pathToolAtom)
  const choosePath = useChoosePath()
  const paths = usePathFile(choosePath)
  const groups = useOfficeFile(offices.onOpen)
  const marks = usePlacesFile()
  const setPlace = useAtomSet(placeToolAtom)
  const access = useAccessFile()
  const setAccessTool = useAtomSet(accessToolAtom)
  const plan = usePlanFile()
  const planning = usePlanActions()
  const logos = useLogoFile()
  const file = { paths, doors: paths, offices: groups, places: marks, access, plan, logos, walk: undefined }[step]
  const input = useRef<HTMLInputElement>(null)
  const [printing, setPrinting] = useState(false)
  const [read, setRead] = useState<{ text: string; error?: boolean }>()
  const [showing, setShowing] = useState<'search' | 'shortcuts'>()
  const [checking, setChecking] = useState(false)
  const [layersOpen, setLayersOpen] = useAtom(layersOpenAtom)

  // The kit's tabs, guide and header all open a step, so the page follows whichever is open.
  const follow = useEffectEvent((open: EditorStep) => {
    if (open !== step) onStep(open)
  })
  useEffect(() => follow(workspace.step), [workspace.step])
  // A line half drawn does not wait for the next visit.
  useEffect(() => () => setTool((now) => ({ join: now.join, show: now.show, path: now.path })), [setTool])
  // Nor does what was chosen or half drawn in Access.
  useEffect(
    () => (step === 'access' ? () => setAccessTool(({ part, snap }) => ({ part, snap })) : undefined),
    [step, setAccessTool],
  )
  // Ready before / is pressed, as what is typed next is meant for it.
  useEffect(() => void loadSearch(), [])
  const { phone } = workspace
  const show = useEffectEvent(() => {
    if (!phone) return
    if (sheet.state === 'half') workspace.showStep(step)
    else workspace.clearView()
  })
  const asked = useRef(sheet.id)
  useEffect(() => {
    if (asked.current === sheet.id) return
    asked.current = sheet.id
    show()
  }, [sheet.id])

  async function take(chosen: File) {
    if (!file) return
    try {
      const text = await file.take(chosen)
      // A spreadsheet says what it will change in its own dialog.
      setRead(text ? { text } : undefined)
      if (!text && (step === 'places' || step === 'plan')) workspace.showStep(step)
    } catch (error) {
      setRead({ text: error instanceof Error ? error.message : 'The file could not be read.', error: true })
    }
  }
  // A phone's panel is closed while a path is drawn, so the command that starts it also ends it.
  const ready = !!tool.draw && tool.draw.spots.length > 1
  function run(id: EditorCommand) {
    if (id === 'drawPath' && step === 'plan' && canFinish(planning.tool)) planning.finish()
    else if (id === 'drawPath' && ready) paths?.finish()
    else if (id === 'drawPath') {
      if (step !== 'paths' && step !== 'doors') workspace.showStep('paths')
      choosePath({ draw: { spots: [] } })
      workspace.clearView()
    } else if (id === 'addPlace') {
      setPlace((now) => ({ ...now, id: undefined, tap: undefined, adding: true }))
      workspace.showStep('places')
    } else if (id === 'addToPlan') {
      goTo('plan')
      planning.setTool((now) => ({ ...letGo(now), adding: true }))
    } else if (id === 'snap') setTool((now) => ({ ...now, join: !now.join }))
    else if (id === 'exportShapes') paths?.exportShapes()
    else if (id === 'exportTable') groups?.downloadTable?.()
    else if (id === 'exportPlanChanges') plan?.downloadChanges()
    else if (id === 'floorPlans') setPrinting(true)
    else if (id === 'findOnMap') setShowing('search')
    else if (id === 'checkMap') setChecking(!checking)
    else if (id === 'layers') setLayersOpen(!layersOpen)
    else if (id === 'shortcuts') setShowing('shortcuts')
    else if (id === 'open') input.current?.click()
    else if (id === 'export') file?.download()
    else file?.[id]()
  }
  const drawing = step === 'paths' || step === 'doors'
  const { tap, draw, adding } = planning.tool
  const planBusy = step === 'plan' && (!!tap || !!draw)

  /** Opens a step before something is chosen in it: a page that changes step lets go of what was chosen. */
  function goTo(next: EditorStep, options?: { reveal: boolean }) {
    if (next !== step) onStep(next)
    workspace.showStep(next, options)
  }
  const campusMap = useAtomValue(editorMapAtom)
  const parts = useEditorParts({
    step,
    campus: offices.campus,
    goTo,
    onMark: places.onShow,
    onPlace: offices.onShow,
    onOffice: offices.onOpen,
    onPerson,
    onLook,
    chosen: chosen && {
      name: chosen.name,
      spot: () =>
        campusMap && {
          at: campusMap.offFloor(chosen.storey, chosen.at),
          floor: { storey: chosen.storey, metres: chosen.at },
        },
      show: () => onLook(chosen.storey, chosen.at),
      clear: chosen.clear,
    },
  })
  const selection = parts.find((part) => part.steps.includes(step))?.selection
  const spot = selection?.spot?.()
  const placed = spot && { ...spot, floor: spot.floor ?? campusMap?.onFloor(spot.at) }

  const [picks, setPicks] = useAtom(pickListAtom)
  /** Esc: the smallest thing first. */
  function stepBack() {
    if (picks) setPicks(undefined)
    else if (drawing && tool.draw) {
      const { spots, end } = tool.draw
      // The point a path is carried on from is the path's own.
      const left = spots.length > (end ? 1 : 0)
      choosePath({ path: tool.path, draw: left ? { end, spots: spots.slice(0, -1) } : undefined })
    } else if (drawing && tool.connect) choosePath({ path: tool.path, node: tool.node })
    else if (planBusy) {
      if (draw?.points.length) planning.takeBack()
      else planning.cancel()
    } else if (step === 'plan' && adding) planning.choose()
    // Choosing a room for an office has its own Esc.
    else if (!offices.picking && selection?.clear) selection.clear()
    else return false
    return true
  }
  /** Does what a key asks for. False leaves the key to the browser and the map. */
  function act(request: KeyRequest): boolean {
    // A dialog that is still on its way has the keys already.
    if (showing) return true
    const { action } = request
    switch (action) {
      case 'undo':
      case 'redo':
        if (!file) return false
        // Nothing left to undo is still not the browser's to undo.
        if (action === 'undo' ? file.canUndo : file.canRedo) file[action]()
        return true
      case 'step':
        goTo(EDITOR_TOOL.steps[request.step - 1].id)
        return true
      case 'search':
        setShowing('search')
        return true
      case 'help':
        setShowing('shortcuts')
        return true
      case 'check':
        setChecking(!checking)
        return true
      case 'layers':
        setLayersOpen(!layersOpen)
        return true
      case 'panels':
        if (workspace.placement.inRibbon) workspace.placement.toggleFold()
        else workspace.layout.setCollapsed(!workspace.layout.collapsed)
        return true
      case 'draw':
        if (step === 'plan') {
          if (!planBusy) run('addToPlan')
          return true
        }
        if (!tool.draw || !drawing) run('drawPath')
        return true
      case 'finish':
        if (step === 'plan') {
          if (!canFinish(planning.tool)) return false
          planning.finish()
          return true
        }
        if (ready) paths?.finish()
        return ready
      case 'back':
        return stepBack()
      case 'remove':
        selection?.remove?.()
        return !!selection?.remove
      case 'nudge':
        selection?.nudge?.(...nudgeBy(request.key, request.far, campusMap?.bearing() ?? 0))
        return !!selection?.nudge
      case 'show':
        selection?.show?.()
        return !!selection?.show
      case 'copy':
      case 'copyMetres': {
        const text = placed && (action === 'copy' ? positionText(placed.at) : placed.floor && metresText(placed.floor))
        if (text) void copyText(text).then(setRead)
        else
          setRead({
            text: placed ? 'Show a floor first to copy its metres.' : 'Choose something first to copy its position.',
          })
        return true
      }
      case 'floorUp':
      case 'floorDown':
        onFloor(action === 'floorUp' ? 1 : -1)
        return true
    }
  }
  useEditorKeys(
    () => ({
      drawing: (drawing && !!tool.draw) || (step === 'plan' && !!draw),
      cross: campusMap?.cross(),
      canNudge: !!selection?.nudge,
      canRemove: !!selection?.remove,
      steps: EDITOR_TOOL.steps.length,
    }),
    act,
  )
  const setRunner = useAtomSet(editorRunAtom)
  const pressed = useEffectEvent(act)
  useEffect(() => {
    setRunner({ run: (request) => void pressed(request), say: setRead })
    return () => setRunner(undefined)
  }, [setRunner])
  // What the checks read, so that they run again after a change.
  const pathDesk = useAtomValue(pathsAtom)
  const officeDesk = useAtomValue(organizationsAtom)
  const placeDesk = useAtomValue(placePreviewAtom)
  const accessDesk = useAtomValue(accessPreviewAtom)
  const planDesk = useAtomValue(useAtomValue(planOpenAtom) ? planPreviewAtom : planPreviewIdle)
  const logoDesk = useAtomValue(logosAtom)
  const revision = useMemo(
    () => [pathDesk, officeDesk, placeDesk, accessDesk, planDesk, logoDesk],
    [pathDesk, officeDesk, placeDesk, accessDesk, planDesk, logoDesk],
  )
  const elsewhere = {
    disabled: !file,
    reason: file ? undefined : 'Open Paths, Doors, Offices, Places, Access, Campus plan or Logos first.',
  }
  const mod = isApplePlatform() ? '⌘' : 'Ctrl+'
  const fix = file?.blocked ? { disabled: true, reason: 'Fix what the panel lists first.' } : elsewhere
  const total = [paths, groups, marks, access, plan, logos].reduce((sum, own) => sum + (own?.count ?? 0), 0)
  const editor = (list: 'paths' | 'doors') =>
    step === list && <PathEditor key={list} list={list} file={paths} onMap={workspace.clearView} />
  return (
    <StepWorkspace
      state={workspace}
      back={back}
      place="UNBC Prince George"
      status={offices.picking ? 'Select a room to add' : total ? plural(total, 'unsaved change') : 'No changes'}
      notice={workspaceNotice(read, { dismiss: () => setRead(undefined) })}
      states={{
        drawPath: {
          pressed: !!tool.draw && drawing,
          label: ready ? 'Finish path' : undefined,
          shortcut: ready ? 'Enter' : 'D',
        },
        snap: { pressed: tool.join },
        undo: {
          ...elsewhere,
          disabled: !file?.canUndo,
          label: file?.undoes && 'Undo: ' + file.undoes,
          shortcut: mod + 'Z',
        },
        redo: {
          ...elsewhere,
          disabled: !file?.canRedo,
          label: file?.redoes && 'Redo: ' + file.redoes,
          shortcut: mod + 'Shift+Z',
        },
        save: {
          ...fix,
          disabled: fix.disabled || !file?.count || file.saving,
          label: file?.saving ? 'Saving…' : undefined,
          hidden: !import.meta.env.DEV,
        },
        export: fix,
        open: elsewhere,
        findOnMap: { shortcut: '/' },
        checkMap: { pressed: checking, shortcut: 'C' },
        layers: { pressed: layersOpen, shortcut: 'L' },
        shortcuts: { shortcut: '?' },
        exportPlanChanges: { disabled: !plan?.count, reason: 'Nothing has changed in the campus plan.' },
        exportTable: { disabled: step !== 'offices' || !groups, reason: 'Open Offices first.' },
      }}
      onCommand={run}
      stepsLead={
        selection && placed ? (
          <ChosenPlace selection={selection} spot={placed} />
        ) : (
          usesFloors(step) &&
          !floorOpen && (
            <p data-testid="whole-buildings" className="mx-3 my-2 text-xs text-muted-foreground">
              The buildings are whole. To work indoors, pick a floor under Campus, at the top left of the map.
            </p>
          )
        )
      }
      steps={{
        paths: editor('paths'),
        doors: editor('doors'),
        offices: step === 'offices' && (visitor || <OrganizationEditor {...offices} file={groups} />),
        places: step === 'places' && <PlacesEditor {...places} file={marks} onMap={workspace.clearView} />,
        access: step === 'access' && <AccessEditor file={access} checkWalks={checkWalks} onMap={workspace.clearView} />,
        plan: step === 'plan' && <PlanEditor file={plan} onMap={workspace.clearView} />,
        logos: step === 'logos' && <LogosEditor file={logos} />,
        walk: step === 'walk' && walk,
      }}
      sheet={{ snapTo: sheet.state === 'half' ? 'full' : 'collapsed', snapKey: String(sheet.id) }}
      views={{
        map: (
          <TilePane title={offices.picking ? 'Select a room to add' : 'Campus map'}>
            {() => <div className="relative min-h-0 flex-1 overflow-hidden rounded-md">{map}</div>}
          </TilePane>
        ),
        changes: (
          <TilePane title="Changes">
            {() => (
              <ChangesView
                onStep={goTo}
                onOffice={(id) => {
                  goTo('offices')
                  offices.onOpen(id)
                }}
                onPlace={(mark) => {
                  workspace.showStep('places')
                  setPlace((now) => ({ ...now, id: mark.id, tap: undefined }))
                  places.onShow(mark)
                }}
              />
            )}
          </TilePane>
        ),
      }}
    >
      <input
        ref={input}
        type="file"
        hidden
        accept={file?.accept}
        aria-label={'Import ' + (step === 'plan' ? 'the campus plan' : step === 'doors' ? 'paths' : step)}
        onChange={(e) => {
          const [chosen] = e.target.files ?? []
          e.target.value = ''
          if (chosen) void take(chosen)
        }}
      />
      <OfficeTableImport />
      <Suspense>
        {showing === 'search' && <EditorSearch parts={parts} step={step} onClose={() => setShowing(undefined)} />}
        {showing === 'shortcuts' && <ShortcutsDialog onClose={() => setShowing(undefined)} />}
        {checking && (
          <ProblemPane
            checks={parts.flatMap((part) => part.checks ?? [])}
            revision={revision}
            onClose={() => setChecking(false)}
            onMap={() => {
              if (!phone) return
              setChecking(false)
              workspace.clearView()
            }}
          />
        )}
      </Suspense>
      {printing && (
        <Suspense>
          <FloorPlanDialog onClose={() => setPrinting(false)} />
        </Suspense>
      )}
    </StepWorkspace>
  )
}
