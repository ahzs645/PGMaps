import { useState } from 'react'
import { Building2, CalendarDays, ChevronDown, Clock3, ExternalLink, MapPin, RotateCcw } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { PageBackLink } from '@/components/dev/PageBackLink'
import { Button } from '@/components/ui/button'
import { FORM_ROW_INPUT_CLASS, StyledSelect } from '@/components/ui/form-field'
import { InlineAlert, SearchInput } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { cn } from '@/lib/utils'
import { withBase } from '@/lib/dataUrl'
import { useRead } from '@/lib/state/web/hooks'
import { ToolState } from '@/lib/state/web/ToolState'
import { INDOOR_PATH } from './dev-indoor-maps/path'
import { useMinute } from './dev-indoor-maps/useMinute'
import { termsAtom, meetingsAtom, scheduleBase } from './dev-indoor-maps/state/classes'
import { SemesterResults, TimedResults, Week, type FilterChange } from './dev-indoor-maps/classes/ClassResults'
import {
  browseClasses,
  campusTime,
  classroom,
  searchMeetings,
  semesterForDate,
} from './dev-indoor-maps/classes/schedule'
import {
  calendarLink,
  dayName,
  roomOf,
  termName,
  nextDate,
  formatTime,
  termsForTime,
  validDate,
  validTime,
} from './dev-indoor-maps/classes/classTimes'
function clockLink(date: string, time: string) {
  return { term: '', slot: '', date, time }
}

export default function DevIndoorClasses() {
  useDocumentTitle('UNBC class schedule · PGMaps')
  return (
    <ToolState>
      <Schedule />
    </ToolState>
  )
}

