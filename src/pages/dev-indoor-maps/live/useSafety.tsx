import { useCallback, useEffect, useMemo, useState } from 'react'
import { Flame, UserRound, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { ListHeader, ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { notAsked } from '@/lib/state/reads'
import { useRead } from '@/lib/state/web/hooks'
import type { CampusMark, MarkKind } from '../campusMarks'
import type { CampusStats, Nearest, StatPlace, StatPoint, StatProfile } from '../campusStatsTypes'
import { climbText, closestRoom, exitNote, metresText, placeName, profileName, timeText } from '../campusStatsView'
import { storeyName, type Storey } from '../mapFloors'
import { marksAtom } from '../state/web'
import { passes, ringOf, waysOut, within, type Incident } from './incident'
import type { LiveBuilding } from './buildings'
import type { Story } from './scenario'
import { kitOf, type KitKind } from './simulate'
import { alarm, safe, youColour } from './liveColours'
import type { LiveIcon } from './liveIcons'
import type { LiveMark } from './livePaint'
import type { LiveContext, LiveMode } from './modes'
import { trackOf, whereAt, type Track } from './tracks'
import { useLiveClock } from './useLiveClock'

const noMarks = notAsked<CampusMark[], Error>('indoor-maps:live-marks-idle')
const RADIUS = 14
/** Made up: our map records neither. */
const madeUp: { kind: KitKind; label: string; icon: LiveIcon; colour: string }[] = [
  { kind: 'extinguisher', label: 'Extinguisher', icon: 'extinguisher', colour: '#b3361f' },
  { kind: 'standpipe', label: 'Standpipe', icon: 'standpipe', colour: '#2c6bb0' },
]
const tools = [
  { value: 'you', label: 'You', icon: UserRound },
  { value: 'incident', label: 'Incident', icon: Flame },
] as const
const profiles = [
  { value: 'walk', label: profileName.walk },
  { value: 'nosteps', label: profileName.nosteps },
] as const
/** The safety equipment our own map records indoors, by its kinds there. */
const equipment: { kind: MarkKind; label: string; icon: LiveIcon; colour: string }[] = [
  { kind: 'aed', label: 'AED', icon: 'aed', colour: '#b0274f' },
  { kind: 'naloxone', label: 'Naloxone kit', icon: 'naloxone', colour: '#6d3fa8' },
  { kind: 'emergency-exit', label: 'Emergency exit', icon: 'exit', colour: '#1a7a4c' },
]

interface Responder {
  id: string
  name: string
  icon: LiveIcon
  colour: string
  track: Track
  via?: string
}
/** Who comes, from where: two crews by the closest doors, and a first aider by way of the closest AED. */
function respondersTo(
  stats: CampusStats,
  { floors }: LiveBuilding,
  incident: Incident,
  marks: readonly CampusMark[],
): Responder[] {
  const goal = stats.closest(incident, 'walk')?.place
  if (!goal) return []
  const from = (start: StatPlace, stops: readonly StatPlace[]) => {
    const walks = []
    let last = start
    for (const to of stops) {
      const walk = stats.walk(last, to, 'walk')
      if (!walk) return undefined
      if (walk.line.length) walks.push({ walk, to, stay: to === goal ? 0 : 12 })
      last = to
    }
    return walks.length ? trackOf(start, walks) : undefined
  }
  const doors = stats.nearest(goal, 'exit', 'walk', 2) ?? []
  const found: (Omit<Responder, 'track'> & { track?: Track })[] = doors.map(({ place }, i) => ({
    id: 'crew-' + (i + 1),
    name: i ? 'Campus security' : 'Fire crew',
    icon: i ? 'shield' : 'flame',
    colour: i ? '#1f4fa3' : '#a63a00',
    track: from(place, [goal]),
    via: placeName(place),
  }))
  const kits = marks
    .filter((mark) => mark.kind === 'aed' && floors.includes(mark.floor as Storey))
    .flatMap((mark) => stats.closest({ storey: mark.floor as Storey, at: mark.at }, 'walk')?.place ?? [])
  const aider = stats.rooms.find(
    (room) => /nurse|first aid|security|reception|physio/i.test(room.name) && floors.includes(room.storey),
  )
  if (aider && kits.length)
    found.push({
      id: 'aider',
      name: 'First aider',
      icon: 'first-aid',
      colour: '#0b7f86',
      track: from(aider, [kits[0], goal]),
      via: 'the AED near ' + (kits[0].number ?? kits[0].name),
    })
  return found.flatMap(({ track, ...unit }) => (track ? [{ ...unit, track }] : []))
}

/** Ways out from anywhere, round an incident where there is one, and who comes to it. */
export function useSafety({ active, stats, network, building, story, view, floor, lookAt }: LiveContext): LiveMode {
  const marks = useRead(active ? marksAtom : noMarks).data
  const [tool, setTool] = useState<'you' | 'incident'>('you')
  const [profile, setProfile] = useState<StatProfile>('walk')
  const [put, setYou] = useState<StatPoint>()
  /** An incident put down or cleared by hand. It is for one building and scenario: another starts with its own. */
  const [placed, setPlaced] = useState<{ story: Story; incident?: Incident }>()
  // A place in another building is not one here.
  const here = ({ storey }: StatPoint) => building.floors.includes(storey)
  const you = useMemo((): StatPoint => {
    if (put && building.floors.includes(put.storey)) return put
    const rooms = [...stats.rooms, ...stats.targets('washroom')].filter(({ storey }) =>
      building.floors.includes(storey),
    )
    const { storey, at } =
      rooms.find((r) => r.storey === building.start && /lecture|weight/i.test(r.name)) ??
      rooms.find((r) => r.storey === building.start) ??
      rooms[0]
    return { storey, at }
  }, [put, stats, building])
  const radius = Math.min(RADIUS, building.reach / 4)
  const incident = useMemo((): Incident | undefined => {
    if (placed?.story === story) return placed.incident
    const { id, place } = story
    return id === 'fire' && place ? { storey: place.storey, at: place.at, radius } : undefined
  }, [placed, story, radius])
  const [choice, setChoice] = useState(0)
  const [off, setOff] = useState<ReadonlySet<MarkKind | KitKind>>(new Set(['naloxone']))
  const mock = useMemo(
    () => (active ? building.floors.flatMap((storey) => kitOf(stats, storey)) : []),
    [active, stats, building],
  )
  const [missed, setMissed] = useState(false)
  const clock = useLiveClock(active && !!incident, 10)
  const { now, seek } = clock
  // Whoever comes sets out when it happens.
  useEffect(() => seek(0), [incident, seek])
  const around = useMemo(() => (incident ? network.around(incident) : undefined), [network, incident])
  const out = useMemo(() => waysOut(stats, around, you, incident, profile), [stats, around, you, incident, profile])
  const units = useMemo(
    () => (incident ? respondersTo(stats, building, incident, marks ?? []) : []),
    [stats, building, incident, marks],
  )
  const way: Nearest | undefined = out?.ways[choice] ?? out?.ways[0]
  const nearYou = closestRoom(stats.rooms, you.storey, you.at)
  const nearFire = incident && closestRoom(stats.rooms, incident.storey, incident.at)
  const toIt = incident && within(incident, you)

  const picture = useMemo(() => {
    const kit = (marks ?? []).flatMap((mark): LiveMark[] => {
      const kind = equipment.find((e) => e.kind === mark.kind)
      if (!kind || off.has(mark.kind) || mark.floor === 'outdoors') return []
      return [{ id: 'kit/' + mark.id, storey: mark.floor, at: mark.at, icon: kind.icon, colour: kind.colour }]
    })
    const pretend = mock.flatMap((one): LiveMark[] => {
      const { icon, colour } = madeUp.find((e) => e.kind === one.kind)!
      return off.has(one.kind)
        ? []
        : [{ id: 'kit/' + one.id, storey: one.storey, at: one.at, icon, colour, small: true }]
    })
    return {
      areas: incident ? [{ storey: incident.storey, ring: ringOf(incident), colour: alarm }] : [],
      lines: [
        ...(out?.usual ? [{ line: out.usual.line, colour: '#8b979d', width: 3, dash: true }] : []),
        ...(way ? [{ line: way.line, colour: safe, width: 6 }] : []),
      ],
      marks: [
        ...pretend,
        ...kit,
        ...(way?.line.length
          ? [
              {
                id: 'way-out',
                storey: way.line.at(-1)!.storey,
                at: way.line.at(-1)!.points.at(-1)!,
                icon: 'exit' as const,
                colour: safe,
                label: 'Way out',
                chosen: true,
              },
            ]
          : []),
        ...(incident
          ? [
              {
                id: 'incident',
                storey: incident.storey,
                at: incident.at,
                icon: 'flame' as const,
                colour: alarm,
                label: 'Incident',
                chosen: true,
              },
            ]
          : []),
        { id: 'you', storey: you.storey, at: you.at, icon: 'person', colour: youColour, label: 'You', chosen: true },
      ] satisfies LiveMark[],
    }
  }, [marks, mock, off, incident, out, way, you])
  const moving = useCallback(
    () => ({
      marks: units.map(({ id, name, icon, colour, track }) => {
        const { storey, at, climb } = whereAt(track, Math.min(now(), track.seconds - 0.01))
        return { id, storey, at, climb, icon, colour, label: name }
      }),
    }),
    [units, now],
  )
  const toggle = (kind: MarkKind | KitKind) => {
    const next = new Set(off)
    if (!next.delete(kind)) next.add(kind)
    setOff(next)
  }
  const arrived = units.every(({ track }) => clock.shown >= track.seconds)

  return {
    picture,
    moving: incident ? moving : undefined,
    running: active && !!incident && clock.running && !arrived,
    legend: {
      title: 'Safety (simulated)',
      entries: [
        { id: 'safety-way', label: 'Way out', colour: safe, symbol: 'line' },
        ...(out?.usual
          ? [{ id: 'safety-usual', label: 'Usual way, blocked', colour: '#8b979d', symbol: 'dash' as const }]
          : []),
        ...(incident ? [{ id: 'safety-incident', label: 'Incident', colour: alarm, symbol: 'area' as const }] : []),
        ...equipment
          .filter(
            ({ kind }) =>
              !off.has(kind) && marks?.some((m) => m.kind === kind && building.floors.includes(m.floor as Storey)),
          )
          .map(({ kind, label, colour }) => ({ id: 'safety-' + kind, label, colour, symbol: 'point' as const })),
        ...madeUp
          .filter(({ kind }) => !off.has(kind))
          .map(({ kind, label, colour }) => ({
            id: 'safety-' + kind,
            label: label + ', made up',
            colour,
            symbol: 'point' as const,
          })),
      ],
    },
    placing: true,
    onPress(press) {
      if (!('point' in press) || !here(press.point)) return
      const { point } = press
      if (!stats.closest(point, 'walk')) return setMissed(true)
      setMissed(false)
      setChoice(0)
      if (tool === 'you') return setYou(point)
      setPlaced({ story, incident: { ...point, radius } })
      clock.run(true)
    },
    panel: (
      <>
        <SidebarSection className="space-y-3">
          <SegmentedControl label="Press the map to place" options={tools} value={tool} onChange={setTool} />
          <p className="text-xs text-muted-foreground">
            {missed
              ? 'No walk is mapped from there. Press a room or a hallway.'
              : tool === 'you'
                ? 'Press the map where you are.'
                : 'Press the map where the incident is.'}
          </p>
          {incident && (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="min-w-0 truncate">
                Incident near {nearFire?.number ?? 'a hallway'}, {storeyName(incident.storey)}
              </span>
              <Button size="xs" variant="outline" onClick={() => setPlaced({ story })}>
                <X /> Clear
              </Button>
            </div>
          )}
        </SidebarSection>
        <SidebarSection
          title={`Ways out from ${nearYou?.number ?? storeyName(you.storey)}`}
          subtitle={storeyName(you.storey)}
          className="space-y-3"
        >
          <SegmentedControl label="Route" options={profiles} value={profile} onChange={setProfile} />
          {toIt && (
            <InlineAlert tone="error" title="You are inside the incident area">
              Leave it first. No way out here avoids it.
            </InlineAlert>
          )}
          {out?.usual && way && (
            <InlineAlert tone="warning">
              The closest way out goes through the incident. This one is{' '}
              {metresText(Math.max(0, way.metres - out.usual.metres))} longer.
            </InlineAlert>
          )}
          {out && !out.ways.length && (
            <InlineAlert tone="error" title="No mapped way out avoids the incident">
              Follow the posted exit signs.
            </InlineAlert>
          )}
          {way && way.lifts > 0 && (
            <InlineAlert tone="warning">
              This way rides a lift, which must not be used in a fire. Few of the stairs are on our walking network.
            </InlineAlert>
          )}
          <p className="text-xs text-muted-foreground">{exitNote}</p>
        </SidebarSection>
        {out?.ways.map((nearest, i) => (
          <ResultRow
            key={nearest.place.key + nearest.place.at}
            title={placeName(nearest.place)}
            subtitle={[storeyName(nearest.place.storey), climbText(nearest)].filter(Boolean).join(' · ')}
            meta={incident && toIt && passes(incident, nearest) ? 'Through the incident' : undefined}
            trailing={metresText(nearest.metres)}
            dotColor={nearest === way ? safe : '#b4bec3'}
            selected={nearest === way}
            onClick={() => {
              setChoice(i)
              const last = nearest.line.at(-1)
              if (last) lookAt({ storey: last.storey, points: last.points })
            }}
          />
        ))}
        {incident && units.length > 0 && (
          <>
            <ListHeader count={units.length} noun={['responder', 'responders']} />
            {units.map(({ id, name, colour, track, via }) => {
              const left = track.seconds - clock.shown
              return (
                <ResultRow
                  key={id}
                  title={name}
                  subtitle={'By ' + via}
                  dotColor={colour}
                  trailing={left <= 0 ? 'There' : timeText(left)}
                  onClick={() => {
                    const { storey, at } = whereAt(track, Math.min(clock.shown, track.seconds - 0.01))
                    lookAt({ storey, points: [at] })
                  }}
                />
              )
            })}
            <div className="flex gap-2 px-4 py-3">
              <Button size="sm" variant="outline" onClick={() => clock.run(!clock.running)} disabled={arrived}>
                {clock.running ? 'Pause' : 'Play'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  seek(0)
                  clock.run(true)
                }}
              >
                Start again
              </Button>
            </div>
          </>
        )}
        <SidebarSection title="Equipment on our map">
          <div className="space-y-2">
            {equipment.map(({ kind, label, colour }) => {
              const here = (marks ?? []).filter(
                (m) =>
                  m.kind === kind &&
                  (view === 'stacked' ? building.floors.includes(m.floor as Storey) : m.floor === floor),
              )
              return (
                <ToggleRow
                  key={kind}
                  tone="primary"
                  active={!off.has(kind)}
                  label={label}
                  leading={<span className="size-2.5 rounded-full" style={{ backgroundColor: colour }} />}
                  trailing={marks && here.length}
                  onClick={() => toggle(kind)}
                />
              )
            })}
          </div>
        </SidebarSection>
        <SidebarSection
          title="Made-up equipment"
          subtitle="Our map records neither. These are not where real ones are."
        >
          <div className="space-y-2">
            {madeUp.map(({ kind, label, colour }) => (
              <ToggleRow
                key={kind}
                tone="primary"
                active={!off.has(kind)}
                label={label}
                leading={<span className="size-2.5 rounded-full" style={{ backgroundColor: colour }} />}
                trailing={mock.filter((m) => m.kind === kind && (view === 'stacked' || m.storey === floor)).length}
                onClick={() => toggle(kind)}
              />
            ))}
          </div>
        </SidebarSection>
      </>
    ),
  }
}
