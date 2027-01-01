import { describe, expect, it } from 'vitest'
import {
  adjustBand,
  bandLimits,
  bandPosition,
  indexReturns,
  pickReturn,
  projectedPoint,
  projection,
  type Band,
} from './projection'

const strip: Band = { axis: 'y', center: 20, width: 10 }

describe('Cross-section locator in local metres', () => {
  it('uses a north-up plan and a profile perpendicular to the filter axis', () => {
    expect(bandPosition('x', 0.2, 0.1, 50)).toBe(10)
    expect(bandPosition('y', 0.2, 0.1, 50)).toBe(45)
    const xyz = new Float32Array([10, 45, -0.5])
    const project = (view: 'plan' | 'x' | 'y') => projectedPoint(projection(view, 50, [-0.5, 18], 500, 200), xyz, 0)
    expect(project('plan')).toEqual({ x: 100, y: 20 })
    expect(project('x')).toEqual({ x: 450, y: 195 })
    expect(project('y')).toEqual({ x: 100, y: 195 })
  })

  it('slides without changing width and reports the actual intersection with the plot', () => {
    const atEdge = adjustBand(strip, 'move', -5, 50)
    expect(atEdge).toEqual({ axis: 'y', center: 0, width: 10 })
    expect(bandLimits(atEdge, 50)).toEqual([0, 5])
    expect(bandLimits(adjustBand(strip, 'move', 999, 50), 50)).toEqual([45, 50])
    expect(bandLimits(strip, 50)).toEqual([15, 25])
  })

  it('anchors the far grip and cannot invert the band or move beyond the plot', () => {
    expect(bandLimits(adjustBand(strip, 'low', 12.5, 50), 50)).toEqual([12.5, 25])
    expect(bandLimits(adjustBand(strip, 'high', 26, 50), 50)).toEqual([15, 26])
    expect(bandLimits(adjustBand(strip, 'low', 28, 50), 50)).toEqual([24.5, 25])
    expect(bandLimits(adjustBand(strip, 'high', 80, 50), 50)).toEqual([15, 50])
    const edge = { ...strip, center: 0, width: 0.5 }
    expect(adjustBand(edge, 'low', 1, 50)).toEqual(edge)
    expect(bandLimits(adjustBand(edge, 'high', 12, 50), 50)).toEqual([0, 12])
  })
})

describe('Source-row picking', () => {
  const xyz = new Float32Array([10, 20, 2, 10, 20, 10, 25, 21, 10, 0, 50, -0.5, 50, 0, 0])
  const plan = projection('plan', 50, [-0.5, 18], 200, 200)
  const profile = projection('y', 50, [-0.5, 18], 200, 200)
  it('favours the highest overlapping plan return, preserving zero and hidden rows', () => {
    const all = indexReturns(plan, xyz, null, 1)
    const filtered = indexReturns(plan, xyz, new Uint32Array([0]), 1)
    expect(pickReturn(all, 40, 120)).toBe(1)
    expect(pickReturn(filtered, 40, 120)).toBe(0)
    expect(pickReturn(filtered, 100, 116)).toBeNull()
    expect(pickReturn(all, 0, 0)).toBe(3)
    expect(pickReturn(all, 200, 200)).toBe(4)
  })
  it.each([1, 1.25, 2])('keeps the same profile row at display ratio %s', (ratio) => {
    const rows = new Uint32Array([3, 0, 2])
    const image = indexReturns(profile, xyz, rows, ratio)
    for (const row of rows) {
      const { x, y } = projectedPoint(profile, xyz, row)
      expect(pickReturn(image, x, y)).toBe(row)
    }
    expect(pickReturn(image, 40, 90)).toBeNull()
    expect(pickReturn(image, 111, 90)).toBeNull()
    expect(pickReturn(image, 107, 90)).toBe(2)
  })
  it('never selects a muted background point when the selection is empty', () => {
    const none = indexReturns(plan, xyz, new Uint32Array(), 2)
    expect(pickReturn(none, 40, 120)).toBeNull()
  })
})

describe('Metric section framing', () => {
  it('fits both axes without distorting measured distances when equal scales are enabled', () => {
    const p = projection('y', 100, [-0.25, 18], 850, 500, 0, 0, true)
    expect(p.sx).toBe(p.sy)
    expect(p.height).toBe(170)
    expect(p.width).toBe(850)
    const tall = projection('x', 20, [-0.5, 38], 850, 500, 0, 0, true)
    expect(tall.sx).toBe(tall.sy)
    expect(tall.width).toBe(250)
    expect(tall.height).toBe(500)
  })

  it('projects a detail tile in survey coordinates without shifting the return identity', () => {
    const xyz = new Float32Array([62, 46, 5, 77, 59, 15])
    const plan = projection('plan', 20, [0, 18], 200, 200, 60, 40)
    expect(projectedPoint(plan, xyz, 0)).toEqual({ x: 20, y: 140 })
    expect(projectedPoint(plan, xyz, 1)).toEqual({ x: 170, y: 10 })
    const profile = projection('x', 20, [0, 18], 200, 200, 60, 40)
    expect(profile.start).toBe(40)
    expect(projectedPoint(profile, xyz, 0)).toEqual({ x: 60, y: 140 })
    const draw = indexReturns(profile, xyz, new Uint32Array([1]), 2)
    expect(pickReturn(draw, 190, 40)).toBe(1)
  })
})
