/** Votes that came by a link, waiting to be added to this copy of the trip. */
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import type { TripOptions } from '@/lib/tripOptions/model'
import { BALLOT_FRAGMENT, readBallot, takeBallot, type Ballot } from '@/lib/tripOptions/votes'
import { YOU, plural, type Edit } from './shared'

type Incoming = Ballot | { error: string }
function fromAddress(): Incoming | null {
  if (!window.location.hash.startsWith(BALLOT_FRAGMENT)) return null
  try {
    return readBallot(window.location.hash)
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

export function IncomingVotes({ trip, edit }: { trip: TripOptions | null; edit: Edit }) {
  // Kept while the trip they are for is still to be opened, which changes the address.
  const [incoming, setIncoming] = useState(fromAddress)
  const [error, setError] = useState('')
  useEffect(() => {
    const changed = () => setIncoming((now) => fromAddress() ?? now)
    window.addEventListener('hashchange', changed)
    return () => window.removeEventListener('hashchange', changed)
  }, [])
  if (!incoming) return null
  const done = () => setIncoming(null)
  if ('error' in incoming)
    return (
      <SidebarSection>
        <InlineAlert tone="error">{incoming.error}</InlineAlert>
      </SidebarSection>
    )
  const count = plural(Object.keys(incoming.votes).length, 'vote')
  return (
    <SidebarSection title={`${count} from ${incoming.who}`}>
      <div className="space-y-2 text-xs" data-testid="incoming-votes">
        {trip?.id === incoming.trip ? (
          <>
            <p className="text-muted-foreground">They take the place of any earlier votes from {incoming.who}.</p>
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={() =>
                  edit((t) => takeBallot(t, incoming, YOU).trip).then(done, (problem: Error) =>
                    setError(problem.message),
                  )
                }
              >
                Add them
              </Button>
              <Button size="sm" variant="ghost" onClick={done}>
                Leave out
              </Button>
            </div>
          </>
        ) : (
          <p className="text-muted-foreground">Open the zip of the trip they are for, and they can be added.</p>
        )}
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
      </div>
    </SidebarSection>
  )
}
