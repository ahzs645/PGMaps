import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowUpRight, TreePine, Download, Scissors, LocateFixed, Pencil, Layers, Route } from 'lucide-react'
import { FileDropField } from '@/components/ui/file-drop-field'
import { Button, type ButtonProps } from '@/components/ui/button'
import { FormField, StyledSelect, FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert, LegendItem, SidebarSection } from '@/components/ui/map-panels'
import { BROADLEAF_COLOR, CLOSED_COLOR, closedShare, STREAM_COLOR } from '@/lib/forestry/openGround/carry'
import { locationOf, onMap } from './projection'
import { FORESTRY_PLANNERS } from '@/lib/mapApps/forestryWorkspaces'
import { ha, issueText } from './model'
import type { Role } from './files'
import type { Editor } from './useEditor'
import { planCandidate, planCandidates, targets, sendBlocks } from './transfer'

function Action(props: ButtonProps) {
  return <Button size="sm" variant="outline" type="button" {...props} />
}
const row = 'flex flex-wrap gap-2'
const stack = 'space-y-3 text-xs leading-5'
function Check({ checked, change, children }: { checked: boolean; change: () => void; children: ReactNode }) {
  return (
    <label className="flex min-h-9 items-center gap-2 break-words text-sm">
      <input type="checkbox" checked={checked} onChange={change} />
      <span className="min-w-0 break-words">{children}</span>
    </label>
  )
}
function Id({ e, label = 'New block ID' }: { e: Editor; label?: string }) {
  return (
    <FormField label={label}>
      <input
        className={FORM_INPUT_CLASS}
        value={e.name}
        onChange={(event) => e.setName(event.target.value)}
        maxLength={120}
      />
    </FormField>
  )
}
const plural = (n: number, noun: string) => n + ' ' + noun + (n === 1 ? '' : 's')
export const projectSize = ({ project }: Editor) =>
  plural(project.blocks.length, 'block') + ' · ' + plural(project.lines.length, 'line')

const ROLES: { value: Role; label: string }[] = [
  { value: 'blocks', label: 'Cutblocks' },
  { value: 'lines', label: 'Roads or stream lines' },
  { value: 'references', label: 'Reference polygons' },
  { value: 'units', label: 'Units for active block' },
]
const roleProps = (e: Editor) => ({
  value: e.role,
  onValueChange: (value: string) => e.setRole(value as Role),
  options: ROLES,
  disabled: e.locked,
})
const blockProps = (e: Editor) => ({
  value: e.block?.id ?? '',
  onValueChange: e.select,
  disabled: e.locked || !e.project.blocks.length,
  options: e.project.blocks.length
    ? e.project.blocks.map((b) => ({ value: b.id, label: b.id + (b.geometry ? '' : ' · no shape') }))
    : [{ value: '', label: 'No block yet' }],
})
/** The same choices beside the ribbon's and the header's commands. */
export function RoleField({ e }: { e: Editor }) {
  return <StyledSelect aria-label="Import into" className="h-7 w-44 text-xs" {...roleProps(e)} />
}
export function BlockField({ e }: { e: Editor }) {
  return <StyledSelect aria-label="Active block" className="h-7 w-44 text-xs" {...blockProps(e)} />
}

/**
 * The active block on one line, and what the last action said, above every step. While a boundary is
 * being changed the line goes: the block can't be switched then, and the map shows its live size.
 */
