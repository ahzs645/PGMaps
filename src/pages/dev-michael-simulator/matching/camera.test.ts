import { describe, expect, it, vi } from 'vitest'
import { cameraFile, readCameraFile } from '@/lib/photoMatching/matchedCamera'
import { fakeWorkers, settledValue, testRegistry, tick } from '@/lib/state/testing'
import { comparisonRuns, frameReaderAtom, frameWorkerAtom, loadedCamerasAtom, videoFrameAtom } from '../state/frames'
import { replayAt } from '../core/route'
import { FILM_DURATION } from '../core/trip'
import {
  across,
  actualHFov,
  cameraCaseAt,
  eyeHeight,
  focalAt,
  frameTime,
  matchedTimes,
  parseFilmTime,
  moveAlong,
  readTripCameras,
  sameCamera,
  stopTimes,
  trailCamera,
} from './camera'

const small = { width: 320, height: 180 }
const full = { width: 1280, height: 720 }
const pixels = { ...small, data: new Uint8ClampedArray(4 * 320 * 180) }
const grid = { at: (lng: number, lat: number) => 2000 + lng + lat * 4 }
const time = 1230.913
const pose = trailCamera(time, grid, full)
const file = cameraFile([cameraCaseAt({ time, pose })])

describe('Frame estimates', () => {
  it('accepts minutes and fractional seconds or a film timestamp without rolling an invalid time', () => {
    expect(parseFilmTime('20:30.913')).toBe(1230.913)
    expect(parseFilmTime(' 1230.913 ')).toBe(1230.913)
    expect(parseFilmTime('0:00')).toBe(0)
    expect(parseFilmTime('41:05.75')).toBe(FILM_DURATION)
    for (const t of ['41:05.751', '-1', '1:60', '3:20:01', '', '20:03Z']) expect(parseFilmTime(t)).toBeNull()
  })

  it('locates an incoming leg and preserves height while moving over relief', () => {
    const loc = replayAt(time)
    expect(pose.lng).toBe(loc.lng)
    expect(pose.lat).toBe(loc.lat)
    expect(across(pose)).toBeCloseTo(72)
    const moved = moveAlong(pose, grid, loc.index, 0.2)
    expect(eyeHeight(moved, grid)).toBeCloseTo(1.6)
    expect(moved.bearing).toBe(pose.bearing)
    expect(moved.focalPx).toBe(pose.focalPx)
  })

  it('steps through the edit in time order and stays inside the samples', () => {
    expect(frameTime(15.9, true)).toBe(12)
    expect(frameTime(FILM_DURATION, true)).toBe(2460)
    expect(frameTime(-1)).toBe(0)
    expect(frameTime(time)).toBe(time)
    let t = 0
    while (t < 2460) {
      const { after } = stopTimes(t, true)
      expect(after).toBeGreaterThan(t)
      expect(after % 6).toBe(0)
      expect(stopTimes(after, true).before).toBe(t)
      t = after
    }
  })

  it('round trips names, times and field of view using PGMaps camera files at any image size', () => {
    const read = readCameraFile(file)[0]
    expect(read.photoName).toBe('trip-frame-1230913ms')
    expect(read.method).toBe('review-candidate')
    expect(read.trusted).toBe(false)
    const [loaded] = readTripCameras(file, small)
    expect(loaded.time).toBe(time)
    expect(sameCamera(pose, loaded.pose)).toBe(true)
    expect(sameCamera(pose, { ...loaded.pose, pitch: 7 })).toBe(false)
    expect(() => readTripCameras(file.replace('1230913ms', '9999999ms'), small)).toThrow('outside the film')
    expect(() => readTripCameras(file.replace('trip-frame', 'photo'), small)).toThrow('frame times')
    expect(() => readTripCameras(cameraFile([cameraCaseAt({ time, pose: { ...pose, lng: 0 } })]), small)).toThrow(
      'elevation grid',
    )
  })

  it('steps through a sparse, unordered set of matched stills and preserves millisecond precision', () => {
    const stills = matchedTimes([2082, 1230, NaN, 552.2, -1, 1380.386, 2082, Infinity, 102.44, 2600])
    expect(stills).toEqual([102.44, 552.2, 1230, 1380.386, 2082])
    expect(frameTime(1231, true, stills)).toBe(1230)
    expect(frameTime(1231, false, stills)).toBe(1231)
    expect(frameTime(115, true, [100, 130])).toBe(100)
    expect(frameTime(0, true, stills)).toBe(102.44)
    expect(frameTime(FILM_DURATION, true, stills)).toBe(2082)
    expect(stopTimes(1230, true, stills)).toEqual({ before: 552.2, after: 1380.386 })
    expect(stopTimes(1230, true, [1230])).toEqual({ before: 1230, after: 1230 })
  })

  it('reopens a radial lens at different resolutions and detects lens changes on the same frame', () => {
    const radial = { ...pose, k1: -0.24, k2: 0.05 }
    const text = cameraFile([cameraCaseAt({ time, pose: radial }), cameraCaseAt({ time: time + 1, pose })])
    const [wide, plain] = readTripCameras(text, small)
    expect(sameCamera(wide.pose, radial)).toBe(true)
    expect(actualHFov(wide.pose)).toBeCloseTo(actualHFov(radial), 9)
    expect(actualHFov(wide.pose)).toBeGreaterThan(across(wide.pose))
    expect(actualHFov(plain.pose)).toBeCloseTo(across(plain.pose), 9)
    expect(across(wide.pose)).toBeCloseTo(across(plain.pose), 9)
    expect(sameCamera(plain.pose, pose)).toBe(true)
    expect(sameCamera(wide.pose, { ...radial, k1: 0 })).toBe(false)
    expect(sameCamera(wide.pose, { ...radial, k2: 0 })).toBe(false)
    expect(() => readTripCameras(text.replace('"k2": 0.05', '"k2": null'), full)).toThrow(/radial/)
  })

  it('keeps the lens origin of a cropped wide-angle picture in the shared camera format', () => {
    const cropped = { ...pose, k1: -0.18, k2: 0.05, shiftX: 0.17, shiftY: -0.12 }
    const [saved] = readTripCameras(cameraFile([cameraCaseAt({ time, pose: cropped })]), small)
    expect(sameCamera(saved.pose, cropped)).toBe(true)
    expect(sameCamera(saved.pose, { ...cropped, shiftY: 0 })).toBe(false)
    expect(actualHFov(saved.pose)).toBeCloseTo(actualHFov(cropped))
  })

  it('retains lens endpoints and recognises a full turn as north', () => {
    for (const degrees of [3, 150]) {
      const original = { ...pose, bearing: 360, focalPx: focalAt(full.width, degrees) }
      const [loaded] = readTripCameras(cameraFile([cameraCaseAt({ time, pose: original })]), small)
      expect(sameCamera(original, loaded.pose)).toBe(true)
    }
  })
})

