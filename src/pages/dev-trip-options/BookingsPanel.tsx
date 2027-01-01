/** What is reserved or bought already and what is not, each with the rooms or pods it takes. */
import { Check, Copy, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { CopyButton } from '@/components/ui/copy-button'
import { FOLD_ROW_FIT, FOLD_ROW_HOVER } from '@/components/ui/disclosure'
import { CollapsibleSection, InlineAlert } from '@/components/ui/map-panels'
import { asFound, shown, shownChange } from '@/lib/tripOptions/currency'
import { cancelBooking, chooseOption, optionName, recordBooking } from '@/lib/tripOptions/edits'
import { shortDate } from '@/lib/tripOptions/format'
import type { TripOptions } from '@/lib/tripOptions/model'
import { unitSentence } from '@/lib/tripOptions/party'
import { paidByWords } from '@/lib/tripOptions/payments'
import { canSkipBooking, setBookingNeeded, tripBookings, type BookingLine } from '@/lib/tripOptions/receipt'
import { compareOptions, findOption, tripDate, tripDecisions, type ResolvedTrip } from '@/lib/tripOptions/resolve'
import { bookingStatus, bookingText } from '@/lib/tripOptions/summary'
import { AmountForm } from './AmountForm'
import { PaidByPicker, WhoPaid } from './PaidBy'
import { usePicked, usePointAt, usePointing } from './Pointing'
import { dayMark, decisionMark } from './marks'
import { Change, ExternalLinks, YOU, plural, type Edit } from './shared'
import { StatusBadge, StatusSection, TripRowFace } from './TripRow'

type BookingProps = {
  trip: TripOptions
  now: ResolvedTrip
  edit: Edit
  onDecision: (id: string) => void
  onDay: (index: number) => void
}

const sum = (lines: BookingLine[], value: (line: BookingLine) => number) =>
  lines.reduce((n, line) => n + value(line), 0)

export function BookingsPanel(props: BookingProps) {
  const { trip, now, onDecision } = props
  const lines = useMemo(() => tripBookings(trip, now), [trip, now])
  const of = (state: BookingLine['state']) => lines.filter((line) => line.state === state)
  const [questions, todo, partial, booked, skipped] = [
    of('choose'),
    of('todo'),
    of('part'),
    of('booked'),
    of('skipped'),
  ]
  const rows = (items: BookingLine[]) =>
    !!items.length && (
      <ul className="divide-y">
        {items.map((line) => (
          <BookingRow key={line.key} {...props} line={line} />
        ))}
      </ul>
    )
  const toPay = (items: BookingLine[]) => {
    const amount = sum(items, (line) => line.remaining)
    return amount > 0 && `${items.some((line) => line.estimate) ? '≈ ' : ''}${shown(trip, amount)} to pay`
  }
  return (
    <>
      <WhoPaid trip={trip} lines={lines} edit={props.edit} />
      {!!questions.length && (
        <StatusSection
          status="choose"
          title="Decide first"
          count={questions.length}
          subtitle="Open questions, not bookings yet. Pick an answer, or mark it as not needed."
        >
          {rows(questions)}
        </StatusSection>
      )}
      <StatusSection
        status={todo.length ? 'todo' : 'booked'}
        title="Still to book"
        count={todo.length}
        subtitle={toPay(todo) || (todo.length ? undefined : 'Nothing else to book in this plan.')}
      >
        {rows(todo)}
      </StatusSection>
      {!!partial.length && (
        <StatusSection
          status="part"
          title="Partly booked"
          count={partial.length}
          subtitle={[`Booked for fewer than ${now.party} people`, toPay(partial)].filter(Boolean).join(' · ')}
        >
          {rows(partial)}
        </StatusSection>
      )}
      <StatusSection
        status="booked"
        title="Booked"
        count={booked.length}
        subtitle={
          booked.length
            ? [
                `${shown(
                  trip,
                  sum(booked, (line) => line.paid),
                )} paid`,
                toPay(booked),
              ]
                .filter(Boolean)
                .join(' · ')
            : partial.length
              ? 'No reservations cover the whole group yet.'
              : 'Nothing is booked yet.'
        }
      >
        {rows(booked)}
        {now.unused.map(({ decision, option, paid }) => (
          <InlineAlert key={decision.id + '/' + option.id} tone="warning" title="Booked, but not in this plan">
            {optionName(option)}
            {paid > 0 && `, ${shown(trip, paid)} paid`}.{option.cancel && ` ${option.cancel}.`}{' '}
            <button type="button" className="underline" onClick={() => onDecision(decision.id)}>
              Look at {decision.title.toLowerCase()}
            </button>
          </InlineAlert>
        ))}
      </StatusSection>
      {!!skipped.length && (
        <StatusSection
          status="skipped"
          title="No booking needed"
          count={skipped.length}
          subtitle="Planned costs still count. You can restore a reminder at any time."
        >
          {rows(skipped)}
        </StatusSection>
      )}
    </>
  )
}

function BookingRow({ trip, now, edit, onDecision, onDay, line }: BookingProps & { line: BookingLine }) {
  const [recording, setRecording] = useState(false)
  const [open, setOpen] = useState(false)
  const { party } = now
  const { units, unitsToBook, state, parts, key } = line
  const decision = tripDecisions(trip).find((item) => item.id === line.decision)
  const chosen = decision && findOption(decision, now.chosen[decision.id])
  // Opening a row shows it on the map: the stay itself, or the day the rest of it falls on.
  const picked = usePicked()?.mark.key
  const { pick } = usePointing()
  const pointAt = usePointAt()
  const mark =
    (decision && decisionMark(now.chosen, decision)) ?? (line.day === undefined ? undefined : dayMark(line.day))
  const show = (is: boolean) => {
    setOpen(is)
    if (mark && is !== (picked === mark.key)) pick(mark)
  }
  const purchase = line.kind === 'purchase'
  const skipped = state === 'skipped'
  const date = (day?: number) => (day === undefined ? '' : shortDate(tripDate(trip, day)) || `Day ${day + 1}`)
  const dates = [...new Set(parts?.map((part) => date(part.day)) ?? [date(line.day)])].filter(Boolean)
  const kept = trip.work.bookings[key]
  const found = kept && !kept.cancelled && asFound(trip, kept.price, kept)
  const question = state === 'choose' || (skipped && !!decision && !chosen)
  const singleAmount = purchase && state !== 'part' && !line.paid
  const title = decision && (question || parts) ? decision.title : chosen && !purchase ? chosen.title : line.title
  const detail = question
    ? decision?.question
    : purchase && !parts
      ? undefined
      : chosen && (parts ? chosen.title : chosen.detail)
  const options = useMemo(
    () => (state === 'choose' && decision ? compareOptions(trip, decision) : []),
    [trip, decision, state],
  )
  const changes = options.map(({ change }) => change)
  const [least, most] = [Math.min(...changes), Math.max(...changes)]
  const payer = Array.isArray(trip.work.paidBy?.[key]) ? 'shared' : paidByWords(trip, line)
  const details = parts ?? [{ day: line.day, label: '', note: question ? undefined : line.note }]
  const payment =
    question || !line.amount ? undefined : line.paid > 0 && line.remaining > 0 ? (
      `${shown(trip, line.paid)} paid${payer ? ` · ${payer}` : ''}`
    ) : line.paid > 0 ? (
      <span className="text-success">Paid{payer && ` · ${payer}`}</span>
    ) : line.estimate ? (
      'Estimate'
    ) : state === 'booked' ? (
      <span className="text-warning">{kept?.due ? `Due ${shortDate(kept.due)}` : 'To pay'}</span>
    ) : undefined
  return (
    <li data-testid={`booking-${key}`} className="text-xs" {...pointAt(mark)}>
      <CollapsibleSection
        actions={
          state !== 'choose' && (
            <CopyButton
              aria-label={`Copy ${title}`}
              title="Copy"
              text={() => bookingText(trip, line)}
              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring touch:p-3"
              pendingLabel={<Copy className="size-4" aria-hidden />}
              copiedLabel={<Check className="size-4 text-success" aria-hidden />}
              failedLabel={<X className="size-4 text-danger" aria-hidden />}
            >
              <Copy className="size-4" aria-hidden />
            </CopyButton>
          )
        }
        className={`-mx-2 rounded-md border-0 bg-transparent [&>div:first-child]:gap-0 [&>div:first-child]:pr-0 [&>div:first-child>button]:px-2 [&>div:first-child>button>span:first-child]:flex-1 ${FOLD_ROW_FIT} ${FOLD_ROW_HOVER}`}
        contentClassName="space-y-2 px-2 pb-3"
        open={open}
        onOpenChange={show}
        label={
          <TripRowFace
            kind={line.kind}
            category={line.category}
            title={title}
            when={[
              dates.join(' · '),
              line.nights && plural(line.nights, 'night'),
              question && decision && plural(decision.options.length, 'option'),
            ]
              .filter(Boolean)
              .join(' · ')}
            detail={detail}
            effect={
              !!options.length &&
              `${[...new Set([least, most])].map((change) => shownChange(trip, change)).join(' to ')} on the trip total`
            }
            amount={
              question || (skipped && !line.amount)
                ? undefined
                : `${line.estimate ? '≈ ' : ''}${shown(trip, line.amount)}`
            }
            payment={payment}
            badge={state === 'part' && <StatusBadge status="part">{bookingStatus(line)}</StatusBadge>}
          />
        }
      >
        {open && (
          <>
            <p className="text-muted-foreground">
              {plural(party, 'traveller')}
              {units && ` · ${unitSentence(units)}`}
              {found && ` · ${found}`}
            </p>
            {state === 'part' && (
              <p className="text-warning">
                {unitsToBook
                  ? `${plural(unitsToBook, units?.unit ?? 'more')} more to book for ${party} people.`
                  : `Booked for fewer than ${party} people.`}
              </p>
            )}
            {details.map(({ day, label, note }, i) => (
              <div key={i} className="space-y-1 leading-5">
                {day !== undefined && now.days[day] && (
                  <button
                    type="button"
                    className="text-left font-medium text-primary hover:underline"
                    onClick={() => onDay(day)}
                  >
                    {date(day)} · {now.days[day].plan?.title || 'View day'} →
                  </button>
                )}
                {label && <p className="font-medium">{label}</p>}
                {note && <p className="text-muted-foreground">{note}</p>}
              </div>
            ))}
            {chosen?.summary && chosen.summary !== line.note && <p className="leading-5">{chosen.summary}</p>}
            {line.cancel && <p className="text-muted-foreground">{line.cancel}</p>}
            {line.url && (
              <ExternalLinks
                links={[{ title: `Open ${new URL(line.url).hostname.replace(/^www\./, '')}`, url: line.url }]}
              />
            )}
            {decision && !chosen && decision.note && <p className="text-muted-foreground">{decision.note}</p>}
            {decision && !chosen && decision.kind === 'transport' && !skipped && decision.options.length <= 8 && (
              <div className="space-y-1">
                <p className="text-2xs text-muted-foreground">Choose an option · change in trip total</p>
                {options.map(({ option, change }) => (
                  <button
                    key={option.id}
                    type="button"
                    className="flex w-full items-center justify-between gap-2 rounded-md border p-2 text-left hover:bg-muted"
                    onClick={() => void edit((t) => chooseOption(t, decision.id, option.id, YOU))}
                  >
                    <span className="min-w-0">
                      {optionName(option)} {option.badge && <Badge variant="outline">{option.badge}</Badge>}
                    </span>
                    <Change className="shrink-0" amount={change} trip={trip} />
                  </button>
                ))}
              </div>
            )}
            {!recording && <PaidByPicker trip={trip} line={line} edit={edit} />}
            {recording ? (
              <AmountForm
                trip={trip}
                fields={[
                  { label: `Full price for ${party}`, value: line.amount },
                  ...(singleAmount ? [] : [{ label: 'Paid so far', value: line.amount }]),
                ]}
                action={singleAmount ? 'Save purchase' : 'Save booking'}
                onSave={([price, paid], currency) => edit((t) => recordBooking(t, key, { price, paid, currency }, YOU))}
                onClose={() => setRecording(false)}
              />
            ) : (
              <div className="flex flex-wrap items-center gap-1">
                {(state === 'todo' || state === 'part') && (
                  <Button size="xs" variant="outline" onClick={() => setRecording(true)}>
                    {state === 'part' ? `Booked for all ${party}` : purchase ? 'I bought this' : 'I booked this'}
                  </Button>
                )}
                {decision && (
                  <Button size="xs" variant="ghost" onClick={() => onDecision(decision.id)}>
                    {state === 'choose' && decision.kind !== 'transport' ? 'Choose' : 'Compare options'}
                  </Button>
                )}
                {(skipped || canSkipBooking(line)) && (
                  <Button
                    size="xs"
                    variant={skipped || state === 'choose' ? 'outline' : 'ghost'}
                    onClick={() => void edit((t) => setBookingNeeded(t, key, skipped, YOU))}
                  >
                    {skipped ? 'Restore to booking list' : 'No booking needed'}
                  </Button>
                )}
                {state === 'booked' && (
                  <ConfirmRemoveButton
                    label={`Not booked: ${line.title}`}
                    question="Take this booking off the plan?"
                    detail="It does not cancel the reservation itself."
                    onConfirm={() => void edit((t) => cancelBooking(t, key, YOU))}
                  />
                )}
              </div>
            )}
          </>
        )}
      </CollapsibleSection>
    </li>
  )
}
