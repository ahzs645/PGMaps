import { describe, expect, it } from 'vitest'
import { addCandidates, parseCandidate, placementOf } from './arrivals'
import { entryOf, samplePlan, shapeOf, type Shape } from './plan'

const plan = samplePlan()
const block = plan.blocks[0]
const boundary = shapeOf(block, entryOf(plan, plan.reviewSchedule, block.id)).geometry
const move = (g: Shape, by: number) =>
  JSON.parse(JSON.stringify(g), (_, v) =>
    Array.isArray(v) && typeof v[0] === 'number' ? [v[0] + by, v[1]] : v,
  ) as Shape
const sent = (geometry: Shape, more = {}) =>
  parseCandidate({ name: 'Renamed', source: 'Cutblock editor · Renamed', editor: true, geometry, ...more })
const from = { plan: { project: 'here', block: block.id } }

describe('boundaries returning to a plan', () => {
  it('recognises an unchanged block after another projection, and a revision by the block it came from', () => {
    expect(placementOf(plan, sent(move(boundary, 2e-9), from), 'here')).toEqual({ kind: 'held', block })
    expect(placementOf(plan, sent(move(boundary, 1e-3), from), 'here')).toEqual({ kind: 'revision', block })
    // Block ids repeat between projects.
    expect(placementOf(plan, sent(move(boundary, 1e-3), from), 'another')).toEqual({ kind: 'new' })
  })

  it('adds a split as one revision and one new block, keeping the first boundary', () => {
    const made = addCandidates(
      plan,
      [sent(move(boundary, 1e-3), from), sent(move(boundary, 0.02), { source: 'Cutblock editor · East' })],
      'here',
      2031,
    )
    expect(made.count).toEqual({ new: 1, revision: 1, held: 0 })
    const revised = made.plan.blocks.find((b) => b.id === block.id)!
    expect(revised.shapes.slice(0, block.shapes.length)).toEqual(block.shapes)
    expect(shapeOf(revised, entryOf(made.plan, plan.reviewSchedule, block.id)).geometry).toEqual(move(boundary, 1e-3))
    expect(entryOf(made.plan, plan.reviewSchedule, made.ids[1]).year).toBe(2031)
    expect(addCandidates(made.plan, [sent(move(boundary, 1e-3), from)], 'here', 2031).plan).toBe(made.plan)
  })
})
