import { compareReviews, edgeReview } from './edgeReview'
import { expect, it } from 'vitest'
import { checkFacade, checkHorizon, wallPhotos, type FeatureEdge } from './facade'
import {
  surfaceCamera,
  surfaceDepth,
  resizedCamera,
  turnSilhouette,
  type SurfaceCamera,
  type Vec3,
} from './surfaceProjection'
import { projectToPhoto } from './photoPose'

const pose = {
  width: 120,
  height: 100,
  focalPx: 100,
  lng: 0,
  lat: 0,
  altitudeMeters: 0,
  bearing: 0,
  pitch: 0,
  roll: 0,
  k1: 0,
  k2: 0,
}
const view: SurfaceCamera = { pose, eye: [0, 0, 0] }
const wall = {
  positions: new Float32Array([-6, 5, -10, 6, 5, -10, -6, -5, -10, 6, -5, -10]),
  indices: new Uint32Array([0, 1, 2, 1, 3, 2]),
}
const walls = {
  positions: new Float32Array([...wall.positions, -3, 2.5, -5, -1, 2.5, -5, -3, -2.5, -5, -1, -2.5, -5]),
  indices: new Uint32Array([...wall.indices, 4, 5, 6, 5, 7, 6]),
}
it('agrees with the landscape camera under roll, pitch, heading and a preview resize', () => {
  const active = { ...pose, roll: -12, pitch: 7, bearing: 20 }
  const cam = surfaceCamera({ pose: resizedCamera(active, { width: 60, height: 50 }), eye: [0, 0, 0] })
  const world: Vec3 = [2, 1, -10]
  const actual = cam.pixel(cam.transform(...world))
  const ref = projectToPhoto(active, 2 / 111320, 10 / 110574, 1)!
  expect(actual[0]).toBeCloseTo(ref.x / 2, 3)
  expect(actual[1]).toBeCloseTo(ref.y / 2, 3)
  cam.point(...actual).forEach((v, i) => expect(v).toBeCloseTo(world[i], 5))
})
it('keeps nearer walls and rejects points behind them, outside the frame or behind the camera', () => {
  const d = surfaceDepth(walls, view)
  const camera = surfaceCamera(view)
  expect(camera.sample(d, 20, 50)).toEqual([-2, 0, -5])
  expect(camera.sample(d, 60, 50)).toEqual([0, 0, -10])
  expect(camera.sample(d, -1, 50)).toBeNull()
  const views = [view, null, { eye: view.eye, pose: { ...pose, bearing: 180 } }]
  expect(wallPhotos({ mesh: walls, point: [-4, 0, -10], views })).toEqual([])
  expect(wallPhotos({ mesh: walls, point: [-2, 0, -5], views })).toEqual([0])
})
it('interpolates perspective depth and clips triangles straddling the eye', () => {
  const slope = { ...wall, positions: new Float32Array([-3, 5, -5, 9, 5, -15, -3, -5, -5, 9, -5, -15]) }
  const d = surfaceDepth(slope, view)
  expect(d[50 * 120 + 59]).toBeCloseTo(1 / ((0.5 + 0.5 / 120) / 5 + (0.5 - 0.5 / 120) / 15), 4)
  const clip = surfaceDepth(
    { positions: new Float32Array([-1, 1, -5, 1, 1, -5, 0, -1, 1]), indices: new Uint32Array([0, 1, 2]) },
    view,
  )
  expect(clip[50 * 120 + 60]).toBeGreaterThan(0)
  expect(clip[0]).toBe(0)
  expect(clip.every((v) => Number.isFinite(v) && v >= 0)).toBe(true)
})
it('identifies supported, unexplained and hidden edges separately', () => {
  const data = new Uint8Array(120 * 100 * 4)
  for (let i = 0; i < 120 * 100; i++) if (i % 120 >= 60 && i % 120 < 97) data.fill(220, i * 4, i * 4 + 3)
  const edges: FeatureEdge[] = [-4, 0, 2].map((x, i) => ({ a: [x, -4, -10], b: [x, 4, -10], id: i, kind: 'window' }))
  const check = checkFacade({ mesh: walls, edges, pixels: { ...pose, data }, view })
  expect(check.lines.map((l) => [l.id, l.supported])).toEqual([
    [1, true],
    [2, false],
  ])
  expect(check.extra.some((l) => Math.abs(l.x - 97) < 2 && Math.abs(l.u - 97) < 2)).toBe(true)
  expect(check.refinement).toBeUndefined()
})

