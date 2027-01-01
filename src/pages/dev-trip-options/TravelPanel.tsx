/** Getting about: every known way between two places, quickest first, each a line on the map with its one-way time. */
import { ArrowLeftRight, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FORM_INPUT_CLASS, FormField, StyledSelect } from '@/components/ui/form-field'
import { insetBox } from '@/components/ui/inset-box'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { addWay, removeWay } from '@/lib/tripOptions/edits'
import { duration } from '@/lib/tripOptions/format'
import { VEHICLES, type TripOptions, type TripPlace, type Vehicle } from '@/lib/tripOptions/model'
import { partyOf } from '@/lib/tripOptions/party'
import {
  destinations,
  reach,
  tripAreas,
  tripPlaces,
  tripStations,
  wayName,
  waysBetween,
  type Way,
} from '@/lib/tripOptions/places'
import { cn } from '@/lib/utils'
import { DoorToDoor } from './DoorToDoor'
import { usePointAt } from './Pointing'
import { placeMark, wayMark } from './marks'
import { LineCard, StationCard } from './StationCard'
import { fareWords, LineChips, partsInWords, StepBar, StepList, VEHICLE_NAMES } from './WayParts'
import { ExternalLinks, YOU, plural, type Edit } from './shared'

export interface TravelAt {
  from?: string
  to?: string
  /** Position of the way in `tripJourneys`. */
  way?: number
  station?: string
  /** A line looked at by itself, by its name. */
  line?: string
}

/** Places by area, for a menu. Stations only where a journey starts there. */
function PlaceOptions({ trip, starts }: { trip: TripOptions; starts?: boolean }) {
  const groups = useMemo(() => {
    const out = new Map<string, [string, TripPlace][]>()
    for (const entry of Object.entries(tripPlaces(trip))) {
      if (starts && !destinations(trip, entry[0]).length) continue
      const area = entry[1].area ?? 'Elsewhere'
      out.set(area, [...(out.get(area) ?? []), entry])
    }
    const order = [...tripAreas(trip), 'Elsewhere']
    return [...out].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
  }, [trip, starts])
  return groups.map(([area, places]) => (
    <optgroup key={area} label={area}>
      {places
        .sort(([, a], [, b]) => a.name.localeCompare(b.name))
        .map(([id, place]) => (
          <option key={id} value={id}>
            {place.name}
          </option>
        ))}
    </optgroup>
  ))
}