export function ActiveBlock({ e }: { e: Editor }) {
  const block = e.locked ? null : e.block
  const location = block?.geometry ? locationOf(block.geometry) : null
  if (!block && !e.busy && !e.saving) return null
  return (
    <div className="space-y-2 border-b px-4 py-2 text-xs">
      {block && (
        <div className="flex items-center gap-2">
          <StyledSelect aria-label="Active block" className="min-w-0 flex-1" {...blockProps(e)} />
          <span className="flex shrink-0 items-center gap-1 text-sm font-semibold tabular-nums">
            {block.geometry
              ? ha(block.geometry).toFixed(1) + ' ha'
              : block.shapeRecord
                ? 'No shape'
                : 'Shape record removed'}
            <InfoTip label="About this block">
              {block.geometry
                ? ha(block.geometry).toFixed(3) + ' ha. ' + block.source
                : 'Recorded area ' + (block.recordedHa === null ? 'unknown' : block.recordedHa.toFixed(3) + ' ha')}
              {location && (
                <span className="mt-1 block tabular-nums">
                  Extent centre {location.LATITUDE.toFixed(5)}, {location.LONGITUDE.toFixed(5)}
                </span>
              )}
            </InfoTip>
          </span>
          <Action
            aria-label="Zoom to active block"
            disabled={!block.geometry}
            onClick={() => block.geometry && e.setFocus([block.geometry])}
          >
            <LocateFixed />
          </Action>
        </div>
      )}
      {e.busy && <p role="status">Reading file…</p>}
      {e.saving && <InlineAlert tone="warning">{e.saving}</InlineAlert>}
    </div>
  )
}

const EXAMPLES = [
  { value: '1006009', label: '1665275 · Single road' },
  { value: '1464556', label: '1721447 · Multipart block, two sections' },
  { value: '1065292', label: '1593315 · Self-intersecting boundary' },
]
export function Files({ e, onOpened }: { e: Editor; onOpened: () => void }) {
  const [example, setExample] = useState(EXAMPLES[0].value)
  return (
    <>
      <SidebarSection title="Import a layer" icon={Layers} className={stack}>
        <FormField label="Import into">
          <StyledSelect {...roleProps(e)} />
        </FormField>
        <FileDropField
          label="Spatial layer"
          filesLabel="Import file"
          accept=".json,.geojson,.zip"
          multiple={false}
          inputProps={{ id: 'cutblock-file' }}
          onFiles={(files) => e.uploadFiles(files)}
        />
        <p className="text-muted-foreground">
          GeoJSON or zipped shapefile with projection. This project holds {projectSize(e)}.
        </p>
      </SidebarSection>
      <SidebarSection title="Project files" icon={Download} className={stack}>
        <div className={row}>
          <Action onClick={e.clear}>New project</Action>
          <Action onClick={() => e.download('project')}>Save project</Action>
          <FileDropField
            label="Cutblock project"
            filesLabel="Open project"
            accept=".json"
            multiple={false}
            inputProps={{ id: 'cutblock-project' }}
            onFiles={async (files) => {
              await e.uploadFiles(files, true)
              onOpened()
            }}
          />
        </div>
        <p className="text-muted-foreground">
          Edits stay in this browser. Save a project file before switching devices or replacing a draft.
        </p>
      </SidebarSection>
      <SidebarSection title="BC examples" icon={TreePine} className={stack}>
        <FormField
          label="Historical BC example"
          hint="BC Ministry of Forests · FTEN block and road sections. Opens a separate example."
        >
          <StyledSelect value={example} onValueChange={setExample} options={EXAMPLES} />
        </FormField>
        <Action
          variant="default"
          onClick={async () => {
            await e.openExample(example)
            onOpened()
          }}
        >
          Open BC example
        </Action>
      </SidebarSection>
    </>
  )
}
function Sources({ e, units = false }: { e: Editor; units?: boolean }) {
  const lines = e.project.lines.filter((l) => !units || !l.temporary)
  return (
    <div className="space-y-2">
      {lines.length > 0 && (
        <fieldset>
          <legend className="font-medium">{units ? 'Road centrelines' : 'Lines to use'}</legend>
          {lines.map((l) => (
            <Check key={l.id} checked={e.lineIds.includes(l.id)} change={() => e.toggleLine(l.id)}>
              {l.id}
              {l.temporary ? ' · temporary' : ''}
            </Check>
          ))}
        </fieldset>
      )}
      {e.project.references.length > 0 && (
        <fieldset>
          <legend className="font-medium">
            {units ? 'Exclude after roads, in listed order' : 'Reference polygons'}
          </legend>
          {e.project.references.map((r) => (
            <Check
              key={r.id}
              checked={units ? e.exclusions.includes(r.id) : e.references.includes(r)}
              change={() => (units ? e.toggleExclusion(r.id) : e.toggleRef(r.id))}
            >
              {r.id}
            </Check>
          ))}
        </fieldset>
      )}
    </div>
  )
}