it('distinguishes narrow and clipped frames from missing glass, even when the camera rolls', () => {
  const pixels = { ...pose, data: new Uint8Array(pose.width * pose.height * 4) }
  function frame(id: number, x: number, width: number): FeatureEdge[] {
    const points: Vec3[] = [
      [x, -2, -10],
      [x + width, -2, -10],
      [x + width, 2, -10],
      [x, 2, -10],
    ]
    return points.map((a, i) => ({ a, b: points[(i + 1) % 4], kind: 'window', id }))
  }
  const edges = [...frame(1, -3, 0.5), ...frame(2, 0, 1.4), ...frame(3, 4, 4)]
  const checked = checkFacade({ mesh: wall, view, pixels, edges, reference: frame(2, 0, 1.8) })
  expect(checked.reference).toHaveLength(4)
  expect(checked.lines).toHaveLength(11)
  const review = edgeReview(view, checked)
  expect(review.unresolved).toEqual([
    { kind: 'window', id: 1 },
    { kind: 'window', id: 3 },
  ])
  expect(review.unsupported).toEqual([{ kind: 'window', id: 2, total: 4, unsupported: 4, adjusted: true }])
  const compared = compareReviews([review, { ...review, eye: [3, 0, 0] }])
  expect(compared.repeated).toEqual([{ kind: 'window', id: 2, source: 'display', photos: [1, 2] }])
  expect(compared.frames[0].unresolved).toEqual(review.unresolved)
  const rotated = checkFacade({
    mesh: wall,
    view: { ...view, pose: { ...pose, roll: 70 } },
    pixels,
    edges: edges.slice(0, 8),
  })
  expect(rotated.lines.filter((l) => l.unresolved).map((l) => l.id)).toEqual([1, 1, 1, 1])
})

it('checks the terrain and tree envelope at the exact model pose without steering the camera', () => {
  const profile = Array.from({ length: 81 }, (_, i) => ({ azimuth: i - 40, elevation: 0, distanceMeters: 3000 }))
  const pixels = { width: pose.width, height: pose.height, data: new Uint8Array(pose.width * pose.height * 4) }
  expect(checkHorizon({ profile, pixels, pose }).fit).toBeNull()
  pixels.data.fill(245, 0, pixels.data.length / 2)
  const { lines, fit } = checkHorizon({ profile, pixels, pose })
  expect(lines[60].bare).toBeCloseTo(50)
  expect(lines[60].canopy).toBeLessThan(50)
  expect(fit?.agreeing).toBeGreaterThan(180)
  expect(fit?.nudge).toEqual({ bearing: 0, pitch: 0 })
  expect(checkHorizon({ profile, pixels, pose: { ...pose, pitch: -20 } }).fit).toBeNull()
  const back = checkHorizon({ profile, pixels, pose: { ...pose, bearing: 180 } })
  expect(back.lines.every((line) => line.bare === null && line.canopy === null)).toBe(true)
  expect(back.fit).toBeNull()
})

it('clips the model to nearest visible surfaces with sky and the courtyard left open', () => {
  const pixels = { width: 120, height: 100, data: new Uint8Array(120 * 100 * 4) }
  const positions: number[] = [],
    indices: number[] = []
  const quad = (x: number, y: number, u: number, v: number) => {
    const i = positions.length / 3
    positions.push(x, y, -10, u, y, -10, u, v, -10, x, v, -10)
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  quad(-4, -3, 4, -1)
  quad(-4, 1, 4, 3)
  quad(-4, -1, -1, 1)
  quad(1, -1, 4, 1)
  const mesh = { positions: new Float32Array(positions), indices: new Uint32Array(indices) }
  const mask = checkFacade({ mesh, pixels, view, edges: [] }).silhouette
  expect(mask).toHaveLength(2)
  // Marching squares rounds pixel corners by up to half a sample.
  const [outer, courtyard] = mask
    .map((ring) => ({
      left: Math.min(...ring.map(([x]) => x)),
      bottom: Math.max(...ring.map(([, y]) => y)),
    }))
    .sort((a, b) => a.left - b.left)
  expect(Math.abs(outer.left - 20)).toBeLessThanOrEqual(0.5)
  expect(Math.abs(outer.bottom - 80)).toBeLessThanOrEqual(0.5)
  expect(Math.abs(courtyard.left - 50)).toBeLessThanOrEqual(0.5)
  expect(Math.abs(courtyard.bottom - 60)).toBeLessThanOrEqual(0.5)
  const away = { ...pose, bearing: 180 }
  expect(checkFacade({ mesh, pixels, view: { ...view, pose: away }, edges: [] }).silhouette).toEqual([])
  expect(turnSilhouette(mask, pose, away)).toEqual([])
  expect(turnSilhouette(mask, pose, { ...pose, altitudeMeters: 1 })).toEqual([])
  const rotated = { ...pose, bearing: 3, pitch: 5, roll: 15, focalPx: 120 }
  const moved = turnSilhouette(mask, pose, rotated)
  const camera = surfaceCamera({ ...view, pose: rotated })
  const [x, y] = mask[0][0]
  const expected = camera.pixel(camera.transform(...surfaceCamera(view).point(x, y, 10)))
  expect(moved[0][0][0]).toBeCloseTo(expected[0], 5)
  expect(moved[0][0][1]).toBeCloseTo(expected[1], 5)
})
