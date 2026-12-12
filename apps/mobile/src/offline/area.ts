import { validVersions, type Version } from './versions'
import { validDataDate, type DataDate } from './inventory'
import { MAP_APPS, type MapAppId } from '@/lib/mapApps/catalogue'
import { validCamera, type MapCamera } from '@/lib/mapApps/links'
import { boundsFor, type MapBounds, type Place } from '@/lib/mapApps/places'

// User-initiated downloads only. Leave headroom below https://openfreemap.org/tos/ for resources and transport.
export const MAX_TILES = 512
export const MAX_BYTES = 40_000_000
export const MIN_ZOOM = 6
export type Detail = 12 | 14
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
export type Tile = { z: number; x: number; y: number; id: number }
export const validId = (id: string) => typeof id === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)

export function validBounds(b: MapBounds) {
  return (
    Array.isArray(b) &&
    b.length === 4 &&
    b.every(Number.isFinite) &&
    b[0] >= -180 &&
    b[2] <= 180 &&
    b[0] < b[2] &&
    b[1] >= -85.051129 &&
    b[3] <= 85.051129 &&
    b[1] < b[3]
  )
}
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

// PMTiles v3 indexes each level in Hilbert order. Only zooms through 14 are needed here.
export function tileId(z: number, x: number, y: number) {
  let id = (4 ** z - 1) / 3
  for (let step = 2 ** (z - 1); step >= 1; step /= 2) {
    const rx = x & step ? 1 : 0,
      ry = y & step ? 1 : 0
    id += step * step * ((3 * rx) ^ ry)
    if (!ry) {
      if (rx) {
        x = step - 1 - x
        y = step - 1 - y
      }
      const temp = x
      x = y
      y = temp
    }
  }
  return id
}

/** Count before enumerating, even if someone asks for an entire continent. */
export function planTiles(bounds: MapBounds, maxZoom: Detail) {
  const [west, south, east, north] = bounds
  if (!validBounds(bounds) || !(maxZoom === 12 || maxZoom === 14)) throw Error('Invalid download area.')
  let count = 0
  const tiles: Tile[] = []
  for (let z = MIN_ZOOM; z <= maxZoom; z++) {
    const n = 2 ** z
    const index = (v: number) => Math.max(0, Math.min(n - 1, Math.floor(v * n)))
    const col = (lng: number) => index((lng + 180) / 360)
    const row = (lat: number) => index((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2)
    const left = col(west),
      right = col(east),
      top = row(north),
      bottom = row(south)
    count += (right - left + 1) * (bottom - top + 1)
    if (count > MAX_TILES) continue
    for (let x = left; x <= right; x++) for (let y = top; y <= bottom; y++) tiles.push({ x, y, z, id: tileId(z, x, y) })
  }
  return { count, tiles: count > MAX_TILES ? [] : tiles.sort((a, b) => a.id - b.id) }
}
export const sizeLabel = (bytes: number) =>
  bytes >= 1e9
    ? (bytes / 1e9).toFixed(1) + ' GB'
    : bytes >= 1e6
      ? (bytes / 1e6).toFixed(1) + ' MB'
      : Math.ceil(bytes / 1e3) + ' KB'
