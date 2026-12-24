import { lazy, Suspense, useEffect, useEffectEvent, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { useAtom, useAtomSet } from '@effect/atom-react'
import { StepToolGate } from '@/components/interfaces/StepToolGate'
import { StepWorkspace, useStepWorkspace } from '@/components/interfaces/StepWorkspace'
import type { Opened } from '@/components/interfaces/stepTool'
import { workspaceNotice } from '@/components/interfaces/WorkspaceNotice'
import { TilePane } from '@/components/ui/tiled-workspace'
import AccessEditor, { useAccessFile } from '../AccessEditor'
import { plural } from '../EditorChanges'
import { OfficeTableImport } from '../OfficeTableImport'
import OrganizationEditor, { useOfficeFile } from '../OrganizationEditor'
import PathEditor, { useChoosePath, usePathFile } from '../PathEditor'
import type { PlacesPage } from '../PlaceParts'
import PlacesEditor, { usePlacesFile } from '../PlacesEditor'
import { accessToolAtom } from '../state/access'
import { pathToolAtom } from '../state/paths'
import { placeToolAtom } from '../state/placeTool'
import { ChangesView } from './ChangesView'
import type { EditorStep } from './steps'
import { EDITOR_TOOL, type EditorCommand } from './tool'

const FloorPlanDialog = lazy(() => import('../FloorPlanDialog'))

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
  /** Stands in for the office editor: what a visitor sees, or a person's own entry. */
  visitor?: ReactNode
  walk: ReactNode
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
  visitor,
  walk,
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
  const file = { paths, doors: paths, offices: groups, places: marks, access, walk: undefined }[step]
  const input = useRef<HTMLInputElement>(null)
  const [printing, setPrinting] = useState(false)
  const [read, setRead] = useState<{ text: string; error?: boolean }>()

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
      if (!text && step === 'places') workspace.showStep(step)
    } catch (error) {
      setRead({ text: error instanceof Error ? error.message : 'The file could not be read.', error: true })
    }
  }
  // A phone's panel is closed while a path is drawn, so the command that starts it also ends it.
  const ready = !!tool.draw && tool.draw.spots.length > 1
  function run(id: EditorCommand) {
    if (id === 'drawPath' && ready) paths?.finish()
    else if (id === 'drawPath') {
      if (step !== 'paths' && step !== 'doors') workspace.showStep('paths')
      choosePath({ draw: { spots: [] } })
      workspace.clearView()
    } else if (id === 'addPlace') {
      setPlace((now) => ({ ...now, id: undefined, tap: undefined, adding: true }))
      workspace.showStep('places')
    } else if (id === 'snap') setTool((now) => ({ ...now, join: !now.join }))
    else if (id === 'exportShapes') paths?.exportShapes()
    else if (id === 'exportTable') groups?.downloadTable?.()
    else if (id === 'floorPlans') setPrinting(true)
    else if (id === 'open') input.current?.click()
    else if (id === 'export') file?.download()
    else file?.[id]()
  }
  const drawing = step === 'paths' || step === 'doors'
  const elsewhere = { disabled: !file, reason: file ? undefined : 'Open Paths, Doors, Offices, Places or Access first.' }
  const fix = file?.blocked ? { disabled: true, reason: 'Fix what the panel lists first.' } : elsewhere
  const total = (paths?.count ?? 0) + (groups?.count ?? 0) + (marks?.count ?? 0) + (access?.count ?? 0)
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
        drawPath: { pressed: !!tool.draw && drawing, label: ready ? 'Finish path' : undefined },
        snap: { pressed: tool.join },
        undo: { ...elsewhere, disabled: !file?.canUndo, label: file?.undoes && 'Undo: ' + file.undoes },
        redo: { ...elsewhere, disabled: !file?.canRedo, label: file?.redoes && 'Redo: ' + file.redoes },
        save: {
          ...fix,
          disabled: fix.disabled || !file?.count || file.saving,
          label: file?.saving ? 'Saving…' : undefined,
          hidden: !import.meta.env.DEV,
        },
        export: fix,
        open: elsewhere,
        exportTable: { disabled: step !== 'offices' || !groups, reason: 'Open Offices first.' },
      }}
      onCommand={run}
      steps={{
        paths: editor('paths'),
        doors: editor('doors'),
        offices: step === 'offices' && (visitor || <OrganizationEditor {...offices} file={groups} />),
        places: step === 'places' && <PlacesEditor {...places} file={marks} onMap={workspace.clearView} />,
        access: step === 'access' && <AccessEditor file={access} onMap={workspace.clearView} />,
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
                onStep={workspace.showStep}
                onOffice={(id) => {
                  workspace.showStep('offices')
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
        aria-label={'Import ' + (step === 'offices' || step === 'places' || step === 'access' ? step : 'paths')}
        onChange={(e) => {
          const [chosen] = e.target.files ?? []
          e.target.value = ''
          if (chosen) void take(chosen)
        }}
      />
      <OfficeTableImport />
      {printing && (
        <Suspense>
          <FloorPlanDialog onClose={() => setPrinting(false)} />
        </Suspense>
      )}
    </StepWorkspace>
  )
}
