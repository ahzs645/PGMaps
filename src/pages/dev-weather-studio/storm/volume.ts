import type { ForecastFrame, WindLevel } from '../forecast/types'
import { RADAR_OFFSET, RADAR_SCALE, type RadarVolume, type StormSurfaceFlow } from '../radar-volume/types'
import { humidityCode, humidityStats } from './humidity'
import { groundHit, type TerrainSurface } from './terrainSurface'
import { clipping, domainKm, screenRay, type Projection } from './projection'
import { clamp, type StormSettings, type Vec3 } from './types'

export function dbz(code: number) {
  return code < 2 ? null : (code - RADAR_OFFSET) / RADAR_SCALE
}

export const radarCode = (value: number) => clamp(Math.round(value * RADAR_SCALE + RADAR_OFFSET), 2, 255)
export const levelKm = (volume: RadarVolume, fraction: number) =>
  volume.bottomKm + fraction * (volume.topKm - volume.bottomKm)

/** Approximate pressure-level heights in a standard atmosphere. */
export function windHeightKm(level: WindLevel) {
  if (level === 'surface') return 0.01
  return level >= 226.32 ? 44.33 * (1 - (level / 1013.25) ** 0.190263) : 11 + 6.3416 * Math.log(226.32 / level)
}

export interface EstimatedVolume extends RadarVolume {
  estimate: {
    cloud: Uint8Array
    frame: ForecastFrame
    missingRates: number
    wind: StormWind
    /** Pressure levels in order of increasing standard-atmosphere height. */
    flightWinds: { level: number; km: number; u: Float32Array; v: Float32Array }[]
  }
}

export const isEstimated = (volume: RadarVolume): volume is EstimatedVolume => 'estimate' in volume

export type StormWind = Omit<StormSurfaceFlow, 'level'> & { level: WindLevel }
const windCache = new WeakMap<StormWind, StormWind | null>()

/** A model overlay keeps its own valid time and grid, even on an observed scan. */
export function stormWind(volume: RadarVolume) {
  const field = isEstimated(volume) ? volume.estimate.wind : volume.surfaceFlow
  if (!field) return null
  if (!windCache.has(field)) {
    const valid = (i: number) => Number.isFinite(field.u[i]) && Number.isFinite(field.v[i])
    const gust =
      field.level === 'surface' && field.gust?.some((value, i) => Number.isFinite(value) && value >= 0 && valid(i))
        ? field.gust
        : undefined
    windCache.set(field, field.u.some((_, i) => valid(i)) ? { ...field, gust } : null)
  }
  return windCache.get(field) ?? null
}

export function displaySettings(volume: RadarVolume | null, settings: StormSettings): StormSettings {
  const wind = settings.wind && !!volume && !!stormWind(volume)
  if (volume?.atmosphere)
    return {
      ...settings,
      threshold: settings.humidityThreshold,
      style: settings.humidityStyle === 'white' ? 'cloud' : 'reflectivity',
      rain: false,
      lightning: false,
      wind,
      cores: false,
    }
  if (volume?.satellite)
    return {
      ...settings,
      rain: false,
      lightning: false,
      wind,
      cores: false,
    }
  return volume && isEstimated(volume)
    ? {
        ...settings,
        style: settings.forecastStyle,
        threshold: settings.forecastThreshold,
        wind,
      }
    : { ...settings, wind }
}

/**
 * This reconstruction is illustrative. Marshall–Palmer Z = 200 R^1.6 gives
 * an equivalent surface reflectivity from mean precipitation rate. The
 * taper above base and the broad, overlapping cloud bands are display
 * assumptions, never radar observations. Keep cloud fractions on a separate
 * channel so overcast skies cannot manufacture a radar echo.
 */
