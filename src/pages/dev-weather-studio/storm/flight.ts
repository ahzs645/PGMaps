import type { RadarVolume } from '../radar-volume/types'
import { humidityCode } from './humidity'
import { constrainCamera, DEFAULT_CAMERA, domainKm } from './projection'
import { clamp, type StormCamera, type StormSettings, type Vec3 } from './types'
import { cellCenter, isEstimated, radarCode, summarize, verticalScale } from './volume'

const RAD = Math.PI / 180

/** Start on a real model node even on a 2×2 crop. Over high terrain, raise
 * the opening view to a supported sample. Manual flight remains continuous. */
function modelEye(volume: RadarVolume, x: number, y: number, z: number): Vec3 {
  const { width, height, depth, data, atmosphere } = volume
  if (!atmosphere) return [x, y, z]
  const col = Math.floor(x * width)
  const row = Math.floor(y * height)
  const floor = atmosphere.terrain[col + width * (height - 1 - row)] + 120
  const dz = ((volume.topKm - volume.bottomKm) * 1000) / depth
  for (let k = Math.floor(z * depth); k < depth; k++) {
    if (volume.bottomKm * 1000 + (k + 0.5) * dz < floor || data[col + width * (row + height * k)] < 2) continue
    z = (k + 0.5) / depth
    break
  }
  return [(col + 0.5) / width, (row + 0.5) / height, z]
}

/**
 * Start in a relatively clear sector looking towards a strong column. Evaluate
 * short sightlines around the target instead of placing the eye inside a core.
 * These are camera decisions only. They never modify the volume.
 */
export function enterFlight(volume: RadarVolume, settings: StormSettings): StormCamera {
  const { width, height, depth, data } = volume
  const size = domainKm(volume, verticalScale(volume, settings.exaggeration))
  const { peakIndex } = summarize(volume)
  const peak = peakIndex >= 0 ? cellCenter(volume, peakIndex) : [0.5, 0.5, 0.4]
  const tx = clamp(peak[0], 0.1, 0.9)
  const ty = clamp(peak[1], 0.1, 0.9)
  // GOES retrieves a top surface. Approach it from above.
  const startZ = volume.satellite
    ? clamp(peak[2] + 0.12, 0.52, 0.94)
    : volume.atmosphere || volume.sourceLevelsKm
      ? 0.28
      : 0.09
  const cloud =
    volume.satellite?.cloud ?? (isEstimated(volume) && settings.style === 'cloud' ? volume.estimate.cloud : null)
  const cut = volume.atmosphere ? humidityCode(settings.humidityThreshold) : radarCode(settings.threshold)
  let score = -Infinity
  let camera = DEFAULT_CAMERA
  const distance = 0.52 * Math.min(size[0], size[1])
  for (let i = 0; i < 24; i++) {
    const az = (-15 + i * 15) * RAD
    const [x, y, eyeZ] = modelEye(
      volume,
      clamp(tx - (distance * Math.sin(az)) / size[0], 0.025, 0.975),
      clamp(ty - (distance * Math.cos(az)) / size[1], 0.025, 0.975),
      startZ,
    )
    const vertical = volume.satellite
      ? peak[2] * 0.65 - eyeZ
      : volume.datum === 'asl'
        ? clamp(peak[2] - eyeZ, -0.12, 0.14)
        : 0.16
    const dx = (tx - x) * size[0]
    const dy = (ty - y) * size[1]
    const range = Math.hypot(dx, dy)
    if (!range) continue
    let rating = range / distance + 0.08 * Math.cos(az + 15 * RAD)
    for (let step = 0; step < 8; step++) {
      const t = step * 0.08
      const col = Math.floor((x + t * (tx - x)) * width)
      const row = Math.floor((y + t * (ty - y)) * height)
      const index = col + width * (row + height * Math.floor(depth * (eyeZ + t * vertical)))
      const haze = Math.max(0, (data[index] - cut) / (volume.atmosphere ? 26 : 60), (cloud?.[index] ?? 0) / 255)
      if (step === 0 && volume.datum === 'asl' && data[index] < 2) rating -= 0.5
      rating -= haze * (1 - t) * 0.36
    }
    if (rating > score) {
      score = rating
      const rise = vertical * size[2]
      camera = {
        ...DEFAULT_CAMERA,
        yaw: Math.atan2(dx, dy) / RAD,
        pitch: -Math.atan2(rise, range) / RAD,
        flight: [x, y, eyeZ],
      }
    }
  }
  return constrainCamera(camera)
}

/** Forward and right use the shorter side of the grid. Climb uses the physical height range. */
export function fly(camera: StormCamera, size: Vec3, forward: number, right: number, climb: number) {
  if (!camera.flight) return camera
  const az = camera.yaw * RAD
  const scale = Math.min(size[0], size[1])
  const [x, y, z] = camera.flight
  return constrainCamera({
    ...camera,
    flight: [
      x + (scale * (forward * Math.sin(az) + right * Math.cos(az))) / size[0],
      y + (scale * (forward * Math.cos(az) - right * Math.sin(az))) / size[1],
      z + climb,
    ],
    flightMix: 1,
  })
}