export function Blocks({ e }: { e: Editor }) {
  const b = e.block,
    selected = e.references[0]
  const peers = e.project.blocks.filter((r) => r.geometry && r !== b)
  const closed = e.closedGround && b?.geometry ? closedShare(e.closedGround, onMap(b.geometry)) : undefined
  return (
    <>
      <SidebarSection title="Boundary" icon={Pencil} className={stack}>
        <Id e={e} label={b && !b.geometry ? 'New ID or leave blank to draw for ' + b.id : 'New block ID'} />
        <div className={row}>
          <Action variant="default" onClick={() => e.begin('block')}>
            Draw block
          </Action>
          <Action disabled={!e.name.trim()} onClick={e.addRecord}>
            Create empty record
          </Action>
          {b?.geometry && <Action onClick={() => e.begin('reshape')}>Reshape</Action>}
        </div>
        <Check checked={e.snap} change={() => e.setSnap(!e.snap)}>
          Snap to nearby vertices
        </Check>
        {e.closedGround && (
          <div>
            <Check checked={e.showClosed} change={() => e.setShowClosed(!e.showClosed)}>
              Show what is closed in {e.closedGround.name === 'Map view' ? 'that view' : e.closedGround.name}
            </Check>
            {b?.geometry && closed !== undefined && (
              <p className="pl-5" data-closed-part>
                {closed * ha(b.geometry) < 0.05
                  ? `All of ${b.id} is on open ground.`
                  : `${(closed * ha(b.geometry)).toFixed(1)} of ${ha(b.geometry).toFixed(1)} ha of ${b.id} is not open.`}
              </p>
            )}
            {e.showClosed && (
              <div className="flex flex-wrap gap-x-3 pl-5">
                <LegendItem color={CLOSED_COLOR} swatchShape="square" label="Not open" />
                <LegendItem color={BROADLEAF_COLOR} swatchShape="square" label="Aspen or birch leads" />
                <LegendItem color={STREAM_COLOR} swatchShape="line" label="Streams" />
              </div>
            )}
          </div>
        )}
      </SidebarSection>
      <SidebarSection title="Build and split" icon={Scissors} className={stack}>
        <div className={row}>
          <Action onClick={() => e.begin('temporary')}>Draw temporary line</Action>
          {e.project.lines.some((l) => l.temporary) && <Action onClick={e.clearTemp}>Clear temporary lines</Action>}
        </div>
        <Sources e={e} />
        <p className="text-muted-foreground">
          Choose lines or polygon edges. Flatten builds selectable pieces inside the active boundary, or from closed
          linework when the record is empty.
        </p>
        <div className={row}>
          <Action onClick={() => e.partition('split')} disabled={!b?.geometry}>
            Split block
          </Action>
          <Action onClick={() => e.partition('flatten')}>Flatten</Action>
          <Action onClick={() => e.partition('explode')} disabled={b?.geometry?.type !== 'MultiPolygon'}>
            Explode multipart
          </Action>
        </div>
        {e.project.references.length > 0 && (
          <>
            <div className={row}>
              <Action onClick={() => e.begin('pick')}>Pick and copy</Action>
              {selected && e.references.length === 1 && (
                <>
                  <Action onClick={() => e.reference(selected.id)}>Copy shape</Action>
                  {b?.geometry &&
                    (['clip', 'subtract', 'union'] as const).map((k) => (
                      <Action key={k} onClick={() => e.reference(selected.id, k)}>
                        {k === 'clip' ? 'Clip' : k === 'subtract' ? 'Subtract' : 'Union'}
                      </Action>
                    ))}
                </>
              )}
            </div>
            <p>Copy to a new ID above, or leave it blank to replace the active shape.</p>
          </>
        )}
      </SidebarSection>
      {b && (
        <SidebarSection title="Block records" className={stack}>
          {peers.length > 0 && b.geometry && (
            <>
              <FormField label={'Merge into ' + b.id}>
                <StyledSelect value={e.other} onChange={(ev) => e.setOther(ev.target.value)}>
                  <option value="">Choose another block</option>
                  {peers.map((r) => (
                    <option key={r.id}>{r.id}</option>
                  ))}
                </StyledSelect>
              </FormField>
              <Action disabled={!e.other} onClick={e.merge}>
                Merge blocks
              </Action>
            </>
          )}
          <div className={row}>
            <Action disabled={!b.geometry} onClick={() => e.remove(false)}>
              Clear shape
            </Action>
            <Action disabled={!b.shapeRecord} onClick={() => e.remove(true)}>
              Remove shape record
            </Action>
          </div>
          <p>
            Clearing resets the recorded area to zero. Removing the shape record preserves the parent area. Both keep
            the block ID.
          </p>
        </SidebarSection>
      )}
    </>
  )
}

