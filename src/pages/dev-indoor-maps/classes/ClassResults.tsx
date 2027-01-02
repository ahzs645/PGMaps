import { ArrowUpRight, ChevronDown, Clock3, MapPin, X } from 'lucide-react'
import { Fragment, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { INDOOR_PATH } from '../path'
import { CourseDescription } from './CourseDescription'
import {
  dayName,
  days,
  formatTime,
  happening,
  inSlot,
  nextDate,
  onBreak,
  roomOf,
  scheduled,
  semesterRows,
  termName,
} from './classTimes'
import { meetingTime, type Row } from './schedule'

export type FilterChange = (values: Record<string, string>, replace?: boolean) => void

export function slotName(day: number, hour: number) {
  const name = days[day - 1]
  return hour < 0 ? name : name + ' · ' + hour + ':00–' + (hour + 2) + ':00'
}

type WeekProps = {
  term: string
  rows: Row[]
  day: number
  hour: number
  choose: (day: number, hour: number) => void
}

export function Week({ rows, day, hour, choose, term }: WeekProps) {
  const [open, setOpen] = useState(false)
  const timed = rows.filter((r) => scheduled(r.meeting))
  if (timed.length === 0) return null
  const first = Math.min(8, ...timed.map((r) => Math.floor(Number(r.meeting.beginTime) / 200) * 2))
  const last = Math.max(20, ...timed.map((r) => Math.floor((Number(r.meeting.endTime) - 1) / 200) * 2))
  const hours = Array.from({ length: (last - first) / 2 + 1 }, (_, i) => first + 2 * i)
  const slots = hours.map((h) => days.map((_, d) => timed.filter((r) => inSlot(r.meeting, d + 1, h)).length))
  const peak = Math.max(1, ...slots.flat())
  const shades = ['bg-muted/60', 'bg-info/10', 'bg-info/20', 'bg-info/40', 'bg-info text-background']
  return (
    <section className="lg:rounded-xl lg:border lg:bg-card lg:p-3">
      <Button
        variant="outline"
        size="sm"
        className="w-full justify-between lg:hidden"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Week at a glance <ChevronDown className={cn(open && 'rotate-180')} />
      </Button>
      <h3 className="hidden text-sm font-semibold lg:block">Week at a glance</h3>
      <div className={cn('space-y-3 pt-2 text-xs', !open && 'hidden lg:block')}>
        <p className="text-muted-foreground">Select a day or a two-hour block to filter {termName(term)}.</p>
        <div className="grid grid-cols-8 gap-1 tabular-nums">
          <span />
          {days.map((label, d) => (
            <Button
              key={label}
              variant="ghost"
              size="xs"
              className="px-0 aria-pressed:bg-accent"
              aria-label={label + ' all day'}
              aria-pressed={day === d + 1 && hour < 0}
              onClick={() => choose(d + 1, -1)}
            >
              {label.slice(0, 2)}
            </Button>
          ))}
          {hours.map((h, i) => (
            <Fragment key={h}>
              <span className="self-center text-center text-muted-foreground">{String(h).padStart(2, '0')}</span>
              {slots[i].map((n, d) => {
                const label = slotName(d + 1, h) + ' · ' + n + ' meeting' + (n === 1 ? '' : 's')
                return (
                  <Button
                    key={d}
                    size="xs"
                    variant="ghost"
                    title={label}
                    aria-label={label}
                    className={cn(
                      'min-w-0 px-0 hover:ring-1 hover:ring-ring aria-pressed:ring-2 aria-pressed:ring-ring',
                      shades[Math.ceil((4 * n) / peak)],
                    )}
                    disabled={!n}
                    aria-pressed={day === d + 1 && hour === h}
                    onClick={() => choose(d + 1, h)}
                  >
                    {n || ''}
                  </Button>
                )
              })}
            </Fragment>
          ))}
        </div>
        <p className="leading-relaxed text-muted-foreground">
          Each block counts the meeting patterns it overlaps, even when dates differ.
        </p>
      </div>
    </section>
  )
}

function minutes(hhmm: string) {
  return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(-2))
}

const types: Record<string, string> = { L: 'Lab', T: 'Tutorial', S: 'Seminar' }
function kindOf({ section: s, meeting: m }: Row) {
  if (m.exam) return 'Exam'
  if (m.meetingTypeDescription && m.meetingTypeDescription !== 'Class') return m.meetingTypeDescription
  return types[m.meetingScheduleType] ?? s.type
}

