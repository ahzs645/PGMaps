import { useContext, useEffect, useEffectEvent, useMemo, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { PlanBlockContext, PlanBlockOffer, type PlanBlock } from '@/components/forestry/PlanBlockOffer'
import { StepToolGate } from '@/components/interfaces/StepToolGate'
import { StepWorkspace, useStepWorkspace } from '@/components/interfaces/StepWorkspace'
import type { Opened } from '@/components/interfaces/stepTool'
import { workspaceNotice } from '@/components/interfaces/WorkspaceNotice'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { TilePane } from '@/components/ui/tiled-workspace'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useOfflineTool } from '@/lib/offline/offlineTools'
import { EditorMap } from './dev-cutblock/EditorMap'
import { CUTBLOCK_TOOL, type CutblockCommand } from './dev-cutblock/interface/tool'
import { ha, unitsSummary, type Block } from './dev-cutblock/model'
import {
  ActiveBlock,
  BlockField,
  Blocks,
  Checks,
  Files,
  projectSize,
  ready,
  Review,
  RoleField,
  Units,
  useSchedule,
  Work,
} from './dev-cutblock/Panels'
import { locationOf, projected } from './dev-cutblock/projection'
import { useEditor } from './dev-cutblock/useEditor'

type Start = 'blocks' | 'units'

/** The cutblock editor, or the standards unit builder: the same project, opened on another step. */
export default function DevCutblocks({ initial = 'blocks' }: { initial?: Start }) {
  return <StepToolGate tool={CUTBLOCK_TOOL}>{(opened) => <CutblockPage {...opened} initial={initial} />}</StepToolGate>
}

const WORKING = { disabled: true, reason: 'Finish or cancel the current change first.' }

