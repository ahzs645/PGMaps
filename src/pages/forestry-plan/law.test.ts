import { describe, expect, it } from 'vitest'
import { isMapEvidence } from '@/lib/legal/ground/caseOffers'
import type { GroundRead } from '@/lib/legal/ground/groundRecord'
import { GROUND_CATALOGUE } from '@/lib/legal/groundInstruments'
import { defaults } from '@/lib/legal/library'
import { newReviewCase } from '@/lib/legal/review/scopes'
import { samplePlan } from '../block-planning/plan'
import { fillFromMaps, lawLines, mapAnswersLeft } from './law'
import { recordIdsOf } from '../block-planning/acquire/record'

describe('the law summary of a block', () => {
  const plan = samplePlan()
  const lines = lawLines(plan, defaults, plan.blocks[0].id)
  it('starts open, names what is missing and never says a block complies', () => {
    expect(lines.map((l) => l.id)).toEqual(['block', 'crossings', 'fsp', 'landscape', 'ground', 'records'])
    expect(lines.find((l) => l.id === 'fsp')).toMatchObject({ standing: 'Not identified', tone: 'open' })
    expect(lines.find((l) => l.id === 'block')?.standing).toMatch(/^Not started · \d+ questions$/)
    expect(JSON.stringify(lines)).not.toMatch(/compl(y|ies|iant)|\bmet\b|approved/i)
  })
  it('has nothing to say about a block the plan does not hold', () => {
    expect(lawLines(plan, defaults, 'gone')).toEqual([])
  })

  it('carries the plan found on the map over at a press, and never over the one stated', () => {
    const id = plan.blocks[0].id
    const known = { fsp: { id: '24', amendment: '27' } }
    const fsp = (p: typeof plan) => lawLines(p, defaults, id, known).find((l) => l.id === 'fsp')?.standing
    expect(fsp(plan)).toBe('FSP 24, amendment 27 on the map, not stated yet')
    const filled = fillFromMaps(plan, defaults, id, known, '2026-12-22')
    expect(fsp(filled)).toBe('FSP 24, amendment 27 from the map')
    const other = fillFromMaps(filled, defaults, id, { fsp: { id: '10' } }, '2026-12-22')
    expect(recordIdsOf(other, id).fsp?.id).toBe('24')
  })
  it('fills a review no one has dated from today’s maps, and holds to a date the reviewer set', () => {
    const id = plan.blocks[0].id
    const instruments = GROUND_CATALOGUE.instruments.map((i) => ({
      instrument: i.id,
      status: 'read',
      features: [],
      coveredHa: 0,
    }))
    const ground = {
      catalogue: GROUND_CATALOGUE.version,
      block: id,
      readOn: '2026-12-22',
      instruments,
      context: [],
    } as unknown as GroundRead
    const left = mapAnswersLeft(plan, defaults, id, { ground })
    expect(left).toBeGreaterThan(0)
    const filled = fillFromMaps(plan, defaults, id, { ground }, '2026-12-22')
    expect(mapAnswersLeft(filled, defaults, id, { ground })).toBe(0)
    // A law that only says it reaches the block is not one to review.
    expect(lawLines(filled, defaults, id)[0].standing).toMatch(/^\d+ questions open/)
    const given = Object.values(filled.reviews[id].sets).flatMap((s) => s.facts.filter((f) => f.value !== null))
    expect(given.length).toBeGreaterThanOrEqual(left)
    expect(given.every((f) => isMapEvidence(f.evidence))).toBe(true)
    const dated = { ...plan, reviews: { [id]: { ...newReviewCase('block'), date: '2026-11-20' } } }
    expect(mapAnswersLeft(dated, defaults, id, { ground })).toBe(0)
  })
  it('leaves a guess between several plans to the planner', () => {
    const id = plan.blocks[0].id
    const filled = fillFromMaps(plan, defaults, id, { fsp: { id: '24', guessed: true } }, '2026-12-22')
    expect(recordIdsOf(filled, id).fsp).toBeUndefined()
  })
  it('has nothing to fill in where no ground was read', () => {
    expect(mapAnswersLeft(plan, defaults, plan.blocks[0].id)).toBe(0)
  })
})
