import { hillPlaces, loadHill, SkiRouter, type Hill, type Place, type SkiRoute, type Vec2 } from '@hart-ski-hill'
import type { GroundPoint } from '@/lib/geo/terrainFraming'
import type { SkiItem } from './skiHill'

/** The hill's own files: LiDAR ground and trees, and OpenStreetMap lines, roads and houses. */
const FILES = import.meta.glob<string>('/vendor/hart-ski-hill/public/hills/hart-highlands/*.{json,geojson,bin}', {
  query: '?url',
  import: 'default',
  eager: true,
})

function fileUrl(name: string): string {
  const entry = Object.entries(FILES).find(([path]) => path.endsWith(`/${name}`))
  if (!entry) throw new Error(`The hill has no file called ${name}`)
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
      ? [Number(item.id.replace('lift-', ''))]
      : []

export function joinWinterHill(hill: Hill, items: readonly SkiItem[]): WinterHill {
  const byWay = new Map(items.flatMap((item) => itemWays(item).map((way) => [way, item] as const)))
  const features = [...hill.runs, ...hill.lifts]
  // One name for a run, on the list, on the map and in a route.
  for (const feature of features) feature.displayName = byWay.get(feature.osmWayId)?.title ?? feature.displayName
  const router = new SkiRouter(hill)
  return {
    hill,
    places: hillPlaces(hill),
    plan: (from, to) => router.findRoute(from, to),
    pointAt: (longitude, latitude) => hill.projection.toLocal(longitude, latitude),
    placeOf: ({ x, z }) => {
      const { lon, lat } = hill.projection.toLngLat(x, z)
      return [lon, lat, hill.terrain.elevationAt(x, z)]
    },
    drawn: (itemId) => features.filter((f) => byWay.get(f.osmWayId)?.id === itemId).map((f) => f.id),
    itemOf: (drawnId) => byWay.get(features.find((f) => f.id === drawnId)?.osmWayId ?? 0)?.id ?? null,
  }
}

let loading: Promise<Hill> | null = null

export async function loadWinterHill(items: readonly SkiItem[]): Promise<WinterHill> {
  loading ??= loadHill(fileUrl).catch((error: unknown) => {
    loading = null
    throw error
  })
  return joinWinterHill(await loading, items)
}
