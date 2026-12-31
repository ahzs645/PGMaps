/** The way into the things to do, with how many there are and how many are on a day. */
import { CalendarPlus } from 'lucide-react'
import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { SidebarSection } from '@/components/ui/map-panels'
import type { TripOptions } from '@/lib/tripOptions/model'
import { resolveTrip } from '@/lib/tripOptions/resolve'
import { daysOfThings } from '@/lib/tripOptions/thingChecks'
import { tripThings } from '@/lib/tripOptions/things'
import { plural } from './shared'

export function ThingsEntry({ trip, onOpen }: { trip: TripOptions; onOpen: () => void }) {
  const on = useMemo(() => daysOfThings(resolveTrip(trip)), [trip])
  const things = tripThings(trip)
  const planned = things.filter(({ id }) => on.has(id)).length
  return (
    <SidebarSection
      title="Things to do"
      subtitle={
        things.length
          ? `${planned} of ${plural(things.length, 'thing')} on a day. Add, swap or drop any of them.`
          : 'Add what you might do, then put it on a day.'
      }
    >
      <Button size="sm" variant="outline" onClick={() => onOpen()}>
        <CalendarPlus aria-hidden /> Plan the days
      </Button>
    </SidebarSection>
  )
}
