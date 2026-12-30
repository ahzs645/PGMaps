import type { RadarVolume } from '../radar-volume/types'

export interface SatelliteData {
  /** Retrieved cloud-top height, km above sea level. Row zero is south. */
  heights: Float32Array
  /** Antialiasing weights for a top surface. These are not cloud depths. */
  cloud: Uint8Array
  startTime: string
  endTime: string
  source: string
}

export interface SatelliteVolume extends RadarVolume {
  satellite: SatelliteData
}

/** Height above sea level in km. Shared by 3D mode and its legend. */
export const CLOUD_HEIGHT_STOPS: [number, string][] = [
  [0, '#3e65a0'],
  [2, '#5395cf'],
  [4, '#68cbd7'],
  [6, '#a8e7ef'],
  [8, '#e1f7fc'],
  [10, '#fff5c6'],
  [12, '#ffd17b'],
  [14, '#ff915a'],
  [16, '#f05c74'],
  [18, '#efb5df'],
  [20, '#fff5fd'],
]

const colors = CLOUD_HEIGHT_STOPS.map(([, hex]) => Number.parseInt(hex.slice(1), 16))

/** Interpolate the legend's sRGB stops for a retrieved height in km. */
export function cloudHeightColor(heightKm: number): [number, number, number] {
  if (!Number.isFinite(heightKm)) return [0, 0, 0]
  const km = Math.max(0, Math.min(20, heightKm))
  let upper = 1
  while (CLOUD_HEIGHT_STOPS[upper][0] < km) upper++
  const bottom = CLOUD_HEIGHT_STOPS[upper - 1][0]
  const mix = (km - bottom) / (CLOUD_HEIGHT_STOPS[upper][0] - bottom)
  const a = colors[upper - 1]
  const b = colors[upper]
  const channel = (shift: number) => Math.round(((a >> shift) & 255) * (1 - mix) + ((b >> shift) & 255) * mix)
  return [channel(16), channel(8), channel(0)]
}
