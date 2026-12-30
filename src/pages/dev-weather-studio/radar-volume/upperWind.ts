import { sampleField } from '../forecast/sample'
import type { StormSurfaceFlow, StormUpperWind } from './types'

type Samples = (number | null)[]
export type ProfileArchive = Pick<StormUpperWind, 'provider' | 'sourceUrl' | 'grid'> & {
  time: string
  issuedAt: string
  units: { u: string; v: string; height: string }
  levels: { level: number; u: Samples; v: Samples; height: Samples }[]
}

const invalid = 'The wind profile is incomplete or does not match this GOES replay.'
// Keep this sequence in sync with scripts/weather-studio/cloud-profiles.py.
// Reject a dropped pressure plane instead of interpolating across that gap.
const pressures = [975, 925, 850, 700, 500, 300, 250, 200, 150, 100, 70, 50]

/** Check the forecast cycle, valid time, definition and footprint against
 * the companion surface archive. Never attach a different case's profile. */
export function decodeUpperWind(raw: ProfileArchive, surface: StormSurfaceFlow): StormUpperWind {
  const { grid, provider, sourceUrl, time, issuedAt } = surface
  const { width, height, west, east, north, south } = grid
  if (
    !raw?.grid ||
    issuedAt == null ||
    Date.parse(raw.issuedAt) !== issuedAt ||
    Date.parse(raw.time) !== time ||
    raw.sourceUrl !== sourceUrl ||
    raw.provider !== provider ||
    raw.grid.width !== width ||
    raw.grid.height !== height ||
    raw.grid.west !== west ||
    raw.grid.east !== east ||
    raw.grid.north !== north ||
    raw.grid.south !== south ||
    raw.units?.u !== 'm/s' ||
    raw.units.v !== 'm/s' ||
    raw.units.height !== 'gpm' ||
    !Array.isArray(raw.levels) ||
    raw.levels.length !== pressures.length
  )
    throw Error(invalid)

  function read(values: Samples, min: number, max: number) {
    if (!Array.isArray(values) || values.length !== width * height) throw Error(invalid)
    return Float32Array.from(values, (v) => (typeof v === 'number' && v >= min && v <= max ? v : NaN))
  }
  const levels: StormUpperWind['levels'] = []
  const previousHeight = new Float32Array(width * height).fill(-Infinity)
  for (const item of raw.levels) {
    const level = pressures[levels.length]
    if (item?.level !== level) throw Error(invalid)
    const u = read(item.u, -200, 200)
    const v = read(item.v, -200, 200)
    const height = read(item.height, -500, 32000)
    let valid = false
    for (let i = 0; i < height.length; i++) {
      if (!Number.isFinite(height[i] + u[i] + v[i])) {
        height[i] = u[i] = v[i] = NaN
      } else {
        if (previousHeight[i] >= height[i]) throw Error(invalid)
        previousHeight[i] = height[i]
        valid = true
      }
    }
    if (!valid) throw Error(invalid)
    levels.push({ level, u, v, height })
  }
  return { grid, provider, sourceUrl, time, issuedAt, levels }
}

/** Supported pressure surfaces vary spatially. Ground and holes mask
 * all three fields together. A range alone cannot establish coverage. */
export function upperWindRange(profile: StormUpperWind, lng: number, lat: number) {
  let bottom = Infinity
  let top = -Infinity
  for (const plane of profile.levels) {
    const height = sampleField(profile.grid, plane.height, lng, lat)
    if (!Number.isFinite(height)) continue
    bottom = Math.min(bottom, height)
    top = Math.max(top, height)
  }
  return bottom <= top ? { bottom, top } : null
}
/** The two valid pressure surfaces must straddle the requested ASL height.
 * Model geopotential metres approximate metres above sea level for this display.
 * Wind components are interpolated separately. No nearest-level fallback,
 * cross-time blending or extrapolation through masked levels. */
export function sampleUpperWind(profile: StormUpperWind, lng: number, lat: number, metres: number) {
  if (!Number.isFinite(metres)) return null
  const { grid } = profile
  let previous: { level: number; u: number; v: number; height: number } | undefined
  for (const plane of profile.levels) {
    const height = sampleField(grid, plane.height, lng, lat)
    const u = sampleField(grid, plane.u, lng, lat)
    const v = sampleField(grid, plane.v, lng, lat)
    if (!Number.isFinite(height + u + v)) {
      previous = undefined
      continue
    }
    if (height === metres) return { u, v, lower: plane.level, upper: plane.level }
    if (previous && previous.height < metres && metres < height) {
      const t = (metres - previous.height) / (height - previous.height)
      return {
        u: previous.u + t * (u - previous.u),
        v: previous.v + t * (v - previous.v),
        lower: previous.level,
        upper: plane.level,
      }
    }
    previous = { u, v, height, level: plane.level }
  }
  return null
}
