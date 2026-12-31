/** The places of an area: which we want to go to, more of them, and which stays are closest to those. */
import { MapPin, Plus, Star } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FORM_INPUT_CLASS, FormField, StyledSelect } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { shown } from '@/lib/tripOptions/currency'
import { addPlace, removePlace, wantPlace } from '@/lib/tripOptions/edits'
import { duration } from '@/lib/tripOptions/format'
import type { LngLat, PlaceKind, TripDecision, TripOptions } from '@/lib/tripOptions/model'
import { areaOf, areaPlaces, areasByHeading, staysByReach, tripAreas, type AreaPlace } from '@/lib/tripOptions/places'
import { compareOptions, tripDecisions } from '@/lib/tripOptions/resolve'
import { cn } from '@/lib/utils'
import { readTripPlace } from '@/lib/trips/place'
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
  area,
  onArea,
  onDecision,
  onTravel,
  onThings,
  picking,
  edit,
}: {
  trip: TripOptions
  area: string | undefined
  onArea: (area: string) => void
  onDecision: (decision: string, option?: string) => void
  onTravel: (from: string) => void
  onThings: () => void
  picking: Picking
  edit: Edit
}) {
  const areas = tripAreas(trip)
  const places = useMemo(() => (area ? areaPlaces(trip, area).filter((place) => !isStop(place)) : []), [trip, area])
  const wanted = places.filter((place) => place.wanted).length
  const [all, setAll] = useState(false)
  // Wanted ones come first, so all of them are among these.
  const listed = all ? places : places.slice(0, Math.max(8, wanted + 4))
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
              <li key={place.id} className="flex items-start gap-1 rounded-md px-2 py-1 hover:bg-muted/50">
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-pressed={place.wanted}
                  aria-label={`Want to go to ${place.name}`}
                  onClick={() => void edit((t) => wantPlace(t, place.id, !place.wanted, YOU))}
                >
                  <Star className={cn(place.wanted && 'fill-current text-warning')} />
                </Button>
                <span className="min-w-0 flex-1 pt-1 text-xs">
                  <span className="font-medium">{place.name}</span>{' '}
                  {place.kind && <span className="text-muted-foreground">{KIND_NAMES[place.kind]}</span>}
                  {place.note && <span className="block text-muted-foreground">{place.note}</span>}
                  {place.url && <ExternalLinks links={[{ title: 'Open link', url: place.url }]} />}
                </span>
                {place.added && (
                  <ConfirmRemoveButton
                    label={`Remove ${place.name}`}
                    question="Remove this place?"
                    detail="Ways added to it go too."
                    onConfirm={() => void edit((t) => removePlace(t, place.id, YOU))}
                  />
                )}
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
