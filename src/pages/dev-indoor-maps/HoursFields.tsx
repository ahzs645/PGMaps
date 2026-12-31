import { useId } from 'react'
import { Copy, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { cn } from '@/lib/utils'
import { allDay, dayNames } from './hoursText'
import { weekdays, writeCampusTime, type DatedHours, type Hours, type Span, type Weekday } from './openHours'

const today = () => writeCampusTime(new Date()).slice(0, 10)
const usual: Span = ['09:00', '17:00']
/** A time field cannot show 24:00. Midnight as a close is the same moment. */
const shown = (time: string) => (time === '24:00' ? '00:00' : time)

function Spans({
  name,
  spans,
  start,
  onChange,
}: {
  name: string
  spans: readonly Span[]
  /** What a day opened here begins with. */
  start: readonly Span[]
  onChange: (spans: Span[], typed?: string) => void
}) {
  const set = (at: number, end: 0 | 1, time: string) =>
    onChange(
      spans.map((span, i): Span => (i === at ? (end ? [span[0], time] : [time, span[1]]) : span)),
      name + ' ' + at,
    )
  const input = (at: number, end: 0 | 1) => (
    <input
      type="time"
      className={cn(FORM_INPUT_CLASS, 'w-0 flex-1 px-1.5')}
      aria-label={name + (end ? ' closes' : ' opens') + (at ? ', ' + (at + 1) : '')}
      value={shown(spans[at][end])}
      onChange={(e) => set(at, end, e.target.value)}
    />
  )
  const next = (): Span[] => {
    const [open, close] = spans.at(-1) ?? []
    if (!open || !close) return start.map(([a, b]): Span => [a, b])
    return [...spans.map(([a, b]): Span => [a, b]), [close, '']]
  }
  return (
    <div className="min-w-0 flex-1 space-y-1">
      {spans.map((span, at) => (
        <div key={at} className="flex items-center gap-1">
          {input(at, 0)}
          <span aria-hidden>–</span>
          {input(at, 1)}
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={'Remove ' + name + ' ' + (span[0] || 'time')}
            title="Remove these hours"
            onClick={() => onChange(spans.filter((_, i) => i !== at))}
          >
            <X />
          </Button>
        </div>
      ))}
      {spans.length === 1 && allDay([spans[0][0], spans[0][1]]) && <p>Open all day</p>}
      <div className="flex min-h-7 items-center gap-2">
        {!spans.length && <span>Closed</span>}
        <Button
          size="xs"
          variant="ghost"
          className="ml-auto"
          aria-label={spans.length ? 'Add more hours on ' + name : 'Open on ' + name}
          onClick={() => onChange(next())}
        >
          <Plus /> {spans.length ? 'More hours' : 'Open'}
        </Button>
      </div>
    </div>
  )
}

/**
 * A week of opening hours, dates with their own, and where they were read, in the format of `openHours.ts`.
 * `typed` names what is being typed in, so that a run of typing is one step for Undo.
 */
export function HoursFields({
  value,
  error,
  onChange,
}: {
  value?: Hours
  error?: string
  onChange: (hours?: Hours, typed?: string) => void
}) {
  const checked = useId()
  if (!value)
    return (
      <FormField label="Opening hours" group error={error}>
        <Button size="sm" variant="outline" onClick={() => onChange({ week: {}, checked: today() })}>
          <Plus /> Add hours
        </Button>
      </FormField>
    )
  const { week, dates = [] } = value
  const setDay = (day: Weekday, spans: Span[], typed?: string) => {
    const next = { ...week, [day]: spans }
    onChange({ ...value, week: weekOf(next) }, typed)
  }
  const setDates = (next: DatedHours[], typed?: string) => {
    const rest = { ...value }
    delete rest.dates
    onChange(next.length ? { ...rest, dates: next } : rest, typed)
  }
  const change = (at: number, patch: Partial<DatedHours>, typed?: string) =>
    setDates(
      dates.map((entry, i) => {
        if (i !== at) return entry
        const { from, to, spans, note } = { ...entry, ...patch }
        return { from, ...(to && { to }), spans, ...(note && { note }) }
      }),
      typed && 'date ' + at + ' ' + typed,
    )
  const first = weekdays.find((day) => week[day]?.length)
  return (
    <FormField label="Opening hours" group error={error}>
      <div className="space-y-3 rounded-lg border p-3">
        <ul className="space-y-1">
          {weekdays.map((day, i) => (
            <li key={day} className="flex items-start gap-2">
              <span className="w-8 shrink-0 pt-1.5 font-medium text-foreground">{dayNames[day].slice(0, 3)}</span>
              <Spans
                name={dayNames[day]}
                spans={week[day] ?? []}
                start={week[weekdays.filter((d, j) => j < i && week[d]?.length).at(-1) ?? first ?? day] ?? [usual]}
                onChange={(spans, typed) => setDay(day, spans, typed)}
              />
            </li>
          ))}
        </ul>
        {week.mon?.length ? (
          <Button
            size="xs"
            variant="outline"
            onClick={() => {
              const same = Object.fromEntries(weekdays.slice(0, 5).map((day) => [day, week.mon]))
              onChange({ ...value, week: weekOf({ ...week, ...same }) })
            }}
          >
            <Copy /> Monday’s hours for Monday to Friday
          </Button>
        ) : null}
        <div className="space-y-2 border-t pt-3">
          <p className="font-medium text-foreground">Dates with other hours</p>
          {dates.map((entry, at) => (
            <div key={at} className="space-y-2 rounded-md border p-2">
              <div className="flex items-end gap-2">
                <FormField label="From" className="flex-1">
                  <input
                    type="date"
                    className={cn(FORM_INPUT_CLASS, 'px-1.5')}
                    value={entry.from}
                    onChange={(e) => change(at, { from: e.target.value }, 'from')}
                  />
                </FormField>
                <FormField label="To, if longer" className="flex-1">
                  <input
                    type="date"
                    className={cn(FORM_INPUT_CLASS, 'px-1.5')}
                    min={entry.from}
                    value={entry.to ?? ''}
                    onChange={(e) => change(at, { to: e.target.value }, 'to')}
                  />
                </FormField>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={'Remove the dates from ' + entry.from}
                  title="Remove"
                  onClick={() => setDates(dates.filter((_, i) => i !== at))}
                >
                  <X />
                </Button>
              </div>
              <SegmentedControl
                size="sm"
                label={'Hours from ' + entry.from}
                value={entry.spans.length ? 'other' : 'closed'}
                onChange={(kind) => change(at, { spans: kind === 'other' ? [[...usual]] : [] })}
                options={[
                  { value: 'closed', label: 'Closed' },
                  { value: 'other', label: 'Other hours' },
                ]}
              />
              {entry.spans.length > 0 && (
                <Spans
                  name={'From ' + entry.from}
                  spans={entry.spans}
                  start={[usual]}
                  onChange={(spans, typed) => change(at, { spans }, typed)}
                />
              )}
              <FormField label="Note">
                <input
                  className={FORM_INPUT_CLASS}
                  placeholder="Such as Reading week"
                  value={entry.note ?? ''}
                  onChange={(e) => change(at, { note: e.target.value }, 'note')}
                />
              </FormField>
            </div>
          ))}
          <Button size="xs" variant="outline" onClick={() => setDates([...dates, { from: today(), spans: [] }])}>
            <Plus /> Add dates
          </Button>
        </div>
        <div className="space-y-2 border-t pt-3">
          <FormField label="Where the hours are from" description="A page, or where they are posted.">
            <input
              className={FORM_INPUT_CLASS}
              placeholder="https:// or Posted on the door"
              value={value.source ?? ''}
              onChange={(e) => onChange({ ...value, source: e.target.value }, 'source')}
            />
          </FormField>
          <FormField label="Last checked" htmlFor={checked}>
            <span className="flex items-center gap-2">
              <input
                id={checked}
                type="date"
                className={FORM_INPUT_CLASS}
                value={value.checked ?? ''}
                onChange={(e) => onChange({ ...value, checked: e.target.value }, 'checked')}
              />
              <Button size="xs" variant="outline" onClick={() => onChange({ ...value, checked: today() })}>
                Today
              </Button>
            </span>
          </FormField>
        </div>
        <Button size="xs" variant="ghost" onClick={() => onChange()}>
          <X /> Remove hours
        </Button>
      </div>
    </FormField>
  )
}

/** The days that open, in the order of the week. */
const weekOf = (week: Hours['week']): Hours['week'] =>
  Object.fromEntries(weekdays.flatMap((day) => (week[day]?.length ? [[day, week[day]]] : [])))
