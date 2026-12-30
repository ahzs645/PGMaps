import { describe, expect, it } from 'vitest'
import { appleTilt, gpsTimeUtc } from './exifPose'
import type { PhotoPose } from './photoPose'
import { projectDirection, type ProfilePoint } from './skylineFit'
import {
  frameHalfDiagonal,
  horizonSlice,
  horizonTable,
  searchOrientation,
  sunCheck,
  sunPosition,
} from './wideOrientation'

// An invented horizon: a few ridges of different heights and widths, so one heading fits best.
const ridge = (azimuth: number) =>
  1.2 * Math.exp(-(((azimuth - 40) / 18) ** 2)) +
  2.6 * Math.exp(-(((azimuth - 170) / 9) ** 2)) +
  0.8 * Math.exp(-(((azimuth - 230) / 25) ** 2)) +
  0.3 * Math.sin((azimuth * Math.PI) / 30)
const profile: ProfilePoint[] = Array.from({ length: 3600 }, (_, i) => ({
  azimuth: i / 10,
  elevation: ridge(i / 10),
  distanceMeters: 20000,
}))

const camera = (bearing: number, pitch: number, roll: number): PhotoPose => ({
  lng: -122.5,
  lat: 53.7,
  altitudeMeters: 1200,
  bearing,
  pitch,
  roll,
  width: 1050,
  height: 788,
  focalPx: 1000,
  k1: 0,
  k2: 0,
})

/** The skyline a camera would photograph: the horizon projected, read column by column. */
function skylineOf(pose: PhotoPose, columns = 200, horizon = profile) {
  const points = horizon
    .map((point) => projectDirection(pose, point.azimuth, point.elevation))
    .filter((point): point is { x: number; y: number } => !!point && point.x > -50 && point.x < pose.width + 50)
    .sort((a, b) => a.x - b.x)
  return Array.from({ length: columns }, (_, i) => {
    const x = ((i + 0.5) / columns) * pose.width
    const hi = points.findIndex((point) => point.x >= x)
    if (hi <= 0) return null
    const a = points[hi - 1],
      b = points[hi]
    return { x, y: a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x) }
  })
}

