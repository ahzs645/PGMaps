import { useCallback, useMemo, useState } from 'react'
import type { SkiRoute, Vec2 } from '@hart-ski-hill'
import { ELEVATION_HYSTERESIS_METRES, routeTravelTime, type RouteTravelTime } from '@/lib/routeTools/profile'
import type { WinterHill } from './winterHill'

export type RouteEnd = 'start' | 'finish'
/** An end is one of the hill's places, or a point picked on the map. */
export interface RoutePoint {
  place: string | null
  label: string
  point: Vec2
}

/** Less than this apart, the two ends are the same spot. */
const SAME_SPOT_M = 1.5

/** A route that climbs less than this needs no skins: the lifts' own time says all there is. */
export const TOURING_LEAST_ASCENT_M = 20

/**
 * The router's profile in the shared route tools' terms (`docs/route-tools.md`), for the chart
 * (`RouteProfileChart`) and the travel time (`routeTravelTime`). The chart is labelled with the
 * route's own length (`SkiRoute.lengthM`) when given.
 */
export function routeToolsProfile(
  profile: SkiRoute['profile'],
  lengthMetres = profile[profile.length - 1]?.distanceM ?? 0,
) {
  return {
    distances: profile.map((p) => p.distanceM),
    elevations: profile.map((p) => p.elevation),
    lengthMetres,
    hysteresisMetres: ELEVATION_HYSTERESIS_METRES,
  }
}

/**
 * The time to travel a planned route under one's own power, by the Munter method: the shared ski
 * tour (`routeTravelTime(profile, 'ski-tour')`), every climb skinned, lift lines included, and every
 * descent skied, over the route's own terrain profile. Null for a route that hardly climbs, where the
 * planner's lift-served time is the one that means something. An estimate without breaks, route
 * finding or conditions.
 */
export function touringEstimate(profile: SkiRoute['profile']): RouteTravelTime | null {
  const estimate = routeTravelTime(routeToolsProfile(profile), 'ski-tour')
  return estimate.ascentMeters >= TOURING_LEAST_ASCENT_M ? estimate : null
}

/** A way across the hill by run and lift. It starts as the summit to the base, and is only worked out once opened. */
export function useRoutePlan(winter: WinterHill | null, open: boolean, setOpen: (open: boolean) => void) {
  const [ends, setEnds] = useState<Partial<Record<RouteEnd, RoutePoint>>>({})
  const [picking, setPicking] = useState<RouteEnd | null>(null)

  const place = useCallback(
    (id: string): RoutePoint | null => {
      const found = winter?.places.find((p) => p.id === id)
      return found ? { place: found.id, label: found.label, point: found.point } : null
    },
    [winter],
  )
  const start = ends.start ?? place('hill:summit')
  const finish = ends.finish ?? place('hill:base')

  const { route, problem } = useMemo<{ route: SkiRoute | null; problem: string | null }>(() => {
    if (!open || !winter || !start || !finish) return { route: null, problem: null }
    if (Math.hypot(finish.point.x - start.point.x, finish.point.z - start.point.z) < SAME_SPOT_M)
      return { route: null, problem: 'The start and finish are the same place.' }
    const found = winter.plan(start.point, finish.point)
    return { route: found, problem: found ? null : 'No run or lift joins these. Try a point nearer to one.' }
  }, [open, winter, start, finish])

  const setEnd = useCallback((end: RouteEnd, at: RoutePoint) => setEnds((now) => ({ ...now, [end]: at })), [])
  return {
    open,
    toggle: () => {
      setOpen(!open)
      setPicking(null)
    },
    start,
    finish,
    route,
    problem,
    picking,
    setPicking,
    choose: (end: RouteEnd, id: string) => {
      const chosen = place(id)
      if (chosen) setEnd(end, chosen)
      setPicking(null)
    },
    pick: (longitude: number, latitude: number) => {
      if (!picking || !winter) return
      const point = winter.hill.terrain.clampToExtent(winter.pointAt(longitude, latitude), 2)
      setEnd(picking, { place: null, label: 'Point on the map', point })
      setPicking(null)
    },
    swap: () => {
      if (start && finish) setEnds({ start: finish, finish: start })
      setPicking(null)
    },
  }
}

export type RoutePlan = ReturnType<typeof useRoutePlan>