type Actions = { change: FilterChange; room: string; term: string }
function Entry({
  row,
  room,
  term,
  change,
  activeTime,
  upcoming,
}: { row: Row; activeTime?: string; upcoming?: string } & Actions) {
  const { section: s, meeting: m } = row
  const number = roomOf(m)
  const start = upcoming || nextDate(m, m.startDate)
  const when = meetingTime(m)
  const elapsed = activeTime ? minutes(activeTime) - minutes(m.beginTime) : 0
  const duration = minutes(m.endTime) - minutes(m.beginTime)
  return (
    <li className={cn('rounded-xl border bg-card p-4', activeTime && 'border-success-border bg-success-surface')}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <strong className="text-sm">
              {s.course} · {s.section}
            </strong>
            <span className="rounded-md bg-muted px-2 py-0.5 text-xs">{kindOf(row)}</span>
            {term !== row.term && <span className="text-xs text-muted-foreground">{termName(row.term)}</span>}
          </div>
          <h4 className="text-sm font-medium">{s.title}</h4>
        </div>
        <div className="flex max-w-[44%] flex-col items-end gap-1 text-right text-xs">
          {m.place ? (
            <Button variant="outline" size="sm" className="text-info" asChild>
              <Link
                to={INDOOR_PATH + '?' + new URLSearchParams({ room: number, floor: m.place.floor })}
                state={{ scheduleTerm: row.term }}
                aria-label={'Show ' + number + ' on map'}
              >
                <MapPin />
                {number}
                <ArrowUpRight />
              </Link>
            </Button>
          ) : (
            <strong>{m.online ? 'Online' : number || 'Room not listed'}</strong>
          )}
          {m.buildingDescription && !m.online && <span className="text-muted-foreground">{m.buildingDescription}</span>}
          {number && !m.place && <span className="text-muted-foreground">No map link</span>}
        </div>
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-xs leading-relaxed text-muted-foreground">
        <Clock3 className="size-3.5 shrink-0" />
        {when}
      </p>
      {activeTime && (
        <div className="mt-2 flex items-center gap-2 text-xs font-medium">
          <progress
            aria-label="Minutes elapsed"
            className="h-1.5 min-w-0 flex-1 accent-success"
            value={elapsed}
            max={duration}
          />
          {duration - elapsed} min left
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-1 border-t pt-2">
        <span className="mr-auto text-xs text-muted-foreground">CRN {s.crn}</span>
        {number && number !== room && (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => change({ term: row.term, room: number, q: '', date: '', time: '', slot: '' })}
          >
            All in {number}
          </Button>
        )}
        {!activeTime && start && (
          <Button
            size="xs"
            variant="ghost"
            onClick={() =>
              change({ term: '', slot: '', room: number || room, date: start, time: formatTime(m.beginTime) })
            }
          >
            Preview {formatTime(m.beginTime)}
          </Button>
        )}
        <CourseDescription row={row} />
      </div>
    </li>
  )
}

function List({
  rows,
  activeTime,
  upcoming,
  ...actions
}: { rows: Row[]; activeTime?: string; upcoming?: string } & Actions) {
  const [count, setCount] = useState(12)
  return (
    <>
      <ul className="space-y-3">
        {rows.slice(0, count).map((r) => (
          <Entry {...actions} key={r.id} row={r} activeTime={activeTime} upcoming={upcoming} />
        ))}
      </ul>
      {rows.length > count && (
        <Button size="sm" variant="outline" className="mt-3 w-full" type="button" onClick={() => setCount(count + 24)}>
          Show more ({rows.length - count} remaining)
        </Button>
      )}
    </>
  )
}

type TimedProps = {
  date: string
  time: string
  preview: boolean
  exams: boolean
  rows: Row[]
} & Actions
export function TimedResults({ rows, date, time, preview, exams, ...actions }: TimedProps) {
  const { active, upcoming, next } = happening(rows, date, time)
  // Show a second date if the first only has a few meetings.
  const later = upcoming && next.length < 4 ? happening(rows, upcoming, '23:59') : undefined
  const label = exams ? 'exams' : 'classes'
  const moment = preview ? 'at ' + time : 'now'
  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <h2 className="text-lg font-semibold text-foreground" aria-live="polite">
          {active.length > 0 ? 'In progress ' + moment + ' · ' + active.length : 'No ' + label + ' scheduled ' + moment}
        </h2>
        <span>
          {dayName(date)} · {time}
        </span>
      </div>
      {onBreak(date) && !exams && (
        <p className="text-sm text-muted-foreground">
          University break or closure. Regular weekly classes are excluded.
        </p>
      )}
      {active.length > 0 && <List {...actions} rows={active} activeTime={time} />}
      {upcoming && (
        <>
          <h3 className="flex flex-wrap items-baseline gap-2 pt-1 text-sm font-semibold">
            Up next <span className="font-normal text-muted-foreground">{dayName(upcoming)}</span>
          </h3>
          <List {...actions} rows={next} upcoming={upcoming} />
        </>
      )}
      {later?.upcoming && (
        <>
          <h3 className="flex flex-wrap items-baseline gap-2 pt-1 text-sm font-semibold">{dayName(later.upcoming)}</h3>
          <List {...actions} rows={later.next} upcoming={later.upcoming} />
        </>
      )}
      {!upcoming && (
        <div className="rounded-lg bg-muted p-4 text-sm text-muted-foreground">
          No later timed meetings match these filters in the loaded schedules. Browse the semester for past meetings and
          listings without a time.
        </div>
      )}
    </>
  )
}

export function SemesterResults({ rows, day, hour, ...actions }: { rows: Row[]; day: number; hour: number } & Actions) {
  const list = semesterRows(rows, day, hour)
  const count = new Set(list.map((r) => r.section.course)).size
  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <h2 className="text-lg font-semibold text-foreground">
          {actions.room ? 'Room ' + actions.room : termName(actions.term)}
        </h2>
        <span role="status">
          {list.length} meeting{list.length === 1 ? '' : 's'} · {count} course
          {count === 1 ? '' : 's'}
        </span>
      </div>
      {day > 0 && (
        <Button size="sm" variant="outline" type="button" onClick={() => actions.change({ slot: '' })}>
          {slotName(day, hour)} <X size={15} />
        </Button>
      )}
      {list.length > 0 ? (
        <List {...actions} rows={list} />
      ) : (
        <p className="rounded-lg bg-muted p-4 text-sm text-muted-foreground">
          No matching meetings in this semester. Try another room or clear the filters.
        </p>
      )}
    </>
  )
}
