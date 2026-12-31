import { fieldColor } from '../fields/scales'
import { humidityCode } from './humidity'
import type { RadarVolume } from '../radar-volume/types'
import { cloudHeightColor, type SatelliteData } from '../satellite/types'
import { clamp } from './types'
import { isEstimated, radarCode, dbz } from './volume'

// One transfer function for WebGL, the canvas fallback, the section and legend.
export const REFLECTIVITY_STOPS: [number, string][] = [
  [-32, '#384978'],
  [-10, '#535bad'],
  [0, '#616fc9'],
  [10, '#437de3'],
  [20, '#268bff'],
  [25, '#0ac8ff'],
  [30, '#16e1ff'],
  [35, '#15efbf'],
  [40, '#70ed69'],
  [45, '#ffdf34'],
  [50, '#ff6837'],
  [55, '#ff3344'],
  [60, '#fa3682'],
  [65, '#e17cfb'],
  [70, '#b5a3ff'],
  [80, '#fff1ff'],
]

function palette() {
  const lut = new Uint8Array(256 * 4)
  for (let i = 2; i < 256; i++) {
    const value = dbz(i)!
    let next = 1
    while (next < REFLECTIVITY_STOPS.length - 1 && value > REFLECTIVITY_STOPS[next][0]) next++
    const [a, colorA] = REFLECTIVITY_STOPS[next - 1]
    const [b, colorB] = REFLECTIVITY_STOPS[next]
    const f = clamp((value - a) / (b - a), 0, 1)
    for (let c = 0; c < 3; c++) {
      const channel = (hex: string) => parseInt(hex.slice(1 + 2 * c, 3 + 2 * c), 16)
      lut[4 * i + c] = Math.round(channel(colorA) * (1 - f) + channel(colorB) * f)
    }
    lut[4 * i + 3] = 255
  }
  return lut
}
export const PALETTE = palette()
export const HEIGHT_PALETTE = new Uint8Array(256 * 4)
for (let i = 0; i < 256; i++) HEIGHT_PALETTE.set([...cloudHeightColor((i / 255) * 20), 255], 4 * i)

// Use the humidity map's scale for the cross-section, legend and both 3D renderers.
const humidityPixels = new Uint32Array(256)
const rgb = fieldColor('humidity')
for (let i = 2; i <= 202; i++) humidityPixels[i] = rgb((i - 2) / 2)
export const HUMIDITY_PALETTE = new Uint8Array(humidityPixels.buffer)
export function humidityColour(percent: number): [number, number, number] {
  const i = 4 * humidityCode(percent)
  return [HUMIDITY_PALETTE[i], HUMIDITY_PALETTE[i + 1], HUMIDITY_PALETTE[i + 2]]
}

// Store the independently timed cloud-top observation as a thin surface,
// split between adjacent voxel centres. Missing retrievals leave a hole.
// Radar layers are antenna-relative and the satellite reports ASL.
const pairedCache = new WeakMap<RadarVolume, Uint8Array>()
export function pairedSurface(volume: RadarVolume) {
  if (!volume.companion || volume.antennaMetres == null) return null
  const existing = pairedCache.get(volume)
  if (existing) return existing
  const { bottomKm, topKm, width, height, depth } = volume
  const plane = width * height
  const mask = new Uint8Array(plane * depth)
  const start = bottomKm + volume.antennaMetres / 1000
  const step = (topKm - bottomKm) / depth
  for (let i = 0; i < plane; i++) {
    const level = (volume.companion.heights[i] - start) / step
    if (!(level >= 0 && level < depth)) continue
    const z = clamp(level - 0.5, 0, depth - 1)
    const low = Math.floor(z)
    const upper = Math.round((z - low) * 255)
    mask[i + plane * low] = 255 - upper
    if (upper) mask[i + plane * (low + 1)] = upper
  }
  pairedCache.set(volume, mask)
  return mask
}

const illumination = new WeakMap<SatelliteData, Float32Array>()

/** A directional light on the retrieved top surface. Never estimate a slope across a retrieval gap. */
export function surfaceLight(satellite: SatelliteData, width: number) {
  const cached = illumination.get(satellite)
  if (cached) return cached
  const { heights } = satellite
  const light = new Float32Array(heights.length)
  for (let i = 0; i < heights.length; i++) {
    if (!Number.isFinite(heights[i])) continue
    const slope = (a: number, b: number) =>
      Number.isFinite(heights[a]) && Number.isFinite(heights[b]) ? (heights[b] - heights[a]) * 0.23 : 0
    const x = i % width
    const dx = x > 0 && x < width - 1 ? slope(i - 1, i + 1) : 0
    const dy = slope(i - width, i + width)
    light[i] = clamp((0.77 + 0.55 * dx + 0.32 * dy) / Math.hypot(dx, dy, 1), 0, 1)
  }
  illumination.set(satellite, light)
  return light
}

/** A single antialiased height sample per column. No inferred cloud base or thickness. */
function packTops(satellite: SatelliteData, width: number, minimum: number) {
  const { cloud, heights } = satellite
  const light = surfaceLight(satellite, width)
  const packed = new Uint8Array(cloud.length * 4)
  for (let i = 0; i < cloud.length; i++) {
    if (!cloud[i]) continue
    const height = heights[i % heights.length]
    if (!(height >= minimum)) continue
    packed[i * 4] = Math.round((cloud[i] * height) / 20)
    packed[i * 4 + 2] = Math.round(cloud[i] * light[i % heights.length])
    packed[i * 4 + 3] = cloud[i]
  }
  return packed
}

/**
 * Red and green are reflectivity times validity and validity. Dividing the
 * filtered channels avoids ramps to an invented zero at a missing gate.
 * Blue stores transmittance to an angled light, alpha the optional model
 * cloud field. Integrate top down so camera moves cost no shadow lookups.
 */
export function packVolume(volume: RadarVolume, clouds: boolean, threshold: number, minimumTopKm = 0) {
  if (volume.satellite) return packTops(volume.satellite, volume.width, minimumTopKm)
  const { width, height, depth, data } = volume
  const coverage = clouds && isEstimated(volume) ? volume.estimate.cloud : undefined
  const packed = new Uint8Array(data.length * 4)
  const plane = width * height
  let previous = new Float32Array(plane).fill(1)
  let current = new Float32Array(plane)
  const paired = pairedSurface(volume)
  const humidity = !!volume.atmosphere
  const cut = humidity ? humidityCode(threshold) : radarCode(threshold)
  for (let z = depth - 1; z >= 0; z--) {
    for (let i = 0; i < plane; i++) {
      const index = z * plane + i
      const code = data[index]
      const cloud = coverage?.[index] ?? 0
      const direct =
        previous[i] * 0.42 + (i % width ? previous[i - 1] : 1) * 0.4 + (i >= width ? previous[i - width] : 1) * 0.18
      const extinction =
        code < cut ? 0 : humidity ? clamp((code - cut + 2) / 28, 0.12, 1) : clamp((code - 90) / 88, 0.04, 1)
      current[i] = direct * (1 - 0.19 * Math.max(extinction, cloud / 255))
      packed[4 * index] = code >= 2 ? code : 0
      packed[4 * index + 1] = code >= 2 ? 255 : 0
      packed[4 * index + 2] = Math.round(255 * direct)
      packed[4 * index + 3] = paired?.[index] ?? cloud
    }
    ;[previous, current] = [current, previous]
  }
  return packed
}
