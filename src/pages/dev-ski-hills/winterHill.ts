import { loadHill, type Hill } from '@hart-ski-hill'
import type { HillFloodlights, SkiItem } from './skiHill'
import { joinWinterHill, type WinterHill } from './joinWinterHill'

export { joinWinterHill, type WinterHill } from './joinWinterHill'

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

export async function loadWinterHill(
  items: readonly SkiItem[],
  ridePackage: string,
  floodlights?: HillFloodlights,
): Promise<WinterHill> {
  return joinWinterHill(await readRidePackage(ridePackage), items, floodlights)
}
