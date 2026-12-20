/** Synthetic frames for the air photo tests: no catalogue record is stored (the catalogue is "Access Only"). */
import { albersToLngLat } from '@/lib/geo/bcAlbers'
import type { AirphotoFrame } from './frames'
import type { XY } from './footprint'

/** A frame at a BC Albers position; any field can be set. */
export function frame(over: Partial<AirphotoFrame> & { xy?: XY } = {}): AirphotoFrame {
  const { xy = [1_200_000, 1_000_000], ...rest } = over
  const [lon, lat] = albersToLngLat(xy[0], xy[1])
  return {
    id: 1,
    tag: 'bcx_001',
    date: '1975-07-01',
    year: 1975,
    scale: '1:12000',
    scaleNumber: 12000,
    media: 'Film - BW',
    roll: 'bcx',
    frame: 1,
    focalLengthMm: 153,
    flyingHeightM: 2600,
    gsdCm: null,
    thumbnailUrl: null,
    flightLogUrl: null,
    cameraCalibrationUrl: null,
    lon,
    lat,
    ...rest,
  }
}
