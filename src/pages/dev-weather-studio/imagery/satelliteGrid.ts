import type { StormSurfaceFlow, StormUpperWind } from '../radar-volume/types'

// GOES-R Advanced Baseline Imager L2 Cloud Top Height (ACHA). Geopotential
// heights refer to cloud tops. There are no retrievals of base or thickness.
export type SatelliteSource = 'goes' | 'goes-east'
export type SatelliteBounds = [west: number, south: number, east: number, north: number]
export interface SatelliteGrid {
  /** Nominal UTC on the GIBS infrared timeline, plus actual coverage in the netCDF. */
  time: string
  startTime: string
  endTime: string
  source: SatelliteSource
  sourceUrl: string
  site: string
  width: number
  height: number
  /** Geographic outer edges. The longitude interval can cross the antimeridian. */
  bounds: SatelliteBounds
  /** Metres ASL. Column x east, row y north. NaN means no good-quality retrieval. */
  heights: Float32Array
  /** Only on archived studies. No wind is derived from cloud heights. */
  surfaceFlow?: StormSurfaceFlow | null
  upperWind?: StormUpperWind | null
}

export interface NativeClouds {
  startTime: string
  endTime: string
  width: number
  height: number
  data: Uint16Array
  flags: Uint8Array
  scale: number
  offset: number
  validRange: [number, number]
  fill: number
  /** GOES-R fixed grid angles, radians. */
  xStart: number
  xStep: number
  yStart: number
  yStep: number
  origin: number
  semiMajor: number
  semiMinor: number
  perspectiveHeight: number
}

export interface SatelliteRequest {
  id: number
  time: number
  bounds: SatelliteBounds
  /** For a radar comparison sample the native ABI grid once, directly at radar cell centres. */
  target?: { width: number; height: number }
  source: SatelliteSource
  sourceUrl: string
  site: string
  buffer: ArrayBuffer
}
export type SatelliteReply = { id: number; grid: SatelliteGrid } | { id: number; error: string }

const DEG = Math.PI / 180
const INTERVAL = 600_000
const DAY = 86_400_000
export function nominalScan(date: number) {
  return Math.floor(date / INTERVAL) * INTERVAL
}

/** List the acquisition hour only. Object creation times cannot be predicted. */
export function catalogue(source: SatelliteSource, time: number) {
  const d = new Date(time)
  const year = d.getUTCFullYear()
  const day = Math.floor((time - Date.UTC(year, 0, 1)) / DAY) + 1
  const prefix =
    'ABI-L2-ACHAF/' + year + '/' + String(day).padStart(3, '0') + '/' + String(d.getUTCHours()).padStart(2, '0') + '/'
  // NOAA operational handovers. Both satellites can publish during transitions.
  const platform =
    source === 'goes' ? (time >= Date.UTC(2023, 0, 4, 18) ? 18 : 17) : time >= Date.UTC(2025, 3, 7, 15) ? 19 : 16
  const site = 'GOES-' + platform
  const host = 'https://noaa-goes' + platform + '.s3.amazonaws.com/'
  return { prefix, site, host, url: host + '?list-type=2&prefix=' + prefix + '&max-keys=50' }
}

function abiTime(stamp: string) {
  // Year, ordinal day, hour, minute, second and tenth of a second, all UTC.
  return Date.UTC(
    +stamp.slice(0, 4),
    0,
    +stamp.slice(4, 7),
    +stamp.slice(7, 9),
    +stamp.slice(9, 11),
    +stamp.slice(11, 13),
    +stamp[13] * 100,
  )
}

/** Extract the acquisition interval, not the product creation timestamp. */
export function cloudAcquisition(filename: string) {
  const scan = /^OR_ABI-L2-ACHAF-M(\d)_G(1[6-9])_s(\d{14})_e(\d{14})_c\d{14}\.nc$/.exec(filename)
  if (!scan) return null
  return { mode: +scan[1], site: 'GOES-' + scan[2], start: abiTime(scan[3]), end: abiTime(scan[4]) }
}

