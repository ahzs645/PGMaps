import { MAX_BYTES, MAX_TILES, validBounds } from '@/lib/fieldNotes/streetTiles'
export {
  MAX_BYTES,
  MAX_TILES,
  validBounds,
  MIN_ZOOM,
  tileId,
  planTiles,
  type Tile,
  type Detail,
} from '@/lib/fieldNotes/streetTiles'
import { validVersions, type Version } from './versions'
import { validDataDate, type DataDate } from './inventory'
import { MAP_APPS, type MapAppId } from '@/lib/mapApps/catalogue'
import { validCamera, type MapCamera } from '@/lib/mapApps/links'
import { boundsFor, type MapBounds, type Place } from '@/lib/mapApps/places'

export type View = { camera: MapCamera; bounds: MapBounds }
export type Area = View & {
  id: string
  name: string
  mode: MapAppId
  savedAt: string
  dataDate?: DataDate
  versions?: Version[]
  basemapVersion?: string
  note?: string
  records: number
  tiles: number
  bytes: number
}
export type Selection = View & {
  versions?: Version[]
  toolName?: string
  mode: MapAppId
  places: Place[]
  note?: string
  reason?: string
}
export const validId = (id: string) => typeof id === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)

export function validArea(a: Area) {
  return (
    !!a &&
    validId(a.id) &&
    typeof a.name === 'string' &&
    a.name.length <= 100 &&
    MAP_APPS.some((m) => m.id === a.mode) &&
    !!a.camera &&
    validCamera(a.camera) &&
    validBounds(a.bounds) &&
    typeof a.savedAt === 'string' &&
    Number.isFinite(Date.parse(a.savedAt)) &&
    [a.tiles, a.bytes, a.records].every((n) => Number.isSafeInteger(n) && n >= 0) &&
    a.tiles <= MAX_TILES &&
    a.bytes <= MAX_BYTES &&
    (a.tiles > 0 || a.records > 0) &&
    (a.versions === undefined || validVersions(a.versions)) &&
    (a.basemapVersion === undefined ||
      (typeof a.basemapVersion === 'string' && /^[a-z0-9_-]{1,100}$/i.test(a.basemapVersion))) &&
    (a.dataDate === undefined || validDataDate(a.dataDate)) &&
    (a.note === undefined || typeof a.note === 'string')
  )
}

// Support local snapshots of the phone's published layers. Project guides have their own download. Parcel tiles and restricted sources stay online.
const dataModes = new Set<MapAppId>([
  'explorer',
  'food',
  'parks',
  'transit',
  'ev',
  'air',
  'heatShade',
  'flood',
  'drought',
  'census',
  'icbc',
  'monitoring',
  'walkability',
  'index',
  'density',
  'correlate',
])
export function validateView(view: View) {
  if (!validCamera(view.camera) || !validBounds(view.bounds))
    throw Error('Zoom in and keep the area on one side of the date line.')
}
export function selectArea(view: View, mode: MapAppId, results: Place[], note?: string, reason?: string): Selection {
  validateView(view)
  const [west, south, east, north] = view.bounds
  if (!dataModes.has(mode)) reason = 'This map supports basemap downloads only.'
  const places = reason
    ? []
    : results.filter((p) => {
        const box = p.geometry && boundsFor(p.geometry)
        return box && box[0] <= east && box[2] >= west && box[1] <= north && box[3] >= south
      })
  return {
    ...view,
    mode,
    places,
    note,
    reason:
      reason ||
      (!places.length ? 'No matching records in view. Move the map or clear filters to include data.' : undefined),
  }
}

export const sizeLabel = (bytes: number) =>
  bytes >= 1e9
    ? (bytes / 1e9).toFixed(1) + ' GB'
    : bytes >= 1e6
      ? (bytes / 1e6).toFixed(1) + ' MB'
      : Math.ceil(bytes / 1e3) + ' KB'
