/** How many are travelling: up or down by one, for any number. Rooms, tickets and totals follow. */
import { Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { setParty } from '@/lib/tripOptions/edits'
import { MAX_PARTY, type TripOptions } from '@/lib/tripOptions/model'
import { YOU, plural, type Edit } from './shared'

export function PartyControl({ trip, party, edit }: { trip: TripOptions; party: number; edit: Edit }) {
  // By one from the number at the time, so quick presses add up.
  const step = (by: number) =>
    void edit((t) => setParty(t, Math.min(MAX_PARTY, Math.max(1, (t.work.party ?? t.party) + by)), YOU))
  return (
    <div className="space-y-1 text-xs">
      <div className="flex items-center justify-between gap-2" role="group" aria-label="Travelling">
        <span className="font-medium">Travelling</span>
        <span className="flex items-center gap-2">
          <Button
            size="icon-xs"
            variant="outline"
            aria-label="One person fewer"
            disabled={party <= 1}
            onClick={() => step(-1)}
          >
            <Minus />
          </Button>
          <output className="min-w-16 text-center font-semibold tabular-nums" aria-live="polite" data-testid="party">
            {plural(party, 'person', 'people')}
          </output>
          <Button
            size="icon-xs"
            variant="outline"
            aria-label="One person more"
            disabled={party >= MAX_PARTY}
            onClick={() => step(1)}
          >
            <Plus />
          </Button>
        </span>
      </div>
      {party !== trip.party && (
        <p className="text-muted-foreground">
          Prices were checked for {trip.party}. Rooms and pods for {party} are estimates until you add a price for{' '}
          {party}.
        </p>
      )}
    </div>
  )
}
