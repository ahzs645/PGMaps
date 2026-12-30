import { describe, expect, it } from 'vitest'
import { projectDirection, type ProfilePoint } from '@/lib/photoMatching/skylineFit'
import type { PhotoPose } from '@/lib/photoMatching/photoPose'
import { createFollower, followShot, FOLLOW_SIZE, type FollowPort, type Grey } from './follow'
import { filmCameraAt, filmedThere, inPlayingOrder, sceneTime, shotAt, shotOf, sortCameras, withShot } from './film'
import { replayAt } from '../core/route'

const { width, height } = FOLLOW_SIZE
const pose: PhotoPose = {
  lng: -117,
  lat: 37,
  altitudeMeters: 1200,
  bearing: 358,
  pitch: -4,
  roll: 1,
  focalPx: 420,
  width,
  height,
  k1: 0,
  k2: 0,
}
// An uneven ridge drawn with a level ground below it and no other detail
// than a mottled slope, so the follower has what a real range gives it.
const wave = (a: number) => 4 + 1.5 * Math.sin(a / 5) + 0.8 * Math.sin(a / 1.7 + 1) + 0.3 * Math.sin(a * 1.9)
const profile: ProfilePoint[] = Array.from({ length: 3600 }, (_, i) => {
  const azimuth = i / 10
  return { azimuth, elevation: wave(azimuth), distanceMeters: 9000 }
})
function picture(camera: PhotoPose): Grey {
  const data = new Float32Array(width * height).fill(205)
  const rows = new Float32Array(width).fill(height)
  let last: { x: number; y: number } | null = null
  for (let a = -75; a <= 75; a += 0.1) {
    const azimuth = Math.round((((camera.bearing + a + 360) % 360) * 10) % 3600) / 10
    const at = projectDirection(camera, azimuth, wave(azimuth))
    if (at && last && at.x > last.x)
      for (let x = Math.max(0, Math.ceil(last.x)); x <= Math.min(width - 1, at.x); x++)
        rows[x] = last.y + ((at.y - last.y) * (x - last.x)) / (at.x - last.x)
    last = at
  }
  for (let x = 0; x < width; x++)
    for (let y = Math.max(0, Math.ceil(rows[x])); y < height; y++) {
      const turn = camera.bearing + (Math.atan((x - width / 2) / camera.focalPx) * 180) / Math.PI
      data[y * width + x] = 95 + 18 * Math.sin(turn * 2.3) + 10 * Math.sin((y - rows[x]) / 6 + turn)
    }
  return { width, height, data }
}
const flat: Grey = { width, height, data: new Float32Array(width * height).fill(120) }

function portFor(film: (time: number) => Grey, start = pose): FollowPort {
  const follower = createFollower()
  return {
    begin: async (time) => follower.begin(film(time), start, time, profile),
    rewind: async () => follower.rewind(),
    step: async (time, keep) => follower.step(film(time), time, keep),
  }
}

describe('following a matched camera through its shot', () => {
  it('keeps to a pan across north, a tilt and a zoom, and stops at both cuts', async () => {
    const real = (time: number): PhotoPose => ({
      ...pose,
      bearing: (pose.bearing + 6 * (time - 10) + 360) % 360,
      pitch: pose.pitch + 2 * Math.sin(time - 10),
      focalPx: pose.focalPx * Math.exp(0.25 * (time - 10)),
    })
    const { cameras, seen } = await followShot(
      portFor((t) => (t < 9.55 || t > 10.95 ? flat : picture(real(t)))),
      10,
    )
    expect(seen).toBeGreaterThan(0.8)
    expect(cameras[0].time).toBeCloseTo(9.55, 1)
    expect(cameras.at(-1)!.time).toBeCloseTo(10.95, 1)
    for (const { time, pose: found } of cameras) {
      const want = real(time)
      const off = ((found.bearing - want.bearing + 540) % 360) - 180
      expect(Math.abs(off), `heading at ${time}`).toBeLessThan(0.7)
      expect(Math.abs(found.pitch - want.pitch), `tilt at ${time}`).toBeLessThan(0.4)
      expect(Math.abs(found.focalPx / want.focalPx - 1), `lens at ${time}`).toBeLessThan(0.04)
    }
  }, 40000)

  it('does not follow a frame from another edit', async () => {
    expect(
      (
        await followShot(
          portFor(() => flat),
          10,
        )
      ).cameras,
    ).toEqual([])
  })
})

const at = (time: number, bearing = 10, more: Partial<PhotoPose> = {}) => ({
  time,
  pose: { ...pose, bearing, ...more },
})
const steady = (from: number, count: number, bearing: number) =>
  Array.from({ length: count }, (_, i) => at(Math.round((from + i / 10) * 1000) / 1000, bearing))

describe('the followed film', () => {
  it('reads saved shots and lone frames from one file', () => {
    const { shots, single } = sortCameras([at(20), ...steady(3, 8, 40), at(3.35), at(30, 5, { lng: -116 }), at(30.1)])
    expect(shots.map((s) => [s.from, s.to])).toEqual([[3, 3.7]])
    expect(single.map((c) => c.time)).toEqual([20, 30, 30.1])
  })

  it('moves smoothly between frames, over north and through a zoom', () => {
    const shot = shotOf([at(1, 359), at(1.1, 1, { focalPx: 420 * 1.21 }), at(1.2, 3)])
    const half = filmCameraAt([shot], 1.05)!
    expect(half.bearing % 360).toBeCloseTo(0)
    expect(half.focalPx).toBeCloseTo(420 * 1.1)
    expect(filmCameraAt([shot], 1.24)?.bearing).toBe(3)
    expect(filmCameraAt([shot], 1.4)).toBeNull()
    expect(shotAt([shot], 0.97)).toBe(shot)
  })

  it('drops the weaker of two cameras that contradict each other', () => {
    const strong = shotOf(steady(5, 8, 264), 0.9)
    const weak = shotOf(steady(5, 20, 200), 0.6)
    expect(withShot([strong], weak)).toEqual([strong])
    expect(withShot([weak], strong)).toEqual([strong])
    // They agree, so the longer of the two stays.
    const long = shotOf(steady(5, 20, 262), 0.6)
    expect(withShot([strong], long)).toEqual([long])
  })

  it('parts two shots that meet in a dissolve', () => {
    const shots = withShot([shotOf(steady(5, 21, 60))], shotOf(steady(6.8, 21, 264)))
    expect(shots).toHaveLength(2)
    expect(shots[0].to).toBeLessThanOrEqual(shots[1].from)
  })

  it('follows what plays next before going back to the start', () => {
    expect(inPlayingOrder([at(3), at(9), at(6)], 5).map((c) => c.time)).toEqual([6, 9, 3])
  })

  it('stays at the place of the shot when a route cue falls just inside it', () => {
    const { lng, lat } = replayAt(1263)
    const shot = shotOf([1262.8, 1262.9, 1263, 1263.1].map((t) => at(t, 246, { lng, lat })))
    expect(sceneTime(shot, 1262.8)).toBe(1263)
    expect(sceneTime(shot, 1263.1)).toBe(1263.1)
  })

  it('leaves out a view from a satellite map', () => {
    expect(filmedThere(1.7)).toBe(true)
    expect(filmedThere(50)).toBe(true)
    expect(filmedThere(3900)).toBe(false)
  })
})
