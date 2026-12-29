import {
  hillPlaces,
  rideFromLift,
  rideFromRun,
  SkiRouter,
  type Hill,
  type LiftInfo,
  type Place,
  type SkiRoute,
  type Vec2,
} from '@hart-ski-hill'
import type { GroundPoint } from '@/lib/geo/terrainFraming'
import type { HillFloodlights, SkiItem, SkiLift } from './skiHill'

/** The hill the route planner and the ride are made from, joined to the page's list by OpenStreetMap way. */
export interface WinterHill {
  hill: Hill
  places: Place[]
  plan: (from: Vec2, to: Vec2) => SkiRoute | null
  reachableEntry: (from: Vec2, runId: string) => Vec2 | null
  /** A place on the hill's own plane, in metres, and back. */
  pointAt: (longitude: number, latitude: number) => Vec2
  placeOf: (point: Vec2) => GroundPoint
  /** The lines drawn for one entry of the list. */
  drawn: (itemId: string) => string[]
  /** The entry of the list a drawn line belongs to. */
  itemOf: (drawnId: string) => string | null
}

const itemWays = (item: SkiItem): number[] =>
  item.type === 'run'
    ? item.run.parts.map((part) => part.way)
    : item.type === 'lift'
      ? [item.lift.way ?? Number(item.id.replace('lift-', ''))]
      : []

/** What the map knows of how a lift runs and where its stations stand, for the ride's lifts. */
function liftFacts(hill: Hill, { seats, perHour, rideMinutes, stations = {} }: SkiLift): Partial<LiftInfo> {
  const outline = (ring?: [number, number][]) => ring?.map(([lng, lat]) => hill.projection.toLocal(lng, lat))
  return {
    ...(seats ? { seats } : {}),
    ...(perHour ? { perHour } : {}),
    ...(rideMinutes ? { rideMinutes } : {}),
    stations: { bottom: outline(stations.bottom), top: outline(stations.top) },
  }
}

export function joinWinterHill(hill: Hill, items: readonly SkiItem[], floodlights?: HillFloodlights): WinterHill {
  if (floodlights) hill.lampPosts = floodlights.posts.map(({ at }) => hill.projection.toLocal(...at))
  const byWay = new Map(items.flatMap((item) => itemWays(item).map((way) => [way, item] as const)))
  const features = [...hill.runs, ...hill.lifts]
  // One name for a run, on the list, on the map and in a route.
  for (const feature of features) feature.displayName = byWay.get(feature.osmWayId)?.title ?? feature.displayName
  for (const lift of hill.lifts) {
    const item = byWay.get(lift.osmWayId)
    if (item?.type === 'lift') Object.assign(lift, liftFacts(hill, item.lift))
  }
  for (const run of hill.runs) {
    const item = byWay.get(run.osmWayId)
    if (item?.type === 'run' && item.run.parts.some((part) => part.way === run.osmWayId && part.lit)) run.lit = true
  }
  // A free ride does not need the route graph.
  let router: SkiRouter | undefined
  let places: Place[] | undefined
  return {
    hill,
    get places() {
      return (places ??= hillPlaces(hill))
    },
    reachableEntry: (from, id) => (router ??= new SkiRouter(hill)).reachableEntry(from, id),
    plan: (from, to) => (router ??= new SkiRouter(hill)).findRoute(from, to),
    pointAt: (longitude, latitude) => hill.projection.toLocal(longitude, latitude),
    placeOf: ({ x, z }) => {
      const { lon, lat } = hill.projection.toLngLat(x, z)
      return [lon, lat, hill.terrain.elevationAt(x, z)]
    },
    drawn: (itemId) => features.filter((f) => byWay.get(f.osmWayId)?.id === itemId).map((f) => f.id),
    itemOf: (drawnId) => byWay.get(features.find((f) => f.id === drawnId)?.osmWayId ?? 0)?.id ?? null,
  }
}

/**
 * The same start on a phone and on the web, even when a run spans several ways. A lift starts at its bottom, going up. `from` is a place picked on the map,
 * which wins: the rider stands there facing down the hill.
 */
export function rideStart(winter: WinterHill, itemId?: string | null, from?: readonly [number, number] | null) {
  if (from) {
    const start = winter.pointAt(...from)
    const { localWidth, localHeight } = winter.hill.terrain
    if (start.x > 0 && start.z > 0 && start.x < localWidth && start.z < localHeight)
      return { start, label: 'From the map' }
  }
  const drawn = itemId ? winter.drawn(itemId) : []
  // A run mapped in several parts starts at the top of its highest one.
  const run = winter.hill.runs
    .filter((r) => drawn.includes(r.id))
    .reduce<
      (typeof winter.hill.runs)[number] | null
    >((top, r) => (!top || r.startElevation > top.startElevation ? r : top), null)
  if (run) return rideFromRun(run)
  // A lift: waiting at its bottom for the next chair, cabin or bar.
  const lift = winter.hill.lifts.find((l) => l.local.length > 1 && drawn.includes(l.id))
  return lift ? rideFromLift(lift) : {}
}
