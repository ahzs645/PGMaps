import { describe, expect, it } from 'vitest'
import { noAccess, type AccessRules } from './accessFiles'
import { climbKey, campusClimbs } from './climbs'
import { isOut } from './ruledRoute'
import { cutOffRooms } from './cutOffRooms'
import { doorKey, entranceSpots, linkSpots, networkSpots } from './doorPlaces'
import { entranceCandidates } from './entrances'
import { liftCars } from './liftCars'
import { readCampusTime } from './openHours'
import { needsNetwork, shutPlaces } from './shutPlaces'
import { shippedRules } from './shippedRules'
import { campus, graph } from './visitorNetwork.testing'

const at = (time: string) => readCampusTime(time)!
const entrances = entranceCandidates(campus.network)
const spots = new Map(
  [...entranceSpots(entrances), ...networkSpots(graph, entrances), ...linkSpots(shippedRules.links)].map((s) => [
    s.key,
    s,
  ]),
)
// Every rule here is made up.
const rules = (more: Partial<AccessRules>): AccessRules => ({ ...noAccess, links: shippedRules.links, ...more })

describe('the doors to choose from', () => {
  it('are every entrance, doorway and room, each with a name of its own place', () => {
    const count = (kind: string) => [...spots.values()].filter((s) => s.kind === kind).length
    expect(count('entrance')).toBe(entrances.length)
    expect(count('inside')).toBeGreaterThan(150)
    expect(count('room')).toBeGreaterThan(500)
    expect(count('link')).toBe(1)
    for (const spot of spots.values()) {
      expect(spot.key).toBe(doorKey(spot.place))
      expect(spot.at.every(Number.isFinite)).toBe(true)
      expect(spot.label).toMatch(/^[A-Z]/)
    }
    expect(spots.get('link:03-3030-doorway')?.label).toBe('The door by 03-3030')
  })
  it('are shut at a time by their rules, a fob apart from a lock', () => {
    const [entrance] = entrances
    const set = rules({
      doors: [
        { id: 'a', name: 'a', at: { entrance: entrance.room }, hours: { week: { mon: [['08:00', '22:00']] } } },
        { id: 'b', name: 'b', at: { link: '03-3030-doorway' }, access: 'fob' },
        { id: 'c', name: 'c', at: { room: 'no such room' }, access: 'locked' },
      ],
    })
    const looks = (time: string) => shutPlaces(set, at(time), { spots }).map((d) => [d.id, d.look])
    expect(looks('2027-01-04T10:00')).toEqual([['door:b', 'fob']])
    expect(looks('2027-01-04T23:00')).toEqual([
      ['door:a', 'shut'],
      ['door:b', 'fob'],
    ])
    expect(needsNetwork(set)).toBe(true)
    expect(needsNetwork(rules({ doors: set.doors.slice(0, 2) }))).toBe(false)
  })
})

describe('the lifts and stairs to choose from', () => {
  const climbs = campusClimbs(graph)
  it('are all of them, by the names that directions know them by', () => {
    const lifts = climbs.filter((c) => c.kind === 'lift')
    expect(new Set(climbs.map((c) => climbKey(c.at))).size).toBe(climbs.length)
    // Directions do not ride the one beside the stairs of building 07.
    const known = new Set(lifts.map((c) => 'lift' in c.at && c.at.lift))
    expect([...new Set(liftCars.map((c) => c.lift))].filter((lift) => !known.has(lift))).toEqual(['Lift 07-224'])
    // Every change of floor in the network can be put out of service.
    for (const { change } of graph.e) {
      const climb = change === undefined ? undefined : graph.t[change]
      if (climb?.k) expect(climbs.some(({ at }) => isOut({ at }, climb))).toBe(true)
    }
    for (const { stops } of climbs) expect(stops.length).toBeGreaterThan(0)
    expect(climbs.some((c) => c.label.startsWith('Building 14'))).toBe(true)
  })
})

describe('what is shut on the map', () => {
  it('says how, until when and why when it is tapped', () => {
    const set = rules({
      doors: [
        {
          id: 'b',
          name: 'the door by 03-3030',
          at: { link: '03-3030-doorway' },
          closed: { reason: 'Painting', to: '2027-01-06' },
        },
      ],
      outages: [
        { id: 'l', name: 'lift 03', at: { lift: 'Lift 03' }, reason: 'Repairs' },
        { id: 'm', name: 'lift 04', at: { lift: 'Lift 04' }, from: '2028-01-01' },
      ],
    })
    const [door, ...lifts] = shutPlaces(set, at('2027-01-04T10:00'), { spots, climbs: campusClimbs(graph) })
    expect([door.look, door.floor, door.title, door.state, door.lines]).toEqual([
      'shut',
      '4',
      'The door by 03-3030',
      'Closed for now · until the end of 6 January',
      ['Painting'],
    ])
    expect(lifts.map((l) => [l.look, l.floor, l.title, l.state, l.lines[0]])).toEqual(
      ['1', '2', '3', '4'].map((floor) => ['out', floor, 'Lift 03', 'Out of service', 'Repairs']),
    )
  })
})

describe('rooms that a closure would cut off', () => {
  const look = (more: Partial<AccessRules>, time = '2027-01-04T10:00') =>
    cutOffRooms(graph, entrances, rules(more), at(time))
  it('are none under the shipped rules', async () => {
    expect(await look({})).toEqual([])
  })
  it('are those beyond a lift with no stairs beside it, from the day it stops', async () => {
    const outage = { id: 'l', name: 'lift 03', at: { lift: 'Lift 03' } }
    const now = await look({ outages: [outage] })
    expect(now.length).toBeGreaterThan(0)
    expect(now.every((r) => !r.inside && !r.from)).toBe(true)
    const later = await look({ outages: [{ ...outage, from: '2027-02-01' }] })
    expect(later.map((r) => r.room)).toEqual(now.map((r) => r.room))
    expect(later[0].from).toEqual(at('2027-02-01T00:00'))
    expect(await look({ outages: [{ ...outage, to: '2026-12-31' }] })).toEqual([])
  })
  it('do not count a door that opens again by itself, and do count one that does not', async () => {
    const every = entrances.map((e) => ({ id: 'e' + e.room, name: e.room, at: { entrance: e.room } }))
    const hours = { week: { mon: [['08:00', '09:00'] as [string, string]] } }
    expect(await look({ doors: every.map((d) => ({ ...d, hours })) })).toEqual([])
    const all = await look({ doors: every.map((d) => ({ ...d, access: 'locked' as const })) })
    // With every entrance locked the largest part of the building still hangs together.
    expect(all.length).toBeLessThan(graph.places.length / 2)
  })
  it('say which are in a closed area itself', async () => {
    const spot = spots.get('room:03-3030')!
    const [x, z] = spot.at
    const ring: [number, number][] = [
      [x - 6, z - 6],
      [x + 6, z - 6],
      [x + 6, z + 6],
      [x - 6, z + 6],
    ]
    const area = { id: 'a', name: 'a', floor: '4' as const, ring, mode: 'closed' as const }
    const found = await look({ areas: [area] })
    expect(found.length).toBeGreaterThan(0)
    expect(await look({ areas: [{ ...area, mode: 'avoid' }] })).toEqual([])
  })
})
