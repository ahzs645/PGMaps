import type { RadarVolume } from './types'

/** Signed cm/s, keeping zero motion distinct from an unsampled gate. */
export const UNSAMPLED = -32768
export const NO_VELOCITY = -32767
export const RANGE_FOLDED = -32766

export interface RadarVelocity {
  /** One low-elevation Doppler pass, south row first, same grid as the volume. */
  data: Int16Array
  angle: number
  time: string
  endTime: string
  /** Positive Nyquist speed across the rays of this cut, in m/s. */
  nyquistMin: number | null
  nyquistMax: number | null
}

/** Message 31 flags 0 (below threshold or no data) and 1 (range folded)
 * carry no velocity. Velocity aliasing itself is not flagged per gate.
 */
export function velocityCode(value: number | undefined, scale: number, offset: number) {
  if (value === undefined) return UNSAMPLED
  if (value === 0) return NO_VELOCITY
  if (value === 1) return RANGE_FOLDED
  const cmPerSecond = Math.round(((value - offset) * 100) / scale)
  return cmPerSecond > RANGE_FOLDED && cmPerSecond <= 32767 ? cmPerSecond : NO_VELOCITY
}

export function radarColumn(
  { width, height, bounds: [west, south, east, north] }: RadarVolume,
  longitude: number,
  latitude: number,
) {
  const col = Math.floor((width * (longitude - west)) / (east - west))
  const row = Math.floor((height * (latitude - south)) / (north - south))
  return col >= 0 && row >= 0 && col < width && row < height ? col + row * width : -1
}

export function velocityStatus(volume: RadarVolume, longitude: number, latitude: number) {
  const index = radarColumn(volume, longitude, latitude)
  if (index < 0) return null
  if (!volume.velocity) return 'No Doppler sweep'
  const code = volume.velocity.data[index]
  if (code === RANGE_FOLDED) return 'Range folded'
  if (code === NO_VELOCITY) return 'No return'
  if (code === UNSAMPLED) return 'Outside sweep'
  return null
}
