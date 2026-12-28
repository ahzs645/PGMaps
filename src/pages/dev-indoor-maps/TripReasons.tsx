import { useEffect } from 'react'
import { InlineAlert } from '@/components/ui/map-panels'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useOwnedRun } from '@/lib/state/web/hooks'
import type { PlannedTrip } from './planTrip'
import { otherWayAtom, type RouteAsk } from './state/web'

/** For the editor's trial walk: which door, area or lift sent it another way, or left it with none. */
export function TripReasons({ ask, trip }: { ask: RouteAsk; trip?: PlannedTrip }) {
  const [result, run] = useOwnedRun(otherWayAtom)
  useEffect(() => run({ ask, trip }), [ask, trip, run])
  const found = settledSuccess(result)
  const failure = failureText(result, 'The usual way could not be worked out.')
  if (result.waiting) return <Said>Checking what changed the way…</Said>
  if (failure) return <Said>{failure}</Said>
  if (!found) return null
  const { because, longer = 0 } = found
  if (!because.length)
    return <Said>{trip ? 'No door, area or lift changes this walk.' : 'It is not a closed door, area or lift.'}</Said>
  const more = Math.round(longer)
  return (
    <InlineAlert tone="info" title={trip ? 'Why it goes this way' : 'What is in the way'}>
      <ul className="space-y-1">
        {because.map(({ kind, id, text }) => (
          <li key={kind + id}>{text}</li>
        ))}
      </ul>
      {trip && more > 0 && <p className="mt-1">This way is {more} m longer than the usual one.</p>}
    </InlineAlert>
  )
}

const Said = ({ children }: { children: string }) => (
  <p role="status" className="text-xs text-muted-foreground">
    {children}
  </p>
)
