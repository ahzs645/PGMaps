import { expect, it } from 'vitest'
import { fitToLines, liesOf, movedBy, photoEdges, type LinePoint, type Move } from './lineFit'
import { surfaceCamera, type SurfaceCamera, type Vec3 } from './surfaceProjection'

const width = 360
const height = 270
const view: SurfaceCamera = {
  eye: [0, 1.6, 0],
  pose: {
    ...{ lng: 0, lat: 0, altitudeMeters: 1.6, bearing: 0, pitch: 2, roll: 0 },
    ...{ width, height, focalPx: 300, k1: 0, k2: 0 },
  },
}
/** Dark panes of several sizes on two walls, one nearer than the other: left, foot, right, top, metres off. */
const panes = [
  [-4.6, 0.2, -3.1, 2.9, 9],
  [-2.4, 0.9, -1.7, 3.6, 9],
  [-1.1, 0.3, 0.6, 1.4, 9],
  [0.8, 1.9, 1.5, 3.4, 6],
  [1.9, 0.1, 2.4, 2.2, 6],
  [2.7, 1.2, 3.6, 2.6, 6],
]
const corners = ([left, foot, right, top, off]: number[]): Vec3[] => [
  [left, foot, -off],
  [left, top, -off],
  [right, top, -off],
  [right, foot, -off],
]

/** The picture that a camera takes of them. */
function taken({ eye, pose }: SurfaceCamera, noise = 0) {
  const { point } = surfaceCamera({ eye, pose })
  const data = new Uint8ClampedArray(4 * width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [px, py, pz] = point(x + 0.5, y + 0.5, 1)
      const way = [px - eye[0], py - eye[1], pz - eye[2]]
      const dark = panes.some(([left, foot, right, top, off]) => {
        const t = (-off - eye[2]) / way[2]
        const [u, v] = [eye[0] + t * way[0], eye[1] + t * way[1]]
        return u > left && u < right && v > foot && v < top
      })
      const shade = (dark ? 60 : 180) + noise * (((x * 73 + y * 151) % 17) / 17 - 0.5)
      data.set([shade, shade, shade, 255], 4 * (y * width + x))
    }
  return photoEdges({ data, width, height })
}

/** The points of their outlines that a camera has in sight. */
function see(camera: SurfaceCamera): LinePoint[] {
  const { transform, pixel } = surfaceCamera(camera)
  return panes.flatMap((pane) => {
    const ring = corners(pane)
    return ring.flatMap((a, i) => {
      const b = ring[(i + 1) % ring.length]
      const [p, q] = [a, b].map((one) => pixel(transform(...one)))
      const run = Math.hypot(q[0] - p[0], q[1] - p[1])
      return Array.from({ length: Math.floor(run / 6) }, (_, k): LinePoint => {
        const t = ((k + 0.5) * 6) / run
        // On a wall that is looked at straight, near enough even.
        const at = a.map((one, j) => one + (b[j] - one) * t) as Vec3
        const [x, y] = pixel(transform(...at))
        return { at, x, y, nx: (p[1] - q[1]) / run, ny: (q[0] - p[0]) / run, layer: 'openings' }
      }).filter(({ x, y }) => x >= 0 && y >= 0 && x < width && y < height)
    })
  })
}

it('tells a line that lies on an edge from one beside it and one with none', () => {
  const edges = taken(view)
  const points = see(view)
  expect(points.length).toBeGreaterThan(150)
  const share = (lies: string, by: number) =>
    points.filter((one) => liesOf(edges, { ...one, x: one.x + by * one.nx, y: one.y + by * one.ny }) === lies).length /
    points.length
  expect(share('on', 0)).toBeGreaterThan(0.85)
  expect(share('near', 5)).toBeGreaterThan(0.7)
  // An edge that runs across the line is not its own.
  const [upright] = points.filter(({ nx }) => Math.abs(nx) > 0.9)
  expect(liesOf(edges, { ...upright, nx: 0, ny: 1 })).not.toBe('on')
})

it('finds the camera again from one that is moved and turned a little', async () => {
  const edges = taken(view, 12)
  const push: Move = [0.3, -0.08, 0.25, 3, -1.5, 0.8, 0]
  const fit = await fitToLines(edges, movedBy(view, push), see)
  expect(fit).toBeDefined()
  const { move, before, after } = fit!
  expect(after).toBeGreaterThan(0.8)
  expect(after).toBeGreaterThan(before + 0.3)
  const left = move.map((one, i) => one + push[i])
  expect(Math.hypot(left[3], left[4])).toBeLessThan(0.6)
  expect(Math.hypot(left[0], left[1], left[2])).toBeLessThan(0.35)
})

it('says nothing with too few lines, and stops when it is told to', async () => {
  const edges = taken(view)
  expect(await fitToLines(edges, view, (camera) => see(camera).slice(0, 20))).toBeUndefined()
  await expect(
    fitToLines(edges, view, see, async () => {
      throw Error('stopped')
    }),
  ).rejects.toThrow('stopped')
})
