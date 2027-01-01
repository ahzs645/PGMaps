import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  addFeature,
  changePlan,
  countOf,
  editBuilding,
  editFeature,
  mapsShowing,
  ontoPlan,
  planChanges,
  planProblems,
  redoesPlan,
  redoPlan,
  removeFeature,
  reshape,
  revertBuilding,
  revertFeature,
  sortOptions,
  startPlan,
  undoesPlan,
  undoPlan,
} from './planDraft'
import { formatPlanChanges, readPlanFile, takePlan } from './planFile'
import { formatPlan, readCampusPlan, type CampusPlan, type PlanFeature } from './planLayers'
import { planMaps } from './planMaps'
import {
  addCorner,
  canRemoveCorner,
  moveCorner,
  moveShape,
  partsOf,
  removeCorner,
  shapeProblem,
  sidesToSnap,
  snapPlace,
  type Shape,
} from './planOutline'

const text = readFileSync(new URL('./campus-plan.json', import.meta.url), 'utf8')
const file = readCampusPlan(JSON.parse(text))
const get = (plan: CampusPlan, id: string) => plan.features.find((feature) => feature.id === id)!
const first = (fits: (feature: PlanFeature) => boolean) => file.features.find(fits)!
const lawn = first(({ shape }) => 'area' in shape)
const corner: [number, number] = [-122.81, 53.89]
const square: Shape = {
  area: [[corner, [-122.809, 53.89], [-122.809, 53.891], [-122.81, 53.891], corner]],
}

describe('outlines', () => {
  it('stay closed when a corner is moved, added or taken away', () => {
    const moved = moveCorner(square, { part: 0, at: 0 }, [-122.811, 53.889])
    expect('area' in moved && [moved.area[0][0], moved.area[0].at(-1)]).toEqual([
      [-122.811, 53.889],
      [-122.811, 53.889],
    ])
    const more = addCorner(square, { part: 0, at: 3 }, [-122.8105, 53.8905])
    expect(partsOf(more)[0]).toHaveLength(5)
    expect(partsOf(more)[0][4]).toEqual([-122.8105, 53.8905])
    expect(removeCorner(more, { part: 0, at: 4 })).toEqual(square)
  })
  it('keep the least corners they can have', () => {
    const triangle = removeCorner(square, { part: 0, at: 1 })
    expect(canRemoveCorner(square, { part: 0, at: 1 })).toBe(true)
    expect(canRemoveCorner(triangle, { part: 0, at: 1 })).toBe(false)
    expect(canRemoveCorner({ line: [corner, [-122.8, 53.9]] }, { part: 0, at: 0 })).toBe(false)
  })
  it('snap to a side that is near, and to a corner before that', () => {
    const sides = sidesToSnap([square])
    expect(snapPlace(sides, [-122.8095, 53.89003], 10)![1]).toBeCloseTo(53.89, 6)
    expect(snapPlace(sides, [-122.80998, 53.89002], 10)).toEqual(corner)
    expect(snapPlace(sides, [-122.8095, 53.8905], 10)).toBeUndefined()
  })
  it('that cross themselves are pointed out', () => {
    const bow: Shape = {
      area: [[corner, [-122.809, 53.891], [-122.809, 53.89], [-122.81, 53.891], corner]],
    }
    expect(shapeProblem(square)).toBeUndefined()
    expect(shapeProblem(bow)).toBeTruthy()
  })
})

