import { describe, expect, it } from 'vitest'
import { cropOps, cutLine, cutRing } from './cropOps'
import { hatchLines, rectRing, type DrawOp, type Point } from './drawOps'

const frame = rectRing(0, 0, 100, 50)
const cropped = (...ops: DrawOp[]) => cropOps([{ op: 'clip', parts: [frame] }, ...ops, { op: 'restore' }])
const stroke = { color: '#000000', width: 1, cap: 'round' as const }

describe('cutting lines', () => {
  it('keeps the pieces inside, in order', () => {
    expect(
      cutLine(
        [
          [-10, 10],
          [110, 10],
          [110, 40],
          [-10, 40],
        ],
        [frame],
      ),
    ).toEqual([
      [
        [0, 10],
        [100, 10],
      ],
      [
        [100, 40],
        [0, 40],
      ],
    ])
  })

  it('joins a closed line over its first point, and leaves out holes', () => {
    const ring: Point[] = [
      [50, 10],
      [150, 10],
      [150, 40],
      [50, 40],
    ]
    expect(cutLine(ring, [frame], true)).toEqual([
      [
        [100, 40],
        [50, 40],
        [50, 10],
        [100, 10],
      ],
    ])
    const across: Point[] = [
      [0, 25],
      [100, 25],
    ]
    expect(cutLine(across, [frame, rectRing(40, 20, 20, 10)])).toHaveLength(2)
  })
})

it('cuts an area at each side', () => {
  const ring = cutRing(rectRing(-20, -20, 40, 40), { x: 0, y: 0, w: 100, h: 50 })
  expect(new Set(ring.map(String))).toEqual(new Set(['0,0', '20,0', '20,20', '0,20']))
  expect(cutRing(rectRing(200, 0, 10, 10), { x: 0, y: 0, w: 100, h: 50 })).toEqual([])
})

describe('cropping a drawing', () => {
  it('leaves what is inside as it was, and nothing of what is outside', () => {
    const inside: DrawOp[] = [
      { op: 'path', parts: [rectRing(10, 10, 5, 5)], closed: true, fill: '#ff0000', stroke },
      { op: 'circle', x: 50, y: 25, r: 5, fill: '#ff0000' },
      { op: 'text', x: 50, y: 25, text: 'Library', size: 8, color: '#000000', align: 'center' },
    ]
    expect(cropped(...inside)).toEqual(inside)
    expect(cropped({ op: 'circle', x: 150, y: 25, r: 5, fill: '#ff0000' })).toEqual([])
  })

  it('fills up to the edge without a line along it', () => {
    const [area, outline, ...others] = cropped({
      op: 'path',
      parts: [rectRing(50, 10, 100, 20)],
      closed: true,
      fill: '#ff0000',
      fillOpacity: 0.5,
      stroke,
    })
    expect(others).toEqual([])
    expect(area).toMatchObject({ closed: true, fill: '#ff0000', fillOpacity: 0.5 })
    expect(area).not.toHaveProperty('stroke')
    expect(outline).toMatchObject({ closed: false, stroke: { cap: 'butt' } })
    expect((outline as { parts: Point[][] }).parts.flat()).toHaveLength(4)
  })

  it('leaves out a text over the edge, turned ones too', () => {
    const text = { op: 'text', text: 'Residence', size: 10, color: '#000000' } as const
    expect(cropped({ ...text, x: 80, y: 20 })).toEqual([])
    expect(cropped({ ...text, x: 90, y: 49, angle: 90 })).toHaveLength(1)
    expect(cropped({ ...text, x: 90, y: 30, angle: 90 })).toEqual([])
  })

  it('cuts a hatch to its area, then to the frame', () => {
    const area = rectRing(80, 10, 40, 20)
    const ops = cropped(
      { op: 'clip', parts: [area, rectRing(85, 15, 5, 5)] },
      { op: 'path', parts: hatchLines({ x: 80, y: 10, w: 40, h: 20 }, 45, 5), closed: false, stroke },
      { op: 'restore' },
    )
    expect(ops).toHaveLength(1)
    const points = (ops[0] as { parts: Point[][] }).parts.flat()
    expect(points.length).toBeGreaterThan(8)
    for (const [x, y] of points) {
      expect(x).toBeGreaterThanOrEqual(80 - 1e-9)
      expect(x).toBeLessThanOrEqual(100 + 1e-9)
      expect(y).toBeGreaterThanOrEqual(10 - 1e-9)
      expect(y).toBeLessThanOrEqual(30 + 1e-9)
    }
  })

  it('keeps the clip round what it cannot cut', () => {
    const ops: DrawOp[] = [
      { op: 'clip', parts: [frame] },
      { op: 'use', id: 'tree', x: 99, y: 10 },
      { op: 'restore' },
      { op: 'circle', x: 150, y: 25, r: 5 },
    ]
    expect(cropOps(ops)).toEqual(ops)
  })
})