export function estimateStormVolume(
  frame: ForecastFrame,
  source: Pick<StormWind, 'provider' | 'sourceUrl'> = { provider: 'Forecast', sourceUrl: '' },
  profile: readonly ForecastFrame[] = [frame],
): EstimatedVolume | null {
  const { grid, fields, accumulationHours, cloudLayers } = frame
  const { width, height, west, east, south, north } = grid
  if (width < 2 || height < 2 || !(east > west && north > south)) return null
  const depth = 32
  const data = new Uint8Array(width * height * depth)
  const cloud = new Uint8Array(data.length)
  let valid = false
  let missingRates = 0
  for (let i = 0; i < width * height; i++) {
    const amount = fields.precipitation[i]
    const rate = accumulationHours > 0 && amount >= 0 ? amount / accumulationHours : NaN
    if (!Number.isFinite(rate)) missingRates++
    const low = cloudLayers.low[i]
    const mid = cloudLayers.mid[i]
    const high = cloudLayers.high[i]
    const total = fields.cloud[i]
    const layered = [low, mid, high].some(Number.isFinite)
    if (!Number.isFinite(rate) && !Number.isFinite(total) && !layered) continue
    valid = true
    const base = Number.isFinite(rate) && rate > 0 ? 10 * Math.log10(200 * rate ** 1.6) : -Infinity
    const top = clamp(4 + Math.log1p(Math.max(0, rate)) * 2.5, 4, 15)
    // Forecast rows start in the north. Radar textures start in the south.
    const xy = (height - 1 - Math.floor(i / width)) * width + (i % width)
    for (let z = 0; z < depth; z++) {
      const idx = xy + z * width * height
      const km = (z + 0.5) / 2
      if (base > -32 && km < top) {
        const echo = base - 25 * (km / top) ** 2
        if (echo >= -32) data[idx] = radarCode(echo)
      }
      const band = (amount: number, center: number, radius: number) =>
        Number.isFinite(amount) ? amount * Math.max(0, 1 - ((km - center) / radius) ** 2) : 0
      const coverage = layered
        ? Math.max(band(low, 1.6, 1.3), band(mid, 4.8, 2.4), band(high, 9.8, 3.7))
        : band(total, 4, 3)
      cloud[idx] = Math.round(clamp(coverage / 100, 0, 1) * 255)
    }
  }
  if (!valid) return null
  const dx = (east - west) / (2 * (width - 1))
  const dy = (north - south) / (2 * (height - 1))
  // The HUD samples by native cell index. A shifted grid or a different valid
  // time would silently report wind from the wrong column. 10 m is above
  // local terrain and cannot bound a pressure profile.
  const flightWinds: EstimatedVolume['estimate']['flightWinds'] = []
  for (const { grid: g, time, level, u, v } of profile) {
    if (level === 'surface' || time !== frame.time || g.width !== width || g.height !== height) continue
    if (g.west !== west || g.east !== east || g.south !== south || g.north !== north) continue
    if (u.length !== width * height || v.length !== width * height) continue
    flightWinds.push({ level, km: windHeightKm(level), u, v })
  }
  flightWinds.sort((a, b) => a.km - b.km)
  return {
    width,
    height,
    depth,
    data,
    bounds: [west - dx, south - dy, east + dx, north + dy],
    bottomKm: 0,
    topKm: 16,
    time: new Date(frame.time).toISOString(),
    site: 'Forecast',
    estimate: {
      cloud,
      frame,
      missingRates,
      flightWinds,
      wind: { ...source, grid, time: frame.time, level: frame.level, u: frame.u, v: frame.v, gust: fields.gust },
    },
  }
}

/** Larger weather model grids need more exaggeration to see the troposphere. */
export function verticalScale(volume: RadarVolume, factor: number) {
  const [width, height] = domainKm(volume, 1)
  return Math.max(1, Math.round(Math.max(width, height) / 100)) * factor
}

interface Summary {
  maximum: number | null
  peakIndex: number
  echoTopKm: number | null
  tops?: { minimum: number; maximum: number; count: number }
}

export function voxelHeightKm(volume: RadarVolume, index: number) {
  const z = Math.floor(index / (volume.width * volume.height))
  return volume.sourceLevelsKm?.[z] ?? levelKm(volume, (z + 0.5) / volume.depth)
}

