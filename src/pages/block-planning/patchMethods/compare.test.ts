import { describe, expect, it } from 'vitest'
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import { Atom } from 'effect/reactivity'
import { fakeWorkers, testRegistry, tick } from '@/lib/state/testing'
import { failureText, settledSuccess } from '@/lib/state/results'
import { albersToLngLat } from '@/lib/geo/bcAlbers'
import { mergeStage, periodCalculator } from '../../forest-patches/analysis'
import { exampleProject, type Footprint } from '../../forest-patches/project'
import { samplePlan } from '../plan'
import { scheduleProject } from '../planAnalysis'
import { methodRunAtom, methodWorkerAtom } from '../state/patchMethods'
import { compareMethods, type Trial } from './compare'
import { presets, standard, readPresets, problem } from './methods'

function block(id: string, x: number, width = 600, y = 0): Footprint {
  return {
    type: 'Feature',
    properties: { id, scenario: 'reference', year: 2026 },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [x, y],
          [x + width, y],
          [x + width, y + 500],
          [x, y + 500],
          [x, y],
        ].map(([x, y]) => albersToLngLat(1200000 + x, 850000 + y)),
      ],
    },
  }
}
function bridge(): Trial {
  return {
    year: 2026,
    kinds: { a: 'harvest', b: 'harvest', c: 'harvest' },
    project: { ...exampleProject(), features: [block('a', 0), block('b', 960), block('c', 700, 160)] },
    reference: standard,
    trial: presets[2].rules,
  }
}
describe('Patch methods', () => {
  it('matches the unchanged planner across schedules and includes a disturbance on its 20th anniversary', () => {
    const plan = samplePlan()
    for (const schedule of plan.schedules) {
      const project = scheduleProject(plan, schedule.id)
      const run = periodCalculator(project, 2026, 'proposed')
      for (const year of [2026, 2031, 2036, 2076]) {
        const actual = compareMethods({ ...bridge(), project, year, trial: standard })
        const expected = run(year, 'proposed')
        expect(actual.before.totals).toEqual([...expected.classes.map((c) => c.ha), expected.unclassifiedHa])
        expect(actual.before.number).toBe(expected.patches)
        expect(actual.before.counts.reduce((n, v) => n + v, 0)).toBe(expected.patches)
        expect(actual.changed).toBe(0)
      }
    }
  })
  it('counts original hectares once, even under overlap, and traces the first merge', () => {
    const t = bridge()
    t.project.features.push(block('b', 960))
    t.project.features.at(-1)!.properties.id = 'copy'
    t.kinds.copy = 'harvest'
    const { before, after, changed } = compareMethods(t)
    expect(before.trace.map((s) => s.count)).toEqual([3, 1, 1, 1, 1, 1])
    expect(before.largest).toBeCloseTo(77.47, 2)
    expect(before.features[0].properties.ids).toEqual(['a', 'b', 'c', 'copy'])
    expect(after.features.find((p) => p.properties.ids.includes('b'))?.properties.ids).toEqual(['b', 'copy'])
    expect(before.counts).toEqual([0, 1, 0, 0, 0])
    expect(after.counts).toEqual([3, 0, 0, 0, 0])
    expect(before.total).toBeCloseTo(68)
    expect(after.number).toBe(3)
    expect(after.total).toBeCloseTo(68)
    expect(changed).toBeCloseTo(68)
    expect(before.features[0].geometry.type).toBe('MultiPolygon')
    expect(before.features[0].geometry.coordinates[0][0][0][0]).toBeCloseTo(-123, 0)
  })
  it('classifies a whole patch and counts changes only inside the unit', () => {
    const t = bridge()
    t.project.countWithin = block('inside', 0, 400).geometry
    const { before, after, changed, changes } = compareMethods(t)
    expect(before.counts).toEqual([0, 1, 0, 0, 0])
    expect(after.counts).toEqual([1, 0, 0, 0, 0])
    expect(before.totals[1]).toBeCloseTo(20)
    expect(after.totals[0]).toBeCloseTo(20)
    expect(changed).toBeCloseTo(20)
    expect(changes).toHaveLength(1)
    expect(changes[0].properties).toMatchObject({ from: 1, band: 0, ids: ['a'] })
    const clipped = { ...t.project.features[0], geometry: changes[0].geometry }
    const back = compareMethods({ ...t, project: { ...t.project, countWithin: undefined, features: [clipped] } })
    expect(back.before.total).toBeCloseTo(20)
    expect(back.changes).toEqual([])
  })
  it('joins exact point contact but excludes a positive gap from touching', () => {
    const t = bridge()
    t.project.features = [block('a', 0), block('b', 600, 600, 500), block('c', 1201, 600, 500)]
    expect(compareMethods(t).after.number).toBe(2)
  })
  it('joins a surrounded patch but keeps a patch in a hole separate until the gap is reached', () => {
    const reader = new GeoJSONReader(new GeometryFactory())
    const ring = (a: number, b: number) => [
      [a, a],
      [b, a],
      [b, b],
      [a, b],
      [a, a],
    ]
    const patch = (...coordinates: number[][][]) => {
      const shape = reader.read({ type: 'Polygon', coordinates })
      return { shape, youngHa: shape.getArea() / 10000, parts: [shape] }
    }
    const small = patch(ring(40, 60))
    const outer = ring(0, 100)
    const hollow = patch(outer, ring(20, 80).reverse())
    expect(mergeStage([patch(outer), small], 0, 0)).toHaveLength(1)
    expect(mergeStage([hollow, small], 9.5, 19)).toHaveLength(2)
    expect(mergeStage([hollow, small], 10, 20)).toHaveLength(1)
  })
  it('runs editable stages in sequence without mutating the source policy', () => {
    const t = bridge()
    t.trial = { ...standard, stages: [{ test: 'all', ha: 0, buffer: 49 }] }
    expect(compareMethods(t).after.number).toBe(3)
    t.trial.stages[0].buffer = 50
    expect(compareMethods(t).after.number).toBe(1)
    expect(standard.stages[0].buffer).toBe(75)
  })
  it('handles filters and empty periods, withholding class changes across unlike inputs', () => {
    const t = bridge()
    t.kinds.c = 'fire'
    expect(compareMethods(t).changed).toBeNull()
    t.trial = { ...standard, inputs: 'no-fire' }
    expect(compareMethods(t).after.total).toBeCloseTo(60)
    t.year = 2047
    expect(compareMethods(t).after.total).toBe(0)
    t.trial = presets[3].rules
    expect(compareMethods(t).after.total).toBeCloseTo(60)
  })
  it('keeps gaps in the printed table separate from continuous custom bands', () => {
    const t = bridge()
    t.project.features = [block('a', 0, 1000)]
    t.trial = { ...standard, bands: 'custom' }
    const c = compareMethods(t)
    expect(c.before.counts).toEqual([0, 0, 0, 0, 1])
    expect(c.after.counts).toEqual([0, 1, 0, 0, 0])
    expect(c.before.totals[4]).toBeCloseTo(50)
    expect(c.after.totals[1]).toBeCloseTo(50)
    expect(c.changed).toBeNull()
  })
  it('checks imported methods and preserves a custom basis', () => {
    const user = { name: 'Buffer test', basis: 'Field protocol', rules: standard }
    expect(readPresets([user])).toEqual([user])
    expect(() => readPresets([user, user])).toThrow()
    expect(() => readPresets([{ ...user, rules: { ...standard, stages: [] } }])).toThrow()
    expect(problem({ ...standard, maxAge: -1 })).toBeTruthy()
    expect(problem({ ...standard, bands: 'custom', breaks: [100, 50, 600] })).toBeTruthy()
    expect(problem({ ...standard, stages: [{ ha: 2, test: 'above', buffer: Infinity }] })).toBeTruthy()
  })
  it('cancels a superseded calculation and surfaces a worker error', async () => {
    const workers = fakeWorkers()
    const registry = testRegistry({ initialValues: [[methodWorkerAtom, { start: workers.start }]] })
    const release = registry.mount(methodRunAtom)
    registry.set(methodRunAtom, bridge())
    await tick()
    registry.set(methodRunAtom, bridge())
    await tick()
    expect(workers.made[0].terminated).toBe(true)
    workers.made[1].answer({ error: 'Invalid footprint' })
    await tick()
    expect(failureText(registry.get(methodRunAtom), 'x')).toBe('Invalid footprint')
    const current = bridge()
    registry.set(methodRunAtom, current)
    await tick()
    workers.made[2].answer({ result: compareMethods(bridge()) })
    await tick()
    const completed = settledSuccess(registry.get(methodRunAtom))
    expect(completed?.trial).toBe(current)
    expect(completed?.result.changed).toBeCloseTo(68)
    registry.set(methodRunAtom, Atom.Reset)
    release()
    registry.dispose()
  })
})
