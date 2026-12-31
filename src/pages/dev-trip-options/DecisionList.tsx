/** Every decision with what is chosen for it: open ones first to work through, then the settled. */
import { Check, ChevronRight, Plus } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField, StyledSelect } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { addDecision } from '@/lib/tripOptions/edits'
import { shortDate } from '@/lib/tripOptions/format'
import { headingOf, tripAreas } from '@/lib/tripOptions/places'
import { DECISION_KINDS, type DecisionKind, type TripDecision, type TripOptions } from '@/lib/tripOptions/model'
import { bookingOf } from '@/lib/tripOptions/party'
import {
  decisionApplies,
  decisionStatus,
  findOption,
  tripDate,
  tripDeadlines,
  tripDecisions,
  type ResolvedTrip,
} from '@/lib/tripOptions/resolve'
import { ResearchSection } from './ResearchSection'
import { ThingsEntry } from './ThingsEntry'
import { YOU, plural, type Edit } from './shared'

const KIND_NAMES: Record<DecisionKind, string> = {
  stay: 'Place to stay',
  transport: 'Transport',
  activity: 'Activity',
  order: 'Order of days',
  other: 'Something else',
}

export function whenOf(trip: TripOptions, { day, nights }: TripDecision): string {
  if (day === undefined) return ''
  const date = shortDate(tripDate(trip, day)) || `Day ${day + 1}`
  return date + (nights ? ` · ${plural(nights, 'night')}` : '')
}

export function DecisionList({
  trip,
  now,
  onOpen,
  onThings,
  edit,
}: {
  trip: TripOptions
  now: ResolvedTrip
  onOpen: (id: string) => void
  onThings: () => void
  edit: Edit
}) {
  const decisions = tripDecisions(trip)
  const row = (decision: TripDecision) => {
    const option = findOption(decision, now.chosen[decision.id])
    const applies = decisionApplies(trip, decision, now.chosen, now.party)
    return (
      <li key={decision.id}>
        <button
          type="button"
          data-testid={`decision-${decision.id}`}
          className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left hover:bg-muted"
          onClick={() => onOpen(decision.id)}
        >
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline justify-between gap-2">
              <span className="truncate text-sm font-medium">{decision.title}</span>
              <span className="shrink-0 text-2xs text-muted-foreground">{whenOf(trip, decision)}</span>
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {!applies
                ? 'Does not apply to this plan'
                : option
                  ? option.title
                  : `Nothing chosen · ${plural(decision.options.length, 'option')}`}
            </span>
          </span>
          {applies && option && bookingOf(trip, decision.id, option) && <Badge tone="success">Booked</Badge>}
          {applies && !option && !!decision.options.length && <Badge tone="warning">Choose</Badge>}
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </li>
    )
  }
  // What nothing is chosen for yet comes before what only waits to be confirmed.
  const open = decisions
    .filter((decision) => decisionStatus(trip, decision) === 'open')
    .sort((a, b) => Number(!!trip.work.chosen[a.id]) - Number(!!trip.work.chosen[b.id]))
  const settled = decisions.filter((decision) => decisionStatus(trip, decision) === 'settled')
  const deadlines = tripDeadlines(trip)
  return (
    <>
      <SidebarSection title="To decide" subtitle={open.length ? undefined : 'Everything is settled.'}>
        {!!open.length && <ul className="-mx-2">{open.map(row)}</ul>}
        <NewDecision trip={trip} edit={edit} onAdded={onOpen} />
      </SidebarSection>
      <ThingsEntry trip={trip} onOpen={onThings} />
      <ResearchSection trip={trip} edit={edit} onAdded={onOpen} />
      {!!deadlines.length && (
        <SidebarSection title="Dates to act by">
          <ul className="space-y-1.5 text-xs">
            {deadlines.map(({ date, label, decision }) => (
              <li key={date + label}>
                <button
                  type="button"
                  className="flex w-full gap-3 text-left hover:underline"
                  onClick={() => onOpen(decision)}
                >
                  <span className="w-20 shrink-0 font-medium">{shortDate(date)}</span>
                  <span className="text-muted-foreground">{label}</span>
                </button>
              </li>
            ))}
          </ul>
        </SidebarSection>
      )}
      {!!settled.length && (
        <SidebarSection title="Settled" icon={Check}>
          <ul className="-mx-2">{settled.map(row)}</ul>
        </SidebarSection>
      )}
    </>
  )
}

