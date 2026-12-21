import { useCallback, useMemo, useState } from 'react'
import type { SkiRoute, Vec2 } from '@hart-ski-hill'
import { ELEVATION_HYSTERESIS_METRES, routeTravelTime, type RouteTravelTime } from '@/lib/routeTools/profile'
import type { GroundPoint } from '@/lib/geo/terrainFraming'
import type { WinterHill } from './joinWinterHill'
import { rise } from './skiHill'

const NOTHING: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
/** A planned way over the hill, and its ends whether or not a way joins them. */
export interface DrawnRoute {
  line: GroundPoint[]
  start: readonly [number, number] | null
  finish: readonly [number, number] | null
}

export function routeFeatures(route: DrawnRoute | null): [GeoJSON.GeoJSON, GeoJSON.GeoJSON] {
  if (!route) return [NOTHING, NOTHING]
  const end = (at: readonly [number, number] | null, label: string, color: string): GeoJSON.Feature[] =>
    at ? [{ type: 'Feature', properties: { label, color }, geometry: { type: 'Point', coordinates: [...at] } }] : []
  return [
    route.line.length > 1
      ? {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: route.line.map(([lng, lat]) => [lng, lat]) },
        }
      : NOTHING,
    {
      type: 'FeatureCollection',
      features: [...end(route.finish, 'F', '#be123c'), ...end(route.start, 'S', '#15803d')],
    },
  ]
}

export type RouteEnd = 'start' | 'finish'
export const ENDS: ReadonlyArray<{ id: RouteEnd; label: string }> = [
  { id: 'start', label: 'Start' },
  { id: 'finish', label: 'Finish' },
]
export const PICKED = 'picked'
export const minutes = (seconds: number) =>
  seconds < 90 ? `${Math.round(seconds)} s` : `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`

export const slopeText = (up: number) =>
  Math.abs(up) < 0.5 ? 'level' : `${rise(Math.abs(up))} ${up > 0 ? 'up' : 'down'}`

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
  const start = useMemo(() => ends.start ?? place('hill:summit'), [ends.start, place])
  const finish = useMemo(() => ends.finish ?? place('hill:base'), [ends.finish, place])
  const reset = useCallback(() => {
    setEnds({})
    setPicking(null)
  }, [])

  const { route, problem } = useMemo<{ route: SkiRoute | null; problem: string | null }>(() => {
    if (!open || !winter || !start || !finish) return { route: null, problem: null }
    if (Math.hypot(finish.point.x - start.point.x, finish.point.z - start.point.z) < SAME_SPOT_M)
      return { route: null, problem: 'The start and finish are the same place.' }
    const found = winter.plan(start.point, finish.point)
    return { route: found, problem: found ? null : 'No run or lift joins these. Try a point nearer to one.' }
  }, [open, winter, start, finish])

  const drawnRoute = useMemo<DrawnRoute | null>(() => {
    if (!open || !winter) return null
    const end = (at: typeof start): [number, number] | null => {
      if (!at) return null
      const [lng, lat] = winter.placeOf(at.point)
      return [lng, lat]
    }
    return { line: route?.geometry.map(winter.placeOf) ?? [], start: end(start), finish: end(finish) }
  }, [open, winter, route, start, finish])
  const setEnd = useCallback((end: RouteEnd, at: RoutePoint) => setEnds((now) => ({ ...now, [end]: at })), [])
  return {
    open,
    drawnRoute,
    reset,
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