export function UnitList({ e }: { e: Editor }) {
  const b = e.current
  if (!b?.units.length) return null
  return (
    <div className="divide-y rounded-lg border px-3 py-1">
      {b.units.map((u) => (
        <div className="flex items-center justify-between gap-2 py-2" key={u.id}>
          <span className="min-w-0 break-words">
            <span
              className={
                'mr-2 inline-block h-2.5 w-2.5 rounded-sm ' +
                (u.code === 'PROD' ? 'bg-green-600' : u.code === 'NPPERMACC' ? 'bg-amber-500' : 'bg-violet-500')
              }
            />
            {u.code === 'PROD' ? 'Productive · PROD' : u.code === 'NPPERMACC' ? 'Access · NPPERMACC' : u.id}
          </span>
          <strong className="shrink-0 tabular-nums">{ha(u.geometry).toFixed(3)} ha</strong>
        </div>
      ))}
      {b.recipe && (
        <p className="py-2 text-muted-foreground">
          {Number((2 * b.recipe.distance).toFixed(2))} m wide · {b.recipe.roadIds.join(', ')}
        </p>
      )}
    </div>
  )
}
export function Units({ e }: { e: Editor }) {
  const distance = Number(e.distance)
  return (
    <SidebarSection title="Standards units from roads" icon={Route} className={stack}>
      {!e.block?.geometry && <p>Open an example or choose a shaped block to begin.</p>}
      <p>Draw a road or import centrelines from Road Design. Select only the sections to include.</p>
      <Action onClick={() => e.begin('road')}>Draw road</Action>
      <Sources e={e} units />
      <FormField
        label="Buffer each side (m)"
        hint={
          distance > 0
            ? 'Total width ' +
              Number((distance * 2).toFixed(4)) +
              ' m · ' +
              (e.selectedLines.some((l) => l.width === distance * 2)
                ? 'the width kept with the road'
                : 'planning assumption')
            : 'Enter half the width the road takes, from the top of the cut to the toe of the fill.'
        }
      >
        <input
          className={FORM_INPUT_CLASS}
          type="number"
          min="0"
          step="any"
          value={e.distance}
          onChange={(ev) => e.setDistance(ev.target.value)}
        />
      </FormField>
      <p>
        Overlapping road buffers count once. Permanent access stays inside the block. Productive land fills the
        remainder after any exclusions.
      </p>
      <Action
        variant="default"
        className="w-full"
        disabled={!e.block?.geometry || !e.selectedLines.some((l) => !l.temporary) || !(distance > 0)}
        onClick={e.generate}
      >
        Preview units
      </Action>
      <UnitList e={e} />
      {!!e.block?.units.length && <Action onClick={e.clearUnits}>Clear units</Action>}
    </SidebarSection>
  )
}