export function TravelPanel({
  trip,
  at: { from, to, way, station, line },
  onAt,
  onStation,
  onStay,
  dayOf,
  edit,
}: {
  trip: TripOptions
  at: TravelAt
  onAt: (at: TravelAt) => void
  /** Open a station and go there on the map. */
  onStation: (id: string) => void
  onStay: (decision: string, option: string) => void
  /** The date the trip is at a place, or the one it starts on. */
  dayOf: (place: string) => string
  edit: Edit
}) {
  const places = tripPlaces(trip)
  const ways = useMemo(() => (from && to ? waysBetween(trip, from, to) : []), [trip, from, to])
  const reachable = useMemo(() => (from ? destinations(trip, from) : []), [trip, from])
  const open = ways.find(({ index }) => index === way) ?? ways[0]
  const [adding, setAdding] = useState(false)
  const pointAt = usePointAt()
  const showLine = (name?: string) => onAt({ from, to, way, station, line: name })
  const guess = from && to && !ways.length ? reach(trip, { place: from }, to) : null
  if (!from)
    return (
      <SidebarSection title="Getting about">
        <p className="text-xs text-muted-foreground">
          This trip has no journeys yet. Add places first, then the ways between them.
        </p>
      </SidebarSection>
    )
  return (
    <>
      <SidebarSection title="Getting about">
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1 space-y-2">
            <FormField label="From">
              <StyledSelect value={from} onChange={(event) => onAt({ from: event.target.value })}>
                {PlaceOptions({ trip, starts: !adding })}
              </StyledSelect>
            </FormField>
            <FormField label="To">
              <StyledSelect value={to ?? ''} onChange={(event) => onAt({ from, to: event.target.value || undefined })}>
                <option value="">Everywhere known</option>
                {PlaceOptions({ trip })}
              </StyledSelect>
            </FormField>
          </div>
          <Button
            size="icon-sm"
            variant="outline"
            aria-label="Swap from and to"
            title="Swap"
            disabled={!to}
            onClick={() => onAt({ from: to, to: from })}
          >
            <ArrowLeftRight />
          </Button>
        </div>
      </SidebarSection>
      {line && <LineCard trip={trip} name={line} onClose={() => showLine()} onStation={onStation} />}
      {station && (
        <StationCard
          trip={trip}
          id={station}
          onClose={() => onAt({ from, to, way, line })}
          onLine={showLine}
          onStay={onStay}
        />
      )}
      {to ? (
        <SidebarSection
          title={ways.length ? plural(ways.length, 'way') : 'No way looked up'}
          subtitle="One way, door to door, quickest first."
        >
          <div className="space-y-2">
            {ways.map((item) => (
              <WayRow
                key={item.index}
                trip={trip}
                way={item}
                open={item === open}
                onOpen={() => onAt({ from, to, way: item.index })}
                onLine={showLine}
                edit={edit}
              />
            ))}
            {guess && (
              <InlineAlert>
                About {duration(guess.minutes)}
                {guess.by ? `, going by ${guess.by}` : ', guessed from the distance'}. Look it up and add it.
              </InlineAlert>
            )}
            {adding ? (
              <NewWay trip={trip} from={from} to={to} edit={edit} onAt={onAt} onDone={() => setAdding(false)} />
            ) : (
              <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
                <Plus aria-hidden /> Add a way
              </Button>
            )}
          </div>
        </SidebarSection>
      ) : (
        <SidebarSection title={plural(reachable.length, 'destination')} subtitle="One way, by the quickest way.">
          <ul className="-mx-2">
            {reachable.map(({ id, place, ways: known }) => (
              <li key={id}>
                <button
                  type="button"
                  data-testid={`to-${id}`}
                  className="flex w-full items-baseline justify-between gap-3 rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted"
                  onClick={() => onAt({ from, to: id })}
                  {...pointAt({ ...wayMark(known[0].index), name: place.name, at: place.at })}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{place.name}</span>
                    <span className="block truncate text-muted-foreground">
                      {wayName(known[0].journey)}
                      {known.length > 1 && ` · ${plural(known.length - 1, 'other way')}`}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums">{duration(known[0].journey.minutes)}</span>
                </button>
              </li>
            ))}
          </ul>
        </SidebarSection>
      )}
      {to && from !== to && <DoorToDoor key={`${from}/${to}`} {...{ trip, from, to, edit }} date={dayOf(to)} />}
      {!station && <Stations trip={trip} area={places[from]?.area} onOpen={onStation} onLine={showLine} />}
    </>
  )
}

