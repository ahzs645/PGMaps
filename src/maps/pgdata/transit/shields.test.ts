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
