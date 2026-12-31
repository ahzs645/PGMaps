/** The trip day by day for the options taken: a day's hours, how it gets around and what it costs. */
import { CalendarPlus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { setDay } from '@/lib/tripOptions/edits'
import { duration, shortDate } from '@/lib/tripOptions/format'
import type { TimelineStep, TripOptions } from '@/lib/tripOptions/model'
import type { Receipt, ReceiptLine } from '@/lib/tripOptions/receipt'
import { areasByHeading, headingOf } from '@/lib/tripOptions/places'
import { minutesOf, type ResolvedDay, type ResolvedTrip } from '@/lib/tripOptions/resolve'
import { checkDays } from '@/lib/tripOptions/thingChecks'
import { dayColour } from '@/lib/trips/model'
import { cn } from '@/lib/utils'
import { ExternalLinks, Money, YOU, type Edit } from './shared'
import { ReceiptLines } from './ReceiptPanel'
import { Problems } from './ThingsWindow'

const FROM = 6 * 60
const TO = 24 * 60
const share = (minutes: number) => `${((Math.min(TO, Math.max(FROM, minutes)) - FROM) / (TO - FROM)) * 100}%`
const width = (step: TimelineStep) =>
  `${((Math.min(TO, minutesOf(step.to)) - Math.max(FROM, minutesOf(step.from))) / (TO - FROM)) * 100}%`

/** A day from 6:00 to midnight in one bar: places in the day's colour, travel hatched between them. */
function DayBar({ day }: { day: ResolvedDay }) {
  return (
    <span className="relative block h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
      {day.plan?.timeline.map((step, index) => (
        <span
          key={index}
          className={cn('absolute inset-y-0', step.kind === 'travel' && 'opacity-35')}
          style={{ left: share(minutesOf(step.from)), width: width(step), backgroundColor: dayColour(day.index) }}
        />
      ))}
    </span>
  )
}

export function DaysPanel({
  trip,
  now,
  receipt,
  day: open,
  onDay,
  onThings,
  edit,
}: {
  trip: TripOptions
  now: ResolvedTrip
  receipt: Receipt
  day: number | null
  onDay: (day: number | null) => void
  onThings: (thing?: string) => void
  edit: Edit
}) {
  const problems = useMemo(() => checkDays(trip, now), [trip, now])
  // The region or country of each night, where the trip has more than one.
  const grouped = areasByHeading(trip).length > 1
  const headings = now.beds.map((bed, day) => (grouped ? headingOf(trip, (bed ?? now.beds[day - 1])?.area) : undefined))
  return (
    <SidebarSection
      title="Days"
      subtitle={now.travelMinutes ? `${duration(now.travelMinutes)} of travel in all` : undefined}
    >
      <div className="space-y-3 pb-3">
        <Button size="sm" variant="outline" onClick={() => onThings()}>
          <CalendarPlus aria-hidden /> Add, swap or drop things to do
        </Button>
        {!!problems.length && (
          <InlineAlert tone="warning">
            <Problems problems={problems} onThing={onThings} />
          </InlineAlert>
        )}
      </div>
      <ol className="-mx-2 space-y-1">
        {now.days.map((day) => (
          <li key={day.index}>
            {headings[day.index] && headings[day.index] !== headings[day.index - 1] && (
              <h3 className="px-2 pt-3 pb-1 text-xs font-semibold text-muted-foreground">{headings[day.index]}</h3>
            )}
            <div className={cn('rounded-md', open === day.index && 'bg-muted/40')}>
              <button
                type="button"
                data-testid={`day-${day.index + 1}`}
                aria-expanded={open === day.index}
                className="w-full space-y-1.5 rounded-md px-2 py-2 text-left hover:bg-muted"
                onClick={() => onDay(open === day.index ? null : day.index)}
              >
                <span className="flex items-baseline justify-between gap-2 text-2xs text-muted-foreground">
                  <span>
                    Day {day.index + 1}
                    {day.date && ` · ${shortDate(day.date)}`}
                  </span>
                  {!!receipt.days[day.index].total && <Money trip={trip} amount={receipt.days[day.index].total} />}
                </span>
                <span className="block text-sm font-medium">{day.plan?.title || 'Nothing planned'}</span>
                {!!day.plan?.timeline.length && <DayBar day={day} />}
              </button>
              {open === day.index && (
                <DayDetail trip={trip} day={day} lines={receipt.days[day.index].lines} edit={edit} />
              )}
            </div>
          </li>
        ))}
      </ol>
    </SidebarSection>
  )
}

function DayDetail({
  trip,
  day,
  lines,
  edit,
}: {
  trip: TripOptions
  day: ResolvedDay
  lines: ReceiptLine[]
  edit: Edit
}) {
  const [writing, setWriting] = useState(false)
  const { plan } = day
  const byHand = !!trip.work.days[day.index]
  if (writing) return <DayForm trip={trip} day={day} edit={edit} onDone={() => setWriting(false)} />
  return (
    <div className="space-y-3 px-2 pb-3 text-xs">
      {plan?.note && <p className="leading-5 text-muted-foreground">{plan.note}</p>}
      {!!plan?.timeline.length && (
        <ol className="space-y-1">
          {plan.timeline.map((step, index) => (
            <li key={index} className={cn('flex gap-3', step.kind === 'travel' && 'text-muted-foreground')}>
              <span className="w-20 shrink-0 tabular-nums">
                {step.from}–{step.to}
              </span>
              <span>{step.label}</span>
            </li>
          ))}
        </ol>
      )}
      {plan?.journeys?.map(({ journey, depart }, index) => {
        const trek = trip.journeys[journey]
        const rides = trek.steps.filter((step) => step.mode === 'ride')
        return (
          <div key={index} className="space-y-1">
            <p className="font-medium">
              {depart} {trip.places[trek.from]?.name} to {trip.places[trek.to]?.name}, {duration(trek.minutes)}
            </p>
            <p className="flex flex-wrap gap-1">
              {rides.map((step, i) => (
                <span key={i} className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5">
                  <span className="size-2 rounded-full" style={{ backgroundColor: step.colour }} aria-hidden />
                  {step.line || step.label}, {step.minutes} min
                </span>
              ))}
              {!rides.length && <span className="text-muted-foreground">On foot</span>}
            </p>
            {trek.url && <ExternalLinks links={[{ title: 'Directions', url: trek.url }]} />}
          </div>
        )
      })}
      {!!lines.length && (
        <div className="border-t pt-2">
          <ReceiptLines lines={lines} trip={trip} />
        </div>
      )}
      <div className="flex gap-2">
        <Button size="xs" variant="outline" onClick={() => setWriting(true)}>
          {plan ? 'Rewrite day' : 'Write day'}
        </Button>
        {byHand && (
          <Button size="xs" variant="ghost" onClick={() => void edit((t) => setDay(t, day.index, null, YOU))}>
            Undo rewrite
          </Button>
        )}
      </div>
    </div>
  )
}

const LINE = /^(\d{1,2}:\d\d)\s*[–-]\s*(\d{1,2}:\d\d)\s+(>\s*)?(.+)$/
const pad = (time: string) => time.padStart(5, '0')

/** "09:00-10:30 Museum", a line a step, `>` before travel. Places are kept where the words did not change. */
export function readLines(text: string, before: TimelineStep[]): TimelineStep[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [, from, to, travel, label] = LINE.exec(line) ?? []
      if (!label) throw Error(`Write "${line}" as 09:00-10:30 and what happens.`)
      if (pad(to) < pad(from)) throw Error(`"${line}" ends before it starts.`)
      const { place, thing } = before.find((step) => step.label === label) ?? {}
      return {
        from: pad(from),
        to: pad(to),
        kind: travel ? 'travel' : 'visit',
        label,
        ...(place ? { place } : {}),
        ...(thing ? { thing } : {}),
      }
    })
}

