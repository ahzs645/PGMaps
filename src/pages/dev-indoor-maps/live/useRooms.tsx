import { useMemo, useState } from 'react'
import { ListHeader, ResultRow } from '@/components/ui/result-list'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { storeyName, type Storey } from '../mapFloors'
import { ExternalLink } from '@/components/ui/text-button'
import { bookingPage } from '../libraryFeed'
import { roomTimesUrl } from '../state/library'
import { studyRooms } from '../studyRooms'
import { useStudyPanel } from '../useLibrary'
import { roomColour, roomName } from './liveColours'
import { LiveDetail } from './LiveDetail'
import { fillsOf, numberOf, outlineOf, pressedOn } from './liveRooms'
import { nothing, type LiveContext, type LiveMode } from './modes'
import { clockText } from './day'
import { bookingList } from './preview'
import { idOf, roomReading, roomStates, type RoomReading, type RoomUse } from './simulate'
import { StateTiles } from './StateTiles'

const sources = [
  { value: 'made', label: 'Simulated day' },
  { value: 'library', label: 'Library, live' },
] as const
type Source = (typeof sources)[number]['value']

/** When a room changes next, in a few words. */
function roomWords({ now, next }: RoomReading) {
  if (now) return `${now.what} until ${clockText(now.to)}`
  return next ? `Free until ${clockText(next.from)}` : 'Free for the rest of the day'
}
const order: Record<RoomUse, number> = { free: 0, soon: 1, busy: 2 }

/** Which rooms are free now: a made-up day for all of them, or the Library's own times for its study rooms. */
export function useRooms({
  active,
  stats,
  building,
  story,
  floor,
  view,
  dark,
  at,
  show,
  lookAt,
}: LiveContext): LiveMode {
  const [source, setSource] = useState<Source>('made')
  const [only, setOnly] = useState<RoomUse>()
  const [chosen, setChosen] = useState<string>()
  const apart = view === 'stacked'
  // Only the main building has the Library.
  const main = building.venue === 'main'
  const live = active && main && source === 'library'
  const study = useStudyPanel(live, dark)
  const library = study.map
  const all = useMemo(
    () =>
      Array.from(bookingList(stats, building, story), ([room, bookings]) => ({
        room,
        id: idOf(room),
        bookings,
      })),
    [stats, building, story],
  )
  const rows = useMemo(
    () => all.map((row) => ({ ...row, reading: roomReading(row.bookings, at, story) })),
    [all, at, story],
  )
  const tint = useMemo(
    () =>
      fillsOf(
        rows.flatMap(({ room, reading: { state } }) =>
          only && state !== only ? [] : [[room, roomColour(state, dark)] as const],
        ),
      ),
    [rows, only, dark],
  )
  const here = rows
    .filter(({ room, reading }) => (apart || room.storey === floor) && (!only || reading.state === only))
    .sort((a, b) => order[a.reading.state] - order[b.reading.state] || numberOf(a.room).localeCompare(numberOf(b.room)))
  const count = (state: RoomUse) =>
    rows.filter(({ room, reading }) => (apart || room.storey === floor) && reading.state === state).length
  const open = live ? undefined : rows.find(({ id }) => id === chosen)
  const room = useMemo(() => (live ? undefined : all.find(({ id }) => id === chosen)?.room), [live, all, chosen])
  const mark = useMemo(() => room && outlineOf(room), [room])
  function choose(next: Source) {
    setSource(next)
    // The Library's study rooms are not on every floor.
    if (next === 'library' && !apart && !studyRooms.some(({ room }) => room[3] === floor)) show('2')
  }
  const switcher = <SegmentedControl label="Room times" options={sources} value={source} onChange={choose} />
  return {
    picture: (active && mark) || nothing,
    tint: live ? library?.tint : tint,
    named: live ? library?.named : undefined,
    legend: live
      ? { title: 'Library study rooms', entries: library?.legend ?? [] }
      : {
          title: 'Rooms (simulated)',
          entries: roomStates.map((state) => ({
            id: 'room-' + state,
            label: roomName[state],
            colour: roomColour(state, dark),
            symbol: 'area',
          })),
        },
    onPress: (press) => setChosen(live ? undefined : rows.find(({ room }) => pressedOn(press, room))?.id),
    panel: (
      <>
        {open && (
          <LiveDetail
            title={numberOf(open.room)}
            subtitle={`${open.room.name} · ${storeyName(open.room.storey)}`}
            colour={roomColour(open.reading.state, dark)}
            facts={open.bookings.map(({ from, to, what, people }) => [
              `${clockText(from)} to ${clockText(to)}`,
              `${what} · ${people} people`,
            ])}
            onClose={() => setChosen(undefined)}
          >
            <p className="text-xs text-muted-foreground">
              {roomName[open.reading.state]}. {roomWords(open.reading)}.
            </p>
          </LiveDetail>
        )}
        <SidebarSection className="space-y-3">
          {main && switcher}
          {!live && (
            <StateTiles
              label="Rooms by state"
              states={roomStates}
              name={roomName}
              count={count}
              only={only}
              onOnly={setOnly}
              showOnly={(name) => `Show only rooms that are ${name}`}
            />
          )}
        </SidebarSection>
        {live ? (
          <LibraryRooms study={study} floor={floor} apart={apart} lookAt={lookAt} stats={stats} />
        ) : (
          <>
            <ListHeader count={here.length} noun={['room', 'rooms']} />
            {!all.length && (
              <p className="px-4 py-3 text-xs text-muted-foreground">Nobody books rooms in this building.</p>
            )}
            {here.map(({ id, room, reading }) => (
              <ResultRow
                key={id}
                title={`${numberOf(room)} · ${room.name}`}
                subtitle={(apart ? storeyName(room.storey) + ' · ' : '') + roomWords(reading)}
                dotColor={roomColour(reading.state, dark)}
                selected={id === chosen}
                onClick={() => {
                  setChosen(id)
                  lookAt({ storey: room.storey, points: [room.at] })
                }}
              />
            ))}
          </>
        )}
      </>
    ),
  }
}

/** The Library's real study rooms, with the free times its own booking page lists. */
function LibraryRooms({
  study,
  floor,
  apart,
  stats,
  lookAt,
}: { study: ReturnType<typeof useStudyPanel>; floor: Storey; apart: boolean } & Pick<LiveContext, 'stats' | 'lookAt'>) {
  const { times: data, error, stale, status } = study
  const placed = studyRooms.map((room) => ({ room, place: stats.rooms.find(({ number }) => number === room.room) }))
  const here = placed.filter(({ place }) => apart || place?.storey === floor)
  return (
    <>
      {!data && (error || stale || !roomTimesUrl) && (
        <SidebarSection>
          <InlineAlert
            tone="warning"
            title={
              stale ? 'Availability unknown. The last check is incomplete or out of date.' : 'No live times right now'
            }
          >
            <ExternalLink href={bookingPage()}>See free times at the library</ExternalLink>
          </InlineAlert>
        </SidebarSection>
      )}
      {here.length ? (
        <ListHeader count={here.length} noun={['study room', 'study rooms']} />
      ) : (
        <SidebarSection>
          <p className="text-xs text-muted-foreground">The Library’s study rooms are on Floors 2 and 3.</p>
        </SidebarSection>
      )}
      {here.map(({ room, place }) => (
        <ResultRow
          key={room.id}
          title={room.name}
          subtitle={`${room.room} · ${status(room.id).text}`}
          onClick={() => place && lookAt({ storey: place.storey, points: [place.at] })}
        />
      ))}
    </>
  )
}
