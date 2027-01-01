/**
 * A route's or track's distance, climb and time for a library item, through the route tools
 * (src/lib/routeTools: the same hysteresis and Munter time the planners show). Heights come from the
 * item itself (a recorded track's GPS or a file's elevations); a line without them gets its
 * distance and a time on the flat, and says so, until the caller samples heights for it
 * (`estimatedStats`, from `sampleLineElevation`). A personal Munter rate the person accepted
 * (`personalRateOptions` in src/lib/activity) replaces the table's when the caller passes it.
 */
import {
  buildProfile,
  routeTravelTime,
  type PersonalRates,
  type RouteActivity,
  type RouteProfile,
} from '../routeTools/profile'
import { munterHours } from '@pgmaps/geo-toolkit/calculations/travel-time'
import { pointAtMetres, type LngLat } from '../routeTools/geometry'
import type { SampledLine } from '../routeTools/elevation'
import { haversineKm } from '../geo'
import type { LibraryItem } from './model'

export interface ItemStats {
  lengthMetres: number
  /** `null` without heights. */
  gainMetres: number | null
  lossMetres: number | null
  /** Munter hours for `activity`; on the flat when there are no heights. */
  hours: number
  activity: RouteActivity
  /** Where the heights came from: the item's own, sampled from a terrain source, or none. */
  heights: 'recorded' | 'estimated' | 'none'
  /** True when a personal Munter rate replaced the table's. */
  personal: boolean
  /** The profile the numbers came from, for a chart (`evenElevations`). */
  profile: RouteProfile
}

export interface ItemStatsOptions {
  /** Accepted personal rates by activity, or one rate (`routeTravelTime`'s `rate`). */
  rate?: PersonalRates
}

/** The line of a route or track, with its own heights (NaN where it has none); `null` for anything else. */
export function itemLine(
  item: Pick<LibraryItem, 'kind' | 'geometry'>,
): { points: LngLat[]; distances: number[]; elevations: number[] } | null {
  if ((item.kind !== 'route' && item.kind !== 'track') || item.geometry?.type !== 'LineString') return null
  const coordinates = item.geometry.coordinates
  const points: LngLat[] = coordinates.map(([lng, lat]) => [lng, lat])
  const distances = [0]
  for (let i = 1; i < points.length; i++)
    distances.push(
      distances[i - 1] + haversineKm(points[i - 1][1], points[i - 1][0], points[i][1], points[i][0]) * 1000,
    )
  const elevations = coordinates.map((p) => (p[2] === undefined ? Number.NaN : p[2]))
  return { points, distances, elevations }
}

function statsOf(
  profile: RouteProfile,
  heights: ItemStats['heights'],
  activity: RouteActivity,
  options: ItemStatsOptions,
): ItemStats {
  const known = heights !== 'none'
  const time = routeTravelTime(profile, activity, options.rate != null ? { rate: options.rate } : {})
  return {
    lengthMetres: profile.lengthMetres,
    gainMetres: known ? profile.gainMetres : null,
    lossMetres: known ? profile.lossMetres : null,
    hours: time.hours,
    activity,
    heights,
    personal: time.personal,
    profile,
  }
}

/** Stats for a route or track from its own heights; `null` for points and areas. */
export function guideHours(t: { metres: number; gain: number; loss: number }, rate?: PersonalRates) {
  return munterHours({ distanceMeters: t.metres, ascentMeters: t.gain, descentMeters: t.loss }, 'hike', {
    rate: typeof rate === 'number' ? rate : rate?.hike,
  })
}

export function itemStats(
  item: Pick<LibraryItem, 'kind' | 'geometry' | 'trail'>,
  activity: RouteActivity = 'hike',
  options: ItemStatsOptions = {},
): ItemStats | null {
  const line = itemLine(item)
  if (!line) return null
  const t = item.trail?.terrain
  if (t) {
    const metres = line.distances[line.distances.length - 1]
    const distances = t.profile.map((_, i) => (metres * i) / (t.profile.length - 1))
    const points = distances.map((d) => pointAtMetres(line.points, line.distances, d))
    const profile = buildProfile({ points, distances, elevations: t.profile, backend: 'grid', credit: t.credit })
    const stats = statsOf(profile, 'estimated', activity, options)
    if (activity === 'hike') {
      stats.hours = guideHours(t, options.rate)
      stats.gainMetres = profile.gainMetres = t.gain
      stats.lossMetres = profile.lossMetres = t.loss
    }
    return stats
  }
  const known = line.elevations.filter(Number.isFinite).length >= 2
  const profile = buildProfile({ ...line, backend: 'grid', credit: 'Recorded heights' })
  return statsOf(profile, known ? 'recorded' : 'none', activity, options)
}

/**
 * Stats for a line whose heights were sampled from a terrain source (an estimate, credited to the source).
 * Fewer than two heights is no estimate: the time stays on the flat.
 */
export function estimatedStats(
  sampled: SampledLine,
  activity: RouteActivity = 'hike',
  options: ItemStatsOptions = {},
): ItemStats {
  const known = sampled.elevations.filter(Number.isFinite).length >= 2
  return statsOf(buildProfile(sampled), known ? 'estimated' : 'none', activity, options)
}
