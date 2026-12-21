import { describe, expect, it } from 'vitest'
import { Atom } from 'effect/reactivity'
import { fakeWorkers, testRegistry, tick } from '@/lib/state/testing'
import { addNearbyHistory, nearbyHistorySummary, nearbyPreview, nearbyTarget } from './nearbyHistory'
import { readBaseline, type BaselineRead } from './baselineImport'
import { addDisturbance, replaceBaseline, setArea, setEntry, updateDisturbance } from './edits'
import { parsePlan, samplePlan } from './plan'
import { baselineWorkerAtom, nearbyReadAtom } from './state/baseline'
import { planAtom } from './state/plan'

const plan = samplePlan()
const block = plan.blocks[0]
const target = nearbyTarget(plan, block.id, 'proposed')!
const ask = { target, mode: 'both' as const, marginMetres: 2000, readOn: '2026-12-21' }
async function read() {
  const harvest = (id: number, year: number | null) => ({
    properties: { VCCB_SYSID: id, OBJECTID: id, HARVEST_START_YEAR_CALENDAR: year },
    geometry: plan.baseline[0].geometry,
  })
  const fire = {
    id: 'fire.1',
    properties: { FIRE_NUMBER: 'N1', FIRE_YEAR: 2015 },
    geometry: plan.baseline[1].geometry,
  }
  const result = await readBaseline({
    unit: target.geometry,
    marginMetres: ask.marginMetres,
    sources: ['cutblocks', 'fires'],
    earliestYear: 2026,
    readOn: ask.readOn,
    fetch: async (url) => ({
      ok: true,
      status: 200,
      json: async () => ({
        features: url.includes('MapServer') ? [harvest(1, 2017), harvest(2, 2031), harvest(3, null)] : [fire],
      }),
    }),
  })
  return result
}

