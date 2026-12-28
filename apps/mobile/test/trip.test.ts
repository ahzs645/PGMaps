import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import {
  createEmptyPlan,
  parseOutdoorsPlanFile,
  serializeOutdoorsPlan,
  planToGeoJson,
  WAYPOINT_COLORS,
} from '@/maps/outdoors/planModel'
import { placeAtCentre, changeEntry, checkedTrip, tripDrawing } from '../src/outdoors/trip'
import { EMPTY_STATE, parseAppState, serializeAppState } from '../src/storage/state'
import { PLAN_STAGES, outdoorsPath, stagePlan } from '@/maps/outdoors/planStages'
it('opens the website sample, stores it on the phone and reopens the edited plan with the web reader', () => {
  const sample = readFileSync(new URL('../../../src/maps/outdoors/sample-plan-mu-7-42.json', import.meta.url), 'utf8')
  const input = parseOutdoorsPlanFile(sample)!.plan
  const trip = checkedTrip(changeEntry(input, 'waypoints', 0, { name: 'Trailhead', kind: 'access' }))
  const state = parseAppState(serializeAppState({ ...EMPTY_STATE, outdoorsPlan: trip }))
  expect(state.outdoorsPlan).toEqual(trip)
  const returned = parseOutdoorsPlanFile(serializeOutdoorsPlan(state.outdoorsPlan!))!.plan
  expect(returned).toEqual(trip)
  const map = tripDrawing(returned)
  expect(map.shapes.features).toHaveLength(trip.routes.length + trip.areas.length)
  expect(map.points.features).toHaveLength(trip.waypoints.length)
  expect(map.points.features[0].properties).toMatchObject({ name: 'Trailhead', color: WAYPOINT_COLORS.access })
  expect(map.bounds).not.toBeNull()
})
it('places, exports and removes a waypoint without losing the rest of the plan', () => {
  const trip = placeAtCentre(createEmptyPlan(), { lat: 54.111116, lng: -122 })
  const file = parseOutdoorsPlanFile(JSON.stringify(planToGeoJson(trip)))!
  expect(file.plan.waypoints[0]).toMatchObject({ lat: 54.11112, lng: -122 })
  expect(changeEntry(trip, 'waypoints', 0, null).waypoints).toHaveLength(0)
  expect(() => changeEntry(trip, 'waypoints', 0, { kind: 'route' })).toThrow()
  expect(() => checkedTrip({ ...trip, startDate: '2024-02-30' })).toThrow()
  expect(() => checkedTrip({ ...trip, startDate: '2026-12-30', endDate: '2026-12-26' })).toThrow()
  expect(parseAppState(serializeAppState(EMPTY_STATE)).outdoorsPlan).toBeUndefined()
})
it('uses the mobile web planner steps for drawings and keeps the whole trip for export', () => {
  const sample = readFileSync(new URL('../../../src/maps/outdoors/sample-plan-mu-7-42.json', import.meta.url), 'utf8')
  const trip = parseOutdoorsPlanFile(sample)!.plan
  const original = JSON.stringify(trip)
  const sizes = PLAN_STAGES.map(({ id }) => {
    const visible = stagePlan(trip, id)
    const drawing = tripDrawing(trip, id)
    expect(drawing.points.features).toHaveLength(visible.waypoints.length)
    expect(drawing.shapes.features).toHaveLength(visible.routes.length + visible.areas.length)
    return [visible.waypoints.length, visible.routes.length, visible.areas.length]
  })
  expect(sizes).toEqual([
    [0, 0, 1],
    [17, 78, 37],
    [7, 2, 0],
  ])
  expect(JSON.stringify(trip)).toBe(original)
  expect(parseOutdoorsPlanFile(serializeOutdoorsPlan(trip))!.plan).toEqual(trip)
  expect(placeAtCentre(createEmptyPlan(), { lat: 52, lng: -123 }, 'access').waypoints[0].kind).toBe('access')
  expect(placeAtCentre(createEmptyPlan(), { lat: 52, lng: -123 }, 'field-plan').waypoints[0].kind).toBe('note')
})
it('only passes recognised steps to the hosted planner', () => {
  expect(outdoorsPath('access')).toBe('/dev/outdoors?stage=access')
  expect(outdoorsPath('field-plan')).toBe('/dev/outdoors?stage=field-plan')
  expect(outdoorsPath('access&notes=other' as 'access')).toBe('/dev/outdoors')
})
