import { expect, it } from 'vitest'
import { removeSketchVertex, type LngLat } from '@/lib/geo/mapSketch'
import { cycleVertex, describeMeasurement, drawingStats, placeVertex } from './drawing'
import { maxPoints, validGeometry } from './notebook'

const a: LngLat = [-122.75, 53.9]
const b: LngLat = [-122.75, 53.901]
const c: LngLat = [-122.749, 53.901]
const polygon = { kind: 'polygon' as const, points: [a, b, c] }

it('measures the drawn path until completion, including after undo', () => {
  const two = { ...polygon, points: removeSketchVertex(polygon.points) }
  expect(describeMeasurement(two, 'drawing')).toBe('Path 111 m')
  expect(validGeometry(two)).toBe(false)
  expect(describeMeasurement(polygon, 'drawing')).toBe('0.4 ha · Path 177 m')
  expect(describeMeasurement(polygon, 'complete')).toBe('0.4 ha · Perimeter 306 m')
  expect(drawingStats(polygon, 'drawing')?.area).toEqual(drawingStats(polygon, 'complete')?.area)
  expect(describeMeasurement({ ...polygon, kind: 'line' }, 'complete')).toBe('177 m')
})

it('snaps both moves and additions, ignoring repeated taps after snapping', () => {
  const line = { kind: 'line' as const, points: [a] }
  const nearB: LngLat = [b[0], b[1] + 0.00001]
  const targets = [{ points: [b] }]
  expect(placeVertex(line, nearB, undefined, targets)).toEqual({ points: [a, b], snapped: true })
  expect(placeVertex(line, nearB, 0, targets)).toEqual({ points: [b], snapped: true })
  expect(placeVertex(line, nearB)?.points).toEqual([a, nearB])
  expect(placeVertex({ ...line, points: [a, b] }, nearB, undefined, targets)).toBeUndefined()
  expect(placeVertex(polygon, c)).toBeUndefined()
  expect(line.points).toEqual([a])
})

it('cycles in both directions and deletes the selected vertex without closing the ring', () => {
  const { points } = polygon
  expect(cycleVertex([])).toBeUndefined()
  expect(cycleVertex(points)).toBe(0)
  expect(cycleVertex(points, 2)).toBe(0)
  expect(cycleVertex(points, 0, -1)).toBe(2)
  expect(cycleVertex(points, undefined, -1)).toBe(2)
  expect(removeSketchVertex(points, 0)).toEqual([b, c])
  expect(removeSketchVertex(points, 1)).toEqual([a, c])
  expect(placeVertex(polygon, a, 3)).toBeUndefined()
})

it('respects the point limit while permitting corrections and protects recorded fixes', () => {
  const full = { kind: 'line' as const, points: Array<LngLat>(maxPoints).fill(a) }
  expect(placeVertex(full, b)).toBeUndefined()
  expect(placeVertex(full, b, 0)?.points[0]).toEqual(b)
  expect(placeVertex(polygon, [0, 90])).toBeUndefined()
  expect(placeVertex({ kind: 'track', points: [a, b] }, c, 0)).toBeUndefined()
  expect(placeVertex({ kind: 'point', points: [a] }, b)?.points).toEqual([b])
})
