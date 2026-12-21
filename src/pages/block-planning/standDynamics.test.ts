import { defaultReportRecipe, runReport } from '@pgmaps/geo-toolkit/visualizations'
import { describe, expect, it } from 'vitest'
import { addSchedule, addShape, removeSchedule, removeShape, setEntry, setStand, updateSchedule } from './edits'
import { oldForestKey } from './records'
import { mackenzieOldForestKey } from './oldForest/mackenzieRecord'
import { entryOf, parsePlan, requestedEntry, samplePlan, scheduleHarvests } from './plan'
import { analyzePlan, scheduleProject } from './planAnalysis'
import { standReports, standTrace } from './standReports'
import {
  evaluateTreatments,
  finalCut,
  parseStand,
  parseTreatments,
  readStandText,
  standAt,
  volumeAtAge,
} from './standDynamics'

const horizon = { first: 2026, last: 2076 }
const stand = readStandText(
  { year: 2026, age: 70, source: 'Test inventory' },
  '0, 0\n40\t80\n80 160\n120, 240',
  '1998, Cleared competing trees\n2026\tUpdated inventory, south plot',
)
const stages = [
  { name: 'Entry', minAge: 60, delay: 15, removePercent: 20 },
  { name: 'Follow-up', minAge: 70, delay: 15, removePercent: 50 },
  { ...finalCut, minAge: 90 },
]
const sample = () => setStand(samplePlan(), 'block-1', stand)
const linked = () => setEntry(sample(), 'proposed', 'block-1', { year: 2056, treatments: stages })

describe('stand observations', () => {
  it('preserves dated notes and linearly interpolates the user’s curve only within the supplied ages', () => {
    expect(stand.history[1]).toEqual({ year: 2026, note: 'Updated inventory, south plot' })
    expect(volumeAtAge(stand.curve, 0)).toBe(0)
    expect(volumeAtAge(stand.curve, 75)).toBe(150)
    expect(volumeAtAge(stand.curve, 120)).toBe(240)
    expect(volumeAtAge(stand.curve, 121)).toBeNull()
    expect(volumeAtAge([], 0)).toBeNull()
    expect(standAt(stand, 2025)).toEqual({ age: null, volume: null })
  })
  it('rejects invalid field history and unparseable or ambiguous input rows', () => {
    expect(() => parseStand({ ...stand, history: [{ year: 2027, note: 'From the future' }] }, 'Block')).toThrow(/year/)
    expect(() => readStandText(stand, '10, 0\n10, 13', '')).toThrow(/increasing/)
    expect(() => readStandText(stand, '10, 0\n20, bad', '')).toThrow(/row 2/)
    expect(() => readStandText(stand, '', '2020')).toThrow(/History/)
    expect(() => parseTreatments([{ ...stages[0], delay: 0 }, finalCut], 'Block')).toThrow(/years/)
    expect(() => parseTreatments([stages[0], { ...finalCut, removePercent: 99 }], 'Block')).toThrow(/removal/)
  })
  it('traces annual cohort age and proportional yield after partial and final cuts', () => {
    const run = evaluateTreatments(horizon, stand, 2056, stages)
    expect(run.reason).toBeNull()
    expect(run.steps.map((s) => s.year)).toEqual([2026, 2041, 2056])
    expect(run.steps.map((s) => s.removed)).toEqual([28, 68, 80])
    expect(standAt(stand, 2026, run)).toEqual({ age: 70, volume: 112 })
    expect(standAt(stand, 2041, run)).toEqual({ age: 85, volume: 68 })
    expect(standAt(stand, 2056, run)).toEqual({ age: 0, volume: 0 })
    expect(standAt(stand, 2076, run)).toEqual({ age: 20, volume: 40 })
    expect(standAt(stand, 2076).volume).toBe(240)
  })
  it('leaves missing volume blank and defers every activity if any check fails', () => {
    const run = evaluateTreatments(horizon, stand, 2077, stages)
    expect(run.reason).toContain('2077')
    expect(run.steps.every((s) => s.removed === null)).toBe(true)
    expect(standAt(stand, 2060, run)).toEqual(standAt(stand, 2060))
    expect(evaluateTreatments(horizon, stand, 2076, stages).reason).toBeNull()
    expect(evaluateTreatments(horizon, stand, 2055, stages).reason).toContain('2025')
    expect(evaluateTreatments(horizon, undefined, 2056, stages).reason).toContain('Needs a stand age')
    const noAges = evaluateTreatments(
      horizon,
      undefined,
      2056,
      stages.map((s) => ({ ...s, minAge: 0 })),
    )
    expect(noAges.reason).toBeNull()
    expect(noAges.steps.every((s) => s.age === null && s.removed === null)).toBe(true)
    expect(evaluateTreatments(horizon, { ...stand, age: 59 }, 2056, stages).reason).toContain('below 60')
    expect(evaluateTreatments(horizon, { ...stand, year: 2030 }, 2056, stages).reason).toContain('Before')
  })
})

