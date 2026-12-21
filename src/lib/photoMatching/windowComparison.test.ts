import { expect, it } from 'vitest'
import { compareWindows, type WindowRequest } from './windowComparison'
import { type FeatureEdge, checkFacade } from './facade'
import type { Vec3 } from './surfaceProjection'

const pose = {
  width: 180,
  height: 100,
  focalPx: 100,
  bearing: 0,
  pitch: 0,
  roll: 0,
  altitudeMeters: 0,
  lng: 0,
  lat: 0,
  k1: 0,
  k2: 0,
}
const mesh = {
  positions: new Float32Array([-14, -6, -10, 14, -6, -10, 14, 6, -10, -14, 6, -10]),
  indices: new Uint32Array([0, 1, 2, 2, 3, 0]),
}
function windowEdges(id: number, x: number, w: number): FeatureEdge[] {
  const corners: Vec3[] = [
    [x - w / 2, -2, -10],
    [x + w / 2, -2, -10],
    [x + w / 2, 2, -10],
    [x - w / 2, 2, -10],
  ]
  return corners.map((a, i) => ({ kind: 'window', id, a, b: corners[(i + 1) % 4] }))
}

// Render the dark strips separately from the geometry under test.
function frame(photo: number, eye: number, centres: number[], width = 20, shift = 0): WindowRequest['frames'][number] {
  const data = new Uint8ClampedArray(pose.width * pose.height * 4).fill(200)
  for (const x of centres) {
    const middle = 90 + (x - eye) * 10 + shift
    for (let y = 30; y < 70; y++)
      for (let i = middle - width / 2; i < middle + width / 2; i++)
        data.fill(40, 4 * (y * 180 + i), 4 * (y * 180 + i) + 3)
  }
  return { view: { eye: [eye, 0, 0], pose }, photo, pixels: { ...pose, data } }
}
it('checks both sides against the original before assessing a display correction', () => {
  const edges = windowEdges(17, 0, 1)
  const reference = windowEdges(17, 0, 2)
  const frames = [frame(1, -1, [0], 10), frame(2, 1, [0], 10)]
  const [result] = compareWindows({ mesh, edges, reference, frames })
  expect(result.verdict).toBe('display')
  expect(result.measuredWidth).toBeCloseTo(1, 1)
  expect(result.photos).toEqual([1, 2])
  expect(JSON.stringify(result)).not.toMatch(/eye|lng|pixels|lat"/)
  // A patch of the right width on the wrong part of the facade cannot win.
  expect(compareWindows({ mesh, edges: windowEdges(17, 0.8, 1), reference, frames })[0].verdict).toBe('span')
  expect(compareWindows({ mesh, edges: reference, frames })[0].verdict).toBe('span')
})
it('counts independent views, ignores a clipped side and refuses contradictory widths', () => {
  const edges = windowEdges(1, 0, 2)
  const a = frame(1, -1, [0])
  const run = (b: typeof a) => compareWindows({ mesh, edges, frames: [a, b] })[0]
  expect(run(frame(2, 1, [0])).verdict).toBe('aligned')
  expect(run(frame(2, -1, [0])).verdict).toBe('uncertain')
  expect(run(frame(2, 1, [])).verdict).toBe('uncertain')
  expect(run(frame(2, 1, [0], 10)).verdict).toBe('uncertain')
  expect(run(frame(2, 8.5, [])).photos).toEqual([1])
  expect(compareWindows({ mesh, edges: windowEdges(2, 0, 0.4), frames: [a, frame(2, 1, [0])] })[0].verdict).toBe(
    'unresolved',
  )
})
it('distinguishes a shared camera displacement from a single misplaced opening', () => {
  const centres = [-5, 0, 5]
  const edges = centres.flatMap((x, i) => windowEdges(i + 1, x, 2))
  const frames = [frame(1, -1, centres, 20, 5), frame(2, 1, centres, 20, 5)]
  expect(compareWindows({ mesh, edges, frames }).map((i) => i.verdict)).toEqual(['camera', 'camera', 'camera'])
  expect(compareWindows({ mesh, edges: edges.slice(0, 4), frames })[0].verdict).toBe('shift')
})
it('does not reveal a wall behind a roof when only walls are shown', () => {
  const { view, pixels } = frame(1, 0, [])
  const roof = {
    positions: new Float32Array([...mesh.positions, -2, -1, -3, 2, -1, -3, 2, -1, -9, -2, -1, -9]),
    indices: new Uint32Array([...mesh.indices, 4, 5, 6, 6, 7, 4]),
  }
  const full = checkFacade({ mesh: roof, view, pixels, edges: [] })
  expect(full.wallSilhouette.length).toBeGreaterThan(full.silhouette.length)
  expect(full.depth[70 * 180 + 90]).toBeCloseTo(100 / 20.5)
})
