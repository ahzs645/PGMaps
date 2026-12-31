import { describe, expect, it } from 'vitest'
import {
  checkDoors,
  checkOutages,
  doorState,
  noRules,
  type CampusRules,
  type DoorRule,
  type OutOfService,
} from './campusRules'
import { facilityJourney } from './facilityRoutes'
import { lowerHalls } from './lowerFloors'
import { readCampusTime } from './openHours'
import { otherWay, planTrip, type TripRequest } from './planTrip'
import { shippedRules } from './shippedRules'
import { campus, room, view, worker } from './visitorNetwork.testing'

const signal = new AbortController().signal
const at = readCampusTime('2026-07-14T12:00')!
const ask = (from: string, to: string, rules: Partial<CampusRules>, more: Partial<TripRequest> = {}): TripRequest => ({
  view,
  campus,
  worker,
  from: room(from),
  to: room(to),
  profile: 'walk',
  outside: false,
  at,
  rules: { ...noRules, ...rules },
  ...more,
})
const go = (...args: Parameters<typeof ask>) => planTrip(ask(...args), signal)
const lift = (name: string, more: Partial<OutOfService> = {}): OutOfService => ({
  id: name.toLowerCase().replace(/ /g, '-'),
  name,
  at: { lift: name },
  ...more,
})

describe('a lift out of service', () => {
  it('is not made up in the shipped file', () => {
    expect(shippedRules.outages).toEqual([])
  })
  it('sends a trip another way, and says which lift it was', async () => {
    const usual = await go('10-2014', '10-3012', {})
    const outages = [lift('Lift 10 West', { reason: 'repairs', to: '2026-07-20' }), lift('Lift 04')]
    const other = await go('10-2014', '10-3012', { outages })
    expect(other.metres).toBeGreaterThan(usual.metres + 5)
    const why = await otherWay(ask('10-2014', '10-3012', { outages }), other, signal)
    expect(why.because).toEqual([
      { kind: 'outage', id: 'lift-10-west', text: 'Lift 10 West is out of service until the end of 20 July: repairs.' },
    ])
    expect(why.longer).toBeCloseTo(other.metres - usual.metres, 6)
    // One that the trip never takes changes nothing about it.
    const same = await go('10-2014', '10-3012', { outages: outages.slice(1) })
    expect(same.metres).toBe(usual.metres)
    expect(await otherWay(ask('10-2014', '10-3012', { outages: outages.slice(1) }), same, signal)).toEqual({
      because: [],
    })
  })
  it('counts only between its dates', async () => {
    const usual = await go('10-2014', '10-3012', {})
    const metres = async (more: Partial<OutOfService>) =>
      (await go('10-2014', '10-3012', { outages: [lift('Lift 10 West', more)] })).metres
    expect(await metres({})).toBeGreaterThan(usual.metres)
    expect(await metres({ to: '2026-07-13' })).toBeCloseTo(usual.metres, 6)
    expect(await metres({ from: '2026-07-15' })).toBeCloseTo(usual.metres, 6)
    expect(await metres({ from: '2026-07-14T11:00', to: '2026-07-14T13:00' })).toBeGreaterThan(usual.metres)
  })
  it('is named where nothing else joins two floors', async () => {
    const outages = ['Lift 03', 'Lift 04', 'Lift Library', 'Lift 09', 'Lift 05 Library East', 'Teaching Lab lift']
      .concat('Lift 10 West', 'Lift 10 East', 'Lift Agora Conference')
      .map((name) => lift(name))
    await expect(go('07-231', '03-3030', { outages }, { profile: 'nosteps' })).rejects.toThrow(
      /^There is no way open from 07-231 to 03-3030\. .*out of service\./,
    )
  })
  it('is known by the same name in the basement and in the network', () => {
    const names = new Set(worker.graph.t.filter((t) => t.k === 'elevator').map((t) => t.name))
    for (const { transfers } of lowerHalls)
      for (const { stairs, lift } of transfers) expect(stairs ?? names.has(lift!)).toBeTruthy()
  })
  it('leaves the other stairs or lift in the Sport Centre', () => {
    const out = (climb: object) => JSON.stringify(climb) === JSON.stringify({ lift: 'Lobby elevator' })
    const said = (lift: boolean, closed?: typeof out) =>
      facilityJourney('14', '14-142', '14-302', 'walk', lift, closed)
        .steps.map((s) => s.message)
        .join()
    expect(said(true)).toMatch(/lobby elevator/)
    expect(said(true, out)).not.toMatch(/lobby elevator/)
    expect(() => facilityJourney('14', '14-142', '14-302', 'nosteps', true, out)).toThrow(/out of service/)
  })
  it('is refused when it does not say which', () => {
    const file = (row: object) => checkOutages({ version: 1, outages: [{ id: 'a', name: 'Lift', ...row }] }).problems
    expect(file({ at: { lift: 'Lift 04' } })).toEqual([])
    expect(file({})[0].message).toMatch(/which lift/)
    expect(file({ at: { door: 4 } })[0].message).toMatch(/which lift/)
    expect(file({ at: { lift: 'Lift 04' }, from: '2026-02-02', to: '2026-02-01' })[0].message).toMatch(/ends before/)
  })
})