function NewDecision({ trip, edit, onAdded }: { trip: TripOptions; edit: Edit; onAdded: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<DecisionKind>('stay')
  const [day, setDay] = useState('')
  const [nights, setNights] = useState('1')
  const [area, setArea] = useState('')
  const [within, setWithin] = useState('')
  const [error, setError] = useState('')
  if (!open)
    return (
      <Button size="sm" variant="outline" className="mt-2" onClick={() => setOpen(true)}>
        <Plus aria-hidden /> Add a decision
      </Button>
    )
  return (
    <form
      className="mt-3 space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        let id = ''
        edit((now) => {
          const added = addDecision(
            now,
            {
              title,
              kind,
              day: day === '' ? undefined : Number(day),
              nights: kind === 'stay' && day !== '' ? Number(nights) : undefined,
              ...(kind === 'stay' ? { area: area.trim() || undefined, within } : {}),
            },
            YOU,
          )
          id = added.decision.id
          return added.trip
        }).then(
          () => onAdded(id),
          (e: Error) => setError(e.message),
        )
      }}
    >
      <FormField label="What needs deciding?" error={error || undefined}>
        <input
          className={FORM_INPUT_CLASS}
          value={title}
          maxLength={120}
          required
          autoFocus
          onChange={(event) => setTitle(event.target.value)}
        />
      </FormField>
      <div className="grid grid-cols-2 gap-2">
        <FormField label="Kind">
          <StyledSelect value={kind} onChange={(event) => setKind(event.target.value as DecisionKind)}>
            {DECISION_KINDS.map((id) => (
              <option key={id} value={id}>
                {KIND_NAMES[id]}
              </option>
            ))}
          </StyledSelect>
        </FormField>
        <FormField label="Day">
          <StyledSelect value={day} onChange={(event) => setDay(event.target.value)}>
            <option value="">No day</option>
            {Array.from({ length: trip.dayCount }, (_, index) => (
              <option key={index} value={index}>
                {`Day ${index + 1}`}
              </option>
            ))}
          </StyledSelect>
        </FormField>
        {kind === 'stay' && day !== '' && (
          <FormField label="Nights">
            <input
              type="number"
              className={FORM_INPUT_CLASS}
              min={1}
              max={trip.dayCount}
              value={nights}
              onChange={(event) => setNights(event.target.value)}
            />
          </FormField>
        )}
        {kind === 'stay' && (
          <>
            <FormField label="Where">
              <input
                className={FORM_INPUT_CLASS}
                value={area}
                maxLength={60}
                placeholder="City, town or park"
                list="stay-areas"
                required
                onChange={(event) => {
                  setArea(event.target.value)
                  const known = headingOf(trip, event.target.value.trim())
                  if (known) setWithin(known)
                }}
              />
            </FormField>
            <FormField label="Part of (optional)">
              <input
                className={FORM_INPUT_CLASS}
                value={within}
                maxLength={60}
                placeholder="Region or country"
                list="area-headings"
                onChange={(event) => setWithin(event.target.value)}
              />
            </FormField>
            <datalist id="stay-areas">
              {tripAreas(trip).map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            <datalist id="area-headings">
              {[...new Set(tripAreas(trip).flatMap((name) => headingOf(trip, name) ?? []))].map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </>
        )}
      </div>
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={!title.trim()}>
          Add
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
