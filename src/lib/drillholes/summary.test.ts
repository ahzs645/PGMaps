import { describe, expect, it } from 'vitest'
import type { DrillholePackage } from './package'
import { METALS, type Assay, type HoleData, type Interval } from './sites'
import { gradeByRock, highestByHole, pairsOf, rankCorrelation } from './summary'

const GOLD = METALS.findIndex(({ column }) => column === 'Au')
const COPPER = METALS.findIndex(({ column }) => column === 'Cu')
const assay = (from: number, to: number, gold: number | null, copper: number | null = null): Assay => ({
  from,
  to,
  values: METALS.map((_, metal) => (metal === GOLD ? gold : metal === COPPER ? copper : null)),
})
const rock = (from: number, to: number, group: number): Interval => ({ from, to, group, unit: '' })

describe('grade by rock', () => {
  it('splits a sample across the rocks it crosses, by length', () => {
    const hole: HoleData = { log: [rock(0, 4, 2), rock(4, 20, 3)], assays: [assay(0, 6, 1), assay(6, 10, 0)] }
    expect(gradeByRock([hole], GOLD)).toEqual([
      { group: 3, metres: 6, classes: [4, 0, 0, 0, 2, 0] },
      { group: 2, metres: 4, classes: [0, 0, 0, 0, 4, 0] },
    ])
  })

  it('shares just the overlap when the same sample also crosses a gap', () => {
    const hole = { log: [rock(0, 4, 2), rock(2, 3, 3)], assays: [assay(0, 6, 1)] }
    const result = gradeByRock([hole], GOLD)
    expect(result.map(({ metres }) => metres)).toEqual([3.5, 0.5])
    expect(result.map(({ classes }) => classes[4])).toEqual([3.5, 0.5])
  })

  it('counts no metre twice where the log or the samples overlap, and none where either is missing', () => {
    const hole: HoleData = {
      log: [rock(0, 4, 2), rock(0, 4, 3)],
      assays: [assay(0, 4, 5), assay(0, 4, 5), assay(8, 9, 5), assay(2, 3, null)],
    }
    expect(gradeByRock([hole], GOLD).map(({ metres }) => metres)).toEqual([2, 2])
  })
})

describe('two metals', () => {
  it('pairs only samples assayed for both', () => {
    const hole = { log: [], assays: [assay(0, 2, 1, 5), assay(2, 4, 1), assay(4, 6, 0, 0)] }
    expect(pairsOf([hole], GOLD, COPPER)).toEqual([
      { hole: 0, depth: 1, x: 1, y: 5 },
      { hole: 0, depth: 5, x: 0, y: 0 },
    ])
  })

  it('ranks, so one huge value or a curve changes nothing', () => {
    const of = (...rows: [number, number][]) => rankCorrelation(rows.map(([x, y]) => ({ x, y })))
    expect(of([1, 1], [2, 10], [3, 10_000])).toBeCloseTo(1)
    expect(of([1, 9], [2, 5], [3, 1])).toBeCloseTo(-1)
    // Ties share a rank: by hand, 4.5 / sqrt(4.5 * 5).
    expect(of([0, 1], [0, 2], [1, 3], [2, 4])).toBeCloseTo(4.5 / Math.sqrt(4.5 * 5))
    expect(of([0, 1], [0, 2])).toBeNull()
  })
})

it("finds each hole's highest sample, telling not detected from not assayed", () => {
  const at = Object.fromEntries(['id', 'from', 'to', ...METALS.map(({ column }) => column)].map((name, i) => [name, i]))
  const row = (id: string, gold: string, copper: string) =>
    ['id', 'from', 'to', ...METALS.map(({ column }) => column)].map(
      (name) => ({ id, from: '0', to: '1', Au: gold, Cu: copper })[name] ?? '',
    )
  const data: DrillholePackage = {
    made: null,
    sections: null,
    table: (name) => ({
      at,
      rows: name === 'assays-03' ? [row('7', '0.2', ''), row('7', '3', ''), row('8', '0', '')] : [],
    }),
  }
  const highest = highestByHole(data)
  expect([highest.get('h7')![GOLD], highest.get('h7')![COPPER], highest.get('h8')![GOLD]]).toEqual([3, null, 0])
})
