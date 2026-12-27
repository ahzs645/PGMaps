import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Point } from '@/lib/mapSheet/drawOps'
import { readMarks } from './campusMarks'
import { hatchLines, readCampusSite } from './campusSite'
import { lotAt, stallsOf } from './parkingStalls'

const read = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))
const site = readCampusSite(read('./campus-site.json'))
const lines = (count: number, [x, y]: Point = [0, 0], length = 6) =>
  Array.from({ length: count }, (_, i): Point[] => [
    [x + i * 2.7, y],
    [x + i * 2.7, y + length],
  ])

describe('the parking stalls', () => {
  it('are the spaces between the painted lines, from one end of a row to the other', () => {
    const stalls = stallsOf({ lines: lines(5), kerbs: [] })
    expect(stalls).toHaveLength(4)
    const steps = stalls.slice(1).map(([x], i) => Math.abs(x - stalls[i][0]))
    for (const step of steps) expect(step).toBeCloseTo(2.7)
  })

  it('count two rows nose to nose, but not the aisle, a line drawn twice or an island', () => {
    const row = lines(5)
    expect(stallsOf({ lines: [...row, ...lines(5, [0, 6.1])], kerbs: [] })).toHaveLength(8)
    expect(stallsOf({ lines: [...row, ...lines(3, [18, 0])], kerbs: [] })).toHaveLength(6)
    expect(stallsOf({ lines: [...row, ...lines(1, [2.9, 0])], kerbs: [] })).toHaveLength(4)
    const island: Point[] = [
      [0, 0],
      [2.7, 0],
      [2.7, 6],
      [0, 6],
    ]
    expect(stallsOf({ lines: row, kerbs: [island] })).toHaveLength(3)
    expect(stallsOf({ lines: row, kerbs: [], hatched: [island] })).toHaveLength(3)
    // Too narrow for a line of the row to be on each side of it.
    const narrow = island.map(([x, y]): Point => [x / 2.7, y])
    expect(stallsOf({ lines: row, kerbs: [], hatched: [narrow] })).toHaveLength(3)
  })

  it('stripe the ground where nobody parks, from side to side', () => {
    const [outline, ...stripes] = hatchLines([
      [0, 0],
      [6, 0],
      [6, 2],
      [0, 2],
    ])
    expect(outline).toHaveLength(5)
    expect(stripes.length).toBeGreaterThan(4)
    for (const [[ax, ay], [bx, by]] of stripes) {
      expect(Math.abs(bx - ax)).toBeCloseTo(Math.abs(by - ay))
      for (const [x, y] of [
        [ax, ay],
        [bx, by],
      ])
        expect(x > -0.01 && x < 6.01 && y > -0.01 && y < 2.01).toBe(true)
    }
  })

  it('count the ones along a kerb, between short ticks', () => {
    const ticks = [0, 6.5, 13].map((x): Point[] => [
      [x, 0],
      [x, 2.4],
    ])
    expect(stallsOf({ lines: ticks, kerbs: [] })).toHaveLength(2)
  })

  it('are counted for every lot, each found by its mark', () => {
    const marks = readMarks(read('./campus-marks.json')).filter(({ kind }) => kind === 'parking-lot')
    const counts = marks.map(({ at }) => {
      const lot = lotAt(site, at)!
      return [lot.id, stallsOf(lot).length]
    })
    // Counted one by one on a drawing of every lot.
    expect(Object.fromEntries(counts)).toEqual({
      A: 471,
      B: 414,
      C: 187,
      '03': 33,
      Lab: 9,
      Library: 10,
      Courtesy: 5,
      Residence: 154,
      // Two of each are accessible, with the striped ground between them.
      Residences: 8,
      Childcare: 6,
      South: 182,
      West: 86,
    })
    // These have no mark: the loop's are accessible stalls, which stay out of sight until they are asked for.
    const others = site.lots.filter(({ id }) => ['10', 'Plant', 'Neyoh'].includes(id))
    expect(others.map((lot) => [lot.id, stallsOf(lot).length])).toEqual([
      ['10', 3],
      ['Plant', 4],
      ['Neyoh', 2],
    ])
    expect(lotAt(site, site.origin)?.id).not.toBe('A')
  })
})
