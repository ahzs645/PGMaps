import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { notAsked } from '@/lib/state/reads'
import { useRead } from '@/lib/state/web/hooks'
import type { FigureTarget, StatScope, StatsLink, StatStart } from './campusStatsLink'
import type { CampusStats, Nearest, StatPlace, StatPoint, StatProfile, StatTarget, StatWalk } from './campusStatsTypes'
import { statTargets } from './campusStatsTypes'
import { closestRoom, distanceClasses, metresText, roomTint, spreadOf, timeText, walkFloors } from './campusStatsView'
import type { Storey } from './mapFloors'
import { campusStatsAtom } from './state/stats'
import { stepMapAtom } from './state/web'
import type { StepMap } from './stepMap'
import { useDark } from './useDark'
import type { XY } from './walking'

const idle = notAsked<CampusStats, Error>('indoor-maps:stats-idle')
const noMap = notAsked<StepMap, Error>('indoor-maps:step-map-idle')
const kinds = Object.keys(statTargets) as StatTarget[]
/** The closest, and two others to compare it with. */
const CHOICES = 3

/** Where a person is standing: a room, or any point of a corridor beside one. */
export interface Standing extends StatPoint {
  room?: StatPlace
  /** The nearest listed room, which names a corridor and can start directions. */
  near?: StatPlace
}
export type ShownWalk = StatWalk & { from: StatPlace | Standing; to: StatPlace }

/**
 * The walking distances on the map: the closest places from one spot, the longest indoor walk when a
 * link asks for it, and the rooms coloured by distance. Reads nothing until open.
 */
export function useCampusStats(
  open: boolean,
  start: StatsLink | undefined,
  /** Moves the map to part of a floor. */
  reveal: (storey: Storey, points: XY[]) => void,
) {
  const { data: stats, error, retry } = useRead(open ? campusStatsAtom : idle)
  // Only for how the line is drawn. Without it the walk is shown along the middle of each hallway.
  const { data: map } = useRead(open ? stepMapAtom : noMap)
  const dark = useDark()
  const [profile, setProfile] = useState<StatProfile>(start?.profile ?? 'walk')
  const [from, setFrom] = useState<StatStart | undefined>(start?.from)
  const [kind, setKind] = useState<StatTarget>(start?.nearest ?? 'washroom')
  const [choice, setChoice] = useState(0)
  const [colour, setColour] = useState<FigureTarget | undefined>(start?.colour)
  // What a link from the figures points at, until a person chooses a place.
  const [shown, setShown] = useState<{ longest?: boolean; scope?: StatScope }>({
    longest: start?.longest,
    scope: start?.scope,
  })

  const standing = useMemo<Standing | undefined>(() => {
    if (!from) return undefined
    const { storey, key, at } = from
    const same = (r: StatPlace) => r.key === key && r.storey === storey
    const room = key ? (stats?.rooms.find(same) ?? stats?.others.find(same)) : undefined
    if (room) return { storey, at: room.at, room }
    return at && { storey, at, near: stats && closestRoom(stats.rooms, storey, at) }
  }, [from, stats])
  const nearby = useMemo(
    () =>
      open && stats && standing
        ? new Map(
            kinds.map((k): [StatTarget, Nearest[] | undefined] => [k, stats.nearest(standing, k, profile, CHOICES)]),
          )
        : undefined,
    [open, stats, standing, profile],
  )
  const longest = useMemo(
    () => (open && !from && shown.longest ? stats?.furthest(profile, shown.scope) : undefined),
    [open, from, shown, stats, profile],
  )
  const walk = useMemo<ShownWalk | undefined>(() => {
    const found = nearby?.get(kind)?.[choice]
    return found && standing ? { ...found, from: standing.room ?? standing, to: found.place } : longest
  }, [nearby, kind, choice, standing, longest])
  const trip = useMemo(() => (walk?.line.length ? { floors: walkFloors(walk, map) } : undefined), [walk, map])

  const rows = useMemo(
    () => (open && colour ? stats?.field(colour, profile) : undefined),
    [open, colour, stats, profile],
  )
  const spread = useMemo(() => rows && spreadOf(rows), [rows])
  const classes = useMemo(() => spread && distanceClasses(spread.p90 || 0, dark), [spread, dark])
  const tint = useMemo(() => rows && classes && roomTint(rows, classes), [rows, classes])

  /** The floor a walk starts on. Its label there leads to the next one. */
  function follow({ line }: StatWalk) {
    const storey = line[0]?.storey
    if (storey)
      reveal(
        storey,
        line.filter((s) => s.storey === storey).flatMap((s) => s.points.map(([x, z]): XY => [x, z])),
      )
  }
  const opened = useRef(!start)
  const arrive = useEffectEvent((all: CampusStats) => {
    if (opened.current) return
    opened.current = true
    if (walk?.line.length) return follow(walk)
    if (standing) return reveal(standing.storey, [standing.at])
    const { building, storey } = shown.scope ?? {}
    if (!building) return
    const inside = all.rooms.filter((r) => r.building === building)
    const floor = storey ?? inside[0]?.storey
    const points = inside.filter((r) => r.storey === floor).map((r) => r.at)
    if (points.length) reveal(floor, points)
  })
  useEffect(() => {
    if (stats) arrive(stats)
  }, [stats])

  const link = useMemo<StatsLink>(
    () => ({ profile, from, nearest: kind, colour, ...(from ? undefined : shown) }),
    [profile, from, kind, colour, shown],
  )
  return {
    link,
    loading: open && !stats && !error,
    error,
    retry,
    profile,
    setProfile(next: StatProfile) {
      setProfile(next)
      setChoice(0)
    },
    /** The place asked for, before the figures arrive to name it. */
    asked: !!from,
    standing,
    stand(next?: StatStart) {
      setFrom(next)
      setChoice(0)
      setShown({})
    },
    nearby,
    kind,
    choice,
    choose(nextKind: StatTarget, next = 0) {
      setKind(nextKind)
      setChoice(next)
      const found = nearby?.get(nextKind)?.[next]
      if (found) follow(found)
    },
    longest,
    closeLongest: () => setShown({}),
    colour,
    setColour,
    missed: spread?.missed,
    classes,
    tint,
    walk,
    trip,
    /** For the phone's closed sheet. */
    summary: walk
      ? `${longest ? 'Furthest walk' : statTargets[kind]} · ${metresText(walk.metres)} · ${timeText(walk.seconds)}`
      : undefined,
  }
}
export type StatsView = ReturnType<typeof useCampusStats>
