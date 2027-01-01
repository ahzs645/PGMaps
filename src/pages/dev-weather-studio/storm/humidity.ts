import type { ForecastAtmosphere } from '../forecast'
import type { RadarVolume } from '../radar-volume/types'

const STEP_METRES = 200

export const modelName = (provider: string) => provider.match(/\b(?:HRDPS|GFS)\b/)?.[0] ?? provider

function validRh(percent: number) {
  return Number.isFinite(percent) && percent >= 0 && percent <= 100
}

/** Preserve 0% RH as a valid reading. Codes 0 and 1 remain unavailable. */
export function humidityCode(percent: number): number {
  return validRh(percent) ? Math.round(percent * 2) + 2 : 0
}

export function decodeHumidity(code: number): number | null {
  return Number.isInteger(code) && code >= 2 && code <= 202 ? (code - 2) / 2 : null
}

/**
 * Model relative humidity, interpolated in height between adjacent pressure
 * surfaces. Model geopotential metres approximate metres above sea level.
 * Each column stays on its source grid node. The 2 m field is independent
 * and never fills the gap between the terrain and the lowest pressure level.
 */
export function humidityVolume(frame: ForecastAtmosphere): RadarVolume {
  const { grid, time, issuedAt, provider, sourceUrl, levels, terrain, surfacePressure, u, v } = frame
  const { width, height, west, east, south, north } = grid
  const size = width * height
  const site = modelName(provider)
  if (
    ![width, height].every((n) => Number.isInteger(n) && n >= 2) ||
    !(east > west && north > south) ||
    !Number.isFinite(west + east + south + north) ||
    [terrain, surfacePressure, u, v].some((field) => field.length !== size) ||
    levels.length < 2 ||
    levels.some((plane) => [plane.height, plane.humidity, plane.u, plane.v].some((field) => field.length !== size))
  )
    throw Error('Invalid ' + site + ' atmosphere grid.')

  // The 250 hPa surface can exceed 11 km. Keep a fixed ceiling throughout a
  // run and reserve negative heights where the model resolves a depression.
  const ceiling = levels[levels.length - 1].level <= 250 ? 12000 : 11000
  const base = terrain.some((z) => z < -STEP_METRES / 2) ? -600 : 0
  const depth = (ceiling - base) / STEP_METRES
  const data = new Uint8Array(size * depth)
  for (let p = 1; p < levels.length; p++) {
    const lower = levels[p - 1]
    const upper = levels[p]
    if (!(lower.level > upper.level && upper.level > 0))
      throw Error(site + ' pressure levels must decrease with height.')
    for (let i = 0; i < size; i++) {
      const bottom = lower.height[i]
      const top = upper.height[i]
      const a = lower.humidity[i]
      const b = upper.humidity[i]
      if (
        !Number.isFinite(bottom + top + terrain[i] + surfacePressure[i]) ||
        !(top > bottom && bottom > terrain[i] && lower.level < surfacePressure[i]) ||
        !validRh(a) ||
        !validRh(b)
      )
        continue

      // Forecast rows start in the north, while the texture starts in the south.
      const column = (height - 1 - Math.floor(i / width)) * width + (i % width)
      const start = Math.max(0, Math.ceil((bottom - base) / STEP_METRES - 0.5))
      const end = Math.min(depth - 1, Math.floor((top - base) / STEP_METRES - 0.5))
      for (let z = start; z <= end; z++) {
        const metres = base + (z + 0.5) * STEP_METRES
        const rh = a + ((b - a) * (metres - bottom)) / (top - bottom)
        data[column + z * size] = humidityCode(rh)
      }
    }
  }

  // Source bounds pass through the outer cell centres, volume bounds are edges.
  const dx = (east - west) / (2 * (width - 1))
  const dy = (north - south) / (2 * (height - 1))
  const source = { grid, time, issuedAt, provider, sourceUrl }
  return {
    width,
    height,
    depth,
    data,
    bounds: [west - dx, south - dy, east + dx, north + dy],
    bottomKm: base / 1000,
    topKm: ceiling / 1000,
    datum: 'asl',
    site,
    time: new Date(time).toISOString(),
    sourceUrl,
    atmosphere: frame,
    surfaceFlow: { ...source, level: 'surface', u, v },
    upperWind: { ...source, levels },
  }
}

/** Fraction of supported display cells meeting the threshold, after 0.5%
 * quantization. Missing cells never count as dry air. */
export function humidityStats(volume: RadarVolume, threshold = 85) {
  let count = 0
  let eligible = 0
  let maximum: number | null = null
  let peakIndex = -1
  for (let i = 0; i < volume.data.length; i++) {
    const value = decodeHumidity(volume.data[i])
    if (value === null) continue
    count++
    if (value >= threshold) eligible++
    if (maximum === null || value > maximum) {
      peakIndex = i
      maximum = value
    }
  }
  return { count, total: volume.data.length, maximum, peakIndex, eligible, fraction: count ? eligible / count : null }
}
