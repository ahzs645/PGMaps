/** Every decision with what is chosen for it: unanswered ones first, then those only waiting to be settled. */
import { ChevronRight, Plus } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField, StyledSelect } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { addDecision } from '@/lib/tripOptions/edits'
import { shortDate } from '@/lib/tripOptions/format'
import { headingOf, tripAreas } from '@/lib/tripOptions/places'
import { DECISION_KINDS, type DecisionKind, type TripDecision, type TripOptions } from '@/lib/tripOptions/model'
import { tripBookings } from '@/lib/tripOptions/receipt'
import {
  decisionApplies,
  decisionStatus,
  findOption,
  tripDate,
  tripDeadlines,
  tripDecisions,
  type ResolvedTrip,
} from '@/lib/tripOptions/resolve'
import { bookingStatus } from '@/lib/tripOptions/summary'
import { usePointAt } from './Pointing'
import { decisionMark } from './marks'
import { LibraryEntry } from './LibraryEntry'
import { ResearchSection } from './ResearchSection'
import { ThingsEntry } from './ThingsEntry'
import { YOU, plural, type Edit } from './shared'
import { StatusBadge, StatusSection, TripRowFace } from './TripRow'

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
  onLibrary,
  edit,
}: {
  trip: TripOptions
  now: ResolvedTrip
  onOpen: (id: string) => void
  onThings: () => void
  onLibrary: () => void
  edit: Edit
}) {
  const pointAt = usePointAt()
  const decisions = tripDecisions(trip)
  // Where a choice stands is what Book says of it, so both tabs use the same words.
  const bookings = new Map(tripBookings(trip, now).map((line) => [line.decision, line]))
  const row = (decision: TripDecision) => {
    const option = findOption(decision, now.chosen[decision.id])
    const skipped = decisionStatus(trip, decision) === 'skipped'
    const applies = decisionApplies(trip, decision, now.chosen, now.party)
    const line = bookings.get(decision.id)
    const asked = applies && !option && !skipped && !!decision.options.length
    return (
      <li key={decision.id}>
        <button
          type="button"
          data-testid={`decision-${decision.id}`}
          className="flex w-full items-center gap-2 rounded-md px-2 py-2.5 text-left hover:bg-muted"
          onClick={() => onOpen(decision.id)}
          {...pointAt(decisionMark(now.chosen, decision))}
        >
          <TripRowFace
            kind={decision.kind}
            category={decision.category}
            title={decision.title}
            when={[whenOf(trip, decision), asked && plural(decision.options.length, 'option')]
              .filter(Boolean)
              .join(' · ')}
            detail={
              !applies
                ? 'Does not apply to this plan'
                : skipped
                  ? 'No booking needed'
                  : (option?.title ?? (decision.options.length ? undefined : 'No options yet'))
            }
            badge={
              applies &&
              option &&
              line &&
              line.state !== 'skipped' && <StatusBadge status={line.state}>{bookingStatus(line)}</StatusBadge>
            }
          />
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </li>
    )
  }
  const list = (items: TripDecision[]) => !!items.length && <ul className="-mx-2">{items.map(row)}</ul>
  const open = decisions.filter((decision) => decisionStatus(trip, decision) === 'open')
  const asked = open.filter((decision) => !trip.work.chosen[decision.id])
  const chosen = open.filter((decision) => trip.work.chosen[decision.id])
  const settled = decisions.filter((decision) => decisionStatus(trip, decision) === 'settled')
  const skipped = decisions.filter((decision) => decisionStatus(trip, decision) === 'skipped')
  const deadlines = tripDeadlines(trip)
  return (
    <>
      <StatusSection
        status={asked.length ? 'choose' : 'settled'}
        title="To decide"
        count={asked.length}
        subtitle={asked.length ? undefined : open.length ? 'Everything has an answer.' : 'Everything is settled.'}
      >
        {list(asked)}
        <NewDecision trip={trip} edit={edit} onAdded={onOpen} />
      </StatusSection>
      {!!chosen.length && (
        <StatusSection
          status="chosen"
          title="Chosen, not settled"
          count={chosen.length}
          subtitle="In the plan now. Open one to change or settle it."
        >
          {list(chosen)}
        </StatusSection>
      )}
      <LibraryEntry trip={trip} onOpen={onLibrary} />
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
      {!!skipped.length && (
        <StatusSection status="skipped" title="No booking needed" count={skipped.length}>
          {list(skipped)}
        </StatusSection>
      )}
      {!!settled.length && (
        <StatusSection status="settled" title="Settled" count={settled.length}>
          {list(settled)}
        </StatusSection>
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
