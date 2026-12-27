/** Reads what this phone holds and allows for `@/maps/outdoors/tripReadiness`. Nothing leaves the phone. */
import * as Location from 'expo-location'
import { requireOptionalNativeModule } from 'expo'
import { streetIndex } from '@/lib/fieldNotes/projectMaps'
import { readPmtilesHeader } from '@/lib/fieldNotes/streetTiles'
import type { OutdoorsPlan } from '@/maps/outdoors/planModel'
import {
  boxesMeet,
  conditionsItem,
  mapsItem,
  phoneItems,
  planBounds,
  planDestinations,
  planItemsToCheck,
  sortReadiness,
  type PhoneState,
  type SavedStreets,
} from '@/maps/outdoors/tripReadiness'
import { fromArea } from '../field/projectMapFiles'
import type { Area } from '../offline/area'
import { availableSpace } from '../offline/files'

/** `expo-battery`, reached directly: a build from before it leaves the battery out. */
type Battery = {
  getBatteryLevelAsync(): Promise<number>
  getBatteryStateAsync(): Promise<number>
  isLowPowerModeEnabledAsync(): Promise<boolean>
}
const CHARGING = 2
const FULL = 3

async function readBattery(): Promise<Pick<PhoneState, 'battery' | 'charging' | 'lowPower'>> {
  const battery = requireOptionalNativeModule<Battery>('ExpoBattery')
  if (!battery) return {}
  try {
    const [level, state, lowPower] = await Promise.all([
      battery.getBatteryLevelAsync(),
      battery.getBatteryStateAsync(),
      battery.isLowPowerModeEnabledAsync(),
    ])
    // A simulator answers -1.
    if (!(level >= 0 && level <= 1)) return {}
    return { battery: level, charging: state === CHARGING || state === FULL, lowPower }
  } catch {
    return {}
  }
}

/** Looks at the permissions without asking for any. */
export async function readPhone(): Promise<PhoneState> {
  const [on, asked, background, battery] = await Promise.all([
    Location.hasServicesEnabledAsync(),
    Location.getForegroundPermissionsAsync(),
    Location.getBackgroundPermissionsAsync().catch(() => undefined),
    readBattery(),
  ])
  return {
    location: {
      on,
      granted: asked.granted,
      precise: asked.ios?.accuracy !== 'reduced' && asked.android?.accuracy !== 'coarse',
      background: !!background?.granted,
    },
    ...battery,
    freeBytes: availableSpace() ?? undefined,
  }
}

/** Reads the saved street maps under the trip one at a time: an archive is up to 40 MB. */
async function streetsUnder(areas: readonly Area[], bounds: Area['bounds'] | undefined) {
  const maps: SavedStreets[] = []
  const broken: string[] = []
  for (const area of areas) {
    if (!bounds || !area.tiles || !boxesMeet(area.bounds, bounds)) continue
    try {
      const map = await fromArea(area)
      if (map.kind !== 'streets') continue
      const tiles = new Set(streetIndex(map).keys())
      maps.push({ name: area.name, zoom: readPmtilesHeader(map.tiles).maxZoom, tiles })
    } catch {
      broken.push(area.name)
    }
  }
  return { maps, broken }
}

export async function checkTrip(plan: OutdoorsPlan, areas: readonly Area[], now: Date) {
  const bounds = planBounds(plan)
  const [phone, { maps, broken }] = await Promise.all([readPhone(), streetsUnder(areas, bounds)])
  const conditions = areas.flatMap((a) =>
    a.pack && bounds && boxesMeet(a.bounds, bounds) ? [{ name: a.name, pack: a.pack }] : [],
  )
  return sortReadiness([
    mapsItem(planDestinations(plan), maps, broken),
    conditionsItem(plan, conditions, now),
    ...planItemsToCheck(plan, now),
    ...phoneItems(phone),
  ])
}
