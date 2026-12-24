import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { readCampusSite } from '../campusSite'
import { addFeature, editFeature, mapsShowing, planChanges, planProblems, type PlanChanges } from '../planDraft'
import { readCampusPlan, type CampusPlan } from '../planLayers'
import { planMaps } from '../planMaps'
import { buildingAt, buildingShapes, planHits, planRows, planView } from '../planOnMap'
import { cornerAt, middleOf, partsOf } from '../planOutline'
import { nudgePlan, planChecks, planSelection, searchPlan, type PlanContext } from './planPart'

const read = (name: string) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url), 'utf8'))
const file = readCampusPlan(read('campus-plan.json'))
const site = readCampusSite(read('campus-site.json'))
const area = file.features.find(({ shape, name }) => name && 'area' in shape && shape.area[0].length > 5)!
const none: PlanChanges = { features: [], buildings: [] }

const context = (more: Partial<PlanContext> = {}) => {
  let plan: CampusPlan = more.plan ?? file
  const own = {
    problems: planProblems(none),
    chosen: {},
    ...more,
    choose: vi.fn(),
    goTo: vi.fn(),
    plan,
    act: vi.fn(({ edit }: { edit: (plan: CampusPlan) => CampusPlan }) => void (plan = edit(plan))),
  }
  return { own, now: () => plan }
}

describe('the campus plan in the search', () => {
  it('finds a layer by its name and opens it in its step', () => {
    const { own } = context()
    const found = searchPlan(own, area.name!).find(({ id }) => id === area.id)!
    expect(found).toMatchObject({ kind: 'Campus plan', name: area.name })
    found.open()
    expect(own.goTo).toHaveBeenCalledWith('plan')
    expect(own.choose.mock.calls[0][0]).toEqual({ id: area.id })
  })
  it('finds a building with what it is for', () => {
    const { own } = context()
    const [found] = searchPlan(own, 'building 05').filter(({ kind }) => kind === 'Building uses')
    expect(found.id).toBe('05')
    found.open()
    expect(own.choose).toHaveBeenCalledWith({ building: '05' })
  })
})

describe('checks of the campus plan', () => {
  it('list what no map shows', () => {
    const plan = editFeature(file, area.id, { maps: [] })
    const { own } = context({ plan, problems: planProblems(planChanges(file, plan)) })
    const [problem] = [...planChecks(own)[0].run()]
    expect(problem).toMatchObject({ name: area.name, message: 'No map shows it.' })
    problem!.show!()
    expect(own.goTo).toHaveBeenCalledWith('plan', { reveal: false })
  })
  it('have nothing to say about the project’s own file', () => {
    expect([...planChecks(context().own)[0].run()]).toEqual([])
  })
})

describe('what is chosen in the campus plan', () => {
  const corner = { part: 0, at: 2 }
  it('moves a corner on its own, and all of it without one', () => {
    const [x, y] = cornerAt(area.shape, corner)!
    const moved = nudgePlan(file, area.id, corner, [0, 2]).features.find(({ id }) => id === area.id)!
    expect(cornerAt(moved.shape, corner)![1]).toBeGreaterThan(y)
    expect(cornerAt(moved.shape, corner)![0]).toBeCloseTo(x, 6)
    expect(cornerAt(moved.shape, { part: 0, at: 0 })).toEqual(cornerAt(area.shape, { part: 0, at: 0 }))
    const all = nudgePlan(file, area.id, undefined, [0, 2]).features.find(({ id }) => id === area.id)!
    expect(middleOf(all)[1]).toBeGreaterThan(middleOf(area)[1])
  })
  it('loses the chosen corner first, and then goes itself', () => {
    const one = context({ chosen: { id: area.id, corner } })
    planSelection(one.own)!.remove!()
    const left = one.now().features.find(({ id }) => id === area.id)!
    expect(partsOf(left.shape)[0]).toHaveLength(partsOf(area.shape)[0].length - 1)
    const all = context({ chosen: { id: area.id } })
    planSelection(all.own)!.remove!()
    expect(all.now().features.some(({ id }) => id === area.id)).toBe(false)
  })
  it('lets go of a corner before the feature', () => {
    const { own } = context({ chosen: { id: area.id, corner } })
    planSelection(own)!.clear!()
    expect(own.choose).toHaveBeenLastCalledWith({ id: area.id })
    planSelection({ ...own, chosen: { id: area.id } })!.clear!()
    expect(own.choose).toHaveBeenLastCalledWith(undefined)
  })
  it('is a building with nothing to move', () => {
    const selection = planSelection(context({ chosen: { building: '05' } }).own)!
    expect(selection.nudge).toBeUndefined()
    expect(selection.remove).toBeUndefined()
  })
})

describe('the maps of the plan in the editor', () => {
  it('each show something, and a place to show it at', () => {
    for (const map of planMaps) {
      const rows = planRows(map, file)
      expect(planView(map, rows, site).length, map.id).toBeGreaterThan(1)
      expect(!!map.buildings || rows.some(({ features }) => features.length > 0), map.id).toBe(true)
    }
  })
  it('take a tap on a circle, on a point before it, and on a building', () => {
    const at: [number, number] = [-122.9, 53.8]
    const { plan: ringed, id: ring } = addFeature(file, { kind: 'amenity-area', status: 'proposed' }, { point: at })
    const map = mapsShowing(ringed.features.find((f) => f.id === ring)!)[0]
    const hits = (plan: CampusPlan, place = at) => planHits(planRows(map, plan), place, 5).map((f) => f.id)
    expect(hits(ringed, [-122.9002, 53.8])).toEqual([ring])
    expect(hits(ringed, [-122.902, 53.8])).toEqual([])
    const { plan, id } = addFeature(ringed, { kind: 'note', status: 'proposed' }, { point: at })
    if (planRows(map, plan).some(({ features }) => features.some((f) => f.id === id))) expect(hits(plan)[0]).toBe(id)
    const shapes = buildingShapes(site, planMaps.find(({ buildings }) => buildings === 'use')!, file, '#ccc')
    const five = shapes.features.find(({ properties }) => properties.id === '05')!
    expect(five.properties.colour).not.toBe('#ccc')
    const [outline] = five.geometry.coordinates[0]
    const near = middleOf({ shape: { area: [outline] } })
    expect(buildingAt(shapes, near)).toBe('05')
  })
})
