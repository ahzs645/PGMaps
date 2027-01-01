import {
  degreesToRadians,
  ecfToLookAngles,
  eciToEcf,
  gstime,
  json2satrec,
  propagate,
  type OMMJsonObject,
} from 'satellite.js'
import type { Site } from './weather'

export const KP_URL = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json'
export const ORBITS_URL = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=gnss&FORMAT=json'
export const SYSTEMS = ['GPS', 'GLONASS', 'Galileo', 'BeiDou'] as const
type System = (typeof SYSTEMS)[number]

type Kp = { start: number; value: number; status: 'observed' | 'estimated' | 'predicted' }
const KP_WINDOW = 3 * 3600

// Both providers report UTC without necessarily including a zone marker.
function utcSeconds(tag: unknown) {
  if (typeof tag !== 'string' || !/^\d{4}-\d{2}-\d{2}[T ]\d\d:\d\d:\d\d(?:\.\d+)?Z?$/.test(tag)) return NaN
  return Date.parse(tag.replace(' ', 'T').replace(/Z?$/, 'Z')) / 1000
}

function numberValue(value: unknown) {
  if (typeof value === 'number') return value
  return typeof value === 'string' && value.trim() ? Number(value) : NaN
}

export function parseKp(input: unknown) {
  const result = new Map<number, Kp>()
  if (Array.isArray(input)) {
    for (const row of input) {
      // SWPC also publishes the older table format with a header row.
      const [tag, raw, status] = Array.isArray(row) ? row : [row?.time_tag, row?.kp, row?.observed]
      const start = utcSeconds(tag)
      const value = numberValue(raw)
      if (!Number.isFinite(start) || start % KP_WINDOW || !Number.isFinite(value) || value < 0 || value > 9) continue
      if (status === 'observed' || status === 'estimated' || status === 'predicted')
        result.set(start, { start, value, status })
    }
  }
  if (!result.size) throw Error('No planetary Kp intervals')
  return result
}

export function kpAt(records: Map<number, Kp> | null | undefined, time: number) {
  return records?.get(Math.floor(time / KP_WINDOW) * KP_WINDOW) ?? null
}

// Only within CelesTrak's GNSS group, whose COSMOS entries are GLONASS.
// GSAT-8, for example, is an augmentation satellite, not Galileo.
function systemOf(name: string): System | null {
  if (/^GPS\b/.test(name)) return 'GPS'
  if (/^COSMOS\s+\d{4}\b|\bGLONASS\b/.test(name)) return 'GLONASS'
  if (/\bGALILEO\b/.test(name)) return 'Galileo'
  if (/^BEIDOU\b/.test(name)) return 'BeiDou'
  return null
}

type Orbit = { system: System; epoch: number; elements: OMMJsonObject }
const orbitalFields = [
  'MEAN_MOTION',
  'ECCENTRICITY',
  'INCLINATION',
  'RA_OF_ASC_NODE',
  'ARG_OF_PERICENTER',
  'MEAN_ANOMALY',
  'BSTAR',
  'MEAN_MOTION_DOT',
  'MEAN_MOTION_DDOT',
]

export function parseOrbits(input: unknown) {
  const records = new Map<number, Orbit>()
  if (Array.isArray(input)) {
    for (const row of input) {
      const system = systemOf(row?.OBJECT_NAME)
      const epoch = utcSeconds(row?.EPOCH)
      const id = numberValue(row?.NORAD_CAT_ID)
      if (!system || !Number.isFinite(epoch) || !Number.isSafeInteger(id) || id <= 0) continue
      // satellite.js coerces null to 0. Reject incomplete orbital elements
      // before deduplicating, so a bad update cannot replace a usable orbit.
      if (!orbitalFields.every((field) => Number.isFinite(numberValue(row[field])))) continue
      if (row.MEAN_MOTION <= 0 || row.ECCENTRICITY < 0 || row.ECCENTRICITY >= 1) continue
      if ((records.get(id)?.epoch ?? -Infinity) < epoch) records.set(id, { system, epoch, elements: row })
    }
  }
  if (!records.size) throw Error('No GNSS elements')
  return [...records.values()]
}

export function satelliteCounts(orbits: Orbit[], site: Site, time: number, maskDegrees: number) {
  const date = new Date(time * 1000)
  const sidereal = gstime(date)
  const observer = { latitude: degreesToRadians(site.lat), longitude: degreesToRadians(site.lng), height: 0 }
  const mask = degreesToRadians(maskDegrees)
  const counts: Record<System, number | null> = { GPS: null, GLONASS: null, Galileo: null, BeiDou: null }
  let skipped = 0
  for (const { system, epoch, elements } of orbits) {
    // Bound extrapolation in either direction. A missing constellation is
    // unknown, distinct from one with usable orbits all below the mask.
    if (Math.abs(epoch - time) > 7 * 86400) {
      skipped++
      continue
    }
    const state = propagate(json2satrec(elements), date)
    const elevation = state ? ecfToLookAngles(observer, eciToEcf(state.position, sidereal)).elevation : NaN
    if (!Number.isFinite(elevation)) {
      skipped++
      continue
    }
    counts[system] = (counts[system] ?? 0) + Number(elevation >= mask)
  }
  return { counts, skipped }
}
