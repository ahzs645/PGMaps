/**
 * New Graph Environment's UAV (drone) imagery of BC streams: orthophotos and OpenDroneMap terrain and
 * surface models, one item per file, in the `stac-imagery-uav-bc` collection at images.a11s.one
 * (records and imagery CC BY 4.0). The files are cloud-optimised GeoTIFFs on S3 in UTM, with overviews,
 * and the bucket sends CORS headers and answers byte ranges, so a browser reads them directly
 * (`uavTiles.ts`). The whole collection is a few hundred items: read once, filtered here.
 *
 * DOM- and network-free: `fetch` is passed in.
 */
import { searchStac, type StacBbox, type StacFetch, type StacItem } from '@/lib/stac/search'
import { LIDAR_STAC_API, LIDAR_STAC_UAV } from '@/lib/lidar/stacCatalogue'

export type UavKind = 'orthophoto' | 'dtm' | 'dsm' | 'other'
export const UAV_KIND_LABELS: Record<UavKind, string> = {
  orthophoto: 'Orthophoto',
  dtm: 'Terrain model (DTM)',
  dsm: 'Surface model (DSM)',
  other: 'Other',
}
/** Items read at most: the collection held 245 on 2026-12-20. */
export const UAV_MAX_ITEMS = 2_000

export interface UavImage {
  id: string
  title: string
  kind: UavKind
  /** YYYY-MM-DD. */
  date: string
  href: string
  /** UTM north (EPSG:326xx). */
  epsg: number
  /** Ground pixel of the full-resolution image, metres. */
  pixelM: number
  bbox: StacBbox
  region: string | null
  watershedCode: string | null
  watershedName: string | null
  stream: string | null
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const text = (value: unknown) => (typeof value === 'string' && value ? value : null)

function kindOf(href: string): UavKind {
  const name = href.split('/').pop()?.toLowerCase() ?? ''
  if (name.includes('orthophoto')) return 'orthophoto'
  if (name === 'dtm.tif') return 'dtm'
  if (name === 'dsm.tif') return 'dsm'
  return 'other'
}

/** One item as an image, or null without a UTM COG on https, a date and a box. */
export function parseUavItem(item: StacItem): UavImage | null {
  const href = item.assets.image?.href
  const p = item.properties
  const epsg = p['proj:epsg']
  const transform = p['proj:transform']
  const datetime = text(p.datetime)
  const bbox = item.bbox
  if (typeof href !== 'string' || !/^https:\/\//.test(href)) return null
  if (!finite(epsg) || epsg < 32601 || epsg > 32660) return null
  if (!Array.isArray(transform) || !finite(transform[0]) || transform[0] <= 0) return null
  if (!datetime || !/^\d{4}-\d{2}-\d{2}/.test(datetime)) return null
  if (!Array.isArray(bbox) || bbox.length !== 4 || !bbox.every(finite)) return null
  return {
    id: item.id,
    title: text(p.title) ?? item.id,
    kind: kindOf(href),
    date: datetime.slice(0, 10),
    href,
    epsg,
    pixelM: transform[0],
    bbox: bbox as StacBbox,
    region: text(p['newgraph:region']),
    watershedCode: text(p['fwa:watershed_group_code']),
    watershedName: text(p['fwa:watershed_group_name']),
    stream: text(p['uav:stream_name']),
  }
}

/** The whole UAV collection, newest first. */
export async function readUavCatalogue({
  fetch,
  signal,
  api = LIDAR_STAC_API,
}: {
  fetch: StacFetch
  signal?: AbortSignal
  api?: string
}): Promise<{ images: UavImage[]; truncated: boolean }> {
  const found = await searchStac(
    api,
    { collections: [LIDAR_STAC_UAV], limit: 500, fields: { exclude: ['properties.proj:geometry', 'geometry'] } },
    { fetch, signal, maxItems: UAV_MAX_ITEMS },
  )
  const images = found.items.flatMap((item) => parseUavItem(item) ?? [])
  images.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
  return { images, truncated: found.truncated }
}

const overlaps = (a: StacBbox, b: StacBbox) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]

/** Images whose box meets `bounds`. */
export const uavInBounds = (images: readonly UavImage[], bounds: StacBbox) =>
  images.filter((image) => overlaps(image.bbox, bounds))

/** Kilometres from a point to an image's box centre, on a sphere: for "nearest flights" lists. */
export function uavDistanceKm(image: UavImage, [lon, lat]: [number, number]): number {
  const cx = (image.bbox[0] + image.bbox[2]) / 2
  const cy = (image.bbox[1] + image.bbox[3]) / 2
  const rad = Math.PI / 180
  const dLat = (cy - lat) * rad
  const dLon = (cx - lon) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat * rad) * Math.cos(cy * rad) * Math.sin(dLon / 2) ** 2
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** One flight: the files made from it (orthophoto, DTM, DSM), by their shared site folder. */
export interface UavFlight {
  key: string
  title: string
  date: string
  stream: string | null
  watershedName: string | null
  watershedCode: string | null
  bbox: StacBbox
  images: Partial<Record<UavKind, UavImage>>
}

/** Groups images by their site folder (`…/2024/chilako_mud1/odm_…`), newest first. */
export function uavFlights(images: readonly UavImage[]): UavFlight[] {
  const flights = new Map<string, UavFlight>()
  for (const image of images) {
    const key = image.href.replace(/\/odm_[^/]+\/[^/]+$/, '')
    const flight = flights.get(key)
    if (!flight) {
      flights.set(key, {
        key,
        title: image.title.replace(/ — \d{4} (orthophoto|DTM|DSM)$/i, ''),
        date: image.date,
        stream: image.stream,
        watershedName: image.watershedName,
        watershedCode: image.watershedCode,
        bbox: [...image.bbox] as StacBbox,
        images: { [image.kind]: image },
      })
      continue
    }
    flight.images[image.kind] ??= image
    if (image.date < flight.date) flight.date = image.date
    flight.bbox = [
      Math.min(flight.bbox[0], image.bbox[0]),
      Math.min(flight.bbox[1], image.bbox[1]),
      Math.max(flight.bbox[2], image.bbox[2]),
      Math.max(flight.bbox[3], image.bbox[3]),
    ]
  }
  return [...flights.values()].sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key))
}
