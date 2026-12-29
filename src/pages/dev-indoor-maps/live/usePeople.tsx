import { useCallback, useMemo, useState } from 'react'
import { Siren, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ListHeader, ResultRow } from '@/components/ui/result-list'
import { SidebarSection } from '@/components/ui/map-panels'
import { PlaybackControls } from '@/components/ui/playback-controls'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import type { StatPoint } from '../campusStatsTypes'
import { closestRoom } from '../campusStatsView'
import { storeyName, type Storey, type Venue } from '../mapFloors'
import { alarm } from './liveColours'
import { LiveDetail } from './LiveDetail'
import type { LiveIcon } from './liveIcons'
import type { LiveLine } from './livePaint'
import { nothing, type LiveContext, type LiveMode } from './modes'
import { chance } from './day'
import { roundOf, trailOf, visitedBy, whereAt, type Track, type Where } from './tracks'
import { useLiveClock } from './useLiveClock'

interface Staff {
  id: string
  role: string
  icon: LiveIcon
  colour: string
  floors: Storey[]
}
const staff: Record<Venue, Staff[]> = {
  main: [
    { id: 'custodian', role: 'Custodian', icon: 'brush', colour: '#2f7d32', floors: ['1', '2'] },
    { id: 'guard-1', role: 'Security guard 1', icon: 'shield', colour: '#1f4fa3', floors: ['1', '2'] },
    { id: 'guard-2', role: 'Security guard 2', icon: 'shield', colour: '#5b3fa8', floors: ['3', '4'] },
    {
      id: 'facilities',
      role: 'Facilities technician',
      icon: 'wrench',
      colour: '#a25708',
      floors: ['B', '1', '2', '3'],
    },
    { id: 'first-aider', role: 'First aider', icon: 'first-aid', colour: '#0b7f86', floors: ['2', '3'] },
  ],
  '14': [
    { id: 'attendant', role: 'Desk attendant', icon: 'person', colour: '#1f4fa3', floors: ['14-1', '14-2'] },
    { id: 'sport-custodian', role: 'Custodian', icon: 'brush', colour: '#2f7d32', floors: ['14-1', '14-2', '14-3'] },
    { id: 'trainer', role: 'Athletic therapist', icon: 'first-aid', colour: '#0b7f86', floors: ['14-2', '14-3'] },
  ],
  '11': [
    { id: 'lab-technician', role: 'Lab technician', icon: 'wrench', colour: '#a25708', floors: ['11-1', '11-2'] },
    { id: 'lab-guard', role: 'Security guard', icon: 'shield', colour: '#1f4fa3', floors: ['11-1', '11-2'] },
  ],
}
const speeds = ['1', '10', '30'].map((value) => ({ value, label: value + '×' }))
/** Rooms gone into, under the walk's own colour. */
const visitedFill = { light: '#f5df8a', dark: '#7d6a24' }

const minutesText = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
const pointOf = ({ storey, at: [x, z] }: Where): StatPoint => ({ storey, at: [x, z] })

