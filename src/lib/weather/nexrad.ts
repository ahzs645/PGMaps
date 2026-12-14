/**
 * US radars for the weather page: NEXRAD per-site scans (Level 3, decoded by the toolkit's
 * `/radar`) from Unidata's public `unidata-nexrad-level3` bucket, and NOAA's reflectivity mosaics
 * from its opengeo GeoServer (WMS with a time dimension). Both answer browsers (CORS `*`), both are
 * US government data in the public domain. Checked on 14 December 2026.
 *
 * DOM-free: the bucket listing is read as text.
 */
import { level3KeyPrefix, level3KeyTime, LEVEL3_LOWEST_TILT, type Level3Kind } from '@pgmaps/geo-toolkit/radar'

export const LEVEL3_BUCKET = 'https://unidata-nexrad-level3.s3.amazonaws.com'
export const NEXRAD_CREDIT = 'NOAA NWS NEXRAD Level 3 (public domain), via Unidata on the AWS Open Data registry'
export const OPENGEO = 'https://opengeo.ncep.noaa.gov/geoserver'
export const MOSAIC_CREDIT = 'NOAA NWS / NCEP radar mosaic (public domain)'

export interface NexradSite {
  /** The four-letter call sign; the bucket's keys drop the leading K or P. */
  id: string
  name: string
  /** Where to put the site's marker; the drawing uses the position the product itself carries. */
  latitude: number
  longitude: number
}

/** The NEXRAD sites whose range reaches BC, Yukon or the border, west to east. */
export const NEXRAD_SITES: readonly NexradSite[] = [
  { id: 'PAHG', name: 'Kenai, Alaska', latitude: 60.726, longitude: -151.351 },
  { id: 'PAIH', name: 'Middleton Island, Alaska', latitude: 59.461, longitude: -146.303 },
  { id: 'PACG', name: 'Sitka, Alaska', latitude: 56.853, longitude: -135.529 },
  { id: 'KLGX', name: 'Langley Hill, Washington', latitude: 47.117, longitude: -124.107 },
  { id: 'KATX', name: 'Seattle, Washington', latitude: 48.195, longitude: -122.496 },
  { id: 'KRTX', name: 'Portland, Oregon', latitude: 45.715, longitude: -122.965 },
  { id: 'KPDT', name: 'Pendleton, Oregon', latitude: 45.691, longitude: -118.853 },
  { id: 'KOTX', name: 'Spokane, Washington', latitude: 47.68, longitude: -117.627 },
  { id: 'KMSX', name: 'Missoula, Montana', latitude: 47.041, longitude: -113.986 },
  { id: 'KTFX', name: 'Great Falls, Montana', latitude: 47.46, longitude: -111.385 },
  { id: 'KGGW', name: 'Glasgow, Montana', latitude: 48.206, longitude: -106.625 },
]

export type NexradKind = Exclude<Level3Kind, 'kdp'>

export const NEXRAD_KINDS: readonly { kind: NexradKind; label: string; detail: string }[] = [
  { kind: 'reflectivity', label: 'Reflectivity (dBZ)', detail: 'Super-resolution, 0.5° by 250 m, to 460 km.' },
  {
    kind: 'velocity',
    label: 'Radial velocity (m/s)',
    detail: 'Doppler motion along the beam: toward the radar is negative (green), away positive (red).',
  },
  {
    kind: 'cc',
    label: 'Correlation coefficient',
    detail: 'Dual-pol: near 1 in rain or snow, lower in mixed precipitation, hail, birds or debris.',
  },
  {
    kind: 'zdr',
    label: 'Differential reflectivity (dB)',
    detail: 'Dual-pol: how much wider than tall the targets are; big drops are high, snow and hail near 0.',
  },
  {
    kind: 'hydrometeor',
    label: 'Hydrometeor class',
    detail: 'The radar’s own call on what it sees: rain, snow, ice crystals, graupel, hail, clutter or birds.',
  },
]

/** The bucket listing of a site's product for a UTC day: at most a day of scans, one page. */
export function level3ListUrl(site: string, kind: NexradKind, day: Date): string {
  const prefix = level3KeyPrefix(site, LEVEL3_LOWEST_TILT[kind], day)
  return `${LEVEL3_BUCKET}/?list-type=2&max-keys=1000&prefix=${encodeURIComponent(prefix)}`
}

export const level3FileUrl = (key: string) => `${LEVEL3_BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`

/** The keys of an S3 `ListObjectsV2` answer, in the order listed (oldest first for these names). */
export function readBucketKeys(xml: string): string[] {
  return [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((match) => match[1])
}

/**
 * The key to draw at `at`: the latest scan at or before it, or the newest when `at` is null
 * (following the latest). Null when every scan is later (the previous day's list is then needed).
 */
export function keyAtOrBefore(keys: readonly string[], at: string | null): { key: string; time: string } | null {
  const target = at ? Date.parse(at) : Infinity
  let chosen: { key: string; time: string } | null = null
  for (const key of keys) {
    const time = level3KeyTime(key)
    if (!time) continue
    if (Date.parse(time) <= target && (!chosen || Date.parse(time) > Date.parse(chosen.time))) chosen = { key, time }
  }
  return chosen
}

/** NOAA's reflectivity mosaics: the lower 48 and Alaska, each from its workspace. */
export const MOSAICS = [
  { workspace: 'conus', layer: 'conus_bref_qcd' },
  { workspace: 'alaska', layer: 'alaska_bref_qcd' },
] as const

/** A workspace's capabilities: about 20 KB, against 2.4 MB for the whole server. */
export const mosaicCapabilitiesUrl = (workspace: string) =>
  `${OPENGEO}/${workspace}/ows?service=WMS&version=1.3.0&request=GetCapabilities`

/** Both mosaics in one GetMap tile at a time (the server takes the nearest time it has to each). */
export function mosaicTileTemplate(time: string | null, size = 512): string {
  const layers = MOSAICS.map(({ workspace, layer }) => `${workspace}:${layer}`).join(',')
  const params = [
    'SERVICE=WMS',
    'VERSION=1.3.0',
    'REQUEST=GetMap',
    `LAYERS=${encodeURIComponent(layers)}`,
    'STYLES=',
    'CRS=EPSG:3857',
    'BBOX={bbox-epsg-3857}',
    `WIDTH=${size}`,
    `HEIGHT=${size}`,
    'FORMAT=image/png',
    'TRANSPARENT=TRUE',
  ]
  if (time) params.push(`TIME=${encodeURIComponent(time)}`)
  return `${OPENGEO}/ows?${params.join('&')}`
}