export function Work({ e }: { e: Editor }) {
  const { pieces, block, handles } = e
  return (
    <SidebarSection
      title={e.preview?.title ?? (pieces ? 'Assign pieces' : e.drawing ? 'Sketch on map' : 'Edit boundary')}
      className={stack}
    >
      {e.preview ? (
        <>
          {e.mapProps.original.length > 0 && (
            <p>
              The dashed outline shows the previous boundary.
              {e.tool === 'reshape' && ' Keep dragging corners until it fits.'}
            </p>
          )}
          {e.preview.next.blocks
            .filter((b) => !e.project.blocks.includes(b))
            .map((b) => {
              const before = e.project.blocks.find((old) => old.id === b.id)?.geometry
              return (
                <p key={b.id}>
                  {b.id} · {before === b.geometry ? 'Gross ' : ha(before ?? null).toFixed(3) + ' → '}
                  {ha(b.geometry).toFixed(3)} ha
                </p>
              )
            })}
          <UnitList e={e} />
          <Action variant="default" onClick={e.apply}>
            {e.problems.issues.length || e.problems.failed ? 'Keep as draft' : 'Apply changes'}
          </Action>
        </>
      ) : pieces ? (
        <>
          <p>
            Green pieces stay with {block?.id ?? 'the new block'}.{' '}
            {pieces.split ? 'Orange pieces go to the second block.' : 'Orange pieces are excluded.'} Toggle pieces on
            the map or below.
          </p>
          {pieces.faces.map((f, i) => (
            <Check key={i} checked={pieces.keep.includes(i)} change={() => e.onFace(i)}>
              Piece {i + 1} · {ha(f).toFixed(3)} ha
            </Check>
          ))}
          <Id e={e} label={pieces.split ? 'Second block ID' : 'New ID or blank for active block'} />
          <Action variant="default" onClick={e.applyPieces}>
            Review pieces
          </Action>
        </>
      ) : e.drawing ? (
        <>
          <p>Click to add points. Double-click or choose Finish to end the sketch.</p>
          <div className={row}>
            <Action onClick={e.undoPoint} disabled={!e.points.length}>
              Undo point
            </Action>
            <Action variant="default" onClick={e.finish}>
              Finish ({e.points.length})
            </Action>
          </div>
        </>
      ) : handles ? (
        <>
          <p>Drag a corner on the map, or choose one here.</p>
          <FormField label="Vertex">
            <StyledSelect value={e.vertex} onChange={(ev) => e.onVertex(Number(ev.target.value))}>
              {handles.vertices.map((_, i) => (
                <option key={i} value={i}>
                  {i + 1}
                </option>
              ))}
            </StyledSelect>
          </FormField>
          <div className={row}>
            <Action onClick={() => e.beginMove()}>Move vertex</Action>
            <Action onClick={() => e.vertexEdit('insert')}>Insert midpoint</Action>
            <Action disabled={!handles.vertices[e.vertex]?.removable} onClick={() => e.vertexEdit('remove')}>
              Remove vertex
            </Action>
          </div>
        </>
      ) : (
        <p>{e.tool === 'pick' ? 'Click the reference polygon to copy.' : 'Click the new position on the map.'}</p>
      )}
      <Action onClick={e.reset}>Cancel</Action>
    </SidebarSection>
  )
}

export function Checks({ e }: { e: Editor }) {
  const { issues, failed } = e.problems
  const count = e.visible.blocks.filter((b) => b.geometry).length
  if (!count) return null
  return (
    <SidebarSection title="Boundary checks" className={stack}>
      <p>
        {count} {count === 1 ? 'shaped block' : 'shaped blocks'} ·{' '}
        {e.compare.length
          ? e.compare.length + (e.compare.length === 1 ? ' comparison polygon' : ' comparison polygons')
          : 'No external comparisons'}
        . Only loaded features are checked.
      </p>
      {failed ? (
        <InlineAlert tone="error">{failed}</InlineAlert>
      ) : issues.length ? (
        issues.map((i, index) => (
          <button
            key={index}
            className="block w-full break-words rounded-md border border-destructive/40 p-2 text-left text-destructive hover:bg-muted"
            onClick={() => e.setFocus([i.geometry])}
          >
            {issueText(i)} · Zoom
          </button>
        ))
      ) : (
        <p>
          No shapes overlap or cross themselves. Water, slope and reserves are not checked here: open the block’s page
          for those.
        </p>
      )}
    </SidebarSection>
  )
}

