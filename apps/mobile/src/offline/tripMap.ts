// The street map of a library list or trip: which saved area is it, and what to download. Pure.
import type { LibraryContent } from '@/lib/library/model'
import type { StreetsAround } from '@/lib/trips/offline'
import type { Area } from './area'
import type { Download } from './transfer'

/** The placed points of a list. Lines and areas have their own downloads. */
export function listPoints(items: readonly Pick<LibraryContent, 'geometry'>[]): [number, number][] {
  return items.flatMap(({ geometry }) =>
    geometry?.type === 'Point' ? [[geometry.coordinates[0], geometry.coordinates[1]] as [number, number]] : [],
  )
}

const same = (a: Area, plan: StreetsAround) =>
  a.tiles === plan.tiles && a.detail === plan.detail && a.bounds.every((v, i) => Math.abs(v - plan.bounds[i]) < 1e-9)

/** The area saved for exactly these places. */
export const savedTripMap = (areas: readonly Area[], plan: StreetsAround) => areas.find((area) => same(area, plan))

export function tripMapDownload(name: string, points: readonly [number, number][], plan: StreetsAround): Download {
  const [west, south, east, north] = plan.bounds
  return {
    name: name.slice(0, 100),
    includeData: false,
    zoom: plan.detail,
    selection: {
      mode: 'explorer',
      places: [],
      bounds: plan.bounds,
      polygon: plan.polygon,
      coverage: `${points.length} ${points.length === 1 ? 'place' : 'places'} in ${name}`.slice(0, 160),
      camera: { lng: (west + east) / 2, lat: (south + north) / 2, z: 10 },
    },
  }
}