describe('changes to the plan', () => {
  it('are none when a feature is put back as it was', () => {
    const renamed = editFeature(file, lawn.id, { name: 'Lawn of the test' })
    expect(planChanges(file, renamed).features).toMatchObject([{ id: lawn.id, did: 'edited', parts: 'name' }])
    expect(planChanges(file, revertFeature(renamed, file, lawn.id)).features).toEqual([])
    const gone = removeFeature(renamed, lawn.id)
    expect(planChanges(file, gone).features).toMatchObject([{ id: lawn.id, did: 'removed' }])
    expect(revertFeature(gone, file, lawn.id).features).toEqual(file.features)
  })
  it('of each kind are told apart', () => {
    const moved = reshape(file, lawn.id, (shape) => moveShape(shape, [0.001, 0]))
    expect(planChanges(file, moved).features).toMatchObject([{ did: 'moved', parts: 'position' }])
    const both = editFeature(moved, lawn.id, { name: 'A', text: 'B' })
    expect(planChanges(file, both).features).toMatchObject([{ did: 'edited', parts: 'name, text and position' }])
  })
  it('leave out what was emptied, and a sort that another kind does not have', () => {
    const named = editFeature(file, lawn.id, { name: 'A', text: 'B' })
    expect(get(editFeature(named, lawn.id, { name: ' ', text: '' }), lawn.id)).not.toHaveProperty('name')
    const garden = first(({ kind, sort }) => kind === 'garden' && !!sort)
    expect(sortOptions(file, 'garden').map(({ id }) => id)).toContain(garden.sort)
    expect(get(editFeature(file, garden.id, { kind: 'landscape-area' }), garden.id)).not.toHaveProperty('sort')
  })
  it('are taken back and done again, a run of typing as one step', () => {
    let history = startPlan(file)
    for (const name of ['N', 'Ne', 'New'])
      history = changePlan(history, editFeature(history.now, lawn.id, { name }), 'name')
    history = changePlan(history, editBuilding(history.now, '03', { use: 'operations' }))
    expect(history.past).toHaveLength(2)
    expect(undoesPlan(history)).toBe('change use of building 03')
    history = undoPlan(history)
    expect(redoesPlan(history)).toBe('change use of building 03')
    expect(undoPlan(history).now).toBe(file)
    expect(redoPlan(history).now.buildings['03'].use).toBe('operations')
    expect(changePlan(history, history.now)).toBe(history)
  })
  it('give a new feature an id of its own, and a map that shows it', () => {
    const only = planMaps.find(({ alone }) => alone)!
    const seed = { kind: only.layers[0].kinds[0], status: 'proposed' as const, sort: only.layers[0].sort }
    const { id, plan } = addFeature(file, seed, square, only)
    expect(file.features.some((feature) => feature.id === id)).toBe(false)
    expect(get(plan, id).maps).toEqual([only.id])
    const tree = addFeature(plan, { kind: 'tree', status: 'existing' }, { point: corner })
    expect(get(tree.plan, tree.id)).toMatchObject({ radius: 4 })
    expect(mapsShowing(get(tree.plan, tree.id)).length).toBeGreaterThan(0)
  })
  it('that no map shows are pointed out', () => {
    const hidden = editFeature(file, lawn.id, { maps: [] })
    expect(planProblems(planChanges(file, hidden))).toEqual([{ id: lawn.id, message: 'No map shows it.' }])
  })
  it('go on top of a newer file, and say what was changed in both', () => {
    const [a, b] = file.features
    const mine = editBuilding(removeFeature(editFeature(file, a.id, { name: 'Mine' }), b.id), '03', { heat: 'low' })
    const newer = editFeature(editFeature(file, a.id, { name: 'Theirs' }), lawn.id, { text: 'New' })
    const { plan, both } = ontoPlan(newer, JSON.parse(JSON.stringify(planChanges(file, mine))))
    expect(both).toEqual([a.id])
    expect(get(plan, a.id).name).toBe('Mine')
    expect(get(plan, b.id)).toBeUndefined()
    expect(get(plan, lawn.id).text).toBe('New')
    expect(plan.buildings['03']).toEqual({ ...file.buildings['03'], heat: 'low' })
  })
  it('of a building go back to what the file has', () => {
    const edited = editBuilding(file, '03', { use: undefined, heat: undefined })
    expect(edited.buildings).not.toHaveProperty('03')
    expect(countOf(planChanges(file, edited))).toBe(1)
    expect(countOf(planChanges(file, revertBuilding(edited, file, '03')))).toBe(0)
  })
})

describe('files of the plan', () => {
  const [gone] = file.features
  const edited = addFeature(
    editBuilding(removeFeature(editFeature(file, lawn.id, { name: 'Ours' }), gone.id), '05', { use: 'operations' }),
    { kind: 'bus-stop', status: 'proposed' },
    { point: corner },
  ).plan
  it('of the changes alone bring back the same plan elsewhere', () => {
    const changes = JSON.parse(formatPlanChanges(planChanges(file, edited)))
    expect(changes.type).toBe('FeatureCollection')
    expect(changes.features).toHaveLength(2)
    const { incoming, faults } = readPlanFile(changes)
    expect(faults).toEqual([])
    const taken = takePlan(file, incoming)
    expect(taken).toMatchObject({ added: 1, changed: 2, removed: 1 })
    expect(formatPlan(taken.plan)).toBe(formatPlan(edited))
  })
  it('of a building that was emptied clear it elsewhere', () => {
    const emptied = editBuilding(file, '03', { use: undefined, heat: undefined })
    const { incoming, faults } = readPlanFile(JSON.parse(formatPlanChanges(planChanges(file, emptied))))
    expect(faults).toEqual([])
    expect(takePlan(file, incoming).plan.buildings).not.toHaveProperty('03')
  })
  it('of every layer come back whole, and change nothing here', () => {
    const { incoming, faults } = readPlanFile(JSON.parse(formatPlan(file)))
    expect(faults).toEqual([])
    expect(takePlan(file, incoming)).toMatchObject({ added: 0, changed: 0, removed: 0 })
  })
  it('say what is wrong and keep the rest', () => {
    const feature = (id: string, properties: object) => ({
      type: 'Feature',
      id,
      properties,
      geometry: { type: 'Point', coordinates: corner },
    })
    const { incoming, faults } = readPlanFile({
      type: 'FeatureCollection',
      features: [
        feature('good', { kind: 'bus-stop', status: 'existing' }),
        feature('bad', { kind: 'ufo', status: 'existing' }),
      ],
    })
    expect(incoming.features.map(({ id }) => id)).toEqual(['good'])
    expect(faults).toHaveLength(1)
    expect(faults[0]).toMatch(/^bad: /)
    expect(readPlanFile([]).faults).toEqual(['This is not a GeoJSON file.'])
    expect(
      readPlanFile({ type: 'FeatureCollection', features: [], format: 'campus-plan-changes', removed: 'a' }).faults,
    ).toEqual(['What was removed is not a list of ids.'])
  })
})
