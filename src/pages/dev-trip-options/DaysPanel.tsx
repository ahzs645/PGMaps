/** The trip day by day for the options taken: a day's hours, how it gets around and what it costs. */
import { AlertTriangle, CalendarPlus, Pencil } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { setDay } from '@/lib/tripOptions/edits'
import { shortDate } from '@/lib/tripOptions/format'
import type { TimelineStep, TripOptions } from '@/lib/tripOptions/model'
import type { Receipt, ReceiptLine } from '@/lib/tripOptions/receipt'
import { areasByHeading, headingOf } from '@/lib/tripOptions/places'
import type { ResolvedDay, ResolvedTrip } from '@/lib/tripOptions/resolve'
import { checkDays } from '@/lib/tripOptions/thingChecks'
import { dayColour } from '@/lib/trips/model'
import { cn } from '@/lib/utils'
import { Money, plural, YOU, type Edit } from './shared'
import { MarkButton, usePointAt } from './Pointing'
import { DayBar, DayBarsButton, HourScale, useDayBars } from './DayBars'
import { dayRows } from './dayRows'
import { HOUR, Slot, Time, Turn, WayRow, Words } from './DayRowParts'
import { placePins } from './mapContent'
import { dayMark, hourMark } from './marks'
import { ReceiptLines } from './ReceiptPanel'
import { Problems } from './ThingsWindow'