/** The boundaries can leave the editor: at least one shape, and no conflict. */
export const ready = (e: Editor) =>
  e.project.blocks.some((b) => b.geometry) && !e.problems.failed && !e.problems.issues.length
export function useSchedule(e: Editor) {
  const navigate = useNavigate()
  return () =>
    e.run(() => {
      const b = e.block
      if (b?.geometry)
        navigate(FORESTRY_PLANNERS.blocks.href, { state: { candidateBlock: planCandidate(b, b.geometry) } })
    })
}

export function Review({ e }: { e: Editor }) {
  const navigate = useNavigate()
  const schedule = useSchedule(e)
  const clean = ready(e)
  const omitted = e.project.blocks.filter((b) => !b.geometry).length
  const shaped = e.project.blocks.filter((b) => b.geometry)
  return (
    <>
      {e.project.references.length > 0 && (
        <SidebarSection title="Compare against" className={stack}>
          {e.project.references.map((r) => (
            <Check key={r.id} checked={e.compare.includes(r.id)} change={() => e.toggleCompare(r.id)}>
              {r.id}
            </Check>
          ))}
        </SidebarSection>
      )}
      <SidebarSection title="Export" icon={Download} className={stack}>
        <p>
          BC Albers hectares · WGS84. Only saved shapes are exported.{' '}
          {omitted ? omitted + ' unshaped records omitted.' : ''}
        </p>
        <div className={row}>
          <Action disabled={!clean} onClick={() => e.download('blocks')}>
            Blocks GeoJSON
          </Action>
          <Action
            disabled={!clean || !e.project.blocks.some((b) => b.units.length)}
            onClick={() => e.download('units')}
          >
            Units GeoJSON
          </Action>
          <Action disabled={!e.project.lines.some((l) => !l.temporary)} onClick={() => e.download('lines')}>
            Lines GeoJSON
          </Action>
          <Action disabled={!clean} onClick={() => e.download('gpx')}>
            GPS file (GPX)
          </Action>
          <Action disabled={!!e.problems.failed} onClick={() => e.download('review')}>
            Review CSV
          </Action>
        </div>
        <UnitList e={e} />
      </SidebarSection>
      <SidebarSection title="Harvest plan" icon={TreePine} className={stack}>
        <p>
          {e.block?.geometry
            ? `Choose a harvest year for ${e.block.id} in your current forestry project. Only the saved gross boundary is sent.`
            : 'Select a block with a saved boundary to plan a harvest.'}
        </p>
        <Action disabled={!clean || !e.block?.geometry || e.locked} onClick={schedule}>
          Schedule selected block <ArrowUpRight />
        </Action>
        {shaped.length > 1 && (
          <Action
            disabled={!clean || e.locked}
            onClick={() =>
              e.run(() =>
                navigate(FORESTRY_PLANNERS.blocks.href, { state: { candidateBlocks: planCandidates(shaped) } }),
              )
            }
          >
            Send all {shaped.length} blocks to the plan <ArrowUpRight />
          </Action>
        )}
      </SidebarSection>
      <SidebarSection title="Send block polygons" icon={Layers} className={stack}>
        <p>
          Open the selected tool with these blocks. Units stay separate. Road Design receives harvest context. Confirm
          the merchantable area in AVAST.
        </p>
        <div className={row}>
          {targets.map((t) => (
            <Action
              key={t.path}
              disabled={!clean}
              onClick={() => e.run(() => sendBlocks(t.path, e.output('blocks'), navigate))}
            >
              {t.title} <ArrowUpRight />
            </Action>
          ))}
        </div>
      </SidebarSection>
    </>
  )
}
