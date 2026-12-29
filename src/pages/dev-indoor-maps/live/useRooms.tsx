import { useMemo, useState } from 'react'
import { ListHeader, ResultRow } from '@/components/ui/result-list'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StatGroup } from '@/components/ui/stat-group'
import type { StatPlace } from '../campusStatsTypes'
import { storeyName, type Storey } from '../mapFloors'
import { studyRooms } from '../studyRooms'
import { useRoomTimes, useStudyMap } from '../useLibrary'
import { roomColour, roomName, youColour } from './liveColours'
import { LiveDetail } from './LiveDetail'
import type { LiveContext, LiveMode } from './modes'
import { nothing } from './modes'
import {
  bookableRooms,
  bookingsOf,
  clockText,
  roomReading,
  roomStates,
  type RoomReading,
  type RoomUse,
} from './simulate'

const sources = [
  { value: 'made', label: 'Simulated day' },
  { value: 'library', label: 'Library, live' },
] as const
type Source = (typeof sources)[number]['value']

/** When a room changes next, in a few words. */
export function roomWords({ now, next }: RoomReading) {
  if (now) return `${now.what} until ${clockText(now.to)}`
  return next ? `Free until ${clockText(next.from)}` : 'Free for the rest of the day'
}
const order: Record<RoomUse, number> = { free: 0, soon: 1, busy: 2 }
const numberOf = (room: StatPlace) => room.number ?? room.name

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
  const library = useStudyMap(live, dark)
  const all = useMemo(
    () =>
      bookableRooms(stats, building).map((room) => ({
        room,
        id: room.storey + '/' + room.key,
        bookings: bookingsOf(room, story.id === 'busy'),
      })),
    [stats, building, story],
  )
  const rows = useMemo(
    () => all.map((row) => ({ ...row, reading: roomReading(row.bookings, at, story) })),
    [all, at, story],
  )
  const tint = useMemo(() => {
    const floors = new Map<StatPlace['storey'], Map<string, string>>()
    for (const { room, reading } of rows) {
      if (only && reading.state !== only) continue
      const fills = floors.get(room.storey) ?? new Map<string, string>()
      floors.set(room.storey, fills.set(room.number ?? room.key, roomColour(reading.state, dark)))
    }
    return floors
  }, [rows, only, dark])
  const here = rows
    .filter(({ room, reading }) => (apart || room.storey === floor) && (!only || reading.state === only))
    .sort((a, b) => order[a.reading.state] - order[b.reading.state] || numberOf(a.room).localeCompare(numberOf(b.room)))
  const count = (state: RoomUse) =>
    rows.filter(({ room, reading }) => (apart || room.storey === floor) && reading.state === state).length
  const open = !live ? rows.find(({ id }) => id === chosen) : undefined
  const mark = useMemo(
    () =>
      open && {
        rooms: [
          {
            storey: open.room.storey,
            id: open.room.number ?? open.room.key,
            at: open.room.at,
            colour: youColour,
            label: numberOf(open.room),
          },
        ],
      },
    [open],
  )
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
    onPress(press) {
      if (!('point' in press) || live) return
      const row = rows.find(({ room }) => room.storey === press.point.storey && room.number === press.room)
      setChosen(row?.id)
    },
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
            <StatGroup
              aria-label="Rooms by state"
              variant="tiles"
              columns={3}
              size="sm"
              items={roomStates.map((state) => ({
                key: state,
                label: roomName[state],
                value: count(state),
                onToggle: () => setOnly(only === state ? undefined : state),
                pressed: only === state,
                toggleLabel: `Show only rooms that are ${roomName[state].toLowerCase()}`,
              }))}
            />
          )}
        </SidebarSection>
        {live ? (
          <LibraryRooms floor={floor} apart={apart} lookAt={lookAt} stats={stats} />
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
  floor,
  apart,
  stats,
  lookAt,
}: { floor: Storey; apart: boolean } & Pick<LiveContext, 'stats' | 'lookAt'>) {
  const { data, error, status } = useRoomTimes()
  const placed = studyRooms.map((room) => ({ room, place: stats.rooms.find(({ number }) => number === room.room) }))
  const here = placed.filter(({ place }) => apart || place?.storey === floor)
  return (
    <>
      {error && !data && (
        <SidebarSection>
          <InlineAlert tone="warning" title="No live times right now">
            {error}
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
