import { useState } from 'react'
import { Route } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import type { PlanRoad } from '@/components/forestry/PlanBlockOffer'
import { lineLengthM } from '../block-planning/crossings/geometry'
import { changeParts, type Workspace } from '../block-planning/store'
import { reachText, giveRoad } from './design'
import { projectRoads, roadFor, roadRevision, withoutRoad, type PickedBlock, type selection } from './selection'

/** Every road the project holds, measured against the working block, with the one it uses marked. */
export function Roads({
  workspace,
  chosen,
  refresh,
  draw,
}: {
  workspace: Workspace
  chosen: NonNullable<ReturnType<typeof selection>> | null
  refresh: (pick?: PickedBlock) => void
  /** Draw a block with the road on the map. */
  draw: () => void
}) {
  const { project, rows, roads } = workspace
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const all = projectRoads(roads, rows)
  if (!all.length) return null
  const used = chosen && roadFor(rows, chosen.pick)
  async function change(edit: Parameters<typeof changeParts>[1], pick?: PickedBlock) {
    if (busy) return
    setBusy(true)
    setFailure('')
    try {
      await changeParts(project, edit)
      refresh(pick)
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Could not change the project roads.')
    } finally {
      setBusy(false)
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
            </li>
          )
        })}
      </ul>
      <Button size="sm" variant="outline" className="mt-1" onClick={draw}>
        {chosen ? 'Draw another block beside a road' : 'Draw a block beside the road'}
      </Button>
      {failure && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {failure}
        </p>
      )}
    </section>
  )
}