describe('a door closed for a while', () => {
  const door = (more: Partial<DoorRule>): DoorRule => ({
    id: 'd',
    name: 'the door by 03-3030',
    at: { link: '03-3030-doorway' },
    ...more,
  })
  const closed = { reason: 'a new floor', from: '2026-07-14', to: '2026-07-15' }
  it('is shut only then, and has its own hours before and after', () => {
    const week = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri'].map((d) => [d, [['07:00', '22:00']]]))
    const state = (rule: DoorRule, time: string) => doorState(rule, readCampusTime(time)!)
    expect(state(door({ closed }), '2026-07-13T23:59')).toMatchObject({ open: true })
    expect(state(door({ closed }), '2026-07-14T00:00')).toMatchObject({ open: false, why: 'closed' })
    expect(state(door({ closed }), '2026-07-16T00:00')).toEqual({ open: true })
    const both = door({ closed, hours: { week } as DoorRule['hours'] })
    expect(state(both, '2026-07-15T12:00')).toMatchObject({ why: 'closed', until: readCampusTime('2026-07-16T00:00') })
    expect(state(both, '2026-07-16T03:00')).toMatchObject({ open: false, why: 'locked' })
    expect(state(both, '2026-07-16T08:00').open).toBe(true)
  })
  it('is never gone through, and the trip says which door it was', async () => {
    const { links } = shippedRules
    const rules = { links, doors: [door({ closed })] }
    const round = await go('07-231', '03-3030', rules)
    expect(round.metres).toBeCloseTo((await go('07-231', '03-3030', {})).metres, 3)
    const why = await otherWay(ask('07-231', '03-3030', rules), round, signal)
    expect(why.longer).toBeGreaterThan(100)
    expect(why.because).toEqual([
      { kind: 'door', id: 'd', text: 'The door by 03-3030 is closed until the end of 15 July: a new floor.' },
    ])
    expect(
      (await otherWay(ask('07-231', '03-3030', { links }), await go('07-231', '03-3030', { links }), signal)).because,
    ).toEqual([])
  })
  it('says so when it is the only way', async () => {
    const doors = [{ id: 'x', name: 'the stair door', at: { door: 1877816 }, closed }]
    await expect(go('05-200', '08-423', { doors })).rejects.toThrow(
      'There is no way open from 05-200 to 08-423. The stair door is closed until the end of 15 July: a new floor.',
    )
  })
  it('is checked like the dates of an area', () => {
    const file = (row: object) => checkDoors({ version: 1, doors: [{ id: 'a', name: 'A', at: { room: '1' }, ...row }] })
    expect(file({ closed: {}, source: 'Facilities', checked: '2026-07-01' }).problems).toEqual([])
    expect(file({ closed: { from: '2026-02-02', to: '2026-02-01' } }).problems[0].message).toMatch(/ends before/)
    expect(file({ closed: { until: 'soon' } }).problems[0].message).toMatch(/"until" is not/)
    expect(file({}).problems[0].message).toMatch(/needs hours/)
  })
})