export function scanUrls(source: SatelliteSource, time: number, listing: string) {
  const { host, prefix, site } = catalogue(source, time)
  const result = new Map<number, string>()
  for (const [, key] of listing.matchAll(/<Key>([^<]+)<\/Key>/g)) {
    if (!key.startsWith(prefix)) continue
    const scan = cloudAcquisition(key.slice(prefix.length))
    if (!scan || scan.site !== site) continue
    const stamp = nominalScan(scan.start)
    if (catalogue(source, stamp).prefix !== prefix) continue
    // Prefer a newer creation suffix if NOAA has reprocessed a scan.
    const url = host + key
    if (url > (result.get(stamp) ?? '')) result.set(stamp, url)
  }
  return result
}

export function scanUrl(source: SatelliteSource, time: number, listing: string) {
  return scanUrls(source, time, listing).get(time) ?? null
}

// GOES-R Product Definition and Users' Guide, volume 5, §4.2.8.1.1.
// Project ellipsoid ground points to ABI x-sweep viewing angles. Behind
// the geometric limb the same angles would sample the wrong hemisphere.
export function project(native: NativeClouds, lng: number, lat: number) {
  const a = native.semiMajor,
    b = native.semiMinor
  const h = a + native.perspectiveHeight
  const eccentricity = 1 - (b * b) / (a * a)
  const phi = lat * DEG
  const delta = (lng - native.origin) * DEG
  const radius = a / Math.sqrt(1 - eccentricity * Math.sin(phi) ** 2)
  const x = radius * Math.cos(phi) * Math.cos(delta)
  if (h * x < a * a) return -1
  const y = radius * Math.cos(phi) * Math.sin(delta)
  const z = radius * (1 - eccentricity) * Math.sin(phi)
  const angleX = Math.asin(y / Math.hypot(h - x, y, z))
  const angleY = Math.atan2(z, h - x)
  const col = Math.round((angleX - native.xStart) / native.xStep)
  const row = Math.round((angleY - native.yStart) / native.yStep)
  return col >= 0 && col < native.width && row >= 0 && row < native.height ? col + row * native.width : -1
}

/** Nearest valid native cell at each sample. Never interpolate across cloud gaps. */
export function cropGrid(request: Omit<SatelliteRequest, 'id' | 'buffer'>, native: NativeClouds): SatelliteGrid {
  const { bounds, source, sourceUrl, site, time } = request
  const { startTime, endTime } = native
  const start = Date.parse(startTime),
    end = Date.parse(endTime)
  if (nominalScan(start) !== time || !(end > start && end - start <= INTERVAL))
    throw new Error(request.target ? 'Unexpected GOES acquisition window.' : 'Cloud tops and infrared times differ.')
  const [west, south, east, north] = bounds
  if (
    !bounds.every(Number.isFinite) ||
    south < -90 ||
    north > 90 ||
    north <= south ||
    east === west ||
    Math.abs(east - west) > 360
  )
    throw new Error('Choose a valid region for the satellite view.')
  const span = east > west ? east - west : east + 360 - west
  const samples = (distanceKm: number) => Math.max(2, Math.min(256, Math.ceil(distanceKm / 10)))
  const width = request.target?.width ?? samples(span * 111.32 * Math.cos(((north + south) / 2) * DEG))
  const height = request.target?.height ?? samples((north - south) * 111.32)
  if (![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 256))
    throw new Error('Invalid satellite target size.')
  if (request.target && [west, east].some((lon) => [south, north].some((lat) => project(native, lon, lat) < 0)))
    throw new Error('The GOES scan does not cover the radar footprint.')
  const heights = new Float32Array(width * height).fill(NaN)
  for (let y = 0; y < height; y++) {
    const lat = south + ((y + 0.5) * (north - south)) / height
    for (let x = 0; x < width; x++) {
      const lng = west + ((x + 0.5) * span) / width
      const i = project(native, lng, lat)
      if (i < 0 || native.flags[i] !== 0) continue
      const raw = native.data[i]
      if (raw === native.fill || raw < native.validRange[0] || raw > native.validRange[1]) continue
      const metres = raw * native.scale + native.offset
      if (metres >= 0 && metres <= 20_000) heights[y * width + x] = metres
    }
  }
  if (!heights.some(Number.isFinite)) throw new Error('No good-quality cloud heights here. Try another scan.')
  return {
    time: new Date(time).toISOString(),
    startTime,
    endTime,
    source,
    sourceUrl,
    site,
    width,
    height,
    bounds,
    heights,
  }
}