describe('Review session', () => {
  it('lets a new frame interrupt a seek and reads camera metadata through the local file service', async () => {
    const registry = testRegistry()
    let calls = 0
    registry.set(frameReaderAtom, {
      decode: (buffer) => new TextDecoder().decode(buffer),
      read: async () => {
        calls++
        return pixels
      },
    })
    const first = { src: 'sample', time, width: 320 }
    registry.set(videoFrameAtom, first)
    registry.set(videoFrameAtom, { ...first, time: time + 1 })
    const answer = await settledValue(registry, videoFrameAtom)
    expect(answer.request.time).toBe(time + 1)
    expect(calls).toBe(1)
    registry.set(loadedCamerasAtom, { file: new Blob([file]), size: full })
    const [imported] = await settledValue(registry, loadedCamerasAtom)
    expect(sameCamera(pose, imported.pose)).toBe(true)
    registry.dispose()
  })

  it('keeps the terrain in one worker and prevents an interrupted response from becoming the current view', async () => {
    const registry = testRegistry()
    const factory = fakeWorkers()
    registry.set(frameWorkerAtom, { start: factory.start })
    const data = new Uint8ClampedArray([128])
    const { viewAtom, searchAtom, channelAtom } = comparisonRuns({ data })
    const unmount = registry.mount(channelAtom)
    registry.set(viewAtom, { kind: 'view', pose })
    await vi.waitFor(() => expect(factory.made[0]?.sent).toHaveLength(2))
    const first = factory.made[0]
    expect(first.sent[0]).toEqual({ kind: 'grid', data })
    const view = first.sent[1] as { id: number }
    first.answer({ kind: 'view', id: view.id, model: pixels, ridge: [] })
    expect((await settledValue(registry, viewAtom)).model).toBe(pixels)
    registry.set(searchAtom, { kind: 'search', pose, pixels })
    await tick()
    expect(first.sent).toHaveLength(3)
    const nextPose = { ...pose, pitch: 2 }
    registry.set(viewAtom, { kind: 'view', pose: nextPose })
    await vi.waitFor(() => expect(factory.made[1]?.sent).toHaveLength(2))
    expect(first.terminated).toBe(true)
    const next = factory.made[1]
    const { id } = next.sent[1] as { id: number }
    first.answer({ kind: 'view', id: view.id, model: pixels, ridge: [] })
    next.answer({ kind: 'view', id, model: pixels, ridge: [] })
    expect((await settledValue(registry, viewAtom)).pose).toEqual(nextPose)
    unmount()
    registry.dispose()
    expect(next.terminated).toBe(true)
  })
})
