import {
  hillPlaces,
  loadHill,
  SkiRouter,
  type Hill,
  type LiftInfo,
  type Place,
  type SkiRoute,
  type Vec2,
} from '@hart-ski-hill'
import type { GroundPoint } from '@/lib/geo/terrainFraming'
import type { SkiItem, SkiLift } from './skiHill'

/**
 * Every ride package's files, by address: LiDAR ground and trees, and OpenStreetMap lines, roads and houses. A hill
 * names its package in `hills.ts` (`RideEntry`); adding one is adding its folder.
 */
const FILES = import.meta.glob<string>('/vendor/hart-ski-hill/public/hills/*/*.{json,geojson,bin}', {
  query: '?url',
  import: 'default',
  eager: true,
})

/** The address of one file of a ride package. */
export function packageFile(files: Record<string, string>, ridePackage: string, name: string): string {
  const entry = Object.entries(files).find(([path]) => path.endsWith(`/hills/${ridePackage}/${name}`))
  if (!entry) throw new Error(`The ride package ${ridePackage} has no file called ${name}`)
  return entry[1]
}

/** The hill the route planner and the ride are made from, joined to the page's list by OpenStreetMap way. */
export interface WinterHill {
  hill: Hill
  places: Place[]
  plan: (from: Vec2, to: Vec2) => SkiRoute | null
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

export function joinWinterHill(hill: Hill, items: readonly SkiItem[]): WinterHill {
  const byWay = new Map(items.flatMap((item) => itemWays(item).map((way) => [way, item] as const)))
  const features = [...hill.runs, ...hill.lifts]
  // One name for a run, on the list, on the map and in a route.
  for (const feature of features) feature.displayName = byWay.get(feature.osmWayId)?.title ?? feature.displayName
  for (const lift of hill.lifts) {
    const item = byWay.get(lift.osmWayId)
    if (item?.type === 'lift') Object.assign(lift, liftFacts(hill, item.lift))
  }
  // A free ride does not need the route graph or a summit search over the entire terrain.
  let router: SkiRouter | undefined
  let places: Place[] | undefined
  return {
    hill,
    get places() {
      return (places ??= hillPlaces(hill))
    },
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

const loading = new Map<string, Promise<Hill>>()

/** Begin the package as soon as the ride is requested, in parallel with its code. */
export function readRidePackage(ridePackage: string): Promise<Hill> {
  let hill = loading.get(ridePackage)
  if (!hill) {
    hill = loadHill((name) => packageFile(FILES, ridePackage, name)).catch((error: unknown) => {
      loading.delete(ridePackage)
      throw error
    })
    loading.set(ridePackage, hill)
  }
  return hill
}

export async function loadWinterHill(items: readonly SkiItem[], ridePackage: string): Promise<WinterHill> {
  return joinWinterHill(await readRidePackage(ridePackage), items)
}
