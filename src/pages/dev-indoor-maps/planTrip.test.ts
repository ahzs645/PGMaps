import { describe, expect, it } from 'vitest'
import { insideMetres, isInside } from './areaShape'
import type { Destination } from './campusJourney'
import { entranceCandidates } from './entrances'
import { floorOf, lineOf } from './routeGraph'
import { checkRules, noRules, type CampusRules, type ClosedArea, type DoorRule } from './campusRules'
import { doorNotice, linksThatDoNotFit, planTrip, type TripRequest } from './planTrip'
import { readCampusTime } from './openHours'
import { campus, failedWorker, graph, room, view, worker } from './visitorNetwork.testing'
import links from './link-edits.json'
import doors from './door-hours.json'
import areas from './closed-areas.json'
import type { XY } from './walking'

const shipped = checkRules({ links, doors, areas })
const at = readCampusTime('2026-07-14T06:00')!
const go = (from: Destination, to: Destination, rules: Partial<CampusRules> = {}, more: Partial<TripRequest> = {}) =>
  planTrip(
    { view, campus, worker, from, to, profile: 'walk', outside: false, at, rules: { ...noRules, ...rules }, ...more },
    new AbortController().signal,
  )
const words = (trip: { steps: { message: string }[] }) => trip.steps.map((s) => s.message)
const box = (x: number, z: number, r: number): [number, number][] => [
  [x - r, z - r],
  [x + r, z - r],
  [x + r, z + r],
  [x - r, z + r],
]
const area = (more: Partial<ClosedArea>): ClosedArea => ({
  id: 'works',
  name: 'the lift hall works',
  floor: '4',
  mode: 'closed',
  ring: box(57.4, 129.5, 0.3),
  ...more,
})
const middle = ({ overview }: { overview?: { drawnWalks: { points: XY[] }[] } }) => {
  const { points } = overview!.drawnWalks[0]
  return points[Math.floor(points.length / 2)]
}
const linkDoor = (more: Partial<DoorRule>): DoorRule => ({
  id: 'd',
  name: 'the door by 03-3030',
  at: { link: '03-3030-doorway' },
  ...more,
})
const weekdays = { week: Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri'].map((d) => [d, [['07:00', '22:00']]])) }
const open = weekdays as NonNullable<DoorRule['hours']>
const { links: added } = shipped.rules
const [from, to] = [room('07-231'), room('03-3030')]

describe('the files that are shipped', () => {
  it('are good, and no door hours or blocked areas are made up', () => {
    expect(shipped.problems).toEqual({ links: [], doors: [], areas: [], outages: [] })
    expect(doors.doors).toEqual([])
    // The fences are really there, and a path only goes in through a gate: they only show as fences.
    expect(areas.areas.map(({ id, fence }) => [id, !!fence])).toEqual([
      ['lot-c-yard', true],
      ['lot-c-north-yard', true],
      ['childcare-yard-north', true],
      ['childcare-yard-south', true],
      ['childcare-west-fence', true],
      ['childcare-west-low-fence', true],
      ['storage-yard', true],
      ['residence-lot-fence', true],
      ['residence-lot-low-fence-west', true],
      ['residence-lot-low-fence-middle', true],
      ['residence-lot-low-fence-east', true],
      ['garden-shed-yard', true],
      ['lab-yard-west', true],
      ['lab-yard-east', true],
      ['community-garden-fence', true],
      ['compost-garden-fence', true],
    ])
    expect(linksThatDoNotFit(worker, shipped.rules)).toEqual([])
  })
})

describe('when access checks are unavailable', () => {
  it('keeps an unverified hallway out of a route, including a transfer between outdoor points', async () => {
    const closure = { doors: [linkDoor({ access: 'emergency' })], links: added }
    for (const check of [undefined, failedWorker]) {
      await expect(go(from, to, closure, { worker: check })).rejects.toThrow('Cannot check indoor closures')
      await expect(go(from, to, { areas: [area({})] }, { worker: check })).rejects.toThrow(
        'Cannot check indoor closures',
      )
      const { anchor } = campus.network
      await expect(go(anchor('P01'), anchor('L16'), closure, { worker: check, outside: true })).rejects.toThrow(
        'Cannot check indoor closures',
      )
      expect(
        (await go(anchor('P01'), anchor('L12'), closure, { worker: check, outside: true })).metres,
      ).toBeGreaterThan(0)
    }
  })
  it('still permits the original route when a closure has expired', async () => {
    const rules = { areas: [area({ to: '2026-07-13' })] }
    const direct = await go(from, to)
    for (const check of [undefined, failedWorker])
      expect((await go(from, to, rules, { worker: check })).metres).toBe(direct.metres)
  })
})

describe('an added link', () => {
  it('goes through the doorway by 03-3030 both ways, with or without stairs', async () => {
    for (const profile of ['walk', 'nosteps'] as const)
      for (const [a, b] of [
        [from, to],
        [to, from],
      ]) {
        const before = await go(a, b, {}, { profile })
        const after = await go(a, b, { links: added }, { profile })
        expect(before.metres - after.metres).toBeGreaterThan(100)
        const line = after.floors.stretches.find((s) => s.storey === '4')!.points
        for (const end of [added[0].from, added[0].to])
          expect(Math.min(...line.map((p) => Math.hypot(p[0] - end[0], p[1] - end[1])))).toBeLessThan(0.01)
        const lengths = after.steps.reduce((sum, s) => sum + (s.metres ?? 0), 0)
        expect(lengths).toBeCloseTo(after.metres, 1)
        expect(after.notices).toEqual([])
      }
  })
  it('leaves a trip that does not use it word for word as it was', async () => {
    const plain = await go(room('08-423'), room('04-246'))
    const again = await go(room('08-423'), room('04-246'), { links: added })
    expect([words(again), again.metres, again.warnings]).toEqual([words(plain), plain.metres, plain.warnings])
  })
  it('says so when it does not fit the network', () => {
    const wrong = { ...added[0], from: [56, 129] as XY }
    expect(linksThatDoNotFit(worker, { ...noRules, links: [wrong] })).toMatchObject([{ item: 0, id: wrong.id }])
  })
})

describe('a door that is shut', () => {
  it('is gone round, whatever the way round costs', async () => {
    const shut = await go(from, to, { links: added, doors: [linkDoor({ hours: open })] })
    expect(shut.metres).toBeCloseTo((await go(from, to)).metres, 3)
    expect(shut.notices).toEqual([])
    const day = readCampusTime('2026-07-14T12:00')
    const through = await go(from, to, { links: added, doors: [linkDoor({ hours: open })] }, { at: day })
    expect(through.metres).toBeLessThan(shut.metres - 100)
    expect(through.notices).toEqual([])
  })
  it('gets a note when it is about to lock', async () => {
    const late = readCampusTime('2026-07-14T21:40')
    const trip = await go(from, to, { links: added, doors: [linkDoor({ hours: open })] }, { at: late })
    expect(trip.notices).toEqual([{ tone: 'info', text: 'The door by 03-3030 locks at 22:00.' }])
    expect(doorNotice(linkDoor({ hours: open, access: 'fob' }), late!)?.text).toBe(
      'The door by 03-3030 needs a fob from 22:00.',
    )
  })
  it('is used with a warning where nothing else joins two places', async () => {
    // A door that is the only way to one stop.
    const rule = (more: Partial<DoorRule>): DoorRule => ({
      id: 's',
      name: 'the stair door',
      at: { door: 1908600 },
      ...more,
    })
    const [a, b] = [room('05-305'), room('08-423')]
    const plain = await go(a, b)
    const locked = await go(a, b, { doors: [rule({ hours: open })] })
    // The door only counts as far while ways are compared. What is said is the walk's own length.
    expect([locked.metres, words(locked)]).toEqual([plain.metres, words(plain)])
    expect(locked.notices).toEqual([
      {
        tone: 'warning',
        text: 'The stair door is locked until 7:00. There is no other way, so this trip goes through it.',
      },
    ])
    const fob = await go(a, b, { doors: [rule({ access: 'fob' })] })
    expect(fob.notices[0].text).toMatch(/^The stair door needs a fob\. There is no other way/)
    await expect(go(a, b, { doors: [rule({ access: 'emergency' })] })).rejects.toThrow()
  })
  it('names a way outside when one goes round it', async () => {
    const doors: DoorRule[] = [{ id: 'n', name: 'the hall door', at: { door: 894065 }, access: 'locked' }]
    const { notices } = await go(room('05-185'), room('08-423'), { doors })
    expect(notices[0].text).toMatch(/^The hall door is locked\. There is a walk outside/)
  })
  it('can be the room at either end', async () => {
    const doors: DoorRule[] = [{ id: 'r', name: '03-3030', at: { room: '03-3030' }, hours: open }]
    expect((await go(from, to, { doors })).notices).toEqual([
      { tone: 'warning', text: '03-3030 is locked until 7:00.' },
    ])
  })
  it('can be an entrance from outside', async () => {
    const stop = campus.network.anchor('P01')
    const way = (trip: Awaited<ReturnType<typeof go>>) => trip.steps.find((s) => s.crossing)!.crossing!.room
    const first = await go(stop, to, {}, { outside: true })
    const doors: DoorRule[] = [{ id: 'e', name: 'entrance ' + way(first), at: { entrance: way(first) }, hours: open }]
    const round = await go(stop, to, { doors }, { outside: true })
    expect(way(round)).not.toBe(way(first))
    expect(round.metres).toBeGreaterThan(first.metres)
    // With every entrance locked, the one that is nearest is used and said to be locked.
    const all = [...new Set(entranceCandidates(campus.network).map((e) => e.room))].map(
      (number): DoorRule => ({ id: number, name: 'entrance ' + number, at: { entrance: number }, hours: open }),
    )
    const last = await go(stop, to, { doors: all }, { outside: true })
    expect([way(last), last.metres]).toEqual([way(first), first.metres])
    expect(last.notices[0].text).toMatch(/^Entrance 03-1052 is locked until 7:00/)
  })
})

describe('a blocked area', () => {
  it('stops a way that only crosses it, with both of its ends outside', async () => {
    expect(insideMetres([added[0].from, added[0].to], area({}).ring)).toBeGreaterThan(0)
    expect([added[0].from, added[0].to].some((p) => isInside(p, area({}).ring))).toBe(false)
    const round = await go(from, to, { links: added, areas: [area({})] })
    expect(round.metres).toBeCloseTo((await go(from, to)).metres, 3)
    // The same place on another floor is not in the way.
    const above = await go(from, to, { links: added, areas: [area({ floor: '3' })] })
    expect(above.metres).toBeLessThan(round.metres - 100)
  })
  it('is only there between its dates and within its hours', async () => {
    const metres = async (more: Partial<ClosedArea>, time: string) =>
      (await go(from, to, { links: added, areas: [area(more)] }, { at: readCampusTime(time) })).metres
    const long = await metres({}, '2026-07-14T06:00')
    const dates = { from: '2026-07-14', to: '2026-07-15' }
    for (const [time, on] of [
      ['2026-07-13T23:59', false],
      ['2026-07-14T00:00', true],
      ['2026-07-15T23:59', true],
      ['2026-07-16T00:00', false],
    ] as const)
      expect((await metres(dates, time)) === long, time).toBe(on)
    const times = { from: '2026-07-14T08:00', to: '2026-07-14T10:00' }
    for (const [time, on] of [
      ['2026-07-14T07:59', false],
      ['2026-07-14T08:00', true],
      ['2026-07-14T10:00', false],
    ] as const)
      expect((await metres(times, time)) === long, time).toBe(on)
    expect((await metres({ hours: open }, '2026-07-14T12:00')) === long).toBe(true)
    expect((await metres({ hours: open }, '2026-07-18T12:00')) === long).toBe(false)
  })
  it('is gone through when it is only to be avoided and the way round is long', async () => {
    const plain = await go(from, to, { links: added })
    const avoid = area({ mode: 'avoid', reason: 'wet paint' })
    const through = await go(from, to, { links: added, areas: [avoid] })
    expect(through.metres).toBeCloseTo(plain.metres, 6)
    expect(through.notices).toEqual([
      {
        tone: 'info',
        text: 'This trip goes through an area to avoid. The lift hall works is best avoided: wet paint.',
      },
    ])
  })
  it('is gone round when it is to be avoided and the way round is short', async () => {
    // An area round the middle of one of two ways that are nearly as long.
    const stop = campus.network.anchor('P01')
    const goal = campus.network.anchor('L18')
    const plain = await go(stop, goal)
    const [x, y] = middle(plain)
    const works = (mode: ClosedArea['mode']) =>
      area({ floor: 'outdoors', mode, ring: box(0, 0, 0.00004).map(([a, b]): XY => [x + a * 1.7, y + b]) })
    const shut = await go(stop, goal, { areas: [works('closed')] })
    expect(shut.metres).toBeGreaterThan(plain.metres)
    const inside = (trip: typeof plain) =>
      trip.overview!.drawnWalks.reduce((sum, w) => sum + insideMetres(w.points, works('closed').ring), 0)
    expect(inside(plain)).toBeGreaterThan(0)
    expect(inside(shut)).toBe(0)
    const avoided = await go(stop, goal, { areas: [works('avoid')] })
    const round = shut.metres - plain.metres
    // Gone round only where that is no longer than what it saves.
    if (inside(avoided)) expect(avoided.notices[0].text).toMatch(/area to avoid/)
    else expect(avoided.metres - plain.metres).toBeCloseTo(round, 6)
  })
  it('says so at once when a trip starts or ends in it', async () => {
    const here = area({ ring: box(...to.local, 1), reason: 'new carpet', to: '2026-07-20' })
    const message =
      '03-3030 is inside a closed area. The lift hall works is closed until the end of 20 July: new carpet. Choose another place.'
    await expect(go(from, to, { areas: [here] })).rejects.toThrow(message)
    await expect(go(to, from, { areas: [here] })).rejects.toThrow(message)
    const stop = campus.network.anchor('L18')
    const outside = area({ floor: 'outdoors', ring: box(...stop.coordinate, 0.0001) })
    await expect(go(stop, to, { areas: [outside] }, { outside: true })).rejects.toThrow(/inside a closed area/)
  })
  it('is named when nothing else joins two places, and never crossed', async () => {
    const door = graph.e.find((e) => e.door === 1877816)!
    const [[ax, az], [bx, bz]] = lineOf(graph, door)
    const works = area({
      name: 'the stair works',
      floor: floorOf(graph, door.a),
      ring: box((ax + bx) / 2, (az + bz) / 2, Math.hypot(ax - bx, az - bz) / 6),
    })
    await expect(go(room('05-200'), room('08-423'), { areas: [works] })).rejects.toThrow(
      'There is no way open from 05-200 to 08-423. The stair works is closed.',
    )
  })
  it('shuts an entrance whose way in it covers, on a trip inside and out', async () => {
    const stop = campus.network.anchor('P01')
    const first = await go(stop, to, {}, { outside: true })
    const { points } = first.overview!.approaches[0]
    const [a, b] = points
    const works = area({ floor: 'outdoors', ring: box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0.000005) })
    const round = await go(stop, to, { areas: [works] }, { outside: true })
    const way = (trip: typeof first) => trip.steps.find((s) => s.crossing)!.crossing!.room
    expect(way(round)).not.toBe(way(first))
    // And one indoors on the same trip.
    const both = await go(stop, to, { areas: [works, area({})], links: added }, { outside: true })
    for (const { storey, points } of both.floors.stretches)
      if (storey === '4') expect(insideMetres(points, area({}).ring)).toBe(0)
  })
})