export function DaysPanel({
  trip,
  now,
  receipt,
  day: open,
  alone = false,
  onDay,
  onThings,
  onWay,
  onDecision,
  edit,
}: {
  trip: TripOptions
  now: ResolvedTrip
  receipt: Receipt
  day: number | null
  /** Only the open day, without the others. */
  alone?: boolean
  onDay: (day: number | null) => void
  onThings: (thing?: string) => void
  /** Open a journey in Travel. */
  onWay: (journey: number) => void
  onDecision: (id: string) => void
  edit: Edit
}) {
  const problems = useMemo(() => checkDays(trip, now), [trip, now])
  const pointAt = usePointAt()
  const [charted, toggleBars] = useDayBars()
  const bars = charted && !alone
  // The region or country of each night, where the trip has more than one.
  const grouped = areasByHeading(trip).length > 1
  const headings = now.beds.map((bed, day) => (grouped ? headingOf(trip, (bed ?? now.beds[day - 1])?.area) : undefined))
  return (
    <SidebarSection
      title={alone ? undefined : 'Days'}
      actions={
        alone ? undefined : (
          <div className="flex gap-1.5">
            <DayBarsButton on={bars} onToggle={toggleBars} />
            <Button size="xs" variant="outline" onClick={() => onThings()}>
              <CalendarPlus aria-hidden /> Things to do
            </Button>
          </div>
        )
      }
    >
      {!alone && !!problems.length && (
        <div className="-mt-1 mb-2 flex gap-2 text-xs">
          <AlertTriangle className="mt-2 size-3.5 shrink-0 text-warning" aria-hidden />
          <DisclosureRow title={`${plural(problems.length, 'thing')} to sort out`} className="min-w-0 flex-1">
            <Problems problems={problems} onThing={onThings} />
          </DisclosureRow>
        </div>
      )}
      {bars && (
        <div className="pl-9">
          <HourScale />
        </div>
      )}
      <ol className="-mx-2">
        {(alone ? now.days.filter(({ index }) => index === open) : now.days).map((day) => {
          const { total, lines } = receipt.days[day.index]
          const stopped = problems.some((problem) => problem.day === day.index && problem.level === 'stop')
          return (
            <li key={day.index}>
              {!alone && headings[day.index] && headings[day.index] !== headings[day.index - 1] && (
                <h3 className="px-2 pt-3 pb-1 text-xs font-semibold text-muted-foreground">{headings[day.index]}</h3>
              )}
              <div className={cn('rounded-md', open === day.index && 'my-1 bg-muted/40')}>
                <button
                  type="button"
                  data-testid={`day-${day.index + 1}`}
                  aria-expanded={open === day.index}
                  className="relative flex w-full items-start gap-3 rounded-md px-2 py-2 text-left hover:bg-muted"
                  onClick={() => onDay(open === day.index ? null : day.index)}
                  {...(open === null && pointAt(dayMark(day.index)))}
                >
                  <span
                    className="flex size-6 shrink-0 items-center justify-center rounded-full text-2xs font-semibold text-white"
                    style={{ backgroundColor: dayColour(day.index) }}
                  >
                    <span className="sr-only">Day </span>
                    {day.index + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium leading-6">{day.plan?.title || 'Nothing planned'}</span>
                    <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{day.date && shortDate(day.date)}</span>
                      {!!total && <Money trip={trip} amount={total} />}
                    </span>
                    {bars && !!day.plan?.timeline.length && <DayBar day={day} />}
                  </span>
                  {stopped && (
                    <span className={cn('mt-1.5 shrink-0 text-warning', bars && 'absolute right-2')}>
                      <AlertTriangle className="size-3.5" aria-hidden />
                      <span className="sr-only">Something to sort out</span>
                    </span>
                  )}
                </button>
                {open === day.index && <DayDetail {...{ trip, day, lines, edit, onWay, onDecision }} />}
              </div>
            </li>
          )
        })}
      </ol>
    </SidebarSection>
  )
}

function DayDetail({
  trip,
  day,
  lines,
  onWay,
  onDecision,
  edit,
}: {
  trip: TripOptions
  day: ResolvedDay
  lines: ReceiptLine[]
  onWay: (journey: number) => void
  onDecision: (id: string) => void
  edit: Edit
}) {
  const [writing, setWriting] = useState(false)
  const { plan } = day
  const byHand = !!trip.work.days[day.index]
  // The numbers its places have on the map.
  const turns = new Map(placePins(trip, [day]).map(({ id, order }) => [id, order]))
  if (writing) return <DayForm trip={trip} day={day} edit={edit} onDone={() => setWriting(false)} />
  return (
    <div className="space-y-2 px-2 pb-2 text-xs">
      {plan?.note && <DayNote text={plan.note} />}
      {plan && (
        <ol className="-mx-2">
          {dayRows(trip, plan).map((row, index) =>
            row.kind === 'way' ? (
              <WayRow key={index} {...{ trip, row, onWay, edit }} date={day.date} />
            ) : (
              <li key={index}>
                <MarkButton mark={hourMark(trip, plan, row.step)} className={HOUR}>
                  <Time>{row.step.from}</Time>
                  <Slot>
                    {row.step.place && turns.has(row.step.place) && (
                      <Turn colour={dayColour(day.index)}>{turns.get(row.step.place)}</Turn>
                    )}
                  </Slot>
                  <Words label={row.step.label} until={row.until} quiet={row.step.kind === 'travel'} />
                </MarkButton>
              </li>
            ),
          )}
        </ol>
      )}
      <div className="border-t pt-1">
        {!!lines.length && (
          <DisclosureRow title="Costs" summary={plural(lines.length, 'item')}>
            <ReceiptLines lines={lines} trip={trip} onDecision={onDecision} />
          </DisclosureRow>
        )}
        <div className="-mx-2 flex">
          <Button size="xs" variant="ghost" onClick={() => setWriting(true)}>
            <Pencil aria-hidden /> {plan ? 'Rewrite day' : 'Write day'}
          </Button>
          {byHand && (
            <Button size="xs" variant="ghost" onClick={() => void edit((t) => setDay(t, day.index, null, YOU))}>
              Undo rewrite
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

/** Two lines of what to know about the day, and the rest when asked for. */
function DayNote({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const long = text.length > 120
  return (
    <div className="leading-5 text-muted-foreground">
      <p className={cn(long && !open && 'line-clamp-2')}>{text}</p>
      {long && (
        <TextButton tone="muted" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Show more'}
        </TextButton>
      )}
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