function CutblockPage({ initial, ...opened }: Opened<typeof CUTBLOCK_TOOL> & { initial: Start }) {
  useOfflineTool('cutblocks')
  const e = useEditor()
  const workspace = useStepWorkspace(CUTBLOCK_TOOL, opened, initial)
  const { step, showStep } = workspace
  const title = step === 'units' ? 'Standards unit builder' : 'Cutblock editor'
  useDocumentTitle(title + ' · PGMaps')
  // Blocks opened from the Forestry page. Take them once, so a reload keeps later edits.
  const { state, pathname, search } = useLocation()
  const navigate = useNavigate()
  const taken = useRef<unknown>(null)
  const { openPlan, run, setFocus } = e
  useEffect(() => {
    const incoming = state?.planBlocks
    if (!incoming || taken.current === incoming) return
    taken.current = incoming
    navigate({ pathname, search }, { replace: true, state: null })
    run(() => openPlan(incoming))
  }, [state, pathname, search, navigate, openPlan, run])
  // "Draw a block here" from the open ground map: the map opens on that view, ready to draw.
  useEffect(() => {
    const view = state?.lookAt
    if (!view || taken.current === view) return
    taken.current = view
    navigate({ pathname, search }, { replace: true, state: null })
    setFocus([projected(view)])
    showStep('blocks')
  }, [state, pathname, search, navigate, setFocus, showStep])
  const fromPlanBlock = (b: Block, block: PlanBlock) =>
    b.plan?.project === block.projectId && b.plan?.block === block.blockId
  const heldPlanBlock = (block: PlanBlock) => {
    const held = e.project.blocks.find((b) => fromPlanBlock(b, block))
    return held && JSON.stringify(held.geometry) === JSON.stringify(projected(block.geometry)) ? held : undefined
  }
  const offered = useContext(PlanBlockContext)?.block
  const reshapedHere = !!offered && !heldPlanBlock(offered) && e.project.blocks.some((b) => fromPlanBlock(b, offered))
  const sources = useMemo(
    () => [
      defineTableSource<Block>({
        id: 'cutblocks',
        label: 'Cutblocks',
        color: '#047857',
        shape: 'fill',
        rows: e.visible.blocks.filter((b) => b.geometry),
        columns: [
          textColumn<Block>('id', 'Block', (b) => b.id),
          numberColumn<Block>('gross', 'Gross (ha)', (b) => ha(b.geometry)),
          numberColumn<Block>('units', 'Units', (b) => b.units.length),
          textColumn<Block>('source', 'Source', (b) => b.source),
        ],
        getRowId: (b) => b.id,
        getRowCenter: (b) => {
          if (!b.geometry) return null
          const { LATITUDE, LONGITUDE } = locationOf(b.geometry)
          return [LONGITUDE, LATITUDE]
        },
      }),
    ],
    [e.visible.blocks],
  )
  const table = useMapTable({
    sources,
    selectedRowId: e.visible.active,
    onSelectRow: (row: Block) => {
      if (!e.locked) e.select(row.id)
    },
    flyOnSelect: false,
    inlineButton: true,
  })

  // A change under way takes over the step's panel. What is drawn on the map uncovers it on a phone.
  const working = e.locked && !e.busy
  const onMap = e.drawing || e.tool === 'pick' || e.tool === 'move' || e.tool === 'reshape'
  const job = !working ? 'none' : onMap ? 'map' : 'panel'
  const follow = useEffectEvent(() => {
    if (job === 'none') return
    if (job === 'map' && workspace.phone) return workspace.clearView()
    showStep(e.tool === 'road' ? 'units' : step === 'files' ? 'blocks' : step)
  })
  useEffect(() => follow(), [job])

  const layerInput = useRef<HTMLInputElement>(null)
  const projectInput = useRef<HTMLInputElement>(null)
  const schedule = useSchedule(e)
  const shaped = !!e.block?.geometry
  const clean = ready(e)
  const canPreview = shaped && e.selectedLines.some((l) => !l.temporary) && Number(e.distance) > 0
  function runCommand(id: CutblockCommand) {
    switch (id) {
      case 'undo':
        return e.travel(true)
      case 'redo':
        return e.travel(false)
      case 'newProject':
        return e.clear()
      case 'openProject':
        return projectInput.current?.click()
      case 'saveProject':
        return e.download('project')
      case 'importLayer':
        return layerInput.current?.click()
      case 'drawBlock':
        return e.begin('block')
      case 'reshape':
        return e.begin('reshape')
      case 'drawLine':
        return e.begin('temporary')
      case 'drawRoad':
        return e.begin('road')
      case 'finish':
        return e.finish()
      case 'cancel':
        return e.reset()
      case 'fitBlock':
        return e.block?.geometry && e.setFocus([e.block.geometry])
      case 'previewUnits':
        return e.generate()
      case 'schedule':
        return schedule()
      case 'exportBlocks':
        return e.download('blocks')
      case 'exportGpx':
        return e.download('gpx')
      case 'exportUnits':
        return e.download('units')
    }
  }
  const idle = e.locked ? WORKING : {}
  const needsShape = { disabled: !shaped, reason: 'Choose a block with a boundary first.' }
  const send = { disabled: !clean, reason: 'Needs a boundary with no conflicts. See the checks under Review.' }

  const panels = {
    files: (
      <Files
        e={e}
        onOpened={() => {
          if (workspace.phone) workspace.clearView()
          else showStep(initial)
        }}
      />
    ),
    blocks: <Blocks e={e} />,
    units: <Units e={e} />,
    review: (
      <>
        <Review e={e} />
        <p className="px-4 py-3 text-xs leading-5 text-muted-foreground">
          Planning checks use your loaded layers. Verify road widths, classifications and boundaries before submission.
        </p>
      </>
    ),
  }
  // Boundary conflicts follow the block through the steps; Review says when there are none too.
  const checks = step === 'review' || (step !== 'files' && (e.problems.issues.length > 0 || e.problems.failed))
  const work = working && (
    <>
      <Work e={e} />
      {e.preview && <Checks e={e} />}
    </>
  )
  return (
    <StepWorkspace
      state={workspace}
      back={<ForestryBackLink />}
      place={e.block?.id ?? projectSize(e)}
      status={projectSize(e)}
      notice={workspaceNotice(e.error ? { text: e.error, error: true } : e.notice ? { text: e.notice } : null, {
        dismiss: e.clearNotice,
      })}
      widgets={{ blockPicker: <BlockField e={e} />, importRole: <RoleField e={e} /> }}
      states={{
        undo: { disabled: !e.canUndo || e.locked },
        redo: { disabled: !e.canRedo || e.locked },
        newProject: idle,
        openProject: idle,
        importLayer: idle,
        drawBlock: { ...idle, pressed: e.tool === 'block' },
        reshape: { ...needsShape, ...idle, pressed: e.tool === 'reshape' },
        drawLine: { ...idle, pressed: e.tool === 'temporary' },
        drawRoad: { ...idle, pressed: e.tool === 'road' },
        finish: { disabled: !e.drawing, reason: 'Nothing is being drawn.' },
        cancel: { disabled: !working, reason: 'There is no change under way.' },
        fitBlock: needsShape,
        previewUnits: { disabled: !canPreview, reason: 'Needs a block, a road and a width.', ...idle },
        schedule: { ...needsShape, ...(clean ? {} : send), ...idle },
        exportBlocks: { ...send, ...idle },
        exportGpx: { ...send, ...idle },
        exportUnits: {
          disabled: !clean || !e.project.blocks.some((b) => b.units.length),
          reason: 'There are no units to save yet.',
          ...idle,
        },
      }}
      presentations={{
        importLayer: { captionFrom: 'lg', shortLabel: 'Import' },
        saveProject: { captionFrom: 'lg', emphasis: 'primary' },
      }}
      onCommand={runCommand}
      stepsLead={
        <>
          <ActiveBlock e={e} />
          {!working && checks && <Checks e={e} />}
        </>
      }
      interlude={work || undefined}
      steps={panels}
      stepStatus={{
        files: e.project.blocks.length ? 'done' : 'todo',
        blocks: shaped ? 'done' : 'todo',
        units: e.block?.units.length ? 'done' : 'todo',
      }}
      views={{
        map: (
          <TilePane
            title={
              e.drawing
                ? `Block map · ${e.points.length} points${workspace.phone ? '' : ', double-click to finish'}`
                : 'Block map'
            }
            actions={table.button}
          >
            {() => (
              <div className="relative min-h-0 flex-1 overflow-hidden rounded-md">
                <EditorMap
                  {...e.mapProps}
                  table={table}
                  finish={
                    workspace.phone && working
                      ? {
                          label: e.drawing ? 'Finish' : 'Apply',
                          apply: e.drawing
                            ? e.points.length >= 3
                              ? e.finish
                              : undefined
                            : e.preview && !e.problems.failed && !e.problems.issues.length
                              ? e.apply
                              : undefined,
                          cancel: e.reset,
                        }
                      : undefined
                  }
                />
              </div>
            )}
          </TilePane>
        ),
      }}
      table={table}
      sheet={{ snapTo: job === 'map' ? 'collapsed' : 'full', snapKey: job }}
      offer={
        <PlanBlockOffer
          action="Open block here"
          // A boundary reshaped here and not sent yet stays until someone asks for the plan's.
          automatic={!reshapedHere}
          detail="Split the block into permanent access and productive ground. Uses the road saved on the block, or one you draw or import here."
          acceptedDetail="Select a road and preview units, then apply them to keep the split."
          onUse={(block) => {
            openPlan({
              project: block.projectId ?? '',
              active: block.blockId,
              blocks: [{ id: block.blockId, name: block.name, source: block.shape, geometry: block.geometry }],
              roads: block.road ? [block.road] : [],
            })
            showStep('units')
          }}
          applied={(block) => heldPlanBlock(block)?.id === e.project.active}
          result={(block) => {
            const held = heldPlanBlock(block)
            return held && !e.locked && held.units.length ? unitsSummary(held) : null
          }}
        />
      }
    >
      <input
        ref={layerInput}
        type="file"
        hidden
        accept=".json,.geojson,.zip"
        aria-label="Import a layer"
        onChange={(event) => {
          const [file] = event.target.files ?? []
          event.target.value = ''
          if (file) void e.uploadFiles([{ file }])
        }}
      />
      <input
        ref={projectInput}
        type="file"
        hidden
        accept=".json"
        aria-label="Open a project file"
        onChange={async (event) => {
          const [file] = event.target.files ?? []
          event.target.value = ''
          if (!file) return
          await e.uploadFiles([{ file }], true)
          showStep(initial)
        }}
      />
    </StepWorkspace>
  )
}
