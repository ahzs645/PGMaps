import { describe, expect, it } from 'vitest'
import { sameFraming, transferCamera, type OverlapCamera, type ImageMatch, type SurfaceLookup } from './photoOverlap'
import { projectToPhoto } from './photoPose'
import { hasPhotoContrast, XFEAT_FRAME, xfeatKeypoints, xfeatPlacement } from './photoMatchers'

describe('the bundled XFeat export', () => {
  it('skips flat sky before the extractor tries to rank zero points', () => {
    const frame = { width: 60, height: 45, data: new Uint8ClampedArray(60 * 45 * 4).fill(200) }
    expect(hasPhotoContrast(frame)).toBe(false)
    frame.data[57 * 4 + 1] = 150
    expect(hasPhotoContrast(frame)).toBe(true)
  })
  it('uses the detector coordinate frame even for a small input', () => {
    const frame = { width: 480, height: 360 }
    const box = xfeatPlacement(frame)
    expect(XFEAT_FRAME).toEqual({ width: 800, height: 600 })
    expect(box).toEqual({ x: 0, y: 0, ...XFEAT_FRAME })
    const { keypoints } = xfeatKeypoints([400, 300, 795, 595], frame, box)
    expect(Array.from(keypoints)).toEqual([240, 180, 477, 357])
  })
  it('keeps descriptor row indices aligned when a portrait frame is padded for scale matching', () => {
    const frame = { width: 300, height: 600 }
    const box = xfeatPlacement(frame, 560)
    expect(box).toEqual({ x: 295, y: 90, width: 210, height: 420 })
    const { rows, keypoints } = xfeatKeypoints([23, 105, 295, 90, 400, 300, 505, 450, 460, 510], frame, box)
    expect(rows).toEqual([1, 2])
    expect(Array.from(keypoints)).toEqual([0, 0, 150, 300])
  })
})

// Synthetic step in a wall at two depths. A small position error moves the
// nearer features twice as far across the frame as those on the recessed wall.
const reference: OverlapCamera = {
  width: 480,
  height: 360,
  focalPx: 360,
  hfov: (360 / Math.PI) * Math.atan(240 / 360),
  lng: 0,
  lat: 0,
  altitudeMeters: 10,
  bearing: 0,
  pitch: 0,
  roll: 0,
  k1: 0,
  k2: 0,
}
const surface: SurfaceLookup = ({ width, height, altitudeMeters, focalPx }, [x, y]) => {
  const depth = x < width / 2 ? 18 : 36
  return {
    lng: ((x - width / 2) * depth) / focalPx / 111320,
    lat: depth / 110574,
    elevation: altitudeMeters + ((height / 2 - y) * depth) / focalPx,
  }
}
const target = { ...reference, lng: 1.8 / 111320, bearing: 355, pitch: 2 }
const biased = { ...target, lng: target.lng + 5 / 111320, altitudeMeters: 11, bearing: 10 }
const matches: ImageMatch[] = Array.from({ length: 48 }, (_, i) => {
  const pixel: [number, number] = [65 + (i % 8) * 48, 55 + Math.floor(i / 8) * 45]
  const { lng, lat, elevation } = surface(reference, pixel)!
  const { x, y } = projectToPhoto(target, lng, lat, elevation)!
  return [pixel, [x, y]]
})

describe('photo registration against visible surface points', () => {
  it('handles parallax, validating on regions kept out of the fit', () => {
    const result = transferCamera(reference, biased, surface, matches, 'nearby')
    expect(result.status).toBe('candidate')
    if (result.status !== 'candidate') throw Error('Missing pose')
    expect(result.regions).toBe(4)
    expect(result.model).toBe('adjusted')
    expect(result.adjusted!.p90Px).toBeLessThan(1)
    expect(result.baseline.medianPx).toBeGreaterThan(30)
    expect(result.pose!.bearing).toBeCloseTo(target.bearing, 1)
    expect((result.pose!.lng - target.lng) * 111320).toBeCloseTo(0, 1)
  })
  it('still honours a fixed location and refuses a missing or nonsensical reference surface', () => {
    expect(transferCamera(reference, biased, surface, matches, false).status).not.toBe('candidate')
    expect(transferCamera(reference, target, () => null, matches, 'nearby')).toMatchObject({
      status: 'insufficient',
      controls: 0,
    })
    expect(
      transferCamera(reference, target, () => ({ lng: NaN, lat: 0, elevation: 1 }), matches, 'nearby').status,
    ).toBe('insufficient')
  })
  it('refuses scrambled facade repeats, even when matches span the frame', () => {
    const scrambled: ImageMatch[] = matches.map(([a], i) => [a, matches[(i * 17 + 13) % matches.length][1]])
    expect(transferCamera(reference, biased, surface, scrambled, 'nearby').status).not.toBe('candidate')
  })
})

it('recognizes a resized view only with near-identical coordinates across the image', () => {
  const a = { width: 200, height: 180 },
    b = { width: 400, height: 360 }
  const pairs: ImageMatch[] = Array.from({ length: 100 }, (_, i) => {
    const x = (i % 10) * 20 + 10,
      y = Math.floor(i / 10) * 18 + 9
    return [
      [x, y],
      [2 * x + 1, 2 * y],
    ]
  })
  expect(sameFraming(a, b, pairs)).toBe(true)
  expect(
    sameFraming(
      a,
      b,
      pairs.map(([p, [x, y]]) => [p, [x + 12, y]]),
    ),
  ).toBe(false)
  expect(
    sameFraming(
      a,
      b,
      pairs.map(() => pairs[0]),
    ),
  ).toBe(false)
})