describe('local history for a scheduled footprint', () => {
  it('fills gaps in retained baseline IDs exactly as individual additions do', async () => {
    const rows = (await read()).disturbances
    const start = { ...plan, baseline: plan.baseline.map((row, i) => ({ ...row, id: `disturbance-${i * 2 + 1}` })) }
    const before = JSON.stringify(start)
    const expected = rows.reduce((next, row) => addDisturbance(next, row).plan, start)
    expect(replaceBaseline(start, () => false, rows)).toEqual(expected)
    expect(JSON.stringify(start)).toEqual(before)
  })
  it('preserves earlier entries and inventory fields, clips to the chosen distance and never supplies a reporting unit', async () => {
    const result = await read()
    const preview = nearbyPreview(plan, target, 'both', result)
    expect(preview.record).toMatchObject({
      readOn: '2026-12-21',
      marginMetres: 2000,
      fromYear: 2006,
      throughYear: 2026,
      added: 2,
      omitted: 2,
    })
    const next = addNearbyHistory(plan, block.id, 'proposed', preview)
    expect(next.baseline.slice(0, 2)).toEqual(plan.baseline)
    expect(next.area).toEqual({ ...plan.area, nearbyRead: preview.record })
    expect(next.baseline[2]).toMatchObject({
      dataBcId: 'cut:1',
      year: 2017,
      kind: 'harvest',
      yearBasis: 'source-attribute',
    })
    expect(next.baseline[3]).toMatchObject({ dataBcId: 'fire:fire.1', year: 2015, kind: 'fire' })
    expect(next.area.unit).toBeUndefined()
    expect(next.area.baselineRead).toBeUndefined()
    const reopened = parsePlan(JSON.parse(JSON.stringify(next)))
    expect(nearbyHistorySummary(reopened)).toContain('2006–2026 within 2 km')
    expect(reopened.baseline[2].source).toContain('Local read within 2 km')
    const changed = updateDisturbance(reopened, reopened.baseline[2].id, { year: 2010, yearBasis: 'plan-entry' })
    const changedClip = {
      ...result,
      disturbances: result.disturbances.map((row) => ({ ...row, geometry: target.geometry })),
    }
    const repeated = nearbyPreview(changed, target, 'both', changedClip)
    expect(repeated.record).toMatchObject({ duplicates: 2, added: 0, conflicts: 2 })
    const accepted = addNearbyHistory(changed, block.id, 'proposed', repeated)
    expect(accepted.baseline).toBe(changed.baseline)
    expect(nearbyHistorySummary(parsePlan(accepted))).toContain('Earlier clipping can leave gaps')
  })
  it('rejects stale choices, a changed shape, a new baseline and a reporting-unit selection', async () => {
    const preview = nearbyPreview(plan, target, 'both', await read())
    const unit = setArea(plan, { unit: { source: 'supplied', geometry: target.geometry } })
    const moved = {
      ...plan,
      blocks: [{ ...block, shapes: [{ ...block.shapes[0], geometry: plan.baseline[0].geometry }] }],
    }
    for (const next of [
      setArea(plan, { startYear: 2027 }),
      unit,
      setEntry(plan, 'proposed', block.id, { year: 2029 }),
      moved,
      { ...plan, baseline: [] },
    ]) {
      expect(addNearbyHistory(next, block.id, 'proposed', preview)).toBe(next)
    }
    expect(addNearbyHistory(plan, block.id, 'deferred', preview)).toBe(plan)
    expect(nearbyTarget(unit, block.id, 'proposed')).toBeUndefined()
    expect(nearbyTarget(plan, block.id, 'none')).toBeUndefined()
  })
  it('retains evidence of an empty search without implying full coverage', async () => {
    const empty = { ...(await read()), disturbances: [] }
    const next = addNearbyHistory(plan, block.id, 'proposed', nearbyPreview(plan, target, 'fires', empty))
    expect(next.baseline).toBe(plan.baseline)
    expect(nearbyHistorySummary(parsePlan(next))).toContain('0 added')
    expect(() =>
      parsePlan({ ...next, area: { ...next.area, nearbyRead: { ...next.area.nearbyRead, marginMetres: -1 } } }),
    ).toThrow(/marginMetres/)
  })
  it('does not add the same dated geometry twice even when it was manually supplied', async () => {
    const row = plan.baseline[0]
    const prior = { ...(await read()), disturbances: [{ ...row, dataBcId: 'cut:1' }] } satisfies BaselineRead
    expect(nearbyPreview(plan, target, 'cutblocks', prior).rows).toEqual([])
  })
  it('previews through the worker without mutating the plan and handles errors and cancellation', async () => {
    const worker = fakeWorkers()
    const registry = testRegistry({
      initialValues: [
        [planAtom, plan],
        [baselineWorkerAtom, { start: worker.start }],
      ],
    })
    const stop = registry.subscribe(nearbyReadAtom, () => {})
    const value = () => {
      const state = registry.get(nearbyReadAtom)
      return state._tag === 'Success' ? state.value : null
    }
    registry.set(nearbyReadAtom, ask)
    expect(worker.made[0].sent[0]).toEqual({
      kind: 'baseline',
      unit: target.geometry,
      marginMetres: 2000,
      sources: ['cutblocks', 'fires'],
      earliestYear: 2026,
      readOn: '2026-12-21',
    })
    worker.made[0].answer({ result: await read() })
    await tick()
    expect(value()?.status).toBe('preview')
    expect(registry.get(planAtom)).toBe(plan)
    expect(worker.made[0].terminated).toBe(true)
    registry.set(nearbyReadAtom, { ...ask, mode: 'cutblocks' })
    worker.made[1].answer({ error: 'No connection.' })
    await tick()
    expect(value()).toEqual({ status: 'failed', error: 'No connection.' })
    registry.set(nearbyReadAtom, ask)
    registry.set(nearbyReadAtom, Atom.Reset)
    expect(worker.made[2].terminated).toBe(true)
    expect(value()).toBeNull()
    expect(registry.get(planAtom)).toBe(plan)
    stop()
  })
})
