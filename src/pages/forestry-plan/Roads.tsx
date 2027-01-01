import { useId, useState } from 'react'
import { useMyDefaults } from '@/lib/forestry/myDefaults/web'
import { Route } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FormField, FORM_ROW_INPUT_CLASS } from '@/components/ui/form-field'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { MAX_ROAD_WIDTH_M, roadCostText, validRoadWidth, type PlanRoad } from '@/lib/forestry/planRoad'
import { lineLengthM } from '../block-planning/crossings/geometry'
import { changeParts, type Workspace } from '../block-planning/store'
import { reachText, giveRoad, setRoadWidth } from './design'
import { projectRoads, roadFor, roadRevision, withoutRoad, type PickedBlock, type selection } from './selection'

/** The width that decides how much of the block the road takes. */
function Width({ road, busy, save }: { road: PlanRoad; busy: boolean; save: (width: number) => void }) {
  const [value, setValue] = useState(String(road.width ?? ''))
  const width = Number(value)
  const { roadWidth } = useMyDefaults().assume
  const hint =
    road.widthFrom === 'design'
      ? 'Average of the design, from the top of the cut to the toe of the fill.' +
        (road.clearing ? ` The design clears ${road.clearing} m.` : '')
      : road.width
        ? 'As you entered it.'
        : roadWidth
          ? `Your usual ${roadWidth} m is used until you enter this road’s own width.`
          : 'Needed for the net area. Measure from the top of the cut to the toe of the fill.'
  const hintId = useId()
  return (
    <form
      className="flex w-full flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (validRoadWidth(width)) save(width)
      }}
    >
      <FormField label="Width (m)" className="min-w-0 max-w-xs grow">
        <input
          className={FORM_ROW_INPUT_CLASS}
          type="number"
          aria-label={'Width of ' + road.name + ' (m)'}
          min="0.5"
          max={MAX_ROAD_WIDTH_M}
          aria-describedby={hintId}
          step="0.1"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </FormField>
      {width !== road.width && (
        <Button size="sm" variant="outline" type="submit" disabled={busy || !validRoadWidth(width)}>
          Save width
        </Button>
      )}
      {/* Below the row, so the button stands beside the field. */}
      <p id={hintId} className="-mt-1 basis-full text-xs text-muted-foreground">
        {hint}
      </p>
    </form>
  )
}

/** Every road the project holds, measured against the working block, with the one it uses marked. */
export function Roads({
  workspace,
  chosen,
  refresh,
  draw,
  design,
}: {
  workspace: Workspace
  chosen: NonNullable<ReturnType<typeof selection>> | null
  refresh: (pick?: PickedBlock) => void
  /** Draw a block with the road on the map. */
  draw: () => void
  /** Start a road to the working block in Road design. */
  design?: () => void
}) {
  const { project, rows, roads } = workspace
  const [failure, setFailure] = useState('')
  const [writing, setWriting] = useState(false)
  /** The revision last saved here. An edit made before it is read back would look like another tab's. */
  const [stored, setStored] = useState(0)
  const busy = writing || project.revision < stored
  const all = projectRoads(roads, rows)
  if (!all.length && !design) return null
  const used = chosen && roadFor(rows, chosen.pick)
  async function change(edit: Parameters<typeof changeParts>[1], pick?: PickedBlock) {
    if (busy) return
    setWriting(true)
    setFailure('')
    try {
      setStored((await changeParts(project, edit)).revision)
      refresh(pick)
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Could not change the project roads.')
    } finally {
      setWriting(false)
    }
  }
  const use = (road: PlanRoad) =>
    chosen && change((parts) => giveRoad(parts, road, chosen.pick, new Date().toLocaleString()), chosen.pick)
  return (
    <section aria-label="Project roads" className="min-w-0">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Route className="size-5 text-primary" aria-hidden="true" />
        Roads in this project
      </h2>
      {!all.length && (
        <p className="mt-1 text-sm text-muted-foreground">
          None yet. Design one to {chosen?.block.name}, and what you keep comes back here.
        </p>
      )}
      <ul className="mt-2 divide-y">
        {all.map((road) => {
          const current = used && roadRevision(used) === roadRevision(road)
          return (
            <li key={road.project + road.name} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
              <span className="min-w-0 grow basis-48">
                <span className="font-semibold">{road.name}</span>{' '}
                <span className="text-muted-foreground">from {road.project}</span>
                <span className="block text-xs text-muted-foreground">
                  {Math.round(lineLengthM(road.geometry.coordinates)).toLocaleString()} m
                  {chosen && ' · ' + reachText(road, chosen.shape.geometry)}
                  {road.cost && ' · ' + roadCostText(road.cost)}
                </span>
              </span>
              {current ? (
                <span className="text-xs font-medium">Used by {chosen?.block.name}</span>
              ) : (
                chosen?.active && (
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void use(road)}>
                    Use for {chosen.block.name}
                  </Button>
                )
              )}
              {roads.includes(road) && (
                <ConfirmRemoveButton
                  label={'Remove ' + road.name}
                  question={'Remove ' + road.name + ' from this project?'}
                  detail="The engineering project stays in Road design."
                  onConfirm={() => void change((parts) => ({ ...parts, roads: withoutRoad(parts.roads, road) }))}
                />
              )}
              <Width
                key={road.width}
                road={road}
                busy={busy}
                save={(width) =>
                  void change((parts) => setRoadWidth(parts, road, width, new Date().toLocaleString()), chosen?.pick)
                }
              />
            </li>
          )
        })}
      </ul>
      <div className="mt-1 flex flex-wrap gap-2">
        {design && (
          <Button size="sm" variant={all.length ? 'outline' : 'default'} onClick={design}>
            Design a road
          </Button>
        )}
        {all.length > 0 && (
          <Button size="sm" variant="outline" onClick={draw}>
            {chosen ? 'Draw another block beside a road' : 'Draw a block beside the road'}
          </Button>
        )}
      </div>
      {failure && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {failure}
        </p>
      )}
    </section>
  )
}
