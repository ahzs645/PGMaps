/** The places of an area: which we want to go to, more of them, and which stays are closest to those. */
import { CalendarDays, MapPin, Plus, Route as RouteIcon, Star } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FORM_INPUT_CLASS, FormField, StyledSelect } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { shown } from '@/lib/tripOptions/currency'
import { addPlace, removePlace, wantPlace } from '@/lib/tripOptions/edits'
import { duration, shortDate } from '@/lib/tripOptions/format'
import type { LngLat, PlaceKind, TripDecision, TripOptions } from '@/lib/tripOptions/model'
import {
  areaOf,
  areaPlaces,
  areasByHeading,
  reach,
  staysByReach,
  tripAreas,
  tripPlaces,
  type AreaPlace,
} from '@/lib/tripOptions/places'
import { compareOptions, tripDecisions, type ResolvedTrip } from '@/lib/tripOptions/resolve'
import { cn } from '@/lib/utils'
import { readTripPlace } from '@/lib/trips/place'
import { MarkButton, usePicked, usePointAt } from './Pointing'
import { placeMark } from './marks'
import { Change, ExternalLinks, YOU, type Edit } from './shared'
import { ThingsEntry } from './ThingsEntry'

export const KIND_NAMES: Record<PlaceKind, string> = {
  sight: 'Sight',
  food: 'Food',
  shop: 'Shopping',
  station: 'Station',
  pier: 'Pier',
  stay: 'Stay',
}
const isStop = ({ kind }: AreaPlace) => kind === 'station' || kind === 'pier'

export interface Picking {
  /** The point clicked on the map, and whether it is waiting for one. */
  at: LngLat | null
  on: boolean
  set: (on: boolean) => void
}

export function PlacesPanel({
  trip,
  now,
  area,
  stay,
  onArea,
  onDecision,
  onTravel,
  onDay,
  onThings,
  picking,
  edit,
}: {
  trip: TripOptions
  now: ResolvedTrip
  area: string | undefined
  /** Where the trip sleeps here, by its place. */
  stay: string | undefined
  onArea: (area: string) => void
  onDecision: (decision: string, option?: string) => void
  onTravel: (from: string, to?: string) => void
  onDay: (day: number) => void
  onThings: () => void
  picking: Picking
  edit: Edit
}) {
  const areas = tripAreas(trip)
  const places = useMemo(() => (area ? areaPlaces(trip, area).filter((place) => !isStop(place)) : []), [trip, area])
  const wanted = places.filter((place) => place.wanted).length
  const [all, setAll] = useState(false)
  // Wanted ones come first, so all of them are among these.
  const picked = usePicked()?.mark.key
  const isPicked = ({ id }: AreaPlace) => picked === `place:${id}`
  const first = Math.max(8, wanted + 4)
  const listed = places.filter((place, index) => all || index < first || isPicked(place))
  const stays = useMemo(
    () => tripDecisions(trip).filter((decision) => decision.kind === 'stay' && areaOf(trip, decision) === area),
    [trip, area],
  )
  return (
    <>
      <ThingsEntry trip={trip} onOpen={onThings} />
      <SidebarSection
        title="Places to go"
        subtitle={
          !places.length
            ? 'Add what you want to see. Stays are then weighed by how far they are from it.'
            : wanted
              ? `${wanted} of ${places.length} wanted. Stays are weighed by these.`
              : 'Star the ones you want. Until then stays are weighed by all of them.'
        }
      >
        <div className="space-y-3">
          {areas.length > 1 && (
            <StyledSelect aria-label="Area" value={area} onChange={(event) => onArea(event.target.value)}>
              {areasByHeading(trip).map(({ heading, areas: names }) => {
                const options = names.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))
                return heading ? (
                  <optgroup key={heading} label={heading}>
                    {options}
                  </optgroup>
                ) : (
                  options
                )
              })}
            </StyledSelect>
          )}
          <ul className="-mx-2">
            {listed.map((place) => (
              <li key={place.id} className="text-xs">
                <div className="flex items-start gap-1">
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    className="mt-0.5"
                    aria-pressed={place.wanted}
                    aria-label={`Want to go to ${place.name}`}
                    onClick={() => void edit((t) => wantPlace(t, place.id, !place.wanted, YOU))}
                  >
                    <Star className={cn(place.wanted && 'fill-current text-warning')} />
                  </Button>
                  <MarkButton
                    mark={placeMark(place.id, place)}
                    className="min-w-0 flex-1 px-2 py-1.5 touch:py-3"
                    data-testid={`place-${place.id}`}
                  >
                    <span className="font-medium">{place.name}</span>{' '}
                    {place.kind && <span className="text-muted-foreground">{KIND_NAMES[place.kind]}</span>}
                    {place.note && <span className="block text-muted-foreground">{place.note}</span>}
                  </MarkButton>
                  {place.added && (
                    <ConfirmRemoveButton
                      label={`Remove ${place.name}`}
                      question="Remove this place?"
                      detail="Ways added to it go too."
                      onConfirm={() => void edit((t) => removePlace(t, place.id, YOU))}
                    />
                  )}
                </div>
                {isPicked(place) && <PlaceFacts {...{ trip, now, place, stay, onTravel, onDay }} />}
              </li>
            ))}
          </ul>
          {listed.length < places.length && (
            <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
              Show {places.length - listed.length} more
            </Button>
          )}
          <NewPlace area={area} areas={areas} picking={picking} edit={edit} onAdded={onArea} />
        </div>
      </SidebarSection>
      {!!places.length &&
        stays.map((decision) => (
          <Closest key={decision.id} trip={trip} decision={decision} onDecision={onDecision} onTravel={onTravel} />
        ))}
    </>
  )
}

