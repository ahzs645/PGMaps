import { describe, expect, it } from 'vitest'
import { USUAL } from '@/lib/forestry/myDefaults/defaults'
import { addBlock } from '../../block-planning/edits'
import { setEntry } from '../../block-planning/fieldPlan'
import { emptyPlan, type Plan } from '../../block-planning/plan'
import { shapeSignature } from '../../block-planning/records'
import { selection } from '../selection'
import { ecaPercent, FACTS_VERSION, type BasinFacts, type BlockFacts } from './facts'
import { planGaps } from './gaps'
import { groupsOf, suggestYears } from './suggest'

const box = (x: number, y = 54): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [x, y],
      [x + 0.008, y],
      [x + 0.008, y + 0.004],
      [x, y + 0.004],
      [x, y],
    ],
  ],
})
function planOf(xs: number[], years: number[]) {
  let plan = emptyPlan()
  xs.forEach((x, i) => {
    plan = addBlock(plan, 'Block ' + 'ABCDEFGH'[i], box(x)).plan
    plan = setEntry(plan, plan.reviewSchedule, plan.blocks[i].id, { year: years[i] })
  })
  return plan
}
function factsOf(plan: Plan, extra: (i: number) => Partial<BlockFacts> = () => ({})): BlockFacts[] {
  return plan.blocks.map((b, i) => {
    const chosen = selection(plan, b.id, plan.reviewSchedule)!
    return {
      version: FACTS_VERSION,
      blockId: b.id,
      footprint: shapeSignature(chosen.shape.geometry),
      readOn: '2026-12-21',
      hectares: chosen.hectares,
      missing: [],
      place: { region: 'Kootenay-Boundary', tsa: 'Arrow TSA', ...(i ? {} : { operatingArea: 'Nakusp' }) },
      neighbours: [],
      ...extra(i),
    }
  })
}
const ask = (plan: Plan, facts: BlockFacts[], years = 4) => ({
  plan,
  facts,
  scheduleId: plan.reviewSchedule,
  blockIds: plan.blocks.map((b) => b.id),
  start: 2030,
  years,
  even: 'area' as const,
  gap: planGaps(plan, plan.reviewSchedule, USUAL.beside),
  assume: USUAL,
})

describe('suggested years', () => {
  it('spreads far-apart blocks evenly and always answers the same', () => {
    const plan = planOf([-122, -121, -120, -119], [2030, 2030, 2030, 2030])
    const input = ask(plan, factsOf(plan))
    const out = suggestYears(input)
    expect(out.years.map((y) => y.next).sort()).toEqual([2030, 2031, 2032, 2033])
    expect(out.after.problems).toEqual([])
    expect(suggestYears(input)).toEqual(out)
  })

  it('waits for a neighbour to grow up when the window allows it', () => {
    // Each block is about 23 ha and they share an edge, so together they pass 40 ha.
    const plan = planOf([-122, -121.992], [2030, 2031])
    const tight = suggestYears(ask(plan, factsOf(plan)))
    expect(tight.before.problems).toHaveLength(1)
    expect(tight.after.problems).toHaveLength(1)
    const long = suggestYears(ask(plan, factsOf(plan), 25))
    expect(long.after.problems).toEqual([])
    const [a, b] = long.years.map((y) => y.next)
    expect(Math.abs(a - b)).toBeGreaterThanOrEqual(20)
  })

  it('leaves a fertilized stand until its date has passed', () => {
    const plan = planOf([-122, -121], [2030, 2031])
    const treated = [{ what: 'fertilized', done: 2024, until: '2031-10-30', overlapHa: 5 }]
    const facts = factsOf(plan, (i) => (i ? {} : { treated }))
    const out = suggestYears(ask(plan, facts))
    expect(out.before.problems).toEqual([
      expect.stringMatching(/in 2030: fertilized, and asked to be left until 2031\.$/),
    ])
    expect(out.after.problems).toEqual([])
    expect(out.years[0].next).toBeGreaterThan(2031)
  })

  it('holds a watershed under the ceiling given for it', () => {
    const plan = planOf([-122, -121], [2030, 2030])
    const basin = (blockHa: number): BasinFacts => ({
      name: 'Test Creek',
      ha: 1000,
      blockHa,
      history: [{ year: 2020, fire: false, ha: 100, under: 0 }],
    })
    const facts = factsOf(plan, () => ({ basins: [basin(60)] }))
    // 7.5% left from 2020, and 6% for each block.
    expect(ecaPercent(basin(60), 2030, [{ year: 2030, basin: basin(60) }], 40)).toBeCloseTo(13.5)
    const out = suggestYears({ ...ask(plan, facts, 10), ceiling: 19 })
    expect(out.before.problems[0]).toMatch(/Test Creek: 19\.5% cleared in 2030, over 19%/)
    expect(out.after.problems).toEqual([])
    expect(suggestYears(ask(plan, facts, 10)).before.problems).toEqual([])
  })

  it('keeps the distance, age and recovery given', () => {
    const plan = planOf([-122, -121.99], [2030, 2030])
    const facts = factsOf(plan)
    const far = planGaps(plan, plan.reviewSchedule, 500)(plan.blocks[0].id, plan.blocks[1].id)
    expect(far).toBeGreaterThan(100)
    expect(far).toBeLessThan(200)
    const out = (assume = USUAL) =>
      suggestYears({ ...ask(plan, facts, 12), assume, gap: planGaps(plan, plan.reviewSchedule, assume.beside) })
    expect(out().before.problems).toEqual([])
    const wide = out({ ...USUAL, beside: 200, greenUp: 8 })
    expect(wide.before.problems).toHaveLength(2)
    expect(wide.after.problems).toEqual([])
    const [a, b] = wide.years.map((y) => y.next)
    expect(Math.abs(a - b)).toBeGreaterThanOrEqual(8)
  })

  it('moves only the group chosen', () => {
    const plan = planOf([-122, -121], [2030, 2030])
    const facts = factsOf(plan)
    expect(groupsOf(plan, plan.reviewSchedule, facts).map((g) => [g.label, g.blockIds.length])).toEqual([
      ['Arrow TSA', 2],
      ['BCTS Nakusp operating area', 1],
    ])
    const out = suggestYears({ ...ask(plan, facts), blockIds: [plan.blocks[0].id] })
    expect(out.years.map((y) => y.id)).toEqual([plan.blocks[0].id])
    // A limit broken by blocks outside the group is not the group's to fix.
    const apart = planOf([-122, -121, -120.992], [2030, 2030, 2030])
    const beside = factsOf(apart)
    expect(suggestYears(ask(apart, beside)).before.problems).toHaveLength(2)
    expect(suggestYears({ ...ask(apart, beside), blockIds: [apart.blocks[0].id] }).before.problems).toEqual([])
    expect(() => suggestYears({ ...ask(plan, facts), even: 'volume' })).toThrow(/volume is not known for Block A/)
  })
})
