import {
  fieldOfView,
  lensCentre,
  lensHalfAngle,
  normalizeBearing,
  shiftOf,
  type PhotoPose,
} from '@/lib/photoMatching/photoPose'
import { readCameraFile } from '@/lib/photoMatching/matchedCamera'
import { resizedCamera, type FrameSize } from '@/lib/photoMatching/surfaceProjection'
import { clamp, clockText, locate, replayAt } from '../core/route'
import { closestTime } from '../core/observations'
import { north, south, east, west } from './terrainElevation'
import { FILM_DURATION, stops } from '../core/trip'

type Position = Pick<PhotoPose, 'lng' | 'lat'>
type Terrain = { at: (lng: number, lat: number) => number }
export type FrameCamera = { time: number; pose: PhotoPose }
export const SAMPLE_SECONDS = 6
export const exactTime = (time: number) =>
  clockText(time) + '.' + String(Math.round(time * 1000) % 1000).padStart(3, '0')

/** Accept the film clock as displayed, or seconds copied from a frame link. */
export function parseFilmTime(text: string) {
  const match = /^(?:(\d{1,2}):)?(\d{1,4}(?:\.\d{1,3})?)$/.exec(text.trim())
  if (!match) return null
  const seconds = Number(match[2])
  if (match[1] && seconds >= 60) return null
  const time = Number(match[1] ?? 0) * 60 + seconds
  return time <= FILM_DURATION ? frameTime(time) : null
}
export function matchedTimes(times?: readonly number[]) {
  if (!times?.length) return
  const sorted = [
    ...new Set(times.filter((t) => Number.isFinite(t) && t >= 0 && t <= FILM_DURATION).map((t) => frameTime(t))),
  ].sort((a, b) => a - b)
  return sorted.length ? sorted : undefined
}
/** With only selected stills, ties go to the earlier available shot. */
export function frameTime(time: number, sampled = false, times?: readonly number[]) {
  const t = clamp(time, 0, FILM_DURATION)
  if (sampled && times?.length) return closestTime(t, times)
  return sampled ? Math.floor(t / SAMPLE_SECONDS) * SAMPLE_SECONDS : Math.round(t * 1000) / 1000
}
export const frameLabel = (time: number) => 'trip-frame-' + Math.round(frameTime(time) * 1000) + 'ms'
export const across = ({ focalPx, width, height }: PhotoPose) =>
  fieldOfView(focalPx / Math.max(width, height), width, height).horizontal
/** Horizontal coverage for the map and display. Files and the lens slider
 * use the nominal angle in `across` so their focal length stays reversible. */
/** Angular extents at the optical row, including cropped or wide frames. */
export function horizontalView(pose: PhotoPose) {
  const [cx] = lensCentre(pose)
  const angle = (x: number) => Math.sign(x) * lensHalfAngle(pose, Math.abs(x))
  const left = angle(-cx)
  const right = angle(pose.width - cx)
  return { bearing: normalizeBearing(pose.bearing + (left + right) / 2), hfov: right - left }
}
export const actualHFov = (pose: PhotoPose) => horizontalView(pose).hfov
export const focalAt = (width: number, hfov: number) => width / (2 * Math.tan((hfov * Math.PI) / 360))

// The rider's position and travel heading are starting guesses. They cannot
// locate a camera held by a passenger, pointed back or filming from a drone.
export function trailCamera(time: number, grid: Terrain, { width, height }: FrameSize): PhotoPose {
  const { lng, lat, heading } = replayAt(time)
  return {
    lng,
    lat,
    altitudeMeters: grid.at(lng, lat) + 1.6,
    bearing: normalizeBearing(heading),
    pitch: 0,
    roll: 0,
    focalPx: focalAt(width, 72),
    width,
    height,
    k1: 0,
    k2: 0,
  }
}

export function eyeHeight(pose: PhotoPose, grid: Terrain) {
  return pose.altitudeMeters - grid.at(pose.lng, pose.lat)
}

export function moveTo(pose: PhotoPose, grid: Terrain, { lng, lat }: Position): PhotoPose {
  const height = Math.max(0.1, eyeHeight(pose, grid))
  return { ...pose, lng, lat, altitudeMeters: grid.at(lng, lat) + height }
}

export function moveAlong(pose: PhotoPose, grid: Terrain, index: number, fraction: number) {
  return moveTo(pose, grid, locate(index, fraction))
}

export function sameCamera(a: PhotoPose, b: PhotoPose) {
  const other = resizedCamera(b, a)
  const keys = ['lng', 'lat', 'altitudeMeters', 'pitch', 'roll', 'focalPx', 'k1', 'k2', 'shiftX', 'shiftY'] as const
  return (
    Math.abs(normalizeBearing(a.bearing - b.bearing + 180) - 180) < 1e-8 &&
    keys.every((key) => Math.abs((a[key] ?? 0) - (other[key] ?? 0)) < 1e-8)
  )
}

export function stopTimes(time: number, sampled = false, available?: readonly number[]) {
  const times = stops.map((stop) => frameTime(stop.at, sampled, available)).sort((a, b) => a - b)
  const before = times.filter((t) => t < time).at(-1) ?? frameTime(0, sampled, available)
  const after = times.find((t) => t > time) ?? frameTime(FILM_DURATION, sampled, available)
  return { before, after }
}

export function cameraCaseAt({ time, pose }: FrameCamera) {
  // Keep exact slider endpoints inside the shared file format after an
  // inverse tangent round-trip (e.g. 2.9999999999999996°).
  return { name: frameLabel(time), pose: { ...pose, hfov: clamp(across(pose), 3, 150) } }
}

export function readTripCameras(text: string, { width, height }: FrameSize) {
  const times = new Set<number>()
  return readCameraFile(text).map(
    ({ photoName, lng, lat, altitudeMeters, bearing, pitch, roll, hfov, k1 = 0, k2 = 0, shiftX, shiftY }) => {
      const name = photoName?.match(/^trip-frame-(\d+)ms$/)
      if (!name) throw Error('Choose a camera file saved from this trip. Its frame times are needed.')
      const time = Number(name[1]) / 1000
      if (time > FILM_DURATION || times.has(time))
        throw Error('Check the frame times in this file. A time is outside the film or appears twice.')
      if (lng < west || lng > east || lat < south || lat > north)
        throw Error('This camera is outside the trip’s elevation grid.')
      times.add(time)
      return {
        time,
        pose: {
          width,
          height,
          lng,
          lat,
          altitudeMeters,
          bearing,
          pitch,
          roll,
          focalPx: focalAt(width, hfov),
          k1,
          k2,
          ...shiftOf({ shiftX, shiftY }),
        },
      }
    },
  )
}