/** What the trip knows about the open place: how far it is from the bed, which days go there, and the ways. */
function PlaceFacts({
  trip,
  now,
  place,
  stay,
  onTravel,
  onDay,
}: {
  trip: TripOptions
  now: ResolvedTrip
  place: AreaPlace
  stay: string | undefined
  onTravel: (from: string, to?: string) => void
  onDay: (day: number) => void
}) {
  const from = stay && stay !== place.id ? reach(trip, { place: stay }, place.id) : null
  const days = now.days.filter(({ plan }) => plan?.timeline.some((step) => step.place === place.id))
  return (
    <div className="space-y-2 pt-1.5 pr-2 pb-3 pl-9">
      <p className="text-muted-foreground">
        {from &&
          `${from.how === 'known' ? '' : 'About '}${duration(from.minutes)} from ${tripPlaces(trip)[stay ?? ''].name}. `}
        {!days.length && 'No day goes there yet.'}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        {days.map(({ index, date }) => (
          <Button key={index} size="xs" variant="outline" onClick={() => onDay(index)}>
            <CalendarDays aria-hidden /> {`Day ${index + 1}${date ? `, ${shortDate(date)}` : ''}`}
          </Button>
        ))}
        {from && (
          <Button size="xs" variant="outline" onClick={() => onTravel(stay ?? '', place.id)}>
            <RouteIcon aria-hidden /> Ways there
          </Button>
        )}
        {place.url && <ExternalLinks links={[{ title: 'Open link', url: place.url }]} />}
      </div>
    </div>
  )
}

