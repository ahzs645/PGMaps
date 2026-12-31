/** How many are travelling, by one, for any number. Who shares a room and what else is passed in fold under it. */
import { ChevronDown, Minus, Plus } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { shownCurrency } from '@/lib/tripOptions/currency'
import { setParty } from '@/lib/tripOptions/edits'
import { MAX_PARTY, type TripOptions } from '@/lib/tripOptions/model'
import { groupsOf, sharingWords, waysToShare } from '@/lib/tripOptions/party'
import { cn } from '@/lib/utils'
import { YOU, plural, type Edit } from './shared'

export function PartyControl({
  trip,
  party,
  edit,
  children,
}: {
  trip: TripOptions
  party: number
  edit: Edit
  /** More settings of the whole trip, such as its currency. */
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const groups = groupsOf(trip).join('+')
  const ways = waysToShare(party)
  const settings = [sharingWords(groupsOf(trip)), ...(children ? [shownCurrency(trip)] : [])].join(' · ')
  if (!ways.some((way) => way.join('+') === groups)) ways.unshift(groupsOf(trip))
  // By one from the number at the time, so quick presses add up.
  const step = (by: number) =>
    void edit((t) => setParty(t, Math.min(MAX_PARTY, Math.max(1, (t.work.party ?? t.party) + by)), YOU))
  return (
    <div className="space-y-2 text-xs">
      <div className="flex items-center justify-between gap-2" role="group" aria-label="Travelling">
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
        <Button
          size="xs"
          variant="ghost"
          className="min-w-0 font-normal"
          aria-expanded={open}
          aria-label={children ? `Rooms and currency: ${settings}` : `Rooms: ${settings}`}
          onClick={() => setOpen(!open)}
        >
          <span className="truncate">{settings}</span>
          <ChevronDown aria-hidden className={cn('transition-transform', open && 'rotate-180')} />
        </Button>
      </div>
      {open && party > 1 && (
        <div className="flex items-center justify-between gap-3">
          <span className="font-medium">Sharing rooms</span>
          <span className="w-52">
            <StyledSelect
              aria-label="Who shares a room"
              value={groups}
              onChange={(event) => void edit((t) => setParty(t, event.target.value.split('+').map(Number), YOU))}
            >
              {ways.map((way) => (
                <option key={way.join('+')} value={way.join('+')}>
                  {sharingWords(way)}
                </option>
              ))}
            </StyledSelect>
          </span>
        </div>
      )}
      {open && children}
      {party !== trip.party && (
        <p className="text-muted-foreground">
          Priced for {trip.party}, so rooms and pods for {party} are estimates.
        </p>
      )}
    </div>
  )
}
