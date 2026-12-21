import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import {
  connections,
  destinations,
  entranceKey,
  facilityJourney,
  facilityPlace,
  levels,
  type FacilityLevel,
} from './facilityRoutes'
import { readVisitorFloors, type VisitorFloors } from './visitorFloors'
import { createWalking } from './walking'
import { readRoute, routeParams } from './routeLink'
import { campusJourney, searchCampus, type CampusMapData } from './campusJourney'
import type { Visitor } from './campus'
import { shellHash } from './alignment'

const packet: VisitorFloors = JSON.parse(readFileSync(new URL('./facility-floors.json', import.meta.url), 'utf8'))
const network = createWalking(JSON.parse(readFileSync(new URL('./trails.json', import.meta.url), 'utf8')))
const campus = { network, outlineHash: shellHash } as CampusMapData

describe('UNBC visitor floors', () => {
  it('ships only decimetre display primitives, with no drawing metadata or directory', () => {
    expect(Object.keys(packet).sort()).toEqual(['floors', 'format', 'version'])
    for (const plan of packet.floors) {
      expect(Object.keys(plan).sort()).toEqual(['doors', 'fill', 'id', 'stairs', 'treads', 'walls'])
      expect(Object.keys(levels)).toContain(plan.id)
    }
    const floors = readVisitorFloors(packet).buildings.flatMap((b) => b.floors)
    expect(floors).toHaveLength(5)
    expect(floors.flatMap((f) => f.rooms)).toHaveLength(32)
    for (const f of floors) {
      expect(f.walls.length).toBeGreaterThan(0)
      expect(f.walls.length % 9).toBe(0)
      expect(f.strokes.length % 6).toBe(0)
    }
    expect(() => readVisitorFloors({ ...packet, floors: packet.floors.slice(1) })).toThrow()
  })
  it('finds the brochure areas by name and routes to their public side without inventing room numbers', () => {
    const data = { ...campus, directory: { search: () => [] } } as unknown as CampusMapData
    for (const [id, term] of [
      ['14-STUDIO', 'workout studio'],
      ['14-CIRCUIT', 'circuit training'],
      ['14-WEIGHTS', 'weight room'],
      ['14-PHYSIO', 'sport medicine'],
      ['14-OFFICES', 'offices'],
      ['14-CHANGE', 'change rooms'],
      ['14-WC-WEST', 'washroom'],
      ['14-WC-EAST', 'washroom'],
    ]) {
      const found = facilityPlace(network, id)!
      expect(searchCampus(data, term)).toContainEqual(found)
      expect(found.name).not.toContain(id)
      const trip = readRoute(campus, '?from=14-200&to=' + id)!
      expect(readRoute(campus, routeParams('', trip).toString())?.to).toEqual(found)
      const steps = facilityJourney('14', '14-200', id, 'walk', false).steps
      expect(steps.at(-1)?.message.toLowerCase()).toContain(term)
      expect(steps.at(-1)?.message).not.toContain(id)
      expect(steps.at(-1)?.facility.points.at(-1)).toEqual(destinations.find((d) => d.id === id)?.at)
    }
  })
  it('pairs all eight stair spans and two spans of the same elevator', () => {
    const all = (Object.keys(levels) as FacilityLevel[]).flatMap((level) =>
      connections(level).map((c) => ({ ...c, level })),
    )
    expect(all).toHaveLength(20)
    expect(all.filter((c) => c.kind === 'elevator')).toHaveLength(4)
    for (const c of all)
      expect(all.find((b) => b.id === c.id && b.to === c.level)).toMatchObject({ kind: c.kind, level: c.to })
  })
  it('can reach and leave each visitor stop with the correct floor and no accessible claims', () => {
    for (const { id, level } of destinations) {
      const code = level.startsWith('14') ? '14' : '11'
      const door = entranceKey(code)
      const go = facilityJourney(code, door, id, 'walk', false)
      const back = facilityJourney(code, id, door, 'walk', false)
      expect(go.steps.at(-1)?.facility.level).toBe(level)
      expect(back.steps[0].facility.level).toBe(level)
      expect(go.metres).toBeCloseTo(back.metres)
      expect(() => facilityJourney(code, door, id, 'strict', false)).toThrow(/verified/)
      if (code === '14') {
        if (id !== '14-204') expect(go.steps[0].message).toContain('Check in')
        const lift = facilityJourney(code, door, id, 'nosteps', false)
        expect(lift.steps.every((s) => !s.facility.transfer || s.facility.transfer.startsWith('lift'))).toBe(true)
      } else if (level === '11-2') expect(() => facilityJourney(code, door, id, 'nosteps', false)).toThrow(/stair-free/)
    }
  })
  it('preserves the elevator setting and keeps entrance exclusions effective', async () => {
    const trip = readRoute(campus, '?from=P01&to=14-304&lift=1&exclude=14-200')!
    expect(trip.to).toEqual(facilityPlace(network, '14-304'))
    expect(readRoute(campus, routeParams('', trip).toString())).toEqual(trip)
    await expect(
      campusJourney(
        { ...trip, campus, view: {} as Visitor, outside: true, excludedEntrances: trip.excluded },
        new AbortController().signal,
      ),
    ).rejects.toThrow(/excluded/)
  })
})
