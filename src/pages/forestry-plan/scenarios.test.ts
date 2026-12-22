import { describe, expect, it } from 'vitest'
import teachingPlan from '../../../tests/e2e/fixtures/teaching-plan.json'
import { parsePlan, samplePlan } from '../block-planning/plan'
import { practicePlan, scenarios, type Scenario } from './scenarios'
import { selection } from './selection'

describe('example plans', () => {
  it.each(Object.keys(scenarios) as Scenario[])('%s opens as a plan with believable blocks', async (id) => {
    const plan = await practicePlan(id)
    expect(parsePlan(JSON.parse(JSON.stringify(plan)))).toBeTruthy()
    expect(plan.blocks.length).toBeGreaterThan(1)
    expect(plan.baseline.length).toBeGreaterThan(5)
    for (const block of plan.blocks) {
      const now = selection(plan, block.id, plan.reviewSchedule)!
      expect(now.hectares, block.name).toBeGreaterThan(15)
      expect(now.hectares, block.name).toBeLessThan(60)
      expect(now.year).toBeGreaterThan(2026)
      // A real boundary follows the ground: never a box.
      expect(JSON.stringify(block.shapes[0].geometry).split('],[').length).toBeGreaterThan(12)
    }
    const other = plan.schedules.find((s) => /Adjusted|Smaller/.test(s.name))!
    const smaller = plan.blocks.filter(
      (b) => selection(plan, b.id, other.id)!.hectares < selection(plan, b.id, plan.reviewSchedule)!.hectares,
    )
    expect(smaller.length).toBeGreaterThan(0)
    expect(selection(plan, plan.blocks[0].id, plan.schedules.at(-1)!.id)!.year).toBe(2037)
  })

  it('keeps the browser tests’ plan file the same as the teaching plan', () => {
    expect(teachingPlan).toEqual(JSON.parse(JSON.stringify(samplePlan())))
  })
})