describe('stand treatment schedules', () => {
  it('writes and reads the package, carries all activities to followers and resets patches only once', () => {
    const plan = parsePlan(JSON.parse(JSON.stringify(linked())))
    expect(plan.blocks[0].stand).toEqual(stand)
    expect(entryOf(plan, 'deferred', 'block-1')).toEqual({ year: 2066, treatments: stages })
    const sequence = standTrace(plan, plan.blocks[0], requestedEntry(plan, 'deferred', 'block-1'))
    expect(sequence?.steps.map((s) => s.year)).toEqual([2036, 2051, 2066])
    expect(
      scheduleProject(plan, 'proposed')
        .features.filter((f) => f.properties.scenario === 'proposed')
        .map((f) => f.properties.year),
    ).toEqual([2056])
    const run = analyzePlan(plan, { schedule: 'proposed', year: 2026 })
    const proposed = run.runs.find((r) => r.schedule === 'proposed')!
    const none = run.runs.find((r) => r.schedule === 'none')!
    expect(proposed.periods.slice(0, 6).map((p) => p.totalHa)).toEqual(none.periods.slice(0, 6).map((p) => p.totalHa))
    expect(proposed.periods[6].totalHa).toBeGreaterThan(none.periods[6].totalHa)
  })
  it('reevaluates each follower independently and preserves even a deferred package when copying or detaching', () => {
    const plan = updateSchedule(linked(), 'deferred', { follows: { schedule: 'proposed', years: 21 } })
    expect(scheduleHarvests(plan, 'deferred')).toEqual([])
    const { plan: copy, id } = addSchedule(plan, { kind: 'copy', name: 'Copy', from: 'deferred' })
    const retained = removeSchedule(copy, 'proposed')
    for (const schedule of [id, 'deferred']) {
      expect(entryOf(retained, schedule, 'block-1').year).toBeNull()
      expect(requestedEntry(retained, schedule, 'block-1')).toEqual({ year: 2077, treatments: stages })
    }
    expect(entryOf(setEntry(plan, 'proposed', 'block-1', { year: null }), 'deferred', 'block-1').year).toBeNull()
  })
  it('keeps a package on shape changes and invalidates old forest checks when age changes eligibility', () => {
    const p = linked()
    const { plan: withShape, id } = addShape(p, 'block-1', 'Alternative', p.blocks[0].shapes[0].geometry)
    const revised = setEntry(withShape, 'proposed', 'block-1', { year: 2056, shape: id, treatments: stages })
    expect(entryOf(removeShape(revised, 'block-1', id), 'proposed', 'block-1').treatments).toEqual(stages)
    const tooYoung = setStand(p, 'block-1', { ...stand, age: 50 })
    expect(oldForestKey(tooYoung)).not.toBe(oldForestKey(p))
    expect(mackenzieOldForestKey(tooYoung)).not.toBe(mackenzieOldForestKey(p))
    expect(entryOf(tooYoung, 'proposed', 'block-1').year).toBeNull()
    expect(entryOf(tooYoung, 'deferred', 'block-1').year).toBe(2066)
  })
  it('keeps the report aligned with the same inventory, effective schedule and null semantics', () => {
    const [growth, treatments] = standReports(linked())
    const lines = runReport(growth, defaultReportRecipe(growth))
    expect(lines.pivot.rows).toHaveLength(11)
    expect(lines.pivot.columns).toHaveLength(3)
    expect(runReport(treatments, defaultReportRecipe(treatments)).pivot.rows).toHaveLength(6)
    expect(growth.rows).toHaveLength(33)
    expect(growth.rows.find((r) => r.Schedule === 'Proposed' && r.Year === 2041)).toMatchObject({
      Age: 85,
      Volume: 68,
      ScheduleId: 'proposed',
      BlockId: 'block-1',
    })
    expect(treatments.rows).toHaveLength(6)
    expect(treatments.rows[0]).toMatchObject({ Status: 'Scheduled', Age: 70, Removed: 28, Source: 'Test inventory' })
    const [unknown] = standReports(setStand(linked(), 'block-1', undefined))
    expect(unknown.rows[0]).toMatchObject({ Status: 'Deferred', Age: null, Removed: null })
    expect(standReports(setStand(samplePlan(), 'block-1', undefined))).toEqual([])
  })
  it('keeps repeated names distinct and puts wide growth comparisons into a grouped table', () => {
    const plan = linked()
    plan.blocks = Array.from({ length: 5 }, (_, i) => ({ ...plan.blocks[0], id: 'block-' + (i + 1) }))
    const [growth] = standReports(plan)
    expect(growth.chart).toBe('none')
    const { pivot } = runReport(growth, defaultReportRecipe(growth))
    expect(pivot.rows).toHaveLength(55)
    expect(pivot.columns).toHaveLength(3)
  })
  it('refuses an orphaned package while retaining backwards compatibility without one', () => {
    expect(() => parsePlan(setEntry(sample(), 'proposed', 'block-1', { year: null, treatments: stages }))).toThrow(
      /final year/,
    )
    const plan = parsePlan(JSON.parse(JSON.stringify(setStand(sample(), 'block-1', undefined))))
    expect(entryOf(plan, 'deferred', 'block-1')).toEqual({ year: 2036 })
    expect(plan.blocks[0]).not.toHaveProperty('stand')
  })
})