export function summarize(volume: RadarVolume): Summary {
  if (volume.atmosphere) {
    const { maximum, peakIndex } = humidityStats(volume)
    return { maximum, peakIndex, echoTopKm: null }
  }
  if (volume.satellite) {
    let minimum = Infinity,
      maximum = -Infinity,
      count = 0,
      peakIndex = -1
    volume.satellite.heights.forEach((value, i) => {
      if (!Number.isFinite(value)) return
      count++
      minimum = Math.min(minimum, value)
      if (value > maximum) {
        maximum = value
        peakIndex = i
      }
    })
    return {
      maximum: null,
      peakIndex,
      echoTopKm: null,
      tops: count ? { minimum, maximum, count } : undefined,
    }
  }
  const { data } = volume
  // Codes 0 and 1 are both missing. Neither can anchor the flight camera.
  let peak = 1
  let top = -1
  let peakIndex = -1
  const echo = radarCode(18)
  for (let i = 0; i < data.length; i++) {
    if (data[i] > peak) {
      peak = data[i]
      peakIndex = i
    }
    if (data[i] >= echo) top = i
  }
  return {
    maximum: dbz(peak),
    peakIndex,
    echoTopKm: top < 0 ? null : voxelHeightKm(volume, top),
  }
}

export function cellCenter(volume: RadarVolume, index: number): Vec3 {
  const column = index % (volume.width * volume.height)
  const height = volume.satellite?.heights[column]
  return [
    ((index % volume.width) + 0.5) / volume.width,
    ((Math.floor(index / volume.width) % volume.height) + 0.5) / volume.height,
    height != null
      ? (height - volume.bottomKm) / (volume.topKm - volume.bottomKm)
      : (Math.floor(index / (volume.width * volume.height)) + 0.5) / volume.depth,
  ]
}

/** Pick the strongest original voxel along the ray, independent of shading or colour interpolation. */
export function pickEcho(
  volume: RadarVolume,
  settings: StormSettings,
  p: Projection,
  x: number,
  y: number,
  terrain?: TerrainSurface,
) {
  const { min, max } = clipping(volume, settings, p)
  const { origin, direction } = screenRay(p, x, y)
  const dimensions = [volume.width, volume.height, volume.depth]
  let near = 0
  let far = terrain ? groundHit(terrain, ...origin, ...direction) : Infinity
  for (let i = 0; i < 3; i++) {
    if (Math.abs(direction[i]) < 1e-10) {
      if (origin[i] < min[i] || origin[i] > max[i]) return null
    } else {
      const a = (min[i] - origin[i]) / direction[i]
      const b = (max[i] - origin[i]) / direction[i]
      near = Math.max(near, Math.min(a, b))
      far = Math.min(far, Math.max(a, b))
    }
  }
  if (!(near < far)) return null
  // Walk cell boundaries to include thin corner crossings without stepping
  // through arbitrary sub-pixel samples at high zoom.
  const position = direction.map((d, i) =>
    clamp(Math.floor((origin[i] + d * near) * dimensions[i]), 0, dimensions[i] - 1),
  )
  const delta = direction.map((d, i) => 1 / Math.abs(d * dimensions[i]))
  const next = direction.map((d, i) =>
    Math.abs(d) < 1e-10 ? Infinity : ((position[i] + Number(d > 0)) / dimensions[i] - origin[i]) / d,
  )
  let selected = -1
  let best = (volume.atmosphere ? humidityCode(settings.humidityThreshold) : radarCode(settings.threshold)) - 1
  while (near < far) {
    const index = position[0] + volume.width * (position[1] + volume.height * position[2])
    const axis = next.indexOf(Math.min(...next))
    if (volume.satellite && next[axis] > near && volume.satellite.cloud[index] > 0) {
      const height = volume.satellite.heights[index % (volume.width * volume.height)]
      if (height >= settings.minimumTopKm) return index
    }
    if (!volume.satellite && next[axis] > near && volume.data[index] > best) {
      selected = index
      best = volume.data[index]
    }
    near = next[axis]
    position[axis] += Math.sign(direction[axis])
    if (position[axis] < 0 || position[axis] >= dimensions[axis]) break
    next[axis] += delta[axis]
  }
  return selected < 0 ? null : selected
}
