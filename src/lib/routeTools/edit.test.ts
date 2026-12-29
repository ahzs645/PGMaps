import { describe, expect, it } from 'vitest'
import {
  appendPath,
  appendVertex,
  closeLoop,
  deleteVertex,
  editKeepingOutAndBack,
  insertVertex,
  isClosed,
  joinLines,
  moveVertex,
  nearestSegment,
  outAndBack,
  outAndBackTurnaround,
  outboundOf,
  reverseLine,
  simplifyToBudget,
  splitLine,
  validateRoute,
} from './edit'
import { canRedo, canUndo, recordStep, redoStep, startHistory, undoStep } from './history'
import { lineMetres, metresPerPixel, pointAtFraction, sampleAlong, type LngLat } from './geometry'

const A: LngLat = [-122.8, 53.9]
const B: LngLat = [-122.79, 53.9]
const C: LngLat = [-122.78, 53.91]
const D: LngLat = [-122.77, 53.91]

describe('route editing', () => {
  it('inserts, moves and deletes without changing the input', () => {
    const line = [A, C]
    const inserted = insertVertex(line, 1, B)
    expect(inserted).toEqual([A, B, C])
    expect(line).toEqual([A, C])
    expect(moveVertex(inserted, 1, D)).toEqual([A, D, C])
    expect(deleteVertex(inserted, 1)).toEqual([A, C])
  })

  it('returns the same array when an edit changes nothing', () => {
    const line = [A, B]
    expect(deleteVertex(line, 0)).toBe(line) // would leave one vertex
    expect(insertVertex(line, 9, C)).toBe(line)
    expect(moveVertex(line, 1, B)).toBe(line)
    expect(appendVertex(line, B)).toBe(line)
  })

  it('appends at either end and appends a routed leg without repeating the join', () => {
    expect(appendVertex([A, B], C)).toEqual([A, B, C])
    expect(appendVertex([A, B], C, { atStart: true })).toEqual([C, A, B])
    expect(appendPath([A, B], [B, C, D])).toEqual([A, B, C, D])
  })

  it('reverses, splits and joins', () => {
    expect(reverseLine([A, B, C])).toEqual([C, B, A])
    expect(splitLine([A, B, C, D], 1)).toEqual([
      [A, B],
      [B, C, D],
    ])
    expect(splitLine([A, B, C], 0)).toBeNull()
    // The far end of the second line is nearer, so it is turned round.
    expect(joinLines([A, B], [D, C])).toEqual([A, B, C, D])
    expect(joinLines([A, B], [B, C])).toEqual([A, B, C])
  })

  it('closes a loop once', () => {
    expect(closeLoop([A, B])).toEqual([A, B])
    const loop = closeLoop([A, B, C])
    expect(loop).toEqual([A, B, C, A])
    expect(isClosed(loop)).toBe(true)
    expect(closeLoop(loop)).toBe(loop)
  })

  it('writes an out and back explicitly and recognises it again', () => {
    const route = outAndBack([A, B, C])
    expect(route).toEqual([A, B, C, B, A])
    expect(outAndBackTurnaround(route)).toBe(2)
    expect(outboundOf(route)).toEqual([A, B, C])
    expect(outAndBack(route)).toBe(route)
    expect(outAndBackTurnaround([A, B, C, A])).toBeNull()
    // An edit to the outbound half is mirrored on the way back.
    expect(editKeepingOutAndBack(route, (out) => moveVertex(out, 1, D))).toEqual([A, D, C, D, A])
    expect(lineMetres(route)).toBeCloseTo(2 * lineMetres([A, B, C]), 6)
  })

  it('finds the segment to insert a click on', () => {
    const hit = nearestSegment([A, B, C], [-122.795, 53.9001])
    expect(hit?.insertAt).toBe(1)
    expect(hit!.metres).toBeLessThan(15)
  })

  it('simplifies to a vertex budget, keeping both ends', () => {
    const wiggly: LngLat[] = Array.from({ length: 1000 }, (_, i) => [
      -122.8 + i * 0.0001,
      53.9 + Math.sin(i / 5) * 0.0005,
    ])
    const simple = simplifyToBudget(wiggly, 400)
    expect(simple.length).toBeLessThanOrEqual(400)
    expect(simple.length).toBeGreaterThan(300)
    expect(simple[0]).toBe(wiggly[0])
    expect(simple.at(-1)).toBe(wiggly.at(-1))
    expect(simplifyToBudget([A, B], 400)).toEqual([A, B])
  })

  it('validates a route', () => {
    expect(validateRoute([A, B])).toEqual([])
    expect(validateRoute([A]).map((p) => p.kind)).toEqual(['too-few'])
    expect(validateRoute([A, [Number.NaN, 1]]).map((p) => p.kind)).toEqual(['not-finite'])
    expect(validateRoute([A, [200, 1]]).map((p) => p.kind)).toEqual(['off-globe'])
    expect(validateRoute([A, B, C], { budget: 2 }).map((p) => p.kind)).toEqual(['over-budget'])
  })
})

describe('route history', () => {
  it('undoes and redoes, and a new step clears redo', () => {
    let history = startHistory([A, B])
    history = recordStep(history, [A, B, C])
    history = recordStep(history, [A, B, C, D])
    expect(canUndo(history)).toBe(true)
    history = undoStep(history)
    expect(history.present).toEqual([A, B, C])
    expect(canRedo(history)).toBe(true)
    history = redoStep(history)
    expect(history.present).toEqual([A, B, C, D])
    history = undoStep(undoStep(history))
    history = recordStep(history, [D, A])
    expect(canRedo(history)).toBe(false)
    expect(history.past).toEqual([[A, B]])
  })

  it('records nothing for an unchanged value, keeps a limit, and replaces without a step', () => {
    const line = [A, B]
    const history = startHistory(line)
    expect(recordStep(history, line)).toBe(history)
    let many = history
    for (let i = 0; i < 10; i++) many = recordStep(many, [A, [i, i]] as LngLat[], { limit: 3 })
    expect(many.past).toHaveLength(3)
    const dragging = recordStep(history, [A, C], { replace: true })
    expect(dragging.past).toHaveLength(0)
    expect(dragging.present).toEqual([A, C])
  })
})

describe('route geometry', () => {
  it('samples evenly with both ends and caps the count', () => {
    const { points, distances } = sampleAlong([A, D], 100)
    expect(points[0]).toEqual(A)
    expect(points.at(-1)![0]).toBeCloseTo(D[0], 9)
    expect(distances.at(-1)).toBeCloseTo(lineMetres([A, D]), 6)
    expect(sampleAlong([A, D], 1, 50).points).toHaveLength(50)
    expect(pointAtFraction([A, B], 0.5)[0]).toBeCloseTo(-122.795, 9)
  })

  it('converts pixels to metres the way MapLibre draws them', () => {
    // 512-pixel tiles: about 78 km a pixel at zoom 0 on the equator.
    expect(metresPerPixel(0, 0)).toBeCloseTo(78271.5, 0)
    expect(metresPerPixel(60, 10)).toBeCloseTo(78271.5 / 1024 / 2, 1)
  })
})
