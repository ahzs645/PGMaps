import { describe, expect, it } from 'vitest'
import { samplePlan } from './plan'
import { analyzePlan } from './planAnalysis'
import { shownFor } from './state/shown'
import { setArea } from './edits'
import { BASELINE_SOURCE_LABELS } from './baselineImport'
import type { Plan } from './plan'
import {
  changeWords,
  closerThan,
  furthestClass,
  gapHa,
  gapWords,
  moreWords,
  otherSchedules,
  uncutSchedule,
  wholeUnit,
  whyNoYoung,
} from './targetReading'

const plan = samplePlan()
const result = analyzePlan(plan, { schedule: 'proposed', year: 2031 })
const period = (schedule: string, year: number) =>
  result.runs.find((r) => r.schedule === schedule)!.periods.find((p) => p.year === year)!

describe('the patch graph in words', () => {
  it('names the class furthest from its target, in hectares of that year’s young forest', () => {
    const p = period('proposed', 2031)
    const most = furthestClass(p)!
    for (const c of p.classes) expect(Math.abs(c.gapPoints!)).toBeLessThanOrEqual(Math.abs(p.classes[most].gapPoints!))
    expect(gapHa(p, most)).toBeCloseTo(p.classes[most].ha - (p.classes[most].target * p.totalHa) / 100, 6)
    expect(gapWords(-216.4)).toBe('216 ha under')
    expect(gapWords(1, 'points')).toBe('1 point over')
    expect(gapWords(0.2)).toBe('on target')
    expect(gapWords(null)).toBe('no young forest')
  })

  it('separates the schedules that match from those that differ', () => {
    const { same, different } = otherSchedules(plan, result, 'proposed', 2031)
    expect([...same, ...different].map((o) => o.id).sort()).toEqual(
      plan.schedules
        .map((s) => s.id)
        .filter((id) => id !== 'proposed')
        .sort(),
    )
    expect(different.length).toBeGreaterThan(0)
  })

  it('explains a year with no young forest from the plan, and never as a forecast', () => {
    const empty = result.runs.find((r) => r.schedule === 'proposed')!.periods.find((p) => p.totalHa === 0)!
    expect(furthestClass(empty)).toBeNull()
    expect(whyNoYoung(plan, 'proposed', empty.year)).toBe(
      'The last cut in this plan is 2026, so every opening loaded is over 20 years old by then. Nothing else is planned after this. It is not a forecast.',
    )
    expect(whyNoYoung({ ...plan, baseline: [] }, 'none-cut', 2031)).toBe('Nothing in this plan is cut by then.')
  })

  it('sets a year beside the same year with no blocks cut, not the period before', () => {
    expect(uncutSchedule(plan)?.id).toBe('none')
    const [with_, without] = [period('proposed', 2031), period('none', 2031)]
    with_.classes.forEach((c, i) => {
      const before = Math.abs(without.classes[i].percent! - c.target)
      expect(closerThan(without, with_, i)).toBeCloseTo(before - Math.abs(c.percent! - c.target), 6)
    })
    expect(moreWords(127.7)).toBe('128 ha more than')
    expect(moreWords(0.1)).toBe('the same as')
    expect(changeWords(without, with_)).toMatch(/patches in 2031 go from \d+ to \d+ ha, of \d+ ha young\.$/)
    expect(changeWords(with_, with_)).toBe('the patches in 2031 stay as they were.')
  })

  it('holds shares to the unit’s targets only when the whole unit was read, for that unit and those years', () => {
    expect(wholeUnit(plan)).toBe(false)
    const read = { fromYear: 2006, marginMetres: 5000, readOn: '2026-12-23' }
    const unit = { source: 'Unit A', geometry: plan.blocks[0].shapes[0].geometry }
    const bounded = setArea(plan, { unit })
    expect(wholeUnit(bounded)).toBe(false)
    const loaded: Plan = {
      ...setArea(bounded, { baselineRead: read }),
      baseline: plan.baseline.map((d) => ({ ...d, source: `${BASELINE_SOURCE_LABELS.cutblocks}, record 1` })),
    }
    expect(wholeUnit(loaded)).toBe(true)
    // Fires alone, a later first year or another unit are not the whole unit.
    expect(wholeUnit({ ...loaded, baseline: plan.baseline })).toBe(false)
    expect(wholeUnit(setArea(loaded, { baselineRead: { ...read, fromYear: 2015 } }))).toBe(false)
    expect(wholeUnit(setArea(loaded, { ndu: 'McGregor Plateau' }))).toBe(false)
    expect(wholeUnit(setArea(loaded, { unit: undefined }))).toBe(false)
  })

  it('opens on the first period with a block cut', () => {
    expect(shownFor(plan)).toEqual({ schedule: 'proposed', year: 2026 })
    const later = {
      ...plan,
      schedules: plan.schedules.map((s) =>
        s.id === 'proposed' ? { ...s, entries: { ...s.entries, 'block-1': { year: 2028 } } } : s,
      ),
    }
    expect(shownFor(later).year).toBe(2031)
  })
})
