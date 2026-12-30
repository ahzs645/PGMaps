/**
 * WSR-88D Level II Archive II, generic digital radar data (message type 31).
 * See the NOAA Radar Operations Center RDA/RPG ICD (2620002), message 31.
 * Keep DREF reflectivity and the separately timed DVEL Doppler cut apart.
 */
import type { RadarVolume } from './types'
import type { RadarVelocity } from './velocity'

export interface Ray {
  azimuth: number
  elevation: number
  firstKm: number
  spacingKm: number
  scale: number
  offset: number
  gates: Uint8Array
}

export interface Sweep {
  rays: Ray[]
  angle: number
}

export interface RadarScan {
  site: string
  radar: NonNullable<RadarVolume['radar']>
  /** RVOL site elevation plus feedhorn height, metres above sea level. */
  antennaMetres?: number
  time: string
  endTime: string
  sweeps: Sweep[]
  velocity?: Sweep & Omit<RadarVelocity, 'data'>
}

const text = new TextDecoder('ascii')
const invalid = 'Expected a complete NEXRAD Level II WSR-88D volume (V03–V06) with message 31 reflectivity.'

/** Accept one uncompressed Archive II file, including its 24-byte header. */
export function parseLevel2(bytes: Uint8Array): RadarScan {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const site = text.decode(bytes.subarray(20, 24))
  // TDWR airport radars also use AR2V (V08) but have different beam geometry.
  const version = text.decode(bytes.subarray(0, 8))
  if (!/^AR2V000[3-6]$/.test(version) || !/^[A-Z][A-Z0-9]{3}$/.test(site)) throw new Error(invalid)

  let radar: RadarScan['radar'] | undefined
  let antennaMetres: number | undefined
  const cuts = new Map<number, Ray[]>()
  interface DopplerCut {
    rays: Ray[]
    start: number
    finish: number
    low: number
    high: number
  }
  const dopplerCuts: DopplerCut[] = []
  let doppler: DopplerCut | undefined
  let previousStatus: number | undefined
  let start: number | undefined
  let finish = -Infinity

  // Each record begins with a 12-byte communications header and a 16-byte
  // message header. Status and other legacy messages occupy fixed slots.
  for (let record = 24; record < bytes.length; ) {
    const body = record + 28
    if (body > bytes.length) throw new Error(invalid)
    const type = view.getUint8(record + 15)
    const length = type === 31 || type === 29 ? 12 + 2 * view.getUint16(record + 12) : 2432
    const end = record + length
    if (length < 28 || end > bytes.length) throw new Error(invalid)
    record = end
    if (type !== 31) continue
    if (body + 32 > end || view.getUint8(body + 16) !== 0 || view.getUint16(body + 18) > end - body) {
      throw new Error(invalid)
    }
    const status = view.getUint8(body + 21)
    // Status 3 starts a volume and 4 ends it. Reject partial or concatenated
    // scans even if the truncated file happens to end on a record boundary.
    if (
      (previousStatus === undefined) !== (status === 3) ||
      previousStatus === 4 ||
      view.getUint32(body) !== view.getUint32(20)
    ) {
      throw new Error(invalid)
    }
    previousStatus = status
    const date = view.getUint16(body + 8)
    const ms = view.getUint32(body + 4)
    const azimuth = view.getFloat32(body + 12)
    const elevation = view.getFloat32(body + 24)
    const number = view.getUint8(body + 22)
    const count = view.getUint16(body + 30)
    if (
      count > 32 ||
      body + 32 + count * 4 > end ||
      !(date > 0 && ms < 86400000 && azimuth >= 0 && azimuth <= 360 && elevation >= -5 && elevation < 90)
    ) {
      throw new Error(invalid)
    }

    // Radial status 0, 3 and 5 start distinct sweeps. Supplemental low
    // cuts may repeat an elevation. Never blend them into the original.
    if (status === 0 || status === 3 || status === 5) doppler = undefined
    const timestamp = (date - 1) * 86400000 + ms
    let velocityRay: Ray | undefined
    let nyquist = NaN
    for (let i = 0; i < count; i++) {
      const pointer = view.getUint32(body + 32 + i * 4)
      if (!pointer) continue
      const block = body + pointer
      if (pointer < 32 + count * 4 || block + 4 > end) throw new Error(invalid)
      const id = text.decode(bytes.subarray(block, block + 4))
      if (id === 'RVOL' && !radar) {
        if (block + 16 > end) throw new Error(invalid)
        const latitude = view.getFloat32(block + 8)
        const longitude = view.getFloat32(block + 12)
        if (!(Math.abs(latitude) < 85 && Math.abs(longitude) <= 180)) throw new Error(invalid)
        radar = { longitude, latitude }

        // NOAA ICD 2620002, message 31, Volume Data Constant Block.
        // Keep antenna-relative radar usable if this optional datum is absent.
        const length = view.getUint16(block + 4)
        if (length >= 20 && block + length <= end) {
          const base = view.getInt16(block + 16)
          const feedhorn = view.getUint16(block + 18)
          if (base >= -100 && base <= 12000 && feedhorn <= 1000) antennaMetres = base + feedhorn
        }
      }
      if (id === 'RRAD' && block + 18 <= end && view.getUint16(block + 4) >= 18) {
        const speed = view.getUint16(block + 16) / 100
        if (speed > 0) nyquist = speed
      }
      if (id !== 'DREF' && id !== 'DVEL') continue
      if (block + 28 > end || view.getUint8(block + 19) !== 8) throw new Error(invalid)
      const size = view.getUint16(block + 8)
      if (id === 'DVEL' && size === 0) continue
      const firstKm = view.getInt16(block + 10) / 1000
      const spacingKm = view.getUint16(block + 12) / 1000
      const scale = view.getFloat32(block + 20)
      const offset = view.getFloat32(block + 24)
      if (!size || block + 28 + size > end || !spacingKm || !Number.isFinite(offset) || !(scale > 0 && scale < 1000)) {
        throw new Error(invalid)
      }
      const gates = bytes.subarray(block + 28, block + 28 + size)
      const ray = {
        azimuth,
        elevation,
        firstKm,
        spacingKm,
        scale,
        offset,
        gates,
      }
      if (id === 'DVEL') {
        velocityRay = ray
        continue
      }
      const rays = cuts.get(number) ?? []
      if (rays.length >= 1440 || cuts.size > 64) throw new Error(invalid)
      rays.push(ray)
      cuts.set(number, rays)
      // The first reflectivity radial carries milliseconds. Older archive
      // headers can be several seconds later, and Doppler is a separate cut.
      start ??= timestamp
      finish = Math.max(finish, timestamp)
    }
    // The RRAD block may appear after the moment it describes.
    if (velocityRay) {
      if (!doppler) {
        if (dopplerCuts.length >= 64) throw new Error(invalid)
        doppler = {
          rays: [],
          start: timestamp,
          finish: timestamp,
          low: Infinity,
          high: -Infinity,
        }
        dopplerCuts.push(doppler)
      }
      if (doppler.rays.length >= 1440) throw new Error(invalid)
      doppler.rays.push(velocityRay)
      doppler.finish = timestamp
      doppler.low = Math.min(doppler.low, nyquist)
      doppler.high = Math.max(doppler.high, nyquist)
    }
  }

  // A split cut samples the same elevation twice. Keep the first (surveillance)
  // pass, avoiding double-counting a later Doppler pass or supplemental low cut.
  const sweeps: Sweep[] = []
  for (const rays of cuts.values()) {
    const angle = rays.reduce((sum, ray) => sum + ray.elevation, 0) / rays.length
    if (sweeps.some((sweep) => Math.abs(sweep.angle - angle) < 0.2)) continue
    rays.sort((a, b) => a.azimuth - b.azimuth)
    sweeps.push({ rays, angle })
  }
  if (previousStatus !== 4 || !radar || start === undefined || sweeps.length < 2) throw new Error(invalid)
  sweeps.sort((a, b) => a.angle - b.angle)
  let velocity: RadarScan['velocity']
  for (const cut of dopplerCuts) {
    const { rays, low, high } = cut
    const angle = rays.reduce((sum, ray) => sum + ray.elevation, 0) / rays.length
    // As for reflectivity, preserve the first pass at a nominal elevation.
    if (velocity && angle >= velocity.angle - 0.2) continue
    rays.sort((a, b) => a.azimuth - b.azimuth)
    velocity = {
      rays,
      angle: Number(angle.toFixed(2)),
      time: new Date(cut.start).toISOString(),
      endTime: new Date(cut.finish).toISOString(),
      nyquistMin: Number.isFinite(low) ? low : null,
      nyquistMax: Number.isFinite(high) ? high : null,
    }
  }
  return {
    site,
    radar,
    antennaMetres,
    time: new Date(start).toISOString(),
    endTime: new Date(finish).toISOString(),
    sweeps,
    velocity,
  }
}
