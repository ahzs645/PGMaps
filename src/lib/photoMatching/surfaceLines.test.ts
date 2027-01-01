import { describe, expect, it } from 'vitest'

import { projectedPaths, sightOf } from './photoOverlay'
import type { PhotoPose } from './photoPose'
import { lineList, linesInView } from './surfaceLines'
import type { Vec3 } from './surfaceProjection'

const eye: Vec3 = [0, 1.6, 0]
/** Looks north, level, 90 degrees across. */
const pose: PhotoPose = {
  ...{ lng: 0, lat: 0, altitudeMeters: 0, bearing: 0, pitch: 0, roll: 0 },
  ...{ hfov: 90, width: 200, height: 100, focalPx: 100, k1: 0, k2: 0 },
}
const seen = (...lines: number[][][]) => [...linesInView(lineList(lines), { eye, pose })]

describe('lines of a local model in a photo', () => {
  it('keeps lines apart and leaves out a line of one point', () => {
    const { points, ends } = lineList([
      [
        [0, 0, 0],
        [1, 0, 0],
        [2, 0, 0],
      ],
      [[5, 5, 5]],
      [
        [3, 0, 0],
        [4, 0, 0],
      ],
    ])
    expect([...ends]).toEqual([3, 5])
    expect(points).toHaveLength(15)
  })

  it('puts a line in front of the camera in the middle, at its distance', () => {
    const [{ points }] = seen([
      [-5, 1.6, -10],
      [5, 1.6, -10],
    ])
    const first = points[0]!
    const last = points.at(-1)!
    expect([first.x, first.y]).toEqual([expect.closeTo(50, 3), expect.closeTo(50, 3)])
    expect([last.x, last.y]).toEqual([expect.closeTo(150, 3), expect.closeTo(50, 3)])
    expect(first.range).toBeCloseTo(Math.hypot(5, 10), 3)
    for (const p of points) expect(p!.range).toBeCloseTo(Math.hypot(10, (p!.x - 100) / 10), 3)
    // Close enough together to be parted anywhere.
    for (let i = 1; i < points.length; i++) expect(points[i]!.x - points[i - 1]!.x).toBeLessThanOrEqual(8.001)
  })

  it('gives the distance between two depths as it is there, not as a mean', () => {
    // Along the floor to the right, from 5 m to 50 m off.
    const [{ points }] = seen([
      [2, 0, -5],
      [2, 0, -50],
    ])
    for (const p of points) {
      const depth = (1.6 * 100) / (p!.y - 50)
      expect(p!.range).toBeCloseTo(Math.hypot(2, 1.6, depth), 1)
    }
  })

  it('cuts a line that goes behind the camera, and drops one wholly behind or to a side', () => {
    const [{ points }] = seen([
      [1, 0, -20],
      [1, 0, 20],
    ])
    expect(points.at(-1)).toBeNull()
    expect(points.filter(Boolean).every((p) => Number.isFinite(p!.x) && p!.range >= 0)).toBe(true)
    expect(
      seen(
        [
          [1, 0, 5],
          [1, 0, 20],
        ],
        [
          [-90, 0, -5],
          [-80, 0, -5],
        ],
      ),
    ).toEqual([])
  })

  it('moves the list up and leaves out what is past its reach', () => {
    const list = lineList([
      [
        [-1, 0, -10],
        [1, 0, -10],
      ],
    ])
    const [{ points }] = [...linesInView(list, { eye, pose, lift: 1.6 })]
    expect(points[0]!.y).toBeCloseTo(50, 3)
    expect([...linesInView(list, { eye, pose, reach: 9 })]).toEqual([])
  })

  it('parts a line where the model has something nearer', () => {
    const { width, height } = pose
    // The right half of the picture stands 4 m off; the left sees sky.
    const distance = Float32Array.from({ length: width * height }, (_, i) => (i % width >= 100 ? 4 : NaN))
    const sight = sightOf({ width, height, photoWidth: width, photoHeight: height, distance }, { slackMeters: 0.25 })
    const line = seen([
      [-5, 1.6, -10],
      [5, 1.6, -10],
    ])
    const { visibleParts, hiddenParts } = projectedPaths({ layer: 'walls' }, pose, sight, line)
    expect(visibleParts).toHaveLength(1)
    expect(hiddenParts).toHaveLength(1)
    const xs = visibleParts[0].map(([x]) => x)
    expect(Math.min(...xs)).toBeCloseTo(50, 0)
    expect(Math.max(...xs)).toBeLessThan(108)
  })

  it('lets a line stand a little behind the face it is drawn on', () => {
    const buf = { width: 1, height: 2, photoWidth: 1, photoHeight: 2, distance: Float32Array.of(10, 10) }
    const at = { x: 0.5, y: 0.5, range: 10.2 }
    expect(sightOf(buf, { tolerance: 1.004, slackMeters: 0.25 })(at)).toBe(true)
    expect(sightOf(buf, { tolerance: 1.004, slackMeters: 0.1 })(at)).toBe(false)
  })
})