describe('camera search over every heading', () => {
  it('recovers a radial camera using the whole visible horizon, including the wide edges', () => {
    const truth = { ...camera(165, -5, 2), focalPx: 525, k1: -0.24, k2: 0.05 }
    const skyline = skylineOf(truth)
    const result = searchOrientation({
      pose: { ...truth, bearing: 63, pitch: 0, roll: 0 },
      profile,
      skyline,
      pitchRange: [-7, -3],
      rollRange: [0, 4],
    })!
    expect(result.bearing).toBeCloseTo(165, 1)
    expect(result.pitch).toBeCloseTo(-5, 1)
    expect(result.roll).toBeCloseTo(2, 1)
    expect(result.meanLoss).toBeLessThan(0.01)
    expect(result.fit.agreeing).toBeGreaterThan(195)
    const nominal = { width: truth.width, height: truth.height, focalPx: truth.focalPx }
    expect(frameHalfDiagonal(nominal)).toBeCloseTo((Math.atan(Math.hypot(525, 394) / 525) * 180) / Math.PI)
    expect(frameHalfDiagonal(truth)).toBeGreaterThan(frameHalfDiagonal(nominal) + 6)
    expect(frameHalfDiagonal({ ...truth, k1: 0.2 })).toBeLessThan(frameHalfDiagonal(nominal))
  })

  it('rejects invalid corner rays, including when their visible neighbours fit', () => {
    const pose = { ...camera(165, -2, 0), focalPx: 525, k1: -1 / 3 }
    expect(frameHalfDiagonal(pose)).toBeCloseTo(45, 9)
    const visible = skylineOf(pose).filter((p) => p && Math.abs(p.x - 525) < 310)
    const corners = Array.from({ length: 12 }, (_, i) => ({ x: i, y: 0 }))
    const input = { pose, profile, headingSpan: 3, pitchRange: [-2, -2], rollRange: [0, 0] } as const
    expect(searchOrientation({ ...input, skyline: corners })).toBeNull()
    const clean = searchOrientation({ ...input, skyline: visible })!
    const partial = searchOrientation({ ...input, skyline: [...corners, ...visible] })!
    expect(partial.fit.columns).toBe(visible.length)
    expect(partial.meanLoss * partial.columns).toBeCloseTo(clean.meanLoss * clean.columns + corners.length, 7)
  })

  it('recovers heading, pitch and roll from a skyline, starting from a heading 130° out', () => {
    const truth = camera(165, -2, 3)
    const skyline = skylineOf(truth)
    const found = searchOrientation({
      pose: camera(295, 0, 0),
      profile,
      skyline,
      pitchRange: [-8, 4],
      rollRange: [-6, 6],
    })!
    expect(found).not.toBeNull()
    expect(Math.abs(((found.bearing - 165 + 540) % 360) - 180)).toBeLessThan(0.6)
    expect(found.pitch).toBeCloseTo(-2, 0)
    expect(Math.abs(found.roll - 3)).toBeLessThanOrEqual(0.5)
    expect(found.fit.agreement).toBeGreaterThan(0.9)
    expect(
      found.runnerUp && Math.abs(((found.runnerUp.bearing - found.bearing + 540) % 360) - 180),
    ).toBeGreaterThanOrEqual(15)
  }, 60_000)

  it('keeps the full loss for leading clipped rays and gaps when the sweep crosses north', () => {
    const truth = camera(40, -2, 0)
    const skyline = skylineOf(truth, 100)
    const input = {
      pose: camera(300, 0, 0),
      skyline,
      profile: profile.filter((p) => p.azimuth < 47 || p.azimuth > 49),
      pitchRange: [-3, -1],
      rollRange: [0, 0],
    } as const
    const clean = searchOrientation(input)!
    const spoiled = searchOrientation({ ...input, skyline: [{ x: 1, y: 1 }, { x: 2, y: 750 }, ...skyline] })!
    expect(spoiled.bearing).toBe(clean.bearing)
    expect(spoiled.pitch).toBe(clean.pitch)
    expect(spoiled.meanLoss * spoiled.columns).toBeCloseTo(clean.meanLoss * clean.columns + 2, 9)
    expect(spoiled.runnerUp?.bearing).toBe(clean.runnerUp?.bearing)
  })
  it('reports progress, stops when cancelled and refuses a photo with almost no skyline', () => {
    const steps: number[] = []
    const skyline = skylineOf(camera(40, 0, 0))
    searchOrientation({
      pose: camera(0, 0, 0),
      profile,
      skyline,
      pitchRange: [0, 0],
      rollRange: [0, 1],
      onProgress: (d) => steps.push(d),
    })
    expect(steps).toEqual([0.5, 1])
    expect(searchOrientation({ pose: camera(0, 0, 0), profile, skyline, cancelled: () => true })).toBeNull()
    expect(searchOrientation({ pose: camera(0, 0, 0), profile, skyline: skyline.slice(0, 11) })).toBeNull()
  }, 60_000)

  it('keeps each angle near its prior, so a landmark or flight track decides between candidates', () => {
    const skyline = skylineOf(camera(165, -2, 3))
    const near = searchOrientation({
      pose: camera(0, 0, 0),
      profile,
      skyline,
      priors: {
        heading: { value: 160, tolerance: 20 },
        pitch: { value: -2, tolerance: 3 },
        roll: { value: 3, tolerance: 2 },
      },
    })!
    expect(Math.abs(near.bearing - 165)).toBeLessThan(0.6)
    const elsewhere = searchOrientation({
      pose: camera(0, 0, 0),
      profile,
      skyline,
      priors: {
        heading: { value: 40, tolerance: 10 },
        pitch: { value: -2, tolerance: 3 },
        roll: { value: 3, tolerance: 2 },
      },
    })!
    expect(elsewhere.bearing).toBeGreaterThanOrEqual(30)
    expect(elsewhere.bearing).toBeLessThanOrEqual(50)
    expect(elsewhere.meanLoss).toBeGreaterThan(near.meanLoss * 3)
  }, 60_000)

  it('keeps a distinct runner-up on a repeated skyline, even when a narrow heading looks convincing', () => {
    const repeated = profile.map((point) => ({ ...point, elevation: ridge(point.azimuth % 180) }))
    const truth = camera(42.4, -2.1, 2.25)
    const skyline = skylineOf(truth, 96, repeated)
    const input = { pose: truth, profile: repeated, skyline, pitchRange: [-3, -1], rollRange: [1, 3] } as const
    const narrow = searchOrientation({ ...input, headingSpan: 3 })!
    const full = searchOrientation(input)!
    expect(narrow.trustworthy).toBe(true)
    expect(full.ambiguous).toBe(true)
    expect(full.trustworthy).toBe(false)
    expect(Math.abs(full.bearing - full.runnerUp!.bearing)).toBeCloseTo(180, 0)
    expect(full.runnerUp!.meanLoss).toBeGreaterThanOrEqual(full.meanLoss)
    expect(full.runnerUp!.meanLoss - full.meanLoss).toBeLessThan(0.01)
  })

  it('respects exact heading, pitch and roll holds through refinement across north', () => {
    const truth = camera(359.75, -2.2, 2.2)
    const found = searchOrientation({
      pose: camera(0, 0, 0),
      profile,
      skyline: skylineOf(truth),
      priors: {
        heading: { value: -0.25, tolerance: 0 },
        pitch: { value: -2.2, tolerance: 0 },
        roll: { value: 2.2, tolerance: 0 },
      },
    })!
    expect(found).toMatchObject({ bearing: 359.75, pitch: -2.2, roll: 2.2, runnerUp: null })
  })

  it('finds the lens of a cropped photo within the range it is given', () => {
    const lens =
      (hfov: number) =>
      (pose: PhotoPose): PhotoPose => ({
        ...pose,
        focalPx: pose.width / (2 * Math.tan((hfov * Math.PI) / 360)),
      })
    const truth = lens(40)(camera(165, -2, 0))
    const skyline = skylineOf(truth)
    const steps: number[] = []
    // Kept small for a shared CI runner, where the full 30–60° sweep took 43–72 s against 60 s: three lenses (37–43°)
    // and ±12° of heading still have to pick the 40° lens and a heading 7° from the start.
    const found = searchOrientation({
      pose: lens(43)(camera(158, 0, 0)),
      profile,
      skyline,
      headingSpan: 12,
      pitchRange: [-4, 0],
      rollRange: [-1, 1],
      hfovRange: [37, 43],
      onProgress: (done) => steps.push(done),
    })!
    expect(found.hfov).toBeDefined()
    expect(Math.abs(found.hfov! - 40)).toBeLessThanOrEqual(2.5)
    expect(Math.abs(((found.bearing - 165 + 540) % 360) - 180)).toBeLessThan(1)
    expect(steps[steps.length - 1]).toBeCloseTo(1, 6)
    expect(steps.every((done, i) => i === 0 || done >= steps[i - 1])).toBe(true)
  }, 120_000)

  it('keeps a different heading that fits the skyline at a different field of view', () => {
    const radians = Math.PI / 180
    const poseWithLens = (bearing: number, hfov: number) => ({
      ...camera(bearing, 0, 0),
      focalPx: 525 / Math.tan((hfov * radians) / 2),
    })
    const terrain = profile.map((point) => {
      const bearing = point.azimuth < 135 ? 45 : 225
      const angle = ((point.azimuth - bearing + 540) % 360) - 180
      if (Math.abs(angle) > 26) return { ...point, elevation: 4 }
      const lens = Math.tan(((bearing === 45 ? 36 : 48) * radians) / 2)
      const x = Math.tan(angle * radians) / lens
      const shape = 0.06 + 0.04 * Math.sin(6 * x) + 0.035 * Math.cos(9 * x)
      return { ...point, elevation: Math.atan(shape * lens * Math.cos(angle * radians)) / radians }
    })
    const truth = poseWithLens(45, 36)
    const found = searchOrientation({
      pose: truth,
      profile: terrain,
      skyline: skylineOf(truth, 96, terrain),
      pitchRange: [0, 0],
      rollRange: [0, 0],
      hfovRange: [36, 48],
    })!
    expect(found.ambiguous).toBe(true)
    expect(found.runnerUp).not.toBeNull()
    const distinct = [found, found.runnerUp!].sort((a, b) => a.bearing - b.bearing)
    expect(distinct[0].hfov).toBe(36)
    expect(distinct[1].hfov).toBe(48)
    expect(distinct[0].bearing).toBeCloseTo(45, 0)
    expect(distinct[1].bearing).toBeCloseTo(225, 0)
  })

  it('keeps the horizon by azimuth, and slices it continuously across north', () => {
    const table = horizonTable([
      { azimuth: 359.96, elevation: 2, distanceMeters: 1 },
      { azimuth: 90, elevation: 1, distanceMeters: 1 },
    ])
    expect(table[0]).toBe(2)
    expect(table[900]).toBe(1)
    expect(Number.isNaN(table[1])).toBe(true)
    const slice = horizonSlice(profile, 5, 10)
    expect(Math.min(...slice.map((p) => p.azimuth))).toBeCloseTo(-5, 5)
    expect(Math.max(...slice.map((p) => p.azimuth))).toBeCloseTo(15, 5)
  })
})

