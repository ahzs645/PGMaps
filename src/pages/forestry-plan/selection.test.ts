import { describe, expect, it } from 'vitest'
import { addBlock, setEntry } from '../block-planning/edits'
import { parsePlan, samplePlan } from '../block-planning/plan'
import {
  compareChecks,
  checksText,
  currentNotes,
  impactRevision,
  keepNote,
  resolvePick,
  selection,
  type Note,
} from './selection'
import { practicePlan } from './scenarios'

describe('one proposal across forestry tools', () => {
  const plan = samplePlan()
  const block = plan.blocks[0]
  const selected = selection(plan, block.id, 'deferred')!
  const { pick } = selected
  const volume: Note = { pick, tool: 'timber-volume', date: '2026-12-21', summary: 'Inventory' }
  const impact: Note = {
    pick,
    tool: 'impact',
    date: '2026-12-21',
    summary: 'Young forest',
    landscape: impactRevision(plan, 'deferred'),
  }
  it('takes just the scheduled geometry and the inherited harvest year, without the baseline or review', () => {
    expect(selected.active).toMatchObject({ name: block.name, geometry: block.shapes[0].geometry, year: 2036 })
    expect(selected.hectares).toBeCloseTo(32.85, 2)
    expect(selected.active).not.toHaveProperty('baseline')
    expect(selected.active).not.toHaveProperty('reviews')
    expect(JSON.stringify(pick)).not.toContain('coordinates')
    expect(selection(plan, block.id, 'none')?.active).toBeNull()
    expect(selection(plan, block.id, 'missing')).toBeNull()
  })
  it('rejects an obsolete handoff even when block and schedule ids are reused', () => {
    const edited = setEntry(plan, 'proposed', block.id, { year: 2028 })
    expect(resolvePick(edited, pick)).toBeNull()
    const moved = {
      ...plan,
      blocks: [{ ...block, shapes: [{ ...block.shapes[0], geometry: plan.baseline[0].geometry }] }],
    }
    expect(resolvePick(moved, pick)).toBeNull()
    expect(resolvePick(null, pick)).toBeNull()
    expect(resolvePick(parsePlan(plan), pick)?.active).toEqual(selected.active)
  })
  it.each([
    ['quesnel', ''],
    ['seebach', 'Prince George'],
  ] as const)(
    'reopens the %s example, with a Prince George reporting unit only where there is one',
    async (which, district) => {
      const trial = parsePlan(await practicePlan(which))
      const original = selection(trial, trial.blocks[0].id, trial.reviewSchedule)!
      const smaller = selection(trial, trial.blocks[0].id, trial.schedules[2].id)!
      expect(trial.area.district).toBe(district)
      expect(smaller.hectares).toBeLessThan(original.hectares * 0.7)
      expect(smaller.active?.geometry).toEqual(trial.blocks[0].shapes[1].geometry)
      expect(smaller.pick.revision).not.toEqual(original.pick.revision)
    },
  )
  it('replaces only the same tool result, and hides stale patch figures after nearby harvests change', () => {
    const newer = { ...volume, summary: 'New inventory' }
    const saved = keepNote([volume, impact], newer)
    expect(saved).toEqual([newer, impact])
    const changed = addBlock(plan, 'Neighbour', plan.baseline[0].geometry).plan
    expect(currentNotes(saved, changed, pick)).toEqual([newer])
    expect(currentNotes(saved, { ...plan, baseline: [] }, pick)).toEqual([newer])
    expect(currentNotes(saved, plan, selection(plan, block.id, 'proposed')!.pick)).toEqual([])
  })
  it('exports only saved observations still valid for this block and their own schedule', () => {
    const report = checksText(
      block.name,
      block.source || plan.area.source,
      compareChecks(plan, block.id, [volume, impact]),
    )
    expect(report).toContain('Deferred 10 years · 2036')
    expect(report.match(/Inventory/g)).toHaveLength(1)
    expect(report).toContain('No saved checks')
    const updated = setEntry(plan, 'proposed', block.id, { year: 2032 })
    const changed = checksText(
      block.name,
      block.source || plan.area.source,
      compareChecks(updated, block.id, [volume, impact]),
    )
    expect(changed).not.toContain('Inventory')
    expect(changed).not.toContain('Young forest')
  })
})
