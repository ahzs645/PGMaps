/**
 * Works a trip's legs out one after another, at a pace a person can follow: the search spreads along
 * the roads, the ways it found are laid out, their grades are read, and the best one is rated. The
 * arithmetic for a leg takes a few milliseconds; the rest is shown time, skipped when the viewer asks
 * for reduced motion or the page is in the background, and a leg once solved is never searched again.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  nearestRoadNode,
  roadRoutes,
  roadSearchWave,
  type NetworkWave,
  type RoadNetwork,
} from '@pgmaps/geo-toolkit/calculations'
import { arcSeconds, planRoute, type PlannedRoute, type Vehicle } from '@/lib/tripPlanner/roads'
import { legKey, type Trip, type TripStop } from '@/lib/tripPlanner/trip'

/** How long the search takes to spread to the best route, on screen. */
export const SEARCH_MS = 2100
const CANDIDATES_MS = 450
const CHECK_MS = 900
/** A finished route stands on its own this long before the next search. */
const REST_MS = 700
/** A stop further than this from any road the network holds cannot be driven to. */
export const FARTHEST_ROAD_KM = 12

export interface SolvedLeg {
  key: string
  /** The best first; empty when there is no way through. */
  routes: PlannedRoute[]
  wave: NetworkWave | null
  problem?: string
}
export type LegPhase = 'waiting' | 'searching' | 'found' | 'checking' | 'done'
export interface PlannedLeg {
  key: string
  from: TripStop
  to: TripStop
  phase: LegPhase
  /** 0 to 1 while checking. */
  progress: number
  solved: SolvedLeg | null
  /** The route taken, once there is one. */
  route: PlannedRoute | null
  chosen: number
}

export function solveLeg(
  network: RoadNetwork,
  seconds: Float64Array,
  vehicle: Vehicle,
  from: TripStop,
  to: TripStop,
): SolvedLeg {
  const key = legKey(from, to, vehicle.id)
  const nothing = (problem: string): SolvedLeg => ({ key, routes: [], wave: null, problem })
  const start = nearestRoadNode(network, [from.longitude, from.latitude])
  const end = nearestRoadNode(network, [to.longitude, to.latitude])
  if (!start || start.distanceKm > FARTHEST_ROAD_KM) return nothing(`No main road near ${from.name}`)
  if (!end || end.distanceKm > FARTHEST_ROAD_KM) return nothing(`No main road near ${to.name}`)
  if (start.node === end.node) return nothing('The same place')
  const cost = (arc: number) => seconds[arc]
  const search = roadRoutes(network, start.node, end.node, cost)
  if (!search.routes.length) return nothing('No road between them')
  return {
    key,
    routes: search.routes.map(({ arcs }) => planRoute(network, arcs, seconds, vehicle)),
    wave: roadSearchWave(network, search, cost),
  }
}

export function useTripPlan(network: RoadNetwork | null, trip: Trip, vehicle: Vehicle, { calm }: { calm: boolean }) {
  const seconds = useMemo(() => (network ? arcSeconds(network, vehicle) : null), [network, vehicle])
  const cache = useRef(new Map<string, SolvedLeg>())
  // Bumped when a leg is finished or the search is played again: the cache itself is not state.
  const [done, setDone] = useState<ReadonlySet<string>>(new Set())
  const [chosen, setChosen] = useState<ReadonlyMap<string, number>>(new Map())
  const [active, setActive] = useState<{ solved: SolvedLeg; phase: LegPhase; progress: number } | null>(null)

  const keys = useMemo(
    () => trip.stops.slice(1).map((to, i) => legKey(trip.stops[i], to, vehicle.id)),
    [trip.stops, vehicle.id],
  )
  const nextIndex = network ? keys.findIndex((key) => !done.has(key)) : -1
  const nextKey = nextIndex < 0 ? null : keys[nextIndex]
  const stops = useRef(trip.stops)
  useEffect(() => {
    stops.current = trip.stops
  })

  useEffect(() => {
    if (!network || !seconds || nextKey === null) return
    const index = nextIndex
    let timers: ReturnType<typeof setTimeout>[] = []
    const [from, to] = [stops.current[index], stops.current[index + 1]]
    const solved = cache.current.get(nextKey) ?? solveLeg(network, seconds, vehicle, from, to)
    cache.current.set(nextKey, solved)
    const finish = () => {
      setActive(null)
      setDone((before) => new Set(before).add(nextKey))
    }
    const quick = calm || document.hidden || !solved.routes.length
    if (quick) {
      timers.push(setTimeout(finish, 0))
      return () => timers.forEach(clearTimeout)
    }
    const at = (ms: number, run: () => void) => timers.push(setTimeout(run, ms))
    const step = (phase: LegPhase, progress = 0) => setActive({ solved, phase, progress })
    // A trip changed part way leaves no half-played leg behind.
    at(0, () => setActive(null))
    at(REST_MS, () => step('searching'))
    const found = REST_MS + SEARCH_MS
    at(found, () => step('found'))
    for (let part = 0; part <= 6; part++)
      at(found + CANDIDATES_MS + (CHECK_MS * part) / 6, () => step('checking', part / 6))
    at(found + CANDIDATES_MS + CHECK_MS + 80, finish)
    return () => {
      timers.forEach(clearTimeout)
      timers = []
    }
    // `nextIndex` follows `nextKey`; a renamed or re-dated stop does not start the leg again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network, seconds, nextKey, calm, vehicle])

  const legs = useMemo(
    () =>
      trip.stops.slice(1).map((to, i): PlannedLeg => {
        const key = keys[i]
        const running = active?.solved.key === key ? active : null
        const solved = running?.solved ?? (done.has(key) ? (cache.current.get(key) ?? null) : null)
        const pick = Math.min(chosen.get(key) ?? 0, Math.max(0, (solved?.routes.length ?? 1) - 1))
        return {
          key,
          from: trip.stops[i],
          to,
          phase: running?.phase ?? (done.has(key) ? 'done' : 'waiting'),
          progress: running?.progress ?? 0,
          solved,
          chosen: pick,
          route: solved?.routes[pick] ?? null,
        }
      }),
    [trip.stops, keys, active, done, chosen],
  )

  const choose = useCallback((key: string, index: number) => {
    setChosen((before) => new Map(before).set(key, index))
  }, [])
  /** Play every search again. */
  const replay = useCallback(() => {
    setActive(null)
    setDone(new Set())
  }, [])
  /** Finish at once: every leg solved with nothing played. */
  const skip = useCallback(() => {
    if (!network || !seconds) return
    keys.forEach((key, i) => {
      if (!cache.current.has(key))
        cache.current.set(key, solveLeg(network, seconds, vehicle, trip.stops[i], trip.stops[i + 1]))
    })
    setActive(null)
    setDone((before) => new Set([...before, ...keys]))
  }, [network, seconds, keys, vehicle, trip.stops])

  return { legs, active, solving: nextKey !== null, choose, replay, skip }
}