/** The stays of one decision, the closest first, one row a building. */
function Closest({
  trip,
  decision,
  onDecision,
  onTravel,
}: {
  trip: TripOptions
  decision: TripDecision
  onDecision: (decision: string, option?: string) => void
  onTravel: (from: string) => void
}) {
  const [all, setAll] = useState(false)
  const pointAt = usePointAt()
  const rows = useMemo(() => {
    const far = staysByReach(trip, decision)
    const seen = new Set<string>()
    return compareOptions(trip, decision)
      .flatMap((row) => {
        const reached = far.get(row.option.id)
        return reached && trip.work.marks[decision.id]?.[row.option.id] !== 'out' ? [{ ...row, reached }] : []
      })
      .sort((a, b) => a.reached.average - b.reached.average || Number(b.chosen) - Number(a.chosen) || a.own - b.own)
      .filter(({ option }) => {
        const key = option.group ?? option.place ?? option.id
        return !seen.has(key) && seen.add(key)
      })
  }, [trip, decision])
  if (!rows.length) return null
  const listed = all ? rows : rows.filter((row, index) => index < 5 || row.chosen)
  return (
    <SidebarSection
      title={`Closest for ${decision.title}`}
      subtitle="Average one-way time to those places, and the farthest one."
    >
      <ol className="-mx-2">
        {listed.map(({ option, reached, chosen, own, change }) => (
          <li key={option.id}>
            <button
              type="button"
              className="flex w-full items-baseline justify-between gap-3 rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted"
              onClick={() => onDecision(decision.id, option.id)}
              {...pointAt(option.at && placeMark(option.place ?? option.id, { name: option.title, at: option.at }))}
            >
              <span className="min-w-0">
                <span className={cn('block truncate', chosen ? 'font-semibold' : 'font-medium')}>{option.title}</span>
                <span className="block text-muted-foreground">
                  {shown(trip, own)}
                  {chosen ? (
                    ', in the plan'
                  ) : (
                    <>
                      , <Change trip={trip} amount={change} />
                    </>
                  )}
                </span>
              </span>
              <span className="shrink-0 text-right tabular-nums">
                <span className="block font-semibold">{duration(reached.average)}</span>
                <span className="block text-muted-foreground">up to {duration(reached.farthest.minutes)}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
      <div className="flex gap-2">
        {listed.length < rows.length && (
          <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
            Show {rows.length - listed.length} more
          </Button>
        )}
        {rows[0].option.place && (
          <Button size="sm" variant="ghost" onClick={() => onTravel(rows[0].option.place ?? '')}>
            Ways from the closest
          </Button>
        )}
      </div>
    </SidebarSection>
  )
}

function NewPlace({
  area,
  areas,
  picking,
  edit,
  onAdded,
}: {
  area: string | undefined
  areas: string[]
  picking: Picking
  edit: Edit
  onAdded: (area: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [where, setWhere] = useState('')
  const [kind, setKind] = useState<PlaceKind>('sight')
  const [inArea, setInArea] = useState(area ?? '')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const close = () => {
    setOpen(false)
    picking.set(false)
  }
  if (!open)
    return (
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setInArea(area ?? '')
          setOpen(true)
        }}
      >
        <Plus aria-hidden /> Add a place
      </Button>
    )
  const typed = where.trim()
  const point = picking.at && !typed ? picking.at : null
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        const read = readTripPlace(typed)
        const at: LngLat | null = point ?? (read.kind === 'point' ? [read.place.lng, read.place.lat] : null)
        if (!at)
          return setError(
            read.kind === 'wrong' ? read.reason : 'Paste a map link or "latitude, longitude", or pick it on the map.',
          )
        let made: string | undefined
        edit((now) => {
          const url = /^https?:/.test(typed) ? typed : undefined
          const added = addPlace(now, { name, at, kind, area: inArea.trim() || undefined, note, url }, YOU)
          made = added.place.area
          return added.trip
        }).then(
          () => {
            close()
            setName('')
            setWhere('')
            setNote('')
            setError('')
            if (made) onAdded(made)
          },
          (e: Error) => setError(e.message),
        )
      }}
    >
      <FormField label="Name">
        <input
          className={FORM_INPUT_CLASS}
          value={name}
          maxLength={120}
          required
          autoFocus
          onChange={(event) => setName(event.target.value)}
        />
      </FormField>
      <FormField
        label="Where"
        error={error || undefined}
        hint={
          point
            ? `Picked on the map: ${point[1].toFixed(5)}, ${point[0].toFixed(5)}`
            : 'A Google Maps link with the place open, or latitude, longitude.'
        }
      >
        <input className={FORM_INPUT_CLASS} value={where} onChange={(event) => setWhere(event.target.value)} />
      </FormField>
      <Button
        size="xs"
        type="button"
        variant="outline"
        aria-pressed={picking.on}
        onClick={() => picking.set(!picking.on)}
      >
        <MapPin aria-hidden /> {picking.on ? 'Click the map' : 'Pick on the map'}
      </Button>
      <div className="grid grid-cols-2 gap-2">
        <FormField label="Kind">
          <StyledSelect value={kind} onChange={(event) => setKind(event.target.value as PlaceKind)}>
            {(['sight', 'food', 'shop', 'station', 'pier'] as const).map((id) => (
              <option key={id} value={id}>
                {KIND_NAMES[id]}
              </option>
            ))}
          </StyledSelect>
        </FormField>
        <FormField label="Area">
          <input
            className={FORM_INPUT_CLASS}
            value={inArea}
            maxLength={60}
            list="trip-areas"
            onChange={(event) => setInArea(event.target.value)}
          />
          <datalist id="trip-areas">
            {areas.map((known) => (
              <option key={known} value={known} />
            ))}
          </datalist>
        </FormField>
      </div>
      <FormField label="Note">
        <input
          className={FORM_INPUT_CLASS}
          value={note}
          maxLength={500}
          onChange={(event) => setNote(event.target.value)}
        />
      </FormField>
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={!name.trim()}>
          Add
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={close}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