function DayForm({ trip, day, edit, onDone }: { trip: TripOptions; day: ResolvedDay; edit: Edit; onDone: () => void }) {
  const before = day.plan?.timeline ?? []
  const [title, setTitle] = useState(day.plan?.title ?? '')
  const [text, setText] = useState(
    before.map((step) => `${step.from}-${step.to} ${step.kind === 'travel' ? '> ' : ''}${step.label}`).join('\n'),
  )
  const [error, setError] = useState('')
  return (
    <form
      className="space-y-3 px-2 pb-3"
      onSubmit={(event) => {
        event.preventDefault()
        edit((t) => {
          const plan = trip.work.days[day.index] ?? day.plan
          return setDay(t, day.index, { ...plan, title, timeline: readLines(text, before) }, YOU)
        }).then(onDone, (e: Error) => setError(e.message))
      }}
    >
      <FormField label="Title">
        <input
          className={FORM_INPUT_CLASS}
          value={title}
          maxLength={120}
          required
          onChange={(event) => setTitle(event.target.value)}
        />
      </FormField>
      <FormField
        label="Hours"
        hint="One line each, such as 09:00-10:30 Museum. Start with > for travel."
        error={error || undefined}
      >
        <textarea
          className={cn(FORM_INPUT_CLASS, 'text-xs')}
          rows={Math.max(5, before.length + 1)}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </FormField>
      <p className="text-2xs text-muted-foreground">
        A rewritten day no longer follows your choices. Its costs still do.
      </p>
      <div className="flex gap-2">
        <Button size="sm" type="submit">
          Save day
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
