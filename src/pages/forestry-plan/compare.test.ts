import { describe, expect, it } from 'vitest'
import { USUAL } from '@/lib/forestry/myDefaults/defaults'
import { addBlock, setEntry } from '../block-planning/edits'
import { emptyPlan } from '../block-planning/plan'
import { shapeSignature } from '../block-planning/records'
import type { BlockFacts } from './auto/facts'
import { compareSchedules, joinSpans, timeline } from './compare'
import { selection } from './selection'

const box = (west: number, east: number): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [west, 54],
      [east, 54],
      [east, 54.004],
      [west, 54.004],
      [west, 54],
    ],
  ],
})
const one = addBlock(emptyPlan(2026), 'Ridge', box(-122.5, -122.492))
const two = addBlock(one.plan, 'Creek', box(-122.491, -122.483))
const scheduleId = two.plan.reviewSchedule
const plan = [
  [one.id, 2030],
  [two.id, 2045],
].reduce((p, [id, year]) => setEntry(p, scheduleId, id as string, { year: year as number }), two.plan)
const ids = plan.blocks.map((b) => b.id)
const footprint = shapeSignature(selection(plan, one.id, scheduleId)!.shape.geometry)
const facts = [
  {
    version: 1,
    blockId: one.id,
    footprint,
    neighbours: [
      { metres: 30, year: 2015, ha: 20 },
      { metres: 400, year: 2020, ha: 20 },
    ],
    missing: [],
  },
] as unknown as BlockFacts[]

describe('the schedules side by side', () => {
  it('counts what each cuts and leaves unknowns unknown', () => {
    const rows = compareSchedules({ plan, rows: [], facts, blockIds: ids, answers: () => new Map(), recovery: 40 })
    expect(rows.map((r) => r.id)).toEqual(plan.schedules.map((s) => s.id))
    const cut = rows.find((r) => r.id === scheduleId)!
    expect(cut).toMatchObject({ cut: 2, years: '2030–2045', volume: 0, unmeasured: 2, unread: 2, peak: undefined })
    expect(cut.hectares).toBeGreaterThan(40)
  })
  it('compares one watershed over the same years, the one cutting changes most where none has a limit', () => {
    const basin = (name: string, ha: number, burnt: number) => ({
      name,
      ha,
      blockHa: 20,
      history: burnt ? [{ year: 2025, fire: true, ha: burnt, under: 0 }] : [],
    })
    const read = [{ ...facts[0], basins: [basin('Burnt', 10_000, 3000), basin('Small', 300, 0)] }]
    const rows = compareSchedules({
      plan,
      rows: [],
      facts: read as unknown as BlockFacts[],
      blockIds: ids,
      answers: () => new Map(),
      recovery: 40,
    })
    expect(new Set(rows.map((r) => r.peak!.basin))).toEqual(new Set(['Small']))
    const cut = rows.find((r) => r.id === scheduleId)!
    // Nothing before the first cut counts, which here is 2030.
    expect(cut.peak!.year).toBeGreaterThanOrEqual(2030)
    expect(cut.peak!.added).toBeGreaterThan(5)
    // The burnt one is more cleared, so it is named beside the one compared.
    expect(cut.highest).toMatchObject({ basin: 'Burnt' })
    expect(cut.highest!.percent).toBeGreaterThan(cut.peak!.percent)
    expect(cut).toMatchObject({ unchecked: 1, unread: 1 })
  })
})

describe('a schedule as a timeline', () => {
  const read = (gap: number) =>
    timeline(plan, scheduleId, ids, facts, () => gap, { ...USUAL, beside: 100, greenUp: 20 })
  it('puts each block with the openings beside it, up to the year none is left', () => {
    const [ridge, creek] = read(50).rows
    expect([ridge.name, creek.name]).toEqual(['Ridge', 'Creek'])
    expect(ridge.own).toEqual({ from: 2030, to: 2050 })
    // The mapped one is grown up in 2035. The one 400 m away is not beside it.
    expect(ridge.beside).toEqual([
      { from: 2015, to: 2035 },
      { from: 2045, to: 2065 },
    ])
    expect(ridge.youngAtCut).toEqual({ mapped: 1, planned: [] })
    expect(ridge.clear).toBe(2035)
    expect(creek).toMatchObject({ youngAtCut: { planned: ['Ridge'] }, clear: 2050, read: false })
  })
  it('goes by an opening’s own surveys, and names a stand cut too early', () => {
    const trees = { surveyed: 2016, height: 2.6, from: 2028, projected: true }
    const known = [
      {
        ...facts[0],
        neighbours: [{ metres: 30, year: 2015, ha: 20, trees }],
        treated: [{ what: 'fertilized', until: '2031-10-30', overlapHa: 4 }],
      },
    ] as unknown as BlockFacts[]
    const [ridge] = timeline(plan, scheduleId, ids, known, () => Infinity, USUAL).rows
    expect(ridge).toMatchObject({ beside: [{ from: 2015, to: 2028 }], youngAtCut: { mapped: 0 }, leaveUntil: 2031 })
    expect(ridge.clear).toBeUndefined()
  })
  it('leaves blocks apart that are further than the distance', () => {
    expect(read(Infinity).rows[1].beside).toEqual([])
  })
  it('joins spans that overlap or touch', () => {
    expect(
      joinSpans([
        { from: 5, to: 9 },
        { from: 1, to: 5 },
        { from: 12, to: 13 },
      ]),
    ).toEqual([
      { from: 1, to: 9 },
      { from: 12, to: 13 },
    ])
  })
})