function Schedule() {
  const [params, setParams] = useSearchParams()
  const [clockOpen, setClockOpen] = useState(false)
  const now = campusTime(useMinute(true))
  const get = (name: string) => params.get(name) ?? ''
  const semester = get('term')
  const preview = !semester && (params.has('date') || params.has('time'))
  const date = preview ? get('date') : now.date
  const time = preview ? get('time') : now.time
  const valid = validDate(date) && validTime(time)
  const term = semester || semesterForDate(valid ? date : now.date)
  const query = get('q')
  const exams = get('exams') === '1'
  const mapped = get('mapped') === '1'
  const room = get('room')
    .toUpperCase()
    .replace(/^(\d)-/u, '0$1-')
  const slot = /^[1-7],(-1|\d|1\d|2[0-2])$/u.test(get('slot')) && semester ? get('slot') : '0,-1'
  const [day, hour] = slot.split(',').map(Number)

  const index = useRead(termsAtom)
  const terms = index.data ?? []
  const selection = semester ? terms.filter((t) => t.term === semester) : valid ? termsForTime(terms, date) : []
  const read = useRead(meetingsAtom(selection.map(({ term, sha256 }) => ({ term, sha256 }))))
  const failed = index.error || read.error
  const rows = selection.length ? read.data : undefined
  const primary = terms.find((t) => t.term === term)
  const change: FilterChange = (values, replace = false) => {
    // The semester click may have changed the address before a search keystroke's render.
    const next = new URLSearchParams(window.location.search)
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setParams(next, { replace, preventScrollReset: true })
  }
  const live = () => change(clockLink('', ''))
  const showSemester = (code: string) => change({ term: code, date: '', time: '', slot: '' })
  const reset = { q: '', room: '', slot: '', exams: '', mapped: '' }
  const filters = !!(query || room || day || exams || mapped)
  const available = (rows ?? []).filter((r) => r.term === term || (r.meeting.endDate >= date && !!r.meeting.beginTime))
  const filtered = searchMeetings(available, query, exams, mapped).filter((r) => !room || roomOf(r.meeting) === room)
  const patterns = filtered.filter((r) => r.term === term)
  // Historical preview starts with the first matching meeting in the chosen semester.
  const first =
    semester &&
    patterns
      .flatMap(({ meeting: m }) => {
        const firstDay = nextDate(m, m.startDate)
        return firstDay ? [firstDay + 'T' + formatTime(m.beginTime)] : []
      })
      .sort()[0]
  const pickDate = (first && first.slice(0, 10)) || (semester && primary?.firstMeeting) || (valid ? date : now.date)
  const pickTime = (first && first.slice(-5)) || (valid ? time : now.time)
  const rooms = [...new Set(available.map((r) => roomOf(r.meeting)).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'en', { numeric: true }),
  )
  const showTerm = primary ?? terms[0]
  const missing = terms.length > 0 && !primary
  const actions = { term, room, change }
  const scopedKey = params.toString() + '-' + date
  const canShow = valid && !failed && rows
  const place = classroom(room)
  const map = place ? INDOOR_PATH + '?' + new URLSearchParams({ room, floor: place.floor }) : INDOOR_PATH
  return (
    <div className="mx-auto max-w-[1160px] space-y-4 pgmaps-toolbar-inset pb-12 pt-[var(--pgmaps-toolbar-top)] md:pt-8">
      <ToolPageHeader
        back={<PageBackLink to={map} label={place ? 'room ' + room : 'campus map'} />}
        eyebrow="UNBC · Prince George"
        eyebrowIcon={Building2}
        eyebrowClassName="text-muted-foreground"
        title="Class schedule"
        info="Search by room, course code, title or registration number. Choose a semester to see all its meetings or enter a date and time to check what’s scheduled then."
        aside={
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Clock3 className="size-4" />
            <strong className="text-lg tabular-nums text-foreground">{now.time}</strong>
            <span>Campus time · {dayName(now.date)}</span>
          </div>
        }
      />
      <section aria-label="Schedule filters" className="space-y-3 rounded-xl border bg-card p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            label="Schedule view"
            fullWidth={false}
            variant="solid"
            value={semester ? 'semester' : 'now'}
            options={[
              { value: 'now', label: 'Now & next', icon: Clock3 },
              { value: 'semester', label: 'Semester', icon: CalendarDays, disabled: !showTerm },
            ]}
            onChange={(v) => (v === 'now' ? live() : showSemester(showTerm.term))}
          />
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <Button
              variant={mapped ? 'default' : 'outline'}
              aria-pressed={mapped}
              size="field"
              onClick={() => change({ mapped: mapped ? '' : '1', slot: '' })}
            >
              <MapPin /> Mapped only
            </Button>
            <Button
              variant={exams ? 'default' : 'outline'}
              aria-pressed={exams}
              size="field"
              onClick={() => change({ exams: exams ? '' : '1', slot: '' })}
            >
              Exams only
            </Button>
            {filters && (
              <Button size="field" aria-label="Clear filters" variant="ghost" onClick={() => change(reset)}>
                <RotateCcw /> <span className="max-[375px]:sr-only">Clear filters</span>
              </Button>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 items-center gap-2 md:grid-cols-[2fr_1fr_1fr]">
          <SearchInput
            icon
            aria-label="Search rooms and courses"
            type="search"
            wrapperClassName="col-span-2 md:col-span-1"
            placeholder="Room, course, title or CRN"
            value={query}
            onChange={(e) => change({ q: e.target.value, slot: '' }, true)}
            onClear={() => change({ q: '', slot: '' })}
          />
          <StyledSelect
            aria-label="Room"
            value={room}
            onChange={(e) => change({ room: e.target.value, slot: '' })}
            className="w-full text-xs md:text-sm"
          >
            <option value="">All rooms</option>
            {room && !rooms.includes(room) && <option value={room}>Room {room}</option>}
            {rooms.map((n) => (
              <option key={n} value={n}>
                Room {n}
              </option>
            ))}
          </StyledSelect>
          <StyledSelect
            aria-label="Semester"
            disabled={!terms.length}
            value={semester}
            onChange={(e) => showSemester(e.target.value)}
            className="w-full text-xs md:text-sm"
          >
            {!semester && <option value="">{termName(term).replace(/^(\w{3})\w+ /u, '$1 ')} · auto</option>}
            {semester && missing && <option value={semester}>Unavailable</option>}
            {terms.map((t) => (
              <option key={t.term} value={t.term}>
                {termName(t.term)}
              </option>
            ))}
          </StyledSelect>
        </div>
      </section>
      <div className="grid items-start gap-4 lg:grid-cols-[330px_minmax(0,1fr)] lg:gap-6">
        <aside className="min-w-0 space-y-2 lg:space-y-3">
          {!preview && (
            <Button
              variant="outline"
              size="sm"
              className="w-full justify-between lg:hidden"
              aria-expanded={clockOpen}
              onClick={() => setClockOpen(!clockOpen)}
            >
              Check a time <ChevronDown className={cn(clockOpen && 'rotate-180')} />
            </Button>
          )}
          <div
            className={cn(
              'space-y-2 rounded-xl border bg-card p-3 lg:space-y-3',
              !preview && !clockOpen && 'hidden lg:block',
            )}
          >
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <Clock3 className="size-4" />
                {preview ? 'Time preview' : 'Check a time'}
              </h2>
              {preview && (
                <Button variant="secondary" size="xs" onClick={live}>
                  <RotateCcw /> Return to now
                </Button>
              )}
            </div>
            <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-2">
              <input
                aria-label="Campus date"
                className={FORM_ROW_INPUT_CLASS}
                type="date"
                value={pickDate}
                onChange={(e) => {
                  if (validDate(e.target.value)) change(clockLink(e.target.value, pickTime), true)
                }}
              />
              <input
                aria-label="Campus time"
                className={FORM_ROW_INPUT_CLASS}
                type="time"
                value={pickTime}
                onChange={(e) => {
                  if (validTime(e.target.value)) change(clockLink(pickDate, e.target.value), true)
                }}
              />
            </div>
            {first && (
              <Button variant="secondary" size="xs" onClick={() => change(clockLink(pickDate, pickTime))}>
                Preview first meeting
              </Button>
            )}
          </div>
          {canShow && primary && (
            <Week
              rows={patterns}
              day={day}
              hour={hour}
              term={term}
              choose={(d, h) => change({ term, date: '', time: '', slot: d === day && h === hour ? '' : d + ',' + h })}
            />
          )}
        </aside>
        <section className="min-w-0 space-y-3" aria-label="Schedule results">
          {(!valid || missing) && (
            <InlineAlert
              tone="info"
              title={valid ? 'This semester is missing from the schedule archive.' : 'Invalid preview time.'}
            >
              {valid && selection.length > 0 && 'Only overlapping semesters are shown.'}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="xs" variant="outline" onClick={live}>
                  Return to now
                </Button>
                {terms.length > 0 && (
                  <Button size="xs" variant="outline" onClick={() => showSemester(terms[0].term)}>
                    Browse {termName(terms[0].term)}
                  </Button>
                )}
              </div>
            </InlineAlert>
          )}
          {failed && (
            <InlineAlert tone="error" title="Schedule unavailable">
              <Button variant="outline" size="sm" onClick={index.error ? index.retry : read.retry}>
                Try again
              </Button>
            </InlineAlert>
          )}
          {valid && !failed && (!index.data || (selection.length > 0 && !read.data)) && (
            <InlineAlert tone="info" loading>
              Loading schedule…
            </InlineAlert>
          )}
          {canShow && semester && (
            <SemesterResults key={scopedKey} rows={patterns} day={day} hour={hour} {...actions} />
          )}
          {canShow && !semester && (
            <>
              <TimedResults
                key={scopedKey}
                rows={filtered}
                date={date}
                time={time}
                preview={preview}
                exams={exams}
                {...actions}
              />
              {primary && (
                <Button variant="outline" size="sm" className="w-full" onClick={() => showSemester(term)}>
                  <CalendarDays /> See {patterns.length} semester meetings
                </Button>
              )}
            </>
          )}
        </section>
      </div>
      <footer className="space-y-2 border-t pt-4 text-xs leading-relaxed text-muted-foreground">
        {primary && (
          <p className="px-1 text-xs leading-relaxed text-muted-foreground">
            {termName(term)} · {primary.retrieved.slice(0, 10)} UTC snapshot.
            {selection.length > 1 && ' Includes overlapping semesters in time results.'}
          </p>
        )}
        <p>
          Scheduled classes only. Room assignments and cancellations can change. An empty result does not confirm
          availability. Past terms use today’s map. Breaks are applied for 2026–27 only.
        </p>
        <div className="flex flex-wrap gap-4">
          <Link className="underline" to={map}>
            {place ? 'Show ' + room + ' on map' : 'Indoor map'}
          </Link>
          <a className="inline-flex items-center gap-1 underline" href={browseClasses} target="_blank" rel="noreferrer">
            Verify with UNBC <ExternalLink className="size-3" />
          </a>
          <a className="underline" href={calendarLink} target="_blank" rel="noreferrer">
            Academic dates
          </a>
          <a className="underline" href={withBase(scheduleBase + 'index.json')} target="_blank" rel="noreferrer">
            Schedule data
          </a>
        </div>
      </footer>
    </div>
  )
}
