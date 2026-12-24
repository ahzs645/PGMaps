import { describe, expect, it } from 'vitest'
import { PatchWork } from '../forest-patches/patchWork'
import { DEGREES, pack, recordWork, unpack } from '../forest-patches/workFile'
import type { BaselineRead } from './baselineImport'
import { samplePlan } from './plan'
import { analyzePlan } from './planAnalysis'
import {
  keptWork,
  packUnit,
  READY_FOLDER,
  READY_INDEX,
  readyFor,
  readyUnits,
  unpackUnit,
  type ReadyUnit,
} from './readyUnit'

const plan = samplePlan()
const ready: ReadyUnit = {
  district: plan.area.district,
  ndu: plan.area.ndu,
  readOn: '2026-12-23',
  openings: 1,
  fires: 0,
  mb: 1,
  file: 'a.json.gz',
  patches: 'a-patches.json.gz',
}
const index = { format: 'pgmaps-ready-units/v1', units: [ready] }

describe('a ready-made unit', () => {
  it('comes back as it was read, to the seventh decimal', () => {
    const { id, ...drawn } = plan.baseline[0]
    expect(id).toBeTruthy()
    const opening = { ...drawn, geometry: unpack(pack(drawn.geometry, DEGREES), DEGREES) }
    const read: BaselineRead = {
      disturbances: [opening],
      counts: {
        cutblocks: { read: 2, kept: 1, outside: 1, noYear: 0 },
        fires: { read: 0, kept: 0, outside: 0, noYear: 0 },
      },
      fromYear: 1995,
      readOn: '2026-12-23',
      marginMetres: 5000,
    }
    const back = unpackUnit(
      JSON.parse(JSON.stringify(packUnit({ source: 'Order units', geometry: opening.geometry }, read))),
    )
    expect(back.unit).toEqual({ source: 'Order units', geometry: opening.geometry })
    expect(back.read).toEqual(read)
    expect(() => unpackUnit({} as never)).toThrow(/ready-made unit/)
  })

  it('is offered only for its own district and sub-unit', async () => {
    const units = await readyUnits(async () => index)
    expect(readyFor(units, plan.area)).toEqual(ready)
    expect(readyFor(units, { ...plan.area, district: 'Vanderhoof' })).toBeUndefined()
    await expect(readyUnits(async () => ({}))).rejects.toThrow()
  })
})

describe('the work a worker keeps', () => {
  const shown = { schedule: plan.reviewSchedule, year: plan.area.startYear }
  it('starts from the unit’s file, is read once, and gives the same patches', async () => {
    const first = new PatchWork()
    const file = recordWork(first)
    const fresh = analyzePlan(plan, shown, first)
    const asked: string[] = []
    const workFor = keptWork(async (path) => {
      asked.push(path)
      return path === READY_INDEX ? index : JSON.parse(JSON.stringify(file))
    })
    const start = () => new PatchWork()
    const work = await workFor(plan.area, 5000, start)
    const again = analyzePlan(plan, shown, work)
    again.runs.forEach((run, r) =>
      run.periods.forEach((p, i) => expect(p.totalHa).toBeCloseTo(fresh.runs[r].periods[i].totalHa, 2)),
    )
    expect(await workFor(plan.area, 5000, start)).toBe(work)
    expect(asked).toEqual([READY_INDEX, `${READY_FOLDER}/${ready.patches}`])
  })

  it('asks for no file for a few openings, and works without one that cannot be read', async () => {
    let asked = 0
    const workFor = keptWork(async () => {
      asked++
      throw Error('offline')
    })
    const start = () => new PatchWork()
    const few = await workFor(plan.area, 20, start)
    expect(asked).toBe(0)
    expect(await workFor(plan.area, 5000, start)).toBe(few)
    expect(asked).toBe(1)
  })
})
