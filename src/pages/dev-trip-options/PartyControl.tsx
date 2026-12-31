/** How many are travelling, by one, for any number, and who shares a room. */
import { Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { setParty } from '@/lib/tripOptions/edits'
import { MAX_PARTY, type TripOptions } from '@/lib/tripOptions/model'
import { groupsOf, sharingWords, waysToShare } from '@/lib/tripOptions/party'
import { SettingRow, YOU, plural, type Edit } from './shared'

export function PartyControl({ trip, party, edit }: { trip: TripOptions; party: number; edit: Edit }) {
  const groups = groupsOf(trip).join('+')
  const ways = waysToShare(party)
  if (!ways.some((way) => way.join('+') === groups)) ways.unshift(groupsOf(trip))
  // By one from the number at the time, so quick presses add up.
  const step = (by: number) =>
    void edit((t) => setParty(t, Math.min(MAX_PARTY, Math.max(1, (t.work.party ?? t.party) + by)), YOU))
  return (
    <div className="space-y-3 text-xs" role="group" aria-label="Travelling">
      <SettingRow label="Travelling">
        <span className="flex items-center justify-between gap-2">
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
      </SettingRow>
      {party > 1 && (
        <SettingRow label="Sharing rooms">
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
        </SettingRow>
      )}
      {party !== trip.party && (
        <p className="text-muted-foreground">
          Priced for {trip.party}, so rooms and pods for {party} are estimates.
        </p>
      )}
    </div>
  )
}
