import { useCallback, useMemo, useState } from 'react'
import type { SkiRoute, Vec2 } from '@hart-ski-hill'
import { ELEVATION_HYSTERESIS_METRES, routeTravelTime, type RouteTravelTime } from '@/lib/routeTools/profile'
import type { GroundPoint } from '@/lib/geo/terrainFraming'
import type { WinterHill } from './joinWinterHill'
import { skiLine, shareSkiRoute, type SharedSkiRoute } from '@/lib/share/skiRoute'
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

/** Keep a disconnected start distinct from a reachable point farther down that run. */
export function routeAdvice(winter: WinterHill, start: RoutePoint, finish: RoutePoint, route: SkiRoute | null) {
  const base = winter.places.find((p) => p.id === 'hill:base')!
  const top = finish.place?.match(/^run:(.+):top$/)
  if (!route) {
    const entry = top && winter.reachableEntry(start.point, top[1])
    if (
      entry &&
      Math.hypot(entry.x - start.point.x, entry.z - start.point.z) >= SAME_SPOT_M &&
      winter.plan(start.point, entry)
    ) {
      const [, , elevation] = winter.placeOf(entry)
      return {
        message: 'No mapped access to this run’s top from the selected start. A lower section is reachable.',
        alternative: {
          place: null,
          point: entry,
          label: finish.label.replace(/ — top$/, '') + ' · ' + rise(elevation),
        },
      }
    }
    const returnGap = finish.place === 'hill:base'
    const message = returnGap
      ? 'No mapped return to base from this point.'
      : top
        ? 'No mapped access to this run’s top from the selected start.'
        : 'No mapped connection in this direction.'
    const reverse = !returnGap && winter.plan(finish.point, start.point)
    return {
      message: message + (reverse ? ' Swap the endpoints to see the reverse trip.' : ' Check access with the resort.'),
    }
  }
  // Picking a station on the map should give the same warnings as selecting it by name.
  const atBase = Math.hypot(finish.point.x - base.point.x, finish.point.z - base.point.z) < SAME_SPOT_M
  const warnings = []
  if (!atBase && !winter.plan(finish.point, base.point))
    warnings.push('No mapped return to base from the finish. Check with the resort before heading up.')
  if (route.steps.some((s) => s.kind === 'hike'))
    warnings.push('Includes a hike on foot. Check access and closures at the hill.')
  return warnings.length ? { message: warnings.join(' ') } : null
}

export function restorePoint(winter: WinterHill, value: SharedSkiRoute['start']): RoutePoint | null {
  if (typeof value === 'string') {
    const place = winter.places.find((p) => p.id === value)
    return place ? { place: place.id, label: place.label, point: place.point } : null
  }
  const [x, z] = value
  return winter.hill.terrain.contains(x, z) ? { place: null, label: 'Point on the map', point: { x, z } } : null
}

/** A shared trip is usable only if all its vertices still agree with the local planner. */
export function matchesSkiRoute(shared: SharedSkiRoute, line: GroundPoint[]) {
  const actual = skiLine(line)
  return actual.length === shared.line.length && actual.every((n, i) => n === shared.line[i])
}

/** A way across the hill by run and lift, worked out only once opened. */
export function useRoutePlan(
  winter: WinterHill | null,
  open: boolean,
  setOpen: (open: boolean) => void,
  shared?: SharedSkiRoute,
) {
  const [ends, setEnds] = useState<Partial<Record<RouteEnd, RoutePoint>>>({})
  const [picking, setPicking] = useState<RouteEnd | null>(null)

  const place = useCallback((id: string) => (winter ? restorePoint(winter, id) : null), [winter])
  const original = !ends.start && !ends.finish ? shared : undefined
  const start = useMemo(
    () => ends.start ?? (winter ? restorePoint(winter, shared?.start ?? 'hill:summit') : null),
    [ends.start, winter, shared],
  )
  const finish = useMemo(
    () => ends.finish ?? (winter ? restorePoint(winter, shared?.finish ?? 'hill:base') : null),
    [ends.finish, winter, shared],
  )
  const reset = useCallback(() => {
    setEnds({})
    setPicking(null)
  }, [])

  const { route, problem, alternative, changed } = useMemo<{
    route: SkiRoute | null
    problem: string | null
    alternative?: RoutePoint
    changed?: boolean
  }>(() => {
    if (!open || !winter) return { route: null, problem: null }
    const stale = {
      route: null,
      changed: true,
      problem: 'The shared route no longer matches this hill. Open the original line in the library.',
    }
    if (!start || !finish) return stale
    if (Math.hypot(finish.point.x - start.point.x, finish.point.z - start.point.z) < SAME_SPOT_M)
      return original ? stale : { route: null, problem: 'The start and finish are the same place.' }
    const found = winter.plan(start.point, finish.point)
    if (original && (!found || !matchesSkiRoute(original, found.geometry.map(winter.placeOf)))) return stale
    const advice = routeAdvice(winter, start, finish, found)
    return { route: found, problem: advice?.message ?? null, alternative: advice?.alternative }
  }, [open, winter, start, finish, original])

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
    changed,
    alternative,
    acceptAlternative: () => {
      if (alternative) setEnd('finish', alternative)
      setPicking(null)
    },
    share: (id: string, name: string) => {
      if (!route || !drawnRoute || !start || !finish) throw Error('Choose a connected route first.')
      return shareSkiRoute({
        hill: id,
        name,
        start,
        finish,
        line: drawnRoute.line,
        directions: [...(problem ? [problem] : []), ...route.steps.map((step) => step.instruction)],
      })
    },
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