function WayRow({
  trip,
  way: { index, journey, back },
  open,
  onOpen,
  onLine,
  edit,
}: {
  trip: TripOptions
  way: Way
  open: boolean
  onOpen: () => void
  onLine: (name: string) => void
  edit: Edit
}) {
  const party = partyOf(trip)
  const pointAt = usePointAt()
  const lines = new Map(
    journey.steps.flatMap(({ mode, line, colour }) =>
      mode === 'ride' && line ? [[line, { name: line, colour }]] : [],
    ),
  )
  return (
    <div className={cn(insetBox({ padding: 'none' }), 'text-xs', open && 'border-primary')}>
      <button
        type="button"
        aria-expanded={open}
        data-testid="way"
        className="w-full space-y-1.5 rounded-md p-3 text-left hover:bg-muted/50"
        onClick={onOpen}
        {...pointAt(wayMark(index))}
      >
        <span className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-semibold">{wayName(journey)}</span>
          <span className="shrink-0 text-sm font-semibold tabular-nums">{duration(journey.minutes)}</span>
        </span>
        <StepBar steps={journey.steps} />
        <span className="block text-muted-foreground">{partsInWords(journey)}</span>
        <span className="block text-muted-foreground">{fareWords(trip, party, journey.fare)}</span>
      </button>
      {open && (
        <div className="space-y-3 px-3 pb-3">
          <StepList trip={trip} way={index} />
          {!!lines.size && <LineChips lines={[...lines.values()]} onLine={onLine} />}
          {back && (
            <p className="text-muted-foreground">Worked out in the other direction, which takes about as long.</p>
          )}
          {!back && !!journey.departures?.length && (
            <div className="space-y-1">
              <p className="font-medium">Leaves at</p>
              <p className="flex flex-wrap gap-1 tabular-nums">
                {journey.departures.map((time) => (
                  <span key={time} className="rounded border px-1.5 py-0.5">
                    {time}
                  </span>
                ))}
              </p>
            </div>
          )}
          {journey.note && <p className="leading-5 text-muted-foreground">{journey.note}</p>}
          <div className="flex items-center justify-between gap-2">
            {journey.url ? (
              <ExternalLinks links={[{ title: journey.departures ? 'Timetable' : 'Directions', url: journey.url }]} />
            ) : (
              <span />
            )}
            {journey.id && (
              <ConfirmRemoveButton
                label={`Remove ${wayName(journey)}`}
                question="Remove this way?"
                onConfirm={() => void edit((t) => removeWay(t, journey.id ?? '', YOU))}
              />
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Stations({
  trip,
  area,
  onOpen,
  onLine,
}: {
  trip: TripOptions
  area?: string
  onOpen: (id: string) => void
  onLine: (name: string) => void
}) {
  const [all, setAll] = useState(false)
  const pointAt = usePointAt()
  const stations = tripStations(trip).filter(({ place }) => !area || place.area === area)
  if (!stations.length) return null
  const shown = all ? stations : stations.slice(0, 6)
  return (
    <SidebarSection title={`Stations${area ? ` in ${area}` : ''}`} subtitle="With the lines this trip uses there.">
      <ul className="-mx-2">
        {shown.map(({ id, place, lines }) => (
          <li key={id} className="pb-1.5 text-xs">
            <button
              type="button"
              className="w-full rounded-md px-2 py-1.5 text-left font-medium hover:bg-muted"
              onClick={() => onOpen(id)}
              {...pointAt(placeMark(id, place))}
            >
              {place.name}
            </button>
            {!!lines.length && (
              <div className="px-2">
                <LineChips lines={lines} onLine={onLine} />
              </div>
            )}
          </li>
        ))}
      </ul>
      {shown.length < stations.length && (
        <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
          Show {stations.length - shown.length} more
        </Button>
      )}
    </SidebarSection>
  )
}

function NewWay({
  trip,
  from,
  to,
  edit,
  onAt,
  onDone,
}: {
  trip: TripOptions
  from: string
  to: string
  edit: Edit
  onAt: (at: TravelAt) => void
  onDone: () => void
}) {
  const [draft, setDraft] = useState({ title: '', minutes: '', wait: '', fare: '', departures: '', url: '' })
  const [vehicle, setVehicle] = useState<Vehicle>('train')
  const [error, setError] = useState('')
  const field = (key: keyof typeof draft, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input
      className={FORM_INPUT_CLASS}
      value={draft[key]}
      onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
      {...props}
    />
  )
  const number = (text: string) => (text === '' ? undefined : Number(text))
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        edit(
          (now) =>
            addWay(
              now,
              {
                from,
                to,
                title: draft.title,
                vehicle,
                minutes: Number(draft.minutes),
                wait: number(draft.wait),
                fare: number(draft.fare),
                departures: draft.departures.split(/[\s,]+/).filter(Boolean),
                url: draft.url || undefined,
              },
              YOU,
            ).trip,
        ).then(
          () => {
            onAt({ from, to })
            onDone()
          },
          (e: Error) => setError(e.message),
        )
      }}
    >
      <FormField label="Name" error={error || undefined}>
        {field('title', { required: true, autoFocus: true, maxLength: 120, placeholder: 'Ferry' })}
      </FormField>
      <div className="grid grid-cols-2 gap-2">
        <FormField label="Minutes, door to door">
          {field('minutes', { type: 'number', min: 1, max: 6000, required: true })}
        </FormField>
        <FormField label="Of that, waiting">{field('wait', { type: 'number', min: 0, max: 6000 })}</FormField>
        <FormField label={`Fare each (${trip.currency})`}>
          {field('fare', { type: 'number', min: 0, step: 'any' })}
        </FormField>
        <FormField label="By">
          <StyledSelect value={vehicle} onChange={(event) => setVehicle(event.target.value as Vehicle)}>
            {VEHICLES.map((id) => (
              <option key={id} value={id}>
                {VEHICLE_NAMES[id]}
              </option>
            ))}
          </StyledSelect>
        </FormField>
      </div>
      <FormField label="Leaves at" hint="Only for something that does not run all the time.">
        {field('departures', { placeholder: '09:45, 10:15' })}
      </FormField>
      <FormField label="Link">{field('url', { type: 'url' })}</FormField>
      <div className="flex gap-2">
        <Button size="sm" type="submit">
          Add
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
