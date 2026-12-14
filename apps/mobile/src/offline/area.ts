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
import { rowsInView } from '@/lib/mapApps/table'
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
  coverage?: string
  detail?: import('@/lib/fieldNotes/streetTiles').Detail
  note?: string
  records: number
  tiles: number
  bytes: number
}
export type Selection = View & {
  polygon?: import('@/lib/fieldNotes/streetPolygon').StreetPolygon
  coverage?: string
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
    (a.coverage === undefined || (typeof a.coverage === 'string' && a.coverage.length <= 160)) &&
    (a.detail === undefined || a.detail === 9 || a.detail === 12 || a.detail === 14) &&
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
export function supportsAreaData(mode: MapAppId) {
  return dataModes.has(mode)
}
// A project is saved from its reader. The collection has no shared download.
export type AreaMapId = Exclude<MapAppId, 'projects'>
export function canDownloadArea(mode: MapAppId): mode is AreaMapId {
  return mode !== 'projects'
}

export function mapDownloads(areas: readonly Area[], mode: MapAppId) {
  // Older street-only downloads are still available in the download manager.
  return areas.filter((a) => a.mode === mode && (mode !== 'projects' || a.records > 0))
}

export function areaDownloadLabel(mode: AreaMapId) {
  return supportsAreaData(mode) ? 'Download area' : 'Download basemap only'
}

export function validateView(view: View) {
  if (!validCamera(view.camera) || !validBounds(view.bounds))
    throw Error('Zoom in and keep the area on one side of the date line.')
}
export function selectArea(view: View, mode: MapAppId, results: Place[], note?: string, reason?: string): Selection {
  validateView(view)
  if (!supportsAreaData(mode)) reason = 'This map supports basemap downloads only.'
  const places = reason
    ? []
    : rowsInView(results, view.bounds, { getRowBounds: (p) => (p.geometry ? (boundsFor(p.geometry) ?? null) : null) })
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