/** Made-up staff on their rounds, each walk the way our directions would send them. */
export function usePeople({ active, stats, building, dark, view }: LiveContext): LiveMode {
  const clock = useLiveClock(active, 10)
  const { now } = clock
  // The rounds are a few dozen searches of the network, so they wait until someone looks.
  const [wanted, setWanted] = useState(active)
  if (active && !wanted) setWanted(true)
  const people = useMemo(
    () =>
      wanted
        ? staff[building.venue].flatMap((person) => {
            const track = roundOf(stats, person.id, person.floors, 7)
            // Each is already part of the way round.
            return track ? [{ ...person, track, ahead: chance('ahead', person.id) * track.seconds }] : []
          })
        : [],
    [stats, building, wanted],
  )
  const [picked, setChosen] = useState<string>()
  const [history, setHistory] = useState(true)
  const [following, setFollowing] = useState(true)
  /** Where in the round the alert was raised. */
  const [alert, setAlert] = useState<{ id: string; at: number }>()
  const timeOf = (track: Track, ahead: number, at: number) => (at + ahead) % track.seconds
  const person = people.find(({ id }) => id === picked)
  // One picked in another building is nobody here.
  const chosen = person?.id
  const at = person ? timeOf(person.track, person.ahead, clock.shown) : 0
  const alerted = person && alert?.id === person.id ? alert.at : undefined

  const moving = useCallback(() => {
    const lines: LiveLine[] = []
    const shown = people.filter(({ id }) => !chosen || id === chosen)
    const marks = shown.map(({ id, role, icon, colour, track, ahead }) => {
      const time = timeOf(track, ahead, now())
      const { storey, at, climb } = whereAt(track, time)
      const raised = alert?.id === id
      if (id === chosen) {
        if (history) lines.push({ line: trailOf(track, 0, time), colour, width: 4 })
        if (raised) lines.push({ line: trailOf(track, alert.at, time), colour: alarm, width: 6 })
      }
      return {
        id,
        storey,
        at,
        climb,
        icon,
        colour: raised ? alarm : colour,
        label: role,
        chosen: id === chosen,
      }
    })
    return { lines, marks }
  }, [people, chosen, history, alert, now])

  const visited = useMemo(() => {
    if (!active || !person || !history) return []
    return visitedBy(person.track, at)
  }, [active, person, history, at])
  const rooms = visited.map(({ place }) => place.storey + '/' + place.number).join()
  const tint = useMemo(() => {
    const floors = new Map<Storey, Map<string, string>>()
    for (const room of rooms ? rooms.split(',') : []) {
      const [storey, number] = room.split('/') as [Storey, string]
      floors.set(storey, (floors.get(storey) ?? new Map()).set(number, visitedFill[dark ? 'dark' : 'light']))
    }
    return floors
  }, [rooms, dark])
  const where = person && whereAt(person.track, at)
  const near = where && (where.stop ?? closestRoom(stats.rooms, where.storey, pointOf(where).at))
  const choose = (id: string | undefined) => {
    setChosen(id)
    setFollowing(true)
    if (id !== alert?.id) setAlert(undefined)
  }
  const speed = (
    <SegmentedControl
      label="Speed"
      options={speeds}
      size="sm"
      fullWidth={false}
      value={String(clock.speed)}
      onChange={(value) => clock.setSpeed(Number(value))}
    />
  )
  return {
    picture: nothing,
    tint,
    moving,
    running: active && clock.running,
    floor: active && following && where && view !== 'stacked' ? where.storey : undefined,
    onFloor: () => setFollowing(false),
    legend: {
      title: 'Staff (simulated)',
      entries: [
        ...people
          .filter(({ id }) => !chosen || id === chosen)
          .map(({ id, role, colour }) => ({ id: 'staff-' + id, label: role, colour, symbol: 'point' as const })),
        ...(visited.length
          ? [
              {
                id: 'staff-visited',
                label: 'Rooms visited',
                colour: visitedFill[dark ? 'dark' : 'light'],
                symbol: 'area' as const,
              },
            ]
          : []),
        ...(alerted === undefined
          ? []
          : [{ id: 'staff-alert', label: 'Way since the alert', colour: alarm, symbol: 'line' as const }]),
      ],
    },
    onPress(press) {
      if ('mark' in press) choose(press.mark === chosen ? undefined : press.mark)
    },
    panel: person ? (
      <>
        <LiveDetail
          title={person.role}
          subtitle={
            where?.climb
              ? `Between ${storeyName(where.storey)} and ${storeyName(where.climb.storey)}`
              : where && `${storeyName(where.storey)} · ${where.stop ? 'in' : 'near'} ${near?.number ?? near?.name}`
          }
          colour={alerted === undefined ? person.colour : alarm}
          facts={[
            ['Rooms visited', `${visitedBy(person.track, at).length} of ${person.track.stops.length}`],
            ...(alerted === undefined
              ? []
              : [['Alert raised', minutesText(Math.max(0, at - alerted)) + ' ago'] as const]),
          ]}
          onClose={() => choose(undefined)}
        >
          <PlaybackControls
            mode="continuous"
            value={at}
            max={person.track.seconds}
            onValueChange={(value) => {
              if (alerted !== undefined && value < alerted) setAlert(undefined)
              // The whole clock moves, so everyone is where they were then.
              const turn = person.track.seconds
              clock.seek((((value - person.ahead) % turn) + turn) % turn)
            }}
            playing={clock.running}
            onPlayingChange={clock.run}
            formatValue={minutesText}
            seekLabel="Time in the round"
            label="Round"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            {speed}
            {alerted === undefined ? (
              <Button size="sm" variant="outline" onClick={() => setAlert({ id: person.id, at })}>
                <Siren /> Raise alert
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={() => setAlert(undefined)}>
                <Undo2 /> End alert
              </Button>
            )}
          </div>
          <ToggleRow active={history} tone="primary" label="Show the way taken" onClick={() => setHistory(!history)} />
        </LiveDetail>
        <ListHeader count={visited.length} noun={['room visited', 'rooms visited']} />
        {[...visited].reverse().map(({ place, from }) => (
          <ResultRow
            key={place.storey + place.key + from}
            title={`${place.number ?? ''} ${place.name}`.trim()}
            subtitle={storeyName(place.storey)}
            trailing={minutesText(from)}
          />
        ))}
      </>
    ) : (
      <>
        <SidebarSection>
          <div className="flex items-center justify-between gap-2">
            <Button size="sm" variant="outline" onClick={() => clock.run(!clock.running)}>
              {clock.running ? 'Pause' : 'Play'}
            </Button>
            {speed}
          </div>
        </SidebarSection>
        <ListHeader count={people.length} noun={['person', 'people']} />
        {people.map(({ id, role, colour, track, ahead }) => {
          const { storey, climb } = whereAt(track, timeOf(track, ahead, clock.shown))
          return (
            <ResultRow
              key={id}
              title={role}
              subtitle={climb ? 'Changing floor' : storeyName(storey)}
              dotColor={colour}
              onClick={() => choose(id)}
            />
          )
        })}
      </>
    ),
  }
}
