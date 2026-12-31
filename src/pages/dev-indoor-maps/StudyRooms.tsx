import { useState, type ReactNode } from 'react'
import { Accessibility, CalendarCheck, Info, MapPin, Plug, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { FilterChipGroup, InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { SelectField } from '@/components/ui/form-field'
import { ExternalLink } from '@/components/ui/text-button'
import { cn } from '@/lib/utils'
import { LibraryHours } from './LibraryHours'
import { bookingPage, type StudyRoom } from './libraryFeed'
import seats from './room-seats.json'
import { roomTimesUrl } from './state/library'
import {
  dayText,
  freeDays,
  freeOn,
  studyArrival,
  studyLengths,
  lengthLabel,
  arrivalLabel,
  studyRoom,
  timeText,
  type RoomState,
  type RoomStatus,
} from './studyRooms'
import { useRoomTimes, type useStudyPanel } from './useLibrary'

const seatText = (count: number) => count + (count === 1 ? ' seat' : ' seats')

const dots = {
  free: 'border-success bg-success',
  soon: 'border-success bg-success/30',
  later: 'border-warning bg-warning/40',
  none: 'border-muted-foreground',
  unknown: 'border-muted-foreground',
} as const
function Dot({ state }: { state: RoomState }) {
  return <span aria-hidden className={cn('size-2 shrink-0 rounded-full border', dots[state])} />
}
function StatusLine({ status, className }: { status: RoomStatus; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium', className)}>
      <Dot state={status.state} />
      {status.text}
    </span>
  )
}

function Listed({ title, lines }: { title: string; lines: readonly string[] }) {
  return (
    <section>
      <h3 className="mb-1 text-sm font-semibold">{title}</h3>
      <ul className="list-disc space-y-0.5 pl-5 text-sm">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  )
}

/** Everything the library says about one room, and its free times day by day. */
function RoomDialog({ room, onClose, onShow }: { room: StudyRoom; onClose: () => void; onShow?: () => void }) {
  const { times: data, now, status } = useRoomTimes()
  const [chosen, setChosen] = useState<string>()
  const [noPhoto, setNoPhoto] = useState(false)
  const days = data ? freeDays(data, now) : []
  const date = chosen && days.includes(chosen) ? chosen : days[0]
  const today = now.slice(0, 10)
  const free = date ? freeOn(data?.rooms[room.id], date, now) : []
  return (
    <DialogShell size="lg" title={room.name} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row">
          {room.photo && !noPhoto && (
            <img
              src={room.photo}
              alt={room.name}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setNoPhoto(true)}
              className="max-h-56 w-full rounded-lg border object-cover sm:w-56"
            />
          )}
          <div className="min-w-0 flex-1 space-y-2 text-sm">
            <p>
              Room {room.room} · {seatText(room.seats)}
            </p>
            <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {room.power && (
                <span className="inline-flex items-center gap-1">
                  <Plug className="size-3.5" /> Power
                </span>
              )}
              {room.accessible && (
                <span className="inline-flex items-center gap-1">
                  <Accessibility className="size-3.5" /> Accessible seat
                </span>
              )}
            </p>
            {data && <StatusLine status={status(room.id)} className="text-sm" />}
            {date && (
              <SelectField label="Free times" value={date} onChange={(e) => setChosen(e.target.value)}>
                {days.map((day) => (
                  <option key={day} value={day}>
                    {day === today ? 'Today' : dayText(day)}
                  </option>
                ))}
              </SelectField>
            )}
            {date && (
              <p className="tabular-nums">
                {free.length
                  ? free.map(([from, to]) => timeText(from) + ' to ' + timeText(to)).join(', ')
                  : 'No free times this day.'}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" asChild>
                <a href={bookingPage(room.id)} target="_blank" rel="noreferrer">
                  <CalendarCheck /> Book at the library
                </a>
              </Button>
              {onShow && (
                <Button size="sm" variant="outline" onClick={onShow}>
                  <MapPin /> Show on map
                </Button>
              )}
            </div>
          </div>
        </div>
        {room.notes?.map((note) => (
          <p key={note} className="text-sm">
            {note}
          </p>
        ))}
        <Listed title="In this room" lines={room.has} />
        <Listed title="Access" lines={room.access} />
        <section>
          <h3 className="mb-1 text-sm font-semibold">Finding it</h3>
          <ol className="list-decimal space-y-0.5 pl-5 text-sm">
            {room.directions.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>
        <p className="text-xs text-muted-foreground">
          Words and photo from the <ExternalLink href={bookingPage(room.id)}>UNBC Library</ExternalLink>.
        </p>
      </div>
    </DialogShell>
  )
}

function LiveLine({ room }: { room: StudyRoom }) {
  const { times: data, status } = useRoomTimes()
  return data ? <StatusLine status={status(room.id)} /> : null
}

/** What a chosen room's card adds: seats, whether it is free, and its details. */
export function RoomExtras({ number }: { number: string }) {
  const [open, setOpen] = useState(false)
  const room = studyRoom(number)
  const count = (seats.rooms as Record<string, string>)[number]
  if (!room && !count) return null
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-2 py-1.5 text-xs">
      <span className="inline-flex items-center gap-1">
        <Users className="size-3.5" /> {room ? seatText(room.seats) : count}
      </span>
      {room ? (
        <>
          {roomTimesUrl && <LiveLine room={room} />}
          <Button size="xs" variant="outline" onClick={() => setOpen(true)}>
            <Info /> Details
          </Button>
          {open && <RoomDialog room={room} onClose={() => setOpen(false)} />}
        </>
      ) : (
        <ExternalLink href={seats.book}>Book with NUGSS</ExternalLink>
      )}
    </div>
  )
}

type Need = 'large' | 'accessible'
const needs: { value: Need; label: string }[] = [
  { value: 'large', label: '4 or more seats' },
  { value: 'accessible', label: 'Accessible seat' },
]

/** The library's study rooms by when they are free, and the library's hours. */
export function StudyRoomsPanel({
  study,
  back,
  onShow,
}: {
  study: ReturnType<typeof useStudyPanel>
  back: ReactNode
  onShow: (number: string) => void
}) {
  const {
    times: data,
    error,
    retry,
    stale,
    options,
    change,
    visit: { groups, title, details },
  } = study
  const { duration, after } = options
  const needed = needs.filter(({ value }) => options[value]).map(({ value }) => value)
  const [shown, setShown] = useState<StudyRoom>()
  return (
    <>
      <SidebarSection title="Library study rooms" icon={CalendarCheck} actions={back} className="space-y-3">
        {data && (
          <div role="status">
            <p className="text-base font-semibold">{title}</p>
            <p className="text-xs text-muted-foreground">{details}</p>
          </div>
        )}
        {!data && (error || stale || !roomTimesUrl) && (
          <InlineAlert
            tone="warning"
            title={
              stale
                ? 'Availability unknown. The last check is incomplete or out of date.'
                : 'Live times are not available'
            }
          >
            <ExternalLink href={bookingPage()}>See free times at the library</ExternalLink>
            {(error || stale) && (
              <Button size="xs" variant="outline" className="mt-2 flex" onClick={retry}>
                Try again
              </Button>
            )}
          </InlineAlert>
        )}
        {!data && !stale && !error && roomTimesUrl && (
          <p role="status" className="text-sm text-muted-foreground">
            Checking which rooms are free…
          </p>
        )}
        {data && (
          <div className="grid grid-cols-2 gap-2">
            <SelectField
              label="Room needed for"
              value={String(duration)}
              onChange={(e) => change({ duration: Number(e.target.value) })}
            >
              {studyLengths.map((length) => (
                <option key={length} value={length}>
                  {lengthLabel(length)}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Arriving"
              disabled={!duration}
              value={String(after)}
              onChange={(e) => change({ after: Number(e.target.value) })}
            >
              {studyArrival.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {arrivalLabel(minutes)}
                </option>
              ))}
            </SelectField>
          </div>
        )}
        {!!duration && data && (
          <p className="text-xs text-muted-foreground">
            Allow time to walk there.{' '}
            <ExternalLink href={bookingPage()}>Confirm hours and book at the library</ExternalLink>
          </p>
        )}
        <FilterChipGroup
          items={needs}
          selectedValues={needed}
          showDot={false}
          onToggle={(value) => change({ [value]: !options[value] })}
        />
        {groups.map(({ title, state, rooms }) => (
          <section key={title} aria-label={title || 'Study rooms'}>
            {title && (
              <h3 className="mb-1 flex items-center gap-1.5 text-xs font-semibold">
                <Dot state={state} /> {title}
                <span className="font-normal text-muted-foreground">{rooms.length}</span>
              </h3>
            )}
            <ul className="divide-y rounded-lg border">
              {rooms.map(({ room, when }) => (
                <li key={room.id} className="flex items-center">
                  <button
                    type="button"
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-1.5 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    onClick={() => setShown(room)}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{room.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {room.room} · {seatText(room.seats)}
                      </span>
                    </span>
                    {when && <span className="shrink-0 text-xs font-medium tabular-nums">{when}</span>}
                  </button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    touchSize="lg"
                    className="mx-1"
                    aria-label={'Show ' + room.name + ' on the map'}
                    onClick={() => onShow(room.room)}
                  >
                    <MapPin />
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {!duration && !groups.some(({ rooms }) => rooms.length) && (
          <p className="text-sm text-muted-foreground">No study room has all of these.</p>
        )}
        {shown && (
          <RoomDialog
            room={shown}
            onClose={() => setShown(undefined)}
            onShow={() => {
              setShown(undefined)
              onShow(shown.room)
            }}
          />
        )}
      </SidebarSection>
      <SidebarSection title="Library hours">
        <LibraryHours />
      </SidebarSection>
    </>
  )
}
