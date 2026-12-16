import { describe, expect, it } from 'vitest'
import { pathLengths } from '../lib/transitiveBundling'
import { intersects, labelSpace } from './shields'

function line(id: string, ...xy: [number, number][]) {
  const points = xy.map(([x, y]) => ({ x, y }))
  const lengths = pathLengths(points)
  return { id, points, lengths, length: lengths.at(-1)! }
}
const measure = () => 24
const fits = () => true

describe('transit label placement', () => {
  it('detects the interior and halo of a long segment crossing a label between vertices', () => {
    const { clear } = labelSpace([line('15', [-100, 95], [700, 95])], 600, 300, 4)
    const text = { x: 250, y: 105, w: 95, h: 16 }
    expect(clear(text)).toBe(false)
    expect(clear({ ...text, y: 109 })).toBe(true)
  })

  it('keeps stop dots on their own visible routes through diagram zooms', () => {
    const { onRoute } = labelSpace([line('88', [15, 95], [585, 95]), line('161', [300, 20], [300, 250])], 600, 300, 4)
    expect(onRoute({ x: 300, y: 98 }, ['88'], 2.8)).toBe(true)
    expect(onRoute({ x: 300, y: 107 }, ['88'], 2.8)).toBe(false)
    expect(onRoute({ x: 300, y: 107 }, ['88', '161'], 2.8)).toBe(true)
    expect(onRoute({ x: 300, y: 107 }, ['5'], 2.8)).toBe(false)
  })

  it('puts the numbers for 1 and 11 on the corresponding outer edges, even on opposite trips', () => {
    const { shields } = labelSpace(
      [line('1', [100, 98], [160, 98], [200, 98], [300, 98]), line('11', [300, 102], [100, 102])],
      400,
      300,
      4,
    )
    const labels = shields(null, measure, fits)
    expect(labels).toHaveLength(2)
    const blue = labels.find((l) => l.id === '1')!.box
    const pink = labels.find((l) => l.id === '11')!.box
    expect(blue.y + blue.h / 2).toBeLessThan(96)
    expect(pink.y - pink.h / 2).toBeGreaterThan(104)
    expect(intersects(blue, pink, 6)).toBe(false)
  })

  it('leaves a 5/55 hairpin and the middle of a T-junction clear, even on the open side', () => {
    const { shields } = labelSpace(
      [
        line('5', [40, 100], [40, 70], [65, 90]),
        line('55', [35, 100], [35, 60], [65, 84]),
        line('88', [130, 80], [190, 80]),
        line('161', [160, 80], [160, 110]),
      ],
      350,
      200,
      4,
    )
    expect(shields(null, measure, fits)).toEqual([])
  })

  it('moves a focused route number off an exchange and keeps it clear of the muted lanes', () => {
    const station = { x: 145, y: 130, w: 34, h: 48 }
    const { shields } = labelSpace(
      [line('88', [141, 30], [141, 230]), line('89', [145, 30], [145, 230]), line('97', [149, 30], [149, 230])],
      300,
      260,
      4,
    )
    const labels = shields('89', measure, (box, gap) => !intersects(box, station, gap))
    expect(labels).toHaveLength(1)
    const { id, box } = labels[0]
    expect(id).toBe('89')
    expect(Math.abs(box.x - 145)).toBeGreaterThan(box.w / 2 + 6)
    expect(intersects(box, station, 5)).toBe(false)
  })

  it('keeps the projected street and side through a zoom, even when the best run changes direction', () => {
    const { shields } = labelSpace([line('55', [50, 90], [250, 90])], 440, 350, 4)
    const [original] = shields(null, measure, fits)
    const project = ({ x, y }: { x: number; y: number }) => ({ x: x * 1.2 + 10, y: y * 1.2 + 12 })
    const point = project(original.point)
    const anchors = [{ id: original.id, point, side: project(original.box) }]
    // Another, longer road now scores better. The lane itself has also
    // moved two pixels sideways and the feed lists its return trip first.
    const zoomed = labelSpace([line('55', [10, 260], [430, 260]), line('55', [310, 122], [70, 122])], 440, 350, 5)
    expect(zoomed.shields(null, measure, fits)[0].point.y).toBe(260)
    for (const search of ['track', 'fill', 'settled'] as const) {
      const labels = zoomed.shields(null, measure, fits, { anchors, search })
      expect(labels).toHaveLength(1)
      expect(labels[0].point).toEqual({ x: point.x, y: 122 })
      const offset = labels[0].box.y - labels[0].point.y
      expect(Math.sign(offset)).toBe(Math.sign(original.box.y - original.point.y))
      expect(Math.abs(offset)).toBeCloseTo(Math.abs(original.box.y - original.point.y) + 0.5)
    }
  })

  it('yields to new obstructions during motion and refills open space when the camera settles', () => {
    const roads = [line('5', [10, 100], [380, 100]), line('55', [10, 104], [380, 104])]
    const space = labelSpace(roads, 390, 380, 4)
    const [first] = space.shields('5', measure, fits)
    const anchors = [{ id: first.id, point: first.point, side: first.box }]
    const clear = (box: typeof first.box, gap: number) => !intersects(box, first.box, gap)
    expect(space.shields(null, measure, clear, { anchors, search: 'track' })).toEqual([])
    const filling = space.shields(null, measure, clear, { anchors, search: 'fill' })
    expect(filling.map(({ id }) => id)).toEqual(['55'])
    const settled = space.shields(null, measure, clear, { anchors, search: 'settled' })
    expect(settled.map(({ id }) => id).sort()).toEqual(['5', '55'])
    expect(settled.every(({ box }) => clear(box, 5))).toBe(true)
    expect(space.shields('55', measure, fits, { anchors, search: 'track' })).toEqual([])
    const hidden = labelSpace(roads.slice(1), 390, 380, 4)
    expect(hidden.shields(null, measure, fits, { anchors, search: 'track' })).toEqual([])
  })

  it('drops a stale anchor instead of snapping it to a different branch or across a new junction', () => {
    const anchors = [{ id: '1', point: { x: 150, y: 80 }, side: { x: 150, y: 60 } }]
    const far = line('1', [10, 99], [290, 99])
    const crossing = [line('1', [10, 80], [290, 80]), line('88', [150, 80], [150, 200])]
    for (const roads of [[far], crossing]) {
      const { shields } = labelSpace(roads, 300, 260, 4)
      expect(shields(null, measure, fits, { anchors, search: 'track' })).toEqual([])
    }
  })

  it('labels a long service once on a narrow phone and spaces out repeats on a larger map', () => {
    const lines = [line('161', [180, -2_000_000], [180, 3_000_000])]
    const phone = labelSpace(lines, 390, 844, 4)
    expect(phone.shields(null, measure, fits)).toHaveLength(1)
    const desktop = labelSpace(lines, 1000, 900, 4)
    const labels = desktop.shields(null, measure, fits)
    expect(labels).toHaveLength(2)
    for (const [i, { box }] of labels.entries()) {
      for (const other of labels.slice(i + 1)) expect(Math.abs(box.y - other.box.y)).toBeGreaterThan(600)
    }
  })
})
