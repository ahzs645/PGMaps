import { useAtomValue } from '@effect/atom-react'
import * as Option from 'effect/Option'
import { AsyncResult } from 'effect/reactivity'
import { DownloadCloud } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { useOwnedRun } from '@/lib/state/web/hooks'
import type { Plan } from './plan'
import { readyLoadAtom, readyUnitAtom } from './state/baseline'

/**
 * Loads the plan's whole reporting unit from the data server, where one is kept ready for it
 * (`readyUnit.ts`). Nothing shows for a unit without one, or once it is loaded.
 */
export function ReadyUnitOffer({ plan }: { plan: Plan }) {
  const { district, ndu, baselineRead, patchExtent } = plan.area
  const ready = Option.getOrNull(AsyncResult.value(useAtomValue(readyUnitAtom(`${district}|${ndu}`))))
  const [run, load] = useOwnedRun(readyLoadAtom)
  const state = Option.getOrUndefined(AsyncResult.value(run))
  // A file holds whole patches, and a read as new as the file has nothing to gain from it.
  if (!ready || patchExtent === 'clipped' || (baselineRead && baselineRead.readOn >= ready.readOn)) return null
  const loading = state?.status === 'reading'
  return (
    <div className="space-y-2 text-xs" data-testid="block-planning-ready-unit">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button size="sm" disabled={loading} onClick={() => load(ready)}>
          <DownloadCloud />
          {loading ? 'Loading…' : 'Load the whole unit'}
        </Button>
        <span className="flex items-center gap-1 text-muted-foreground">
          {ready.openings.toLocaleString()} openings and {ready.fires} fires
          <InfoTip label="About the ready-made unit">
            <span className="block">
              {ready.ndu}’s boundary and its past openings and fires, read from DataBC on {ready.readOn} and kept ready
              to load, {ready.mb} MB. Its patches are already worked out, so your blocks can be held to the order’s
              targets in seconds.
            </span>
            <span className="mt-1.5 block">
              It takes the place of the DataBC openings in this plan. What you drew or imported stays. For anything
              newer, read past disturbances from DataBC in the Area step, which takes minutes.
            </span>
          </InfoTip>
        </span>
      </div>
      {state?.status === 'failed' && <InlineAlert tone="error">{state.error}</InlineAlert>}
    </div>
  )
}
