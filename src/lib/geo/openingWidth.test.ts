import { describe, expect, it } from 'vitest'
import type { Polygon, Position } from 'geojson'
import { openingWidth, widthCircle } from './openingWidth'

const box = (x: number, y: number, w: number, h: number): Position[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
  [x, y],
]
const polygon = (...coordinates: Position[][]): Polygon => ({ type: 'Polygon', coordinates })

describe('how far it is across an opening', () => {
  it('measures the short way across a strip, not along it', () => {
    const found = openingWidth(polygon(box(1_200_000, 990_000, 900, 125)))!
    expect(found.metres).toBeCloseTo(125, 0)
    expect(found.longest).toBeCloseTo(Math.hypot(900, 125), 3)
    const [[ax, ay], [bx, by]] = found.line
    expect(Math.hypot(ax - bx, ay - by)).toBeCloseTo(found.metres, 6)
  })
  it('finds the wide end of an uneven opening', () => {
    // A 100 m neck into a 400 m square.
    const found = openingWidth(
      polygon([
        [0, 0],
        [1000, 0],
        [1000, -150],
        [1400, -150],
        [1400, 250],
        [1000, 250],
        [1000, 100],
        [0, 100],
        [0, 0],
      ]),
    )!
    expect(found.metres).toBeGreaterThan(399)
    expect(found.metres).toBeLessThan(420)
    expect(found.centre[0]).toBeGreaterThan(1150)
  })
  it('stops at an island of standing trees', () => {
    const open = openingWidth(polygon(box(0, 0, 400, 400)))!
    const patch = openingWidth(polygon(box(0, 0, 400, 400), box(150, 150, 100, 100)))!
    expect(open.metres).toBeCloseTo(400, 0)
    expect(patch.metres).toBeLessThan(260)
  })
  it('takes the widest of several pieces, and nothing from a line', () => {
    const pieces = { type: 'MultiPolygon' as const, coordinates: [[box(0, 0, 50, 900)], [box(2000, 0, 220, 300)]] }
    const found = openingWidth(pieces)!
    expect(found.metres).toBeCloseTo(220, 0)
    expect(found.longest).toBeCloseTo(Math.hypot(50, 900), 3)
    expect(openingWidth(polygon(box(0, 0, 500, 0)))).toBeNull()
  })
  it('closes the circle it draws', () => {
    const ring = widthCircle(openingWidth(polygon(box(0, 0, 200, 200)))!)
    expect(ring[0]).toEqual(ring.at(-1))
    expect(Math.hypot(ring[9][0] - 100, ring[9][1] - 100)).toBeCloseTo(100, 0)
  })
  it('keeps up with a drag on a boundary of a thousand corners', () => {
    const ring = Array.from({ length: 1000 }, (_, i): Position => {
      const a = (i / 1000) * 2 * Math.PI
      const r = 300 + 40 * Math.sin(a * 9) + 12 * Math.sin(a * 60)
      return [r * Math.cos(a), r * Math.sin(a)]
    })
    const shape = polygon([...ring, ring[0]])
    openingWidth(shape)
    const start = performance.now()
    for (let i = 0; i < 20; i++) openingWidth(shape)
    const each = (performance.now() - start) / 20
    console.info('1,000 corners: ' + each.toFixed(1) + ' ms')
    expect(each).toBeLessThan(60)
  })
})
