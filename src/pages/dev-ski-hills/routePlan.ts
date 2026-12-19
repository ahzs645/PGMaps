import { useCallback, useMemo, useState } from 'react'
import { profileTravelTime, type ProfileTravelTime, type TravelActivity } from '@pgmaps/geo-toolkit/calculations'
import type { SkiRoute, Vec2 } from '@hart-ski-hill'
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

/** Heights at equal steps along the route, as `TrailProfile` takes them. */
export function evenHeights(profile: readonly { distanceM: number; elevation: number }[], count = 80): number[] {
  if (profile.length < 2) return profile.map((p) => p.elevation)
  const total = profile[profile.length - 1].distanceM
  let next = 1
  return Array.from({ length: count + 1 }, (_, i) => {
    const at = (total * i) / count
    while (next < profile.length - 1 && profile[next].distanceM < at) next++
    const [a, b] = [profile[next - 1], profile[next]]
    const span = b.distanceM - a.distanceM
    const share = span > 0 ? Math.min(1, Math.max(0, (at - a.distanceM) / span)) : 1
    return a.elevation + (b.elevation - a.elevation) * share
  })
}

/** Steeper down than this (rise over run) is skied; level ground and every climb are skinned. */
export const TOURING_DESCENT_GRADIENT = -0.05
/** A route that climbs less than this needs no skins: the lifts' own time says all there is. */
export const TOURING_LEAST_ASCENT_M = 20

/** How a stretch of a route is travelled under one's own power: skinning up and across, skiing down. */
export const touringActivity = (gradient: number): TravelActivity =>
  gradient < TOURING_DESCENT_GRADIENT ? 'ski-descent' : 'ski-tour'

/**
 * The time to travel a planned route under one's own power, by the Munter method (the toolkit's
 * `profileTravelTime`): every climb skinned, lift lines included, and every descent skied, over the
 * route's own terrain profile. Null for a route that hardly climbs, where the planner's lift-served time
 * is the one that means something. An estimate without breaks, route finding or conditions.
 */
export function touringEstimate(
  profile: readonly { distanceM: number; elevation: number }[],
): ProfileTravelTime | null {
  const estimate = profileTravelTime(
    profile.map((p) => ({ distanceMeters: p.distanceM, elevationMeters: p.elevation })),
    touringActivity,
  )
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
