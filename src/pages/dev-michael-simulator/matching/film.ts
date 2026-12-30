import { normalizeBearing, type PhotoPose } from '@/lib/photoMatching/photoPose'
import { haversineKm } from '@/lib/geo'
import { replayAt } from '../core/route'
import type { FrameCamera } from './camera'

/** One uncut piece of film with a camera for every fraction of a second. */
export type FilmShot = {
  from: number
  to: number
  cameras: FrameCamera[]
  /** Share of the mapped ridge found on the matched frame it starts from. */
  seen: number
}

const joined = 0.26
// The browser may land a frame either side of the time it was asked for.
const edge = 0.06

const sameSpot = (a: PhotoPose, b: PhotoPose) => a.lng === b.lng && a.lat === b.lat

export const shotOf = (cameras: FrameCamera[], seen = 1): FilmShot => ({
  seen,
  from: cameras[0].time,
  to: cameras[cameras.length - 1].time,
  cameras,
})

/** Sort a camera file into shots already followed and lone matched frames.
 * Both are the same kind of file, so a followed shot saves like any camera. */
export function sortCameras(cameras: readonly FrameCamera[]) {
  const shots: FilmShot[] = []
  const single: FrameCamera[] = []
  let run: FrameCamera[] = []
  const close = () => {
    if (run.length > 2) shots.push(shotOf(run))
    else single.push(...run)
    run = []
  }
  for (const camera of [...cameras].sort((a, b) => a.time - b.time)) {
    const last = run.at(-1)
    if (last && (camera.time - last.time > joined || !sameSpot(last.pose, camera.pose))) close()
    run.push(camera)
  }
  close()
  return { shots, single: single.filter((c) => !shotAt(shots, c.time)) }
}

export const shotAt = (shots: readonly FilmShot[], time: number) =>
  shots.find((shot) => time >= shot.from - edge && time <= shot.to + edge)

/** The film's camera at this moment, or null between the matched shots. */
export function filmCameraAt(shots: readonly FilmShot[], time: number): PhotoPose | null {
  const shot = shotAt(shots, time)
  if (!shot) return null
  const { cameras } = shot
  const next = cameras.findIndex((c) => c.time >= time)
  if (next === 0) return cameras[0].pose
  if (next < 0) return cameras[cameras.length - 1].pose
  const a = cameras[next - 1],
    b = cameras[next]
  const t = (time - a.time) / (b.time - a.time)
  const turn = normalizeBearing(b.pose.bearing - a.pose.bearing + 180) - 180
  return {
    ...b.pose,
    focalPx: b.pose.focalPx * ((a.pose.focalPx * b.pose.width) / (a.pose.width * b.pose.focalPx)) ** (1 - t),
    bearing: normalizeBearing(a.pose.bearing + turn * t),
    pitch: a.pose.pitch + (b.pose.pitch - a.pose.pitch) * t,
    roll: a.pose.roll + (b.pose.roll - a.pose.roll) * t,
  }
}

/** The time whose place on the route is the one this shot was filmed at. The
 * route's own cues can fall a moment either side of the cut, which would put
 * the start or end of a shot kilometres up the road. */
export function sceneTime({ cameras }: FilmShot, time: number) {
  const here = (t: number) => {
    const { lat, lng } = replayAt(t)
    return haversineKm(lat, lng, cameras[0].pose.lat, cameras[0].pose.lng) < 0.5
  }
  if (here(time)) return time
  const near = [...cameras].sort((a, b) => Math.abs(a.time - time) - Math.abs(b.time - time))
  return near.find((c) => here(c.time))?.time ?? time
}

const apart = (a: PhotoPose, b: PhotoPose) => Math.abs(normalizeBearing(a.bearing - b.bearing + 180) - 180)

/** A map or satellite picture has a camera too, but nobody stood there and
 * no drone flew that high. */
export const filmedThere = (eye: number) => eye < 200

/** Two matched frames can belong to one shot. Where they agree, keep the one
 * followed for longer. Where they put the camera facing different ways, only
 * one can be right: keep the one whose ridge sat better on its frame. */
function better(a: FilmShot, b: FilmShot) {
  const middle = (Math.max(a.from, b.from) + Math.min(a.to, b.to)) / 2
  const one = filmCameraAt([a], middle),
    other = filmCameraAt([b], middle)
  if (one && other && apart(one, other) > 5) return a.seen >= b.seen ? a : b
  return a.to - a.from >= b.to - b.from ? a : b
}
const cut = (shot: FilmShot, from: number, to: number): FilmShot[] => {
  const cameras = shot.cameras.filter((c) => c.time >= from && c.time <= to)
  return cameras.length > 2 ? [shotOf(cameras, shot.seen)] : []
}

export function withShot(shots: readonly FilmShot[], added: FilmShot) {
  let next: FilmShot | null = added
  const kept: FilmShot[] = []
  for (const shot of shots) {
    const now: FilmShot | null = next
    if (!now || shot.from >= now.to || shot.to <= now.from) {
      kept.push(shot)
      continue
    }
    const from = Math.max(shot.from, now.from)
    const to = Math.min(shot.to, now.to)
    // Neighbours that only meet in a dissolve are both real.
    if (to - from < 0.3 * Math.min(shot.to - shot.from, now.to - now.from)) {
      const middle = (from + to) / 2
      const before: boolean = shot.from < now.from
      kept.push(...cut(shot, before ? 0 : middle, before ? middle : Infinity))
      next = cut(now, before ? middle : 0, before ? Infinity : middle)[0] ?? null
    } else if (better(shot, now) === shot) {
      kept.push(shot)
      next = null
    }
  }
  if (next) kept.push(next)
  return kept.sort((a, b) => a.from - b.from)
}

/** Follow what comes next in the film first. */
export const inPlayingOrder = (cameras: readonly FrameCamera[], time: number) =>
  [...cameras].sort((a, b) => Number(a.time < time) - Number(b.time < time) || a.time - b.time)
