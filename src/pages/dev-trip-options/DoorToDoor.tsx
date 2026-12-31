/** Looks up ways between the two chosen places by the timetable, when somebody presses for it. */
import { Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { insetBox } from '@/components/ui/inset-box'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import {
  doorToDoorUrl,
  readDoorToDoor,
  rideNames,
  TRANSITOUS_SOURCES,
  wayDraft,
  zoneOf,
  type FoundWay,
} from '@/lib/tripOptions/doorToDoor'
import { addWay } from '@/lib/tripOptions/edits'
import { duration } from '@/lib/tripOptions/format'
import type { LngLat, TripOptions } from '@/lib/tripOptions/model'
import { tripPlaces } from '@/lib/tripOptions/places'
import { cn } from '@/lib/utils'
import { LineChips } from './WayParts'
import { YOU, type Edit } from './shared'

async function ask(url: string): Promise<unknown> {
  const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(30_000) }).catch(() => null)
  if (response?.status === 429) throw Error('Transitous is busy. Try again in a minute.')
  if (!response?.ok) throw Error('Transitous did not answer. Try again later.')
  return response.json()
}

async function look(from: LngLat, to: LngLat, date: string, time: string): Promise<FoundWay[]> {
  let answer = await ask(doorToDoorUrl(from, to, date, time))
  const clock = zoneOf(answer, from)
  if (clock?.guessedWrong) answer = await ask(doorToDoorUrl(from, to, date, time, clock.zone))
  return clock ? readDoorToDoor(answer, clock.zone) : []
}

export function DoorToDoor({
  trip,
  from,
  to,
  date: planned,
  edit,
}: {
  trip: TripOptions
  from: string
  to: string
  /** The day the trip goes there, to begin with. */
  date: string
  edit: Edit
}) {
  const [date, setDate] = useState(planned)
  const [time, setTime] = useState('10:00')
  const [found, setFound] = useState<FoundWay[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [added, setAdded] = useState<FoundWay[]>([])
  const places = tripPlaces(trip)
  const run = async () => {
    setBusy(true)
    setError('')
    try {
      setFound(await look(places[from].at, places[to].at, date, time))
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem))
    } finally {
      setBusy(false)
    }
  }
  return (
    <SidebarSection title="Look up trains and buses" subtitle="By the timetable of a day, door to door.">
      <form
        className="space-y-3"
        data-testid="door-to-door"
        onSubmit={(event) => {
          event.preventDefault()
          void run()
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          <FormField label="Day">
            <input
              type="date"
              required
              className={FORM_INPUT_CLASS}
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </FormField>
          <FormField label="Leave after">
            <input
              type="time"
              required
              className={FORM_INPUT_CLASS}
              value={time}
              onChange={(event) => setTime(event.target.value)}
            />
          </FormField>
        </div>
        <Button size="sm" variant="outline" type="submit" disabled={busy}>
          <Search aria-hidden /> {busy ? 'Looking…' : 'Look up'}
        </Button>
        <p className="text-xs text-muted-foreground">
          This sends where the two places are, and the time, to Transitous.{' '}
          <a
            href={TRANSITOUS_SOURCES}
            target="_blank"
            rel="noreferrer"
            className="text-primary underline underline-offset-2"
          >
            Whose timetables it uses
          </a>
        </p>
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
        {found && !found.length && (
          <InlineAlert>
            Nothing found. Not every company shares its timetable, city buses least of all. Google Maps may know more.
          </InlineAlert>
        )}
        {!!found?.length && (
          <ul className="space-y-2">
            {found.map((way) => (
              <li
                key={way.leaves + way.arrives + rideNames(way).join()}
                className={cn(insetBox({ padding: 'none' }), 'space-y-1.5 p-3 text-xs')}
                data-testid="found-way"
              >
                <p className="flex items-baseline justify-between gap-3 text-sm font-semibold tabular-nums">
                  <span>
                    {way.leaves} to {way.arrives}
                  </span>
                  <span>{duration(way.minutes)}</span>
                </p>
                <LineChips
                  lines={rideNames(way).map((name) => ({
                    name,
                    colour: way.legs.find((leg) => leg.name === name)?.colour,
                  }))}
                />
                <ol className="space-y-0.5 text-muted-foreground">
                  {way.legs.map((leg, index) =>
                    leg.ride ? (
                      <li key={index}>
                        <span className="tabular-nums">{leg.leaves}</span> {leg.name}, {leg.from} to {leg.to}
                      </li>
                    ) : (
                      leg.minutes > 2 && <li key={index}>Walk {duration(leg.minutes)}</li>
                    ),
                  )}
                </ol>
                <Button
                  size="xs"
                  variant="outline"
                  type="button"
                  disabled={added.includes(way)}
                  onClick={() =>
                    void edit((t) => addWay(t, wayDraft(way, from, to, date), YOU).trip).then(() =>
                      setAdded([...added, way]),
                    )
                  }
                >
                  {added.includes(way) ? (
                    'Added'
                  ) : (
                    <>
                      <Plus aria-hidden /> Add to the trip
                    </>
                  )}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </form>
    </SidebarSection>
  )
}
