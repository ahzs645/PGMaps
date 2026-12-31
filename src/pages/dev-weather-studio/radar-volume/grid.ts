import type { RadarScan, Ray } from './level2'
import { velocityCode, UNSAMPLED, type RadarVelocity } from './velocity'
import { RADAR_OFFSET, RADAR_SCALE, type RadarGrid, type RadarVolume } from './types'

const DEG = Math.PI / 180
const EARTH_KM = 6371
// Standard 4/3 effective Earth radius approximation for beam refraction.
const REFRACTED_KM = (EARTH_KM * 4) / 3

/** Use the same footprint throughout a station sequence, even when cells move. */
export function stationGrid({ longitude, latitude }: RadarScan['radar']): RadarGrid {
  const dy = 110 / (EARTH_KM * DEG)
  const dx = dy / Math.cos(latitude * DEG)
  return {
    width: 176,
    height: 176,
    depth: 48,
    bottomKm: 0,
    topKm: 18,
    bounds: [longitude - dx, latitude - dy, longitude + dx, latitude + dy],
  }
}

function nearestRay(rays: Ray[], azimuth: number) {
  // Binary search in measured azimuths, wrapping across north.
  let lo = 0
  let hi = rays.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (rays[mid].azimuth < azimuth) lo = mid + 1
    else hi = mid
  }
  const before = rays[lo - 1] ?? rays[rays.length - 1]
  const after = rays[lo] ?? rays[0]
  const backward = (azimuth - before.azimuth + 360) % 360
  const forward = (after.azimuth - azimuth + 360) % 360
  if (Math.min(backward, forward) > 0.8) return undefined
  return backward < forward ? before : after
}

/**
 * Grid the measured beam centres onto lon/lat columns. Horizontal sampling
 * uses the closest azimuth and range gate, vertical sampling interpolates
 * dBZ between neighbouring observed cuts. Never treat missing as zero dBZ.
 */
export function gridReflectivity(scan: RadarScan, grid: RadarGrid): RadarVolume {
  const { width, height, depth, bounds, bottomKm, topKm } = grid
  const data = new Uint8Array(width * height * depth)
  const cut = scan.velocity
  const velocity: RadarVelocity | undefined = cut
    ? {
        data: new Int16Array(width * height).fill(UNSAMPLED),
        time: cut.time,
        endTime: cut.endTime,
        angle: cut.angle,
        nyquistMin: cut.nyquistMin,
        nyquistMax: cut.nyquistMax,
      }
    : undefined
  const [west, south, east, north] = bounds
  const lat0 = scan.radar.latitude * DEG
  const sin0 = Math.sin(lat0)
  const cos0 = Math.cos(lat0)
  const n = scan.sweeps.length
  const heights = new Float64Array(n)
  const levels = new Float64Array(n)
  for (let y = 0; y < height; y++) {
    const lat = (south + ((y + 0.5) / height) * (north - south)) * DEG
    for (let x = 0; x < width; x++) {
      const lon = west + ((x + 0.5) / width) * (east - west)
      const delta = (lon - scan.radar.longitude) * DEG
      const dx = Math.cos(lat) * Math.sin(delta)
      const dy = cos0 * Math.sin(lat) - sin0 * Math.cos(lat) * Math.cos(delta)
      const azimuth = (Math.atan2(dx, dy) / DEG + 360) % 360
      const arc = (EARTH_KM * Math.asin(Math.hypot(dx, dy))) / REFRACTED_KM

      if (cut && velocity) {
        const ray = nearestRay(cut.rays, azimuth)
        if (ray) {
          // One observed gate. Interpolation across a Nyquist wrap can
          // fabricate calm pixels in the middle of a strong velocity couplet.
          const range = (REFRACTED_KM * Math.sin(arc)) / Math.cos(ray.elevation * DEG + arc)
          const gate = Math.round((range - ray.firstKm) / ray.spacingKm)
          velocity.data[y * width + x] = velocityCode(ray.gates[gate], ray.scale, ray.offset)
        }
      }
      for (let j = 0; j < n; j++) {
        const sweep = scan.sweeps[j]
        const ray = nearestRay(sweep.rays, azimuth)
        const theta = (ray?.elevation ?? sweep.angle) * DEG
        const range = (REFRACTED_KM * Math.sin(arc)) / Math.cos(theta + arc)
        heights[j] = REFRACTED_KM * (Math.cos(theta) / Math.cos(theta + arc) - 1)
        levels[j] = NaN
        if (!ray) continue
        const value = ray.gates[Math.round((range - ray.firstKm) / ray.spacingKm)]
        if (value >= 2) levels[j] = (value - ray.offset) / ray.scale
      }

      // Do not fill the cone of silence, extrapolate to the surface or
      // bridge a missing cut. Half a beamwidth either side is still sampled.
      const halfBeam = REFRACTED_KM * arc * Math.tan(0.5 * DEG)
      let upper = 0
      for (let z = 0; z < depth; z++) {
        const km = bottomKm + ((z + 0.5) / depth) * (topKm - bottomKm)
        while (upper < n && heights[upper] < km) upper++
        const lower = upper - 1
        const below = km - heights[lower]
        const above = heights[upper] - km
        const a = levels[lower]
        const b = levels[upper]
        let dbz = NaN
        if (Number.isFinite(a) && Number.isFinite(b) && below + above <= 4) {
          dbz = a + ((b - a) * below) / (below + above)
        } else if (below <= halfBeam && Number.isFinite(a)) dbz = a
        else if (above <= halfBeam && Number.isFinite(b)) dbz = b
        if (Number.isFinite(dbz)) {
          data[(z * height + y) * width + x] = Math.max(2, Math.min(255, Math.round(dbz * RADAR_SCALE + RADAR_OFFSET)))
        }
      }
    }
  }
  return {
    ...grid,
    data,
    radar: scan.radar,
    antennaMetres: scan.antennaMetres,
    velocity,
    site: scan.site,
    time: scan.time,
    endTime: scan.endTime,
    elevations: scan.sweeps.map((sweep) => Number(sweep.angle.toFixed(2))),
  }
}
