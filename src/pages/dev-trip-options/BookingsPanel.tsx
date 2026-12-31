/** What is reserved or bought already and what is not, each with the rooms or pods it takes. */
import { Check, CircleDashed } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { asFound, shown } from '@/lib/tripOptions/currency'
import { cancelBooking, optionName, recordBooking } from '@/lib/tripOptions/edits'
import { shortDate } from '@/lib/tripOptions/format'
import type { TripOptions } from '@/lib/tripOptions/model'
import { unitSentence } from '@/lib/tripOptions/party'
import { tripBookings, type BookingLine } from '@/lib/tripOptions/receipt'
import { tripDate, type ResolvedTrip } from '@/lib/tripOptions/resolve'
import { AmountForm } from './AmountForm'
import { ExternalLinks, YOU, plural, type Edit } from './shared'

export function BookingsPanel({
  trip,
  now,
  edit,
  onDecision,
}: {
  trip: TripOptions
  now: ResolvedTrip
  edit: Edit
  onDecision: (id: string) => void
}) {
  const lines = useMemo(() => tripBookings(trip, now), [trip, now])
  const booked = lines.filter(({ state }) => state === 'booked')
  const left = lines.filter(({ state }) => state !== 'booked')
  const about = left.some(({ estimate }) => estimate)
  const row = (line: BookingLine) => (
    <BookingRow key={line.key} trip={trip} line={line} party={now.party} edit={edit} onDecision={onDecision} />
  )
  return (
    <>
      <SidebarSection
        title="Still to book"
        icon={CircleDashed}
        subtitle={
          left.length
            ? `${plural(left.length, 'thing')}, ${about ? 'about ' : ''}${shown(
                trip,
                left.reduce((n, line) => n + line.remaining, 0),
              )} left to pay`
            : 'Nothing left to book in this plan.'
        }
      >
        {!!left.length && <ul className="divide-y">{left.map(row)}</ul>}
      </SidebarSection>
      <SidebarSection
        title="Booked"
        icon={Check}
        subtitle={
          booked.length
            ? `${plural(booked.length, 'thing')}, ${shown(
                trip,
                booked.reduce((n, line) => n + line.paid, 0),
              )} paid`
            : 'Nothing is booked yet.'
        }
      >
        <div className="space-y-3">
          {!!booked.length && <ul className="divide-y">{booked.map(row)}</ul>}
          {now.unused.map(({ decision, option, paid }) => (
            <InlineAlert key={option.id} tone="warning" title="Booked, but not in this plan">
              {optionName(option)}
              {paid > 0 && `, ${shown(trip, paid)} paid`}.{option.cancel && ` ${option.cancel}.`}{' '}
              <button type="button" className="underline" onClick={() => onDecision(decision.id)}>
                Look at {decision.title.toLowerCase()}
              </button>
            </InlineAlert>
          ))}
        </div>
      </SidebarSection>
    </>
  )
}

function BookingRow({
  trip,
  line,
  party,
  edit,
  onDecision,
}: {
  trip: TripOptions
  line: BookingLine
  party: number
  edit: Edit
  onDecision: (id: string) => void
}) {
  const [recording, setRecording] = useState(false)
  const cash = (amount: number) => shown(trip, amount)
  const { units, unitsToBook, state } = line
  const kept = trip.work.bookings[line.key]
  const found =
    kept && !kept.cancelled && asFound(trip, kept.price, kept) && `Booked for ${asFound(trip, kept.price, kept)}`
  const when =
    line.day === undefined
      ? ''
      : (shortDate(tripDate(trip, line.day)) || `Day ${line.day + 1}`) +
        (line.nights ? ` · ${plural(line.nights, 'night')}` : '')
  return (
    <li className="space-y-1 py-2.5 text-xs first:pt-0 last:pb-0" data-testid={`booking-${line.key}`}>
      <p className="flex items-baseline justify-between gap-3 text-2xs text-muted-foreground">
        <span>{when}</span>
        {state === 'part' && <Badge tone="warning">Not for everyone yet</Badge>}
      </p>
      <p className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 text-sm font-medium">{line.title}</span>
        {state !== 'choose' && <span className="shrink-0 font-semibold tabular-nums">{cash(line.amount)}</span>}
      </p>
      {units && <p>{unitSentence(units)}</p>}
      {found && <p className="text-muted-foreground">{found}</p>}
      {state === 'part' && (
        <p className="text-warning">
          {unitsToBook
            ? `${plural(unitsToBook, units?.unit ?? 'more')} more to book for ${party} people.`
            : `Booked for fewer than ${party} people.`}
        </p>
      )}
      <p className="text-muted-foreground">
        {state === 'choose'
          ? 'Nothing chosen yet.'
          : [
              line.paid > 0 && `${cash(line.paid)} paid`,
              line.remaining > 0 && `${cash(line.remaining)} left${line.estimate ? ', part or all an estimate' : ''}`,
            ]
              .filter(Boolean)
              .join(', ')}
      </p>
      {state === 'booked' && line.cancel && <p className="text-muted-foreground">{line.cancel}</p>}
      {recording ? (
        <AmountForm
          trip={trip}
          fields={[
            { label: `Full price for ${party}`, value: line.amount },
            { label: 'Paid so far', value: line.amount },
          ]}
          action="Save booking"
          onSave={([price, paid], currency) => edit((t) => recordBooking(t, line.key, { price, paid, currency }, YOU))}
          onClose={() => setRecording(false)}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-1">
          {state !== 'choose' && state !== 'booked' && (
            <Button size="xs" variant="outline" onClick={() => setRecording(true)}>
              {state === 'part' ? `Booked for all ${party}` : 'I booked this'}
            </Button>
          )}
          {line.decision && (
            <Button size="xs" variant="ghost" onClick={() => onDecision(line.decision!)}>
              {state === 'choose' ? 'Choose' : 'Compare'}
            </Button>
          )}
          {line.url && <ExternalLinks links={[{ title: 'Open listing', url: line.url }]} />}
          {state === 'booked' && (
            <ConfirmRemoveButton
              label={`Not booked: ${line.title}`}
              question="Take this booking off the plan?"
              detail="It does not cancel the reservation itself."
              onConfirm={() => void edit((t) => cancelBooking(t, line.key, YOU))}
            />
          )}
        </div>
      )}
    </li>
  )
}