describe('evidence beside the skyline', () => {
  it('places the sun as NOAA does: low in the south-east on a mid-October morning in the Interior', () => {
    const sun = sunPosition(-122.5, 53.7, new Date('2026-10-16T16:20:31Z'))
    expect(sun.azimuth).toBeGreaterThan(120)
    expect(sun.azimuth).toBeLessThan(135)
    expect(sun.elevation).toBeGreaterThan(8)
    expect(sun.elevation).toBeLessThan(18)
    const check = sunCheck(camera(170, 0, 0), new Date('2026-10-16T16:20:31Z'))
    expect(check.relativeBearing).toBeLessThan(-35)
    expect(check.inFrame).toBe(false)
    expect(sunCheck(camera(sun.azimuth, sun.elevation, 0), new Date('2026-10-16T16:20:31Z')).inFrame).toBe(true)
  })

  it('reads pitch from an Apple maker note, and the GPS fix time as UTC', () => {
    // "Apple iOS\0" header, version, "MM", one IFD entry: tag 8, type 10 (signed rational), 3 values at offset 28.
    const note = new Uint8Array(28 + 24)
    note.set([...'Apple iOS'].map((c) => c.charCodeAt(0)))
    note.set([0x4d, 0x4d], 12)
    const view = new DataView(note.buffer)
    view.setUint16(14, 1)
    view.setUint16(16, 8)
    view.setUint16(18, 10)
    view.setUint32(20, 3)
    view.setUint32(24, 28)
    const vector = [0, -0.996, -0.0872] // gravity mostly along −Y, a little into the face: pitched 5° down
    vector.forEach((v, k) => {
      view.setInt32(28 + k * 8, Math.round(v * 10000))
      view.setInt32(28 + k * 8 + 4, 10000)
    })
    const tilt = appleTilt(note)!
    expect(tilt.pitch).toBeCloseTo(-5, 0)
    expect(tilt.g).toBeCloseTo(1, 2)
    expect(appleTilt(new Uint8Array(4))).toBeNull()
    expect(appleTilt('not bytes')).toBeNull()
    expect(gpsTimeUtc('2026:10:16', [16, 20, 30.99])).toBe('2026-10-16T16:20:30.990Z')
    expect(gpsTimeUtc('2026:10:16', '16:20:30')).toBe('2026-10-16T16:20:30.000Z')
    expect(gpsTimeUtc(undefined, [1, 2, 3])).toBeNull()
  })
})
