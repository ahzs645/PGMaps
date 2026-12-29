import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { packVenue, withBearing, withDrawRoute } from '../../../../scripts/indoor-maps/pack-venue.mjs'
import type { CampusMapData } from '../campusJourney'
import { resumeInstruction } from '../instructionLink'
import { tripGuide } from '../tripGuide'
import { withClosures } from '../closureLink'
import { planTrip } from '../planTrip'
import { destination, readRoute } from '../routeLink'
import { shippedRules } from '../shippedRules'
import { readStatsPacket } from '../campusStats'
import { stepMap } from '../stepMap'
import { campus, failedWorker, room, view, worker } from '../visitorNetwork.testing'
import { drawnRoute, kioskVenue, type KioskView } from './kiosk'
import type { Venue } from './places'

const read = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))
const map = stepMap(
  readStatsPacket(new Uint8Array(readFileSync(new URL('../campus-stats.bin', import.meta.url))), campus.manifest),
  read('../route-obstacles.json'),
)
const venue = kioskVenue({ campus: campus as CampusMapData, worker, stepMap: map })
const { signal } = new AbortController()
const at = new Date('2027-01-12T20:00:00Z')
const lift = (name: string) => ({ id: 'x', name, at: { lift: name } })

describe('a kiosk trip', () => {
  const starts = ['07-207', '07-240', '05-136', '06-240', '07-109', '05-157']
  const ends = ['10-1310', '05-161', '04-235', '08-265', '03-3039', '06-370', '07-153', '09-1531', '07-148', '10-3013']

  it.each(starts)('from %s has the steps a phone counts, whichever way it is asked for', async (start) => {
    for (const end of ends) {
      const to = worker.graph.places.find((p) => p.n === end && p.d.length)
      if (!to || end === start) continue
      for (const avoidSteps of [false, true]) {
        const from = room(start).key
        const kiosk = await venue.plan({ view, from, to: to.key, avoidSteps, at }, signal).catch(() => undefined)
        if (!kiosk) continue
        const last = kiosk.steps.length - 1
        // What the phone does with the code: read it, then plan as the page plans.
        const saved = readRoute(campus as CampusMapData, new URL(kiosk.link(last)).search)!
        expect(saved.index).toBe(last)
        expect(saved.stepRef).toBeTruthy()
        const phone = await planTrip(
          {
            campus: campus as CampusMapData,
            view,
            from: saved.from,
            to: saved.to,
            profile: saved.profile,
            outside: saved.via,
            rules: shippedRules,
            at,
            worker,
            stepMap: map,
          },
          signal,
        )
        expect(kiosk.steps.map((s) => s.message)).toEqual(phone.steps.map((s) => s.message))
        expect(kiosk.metres).toBe(phone.metres)
        expect(resumeInstruction(tripGuide(phone.steps, phone.floors), saved.index, saved.stepRef)).toBe(last)
      }
    }
  })

  it('goes round a lift that is closed, and its link has the phone do the same', async () => {
    const ask = { view, from: room('07-207').key, to: room('10-3013').key, avoidSteps: true, at }
    const usual = await venue.plan(ask, signal)
    const lifts = [...new Set(worker.graph.t.filter((c) => c.k === 'elevator').map((c) => c.name))]
    const tried = await Promise.all(
      lifts.map(async (name) => ({ name, trip: await venue.plan({ ...ask, outages: [lift(name)] }, signal) })),
    )
    // Only the lift it rides makes another trip of it.
    const changed = tried.filter(({ trip }) => trip.metres !== usual.metres)
    expect(changed).toHaveLength(1)
    const [{ name, trip: round }] = changed
    expect(round.metres).toBeGreaterThan(usual.metres)

    const saved = readRoute(campus as CampusMapData, new URL(round.link(0)).search)!
    expect(saved.out).toEqual([{ lift: name }])
    const phone = await planTrip(
      {
        ...saved,
        campus: campus as CampusMapData,
        view,
        outside: false,
        at,
        worker,
        stepMap: map,
        rules: withClosures(shippedRules, saved.out),
      },
      signal,
    )
    expect(phone.steps.map((s) => s.message)).toEqual(round.steps.map((s) => s.message))
    expect(resumeInstruction(tripGuide(phone.steps, phone.floors), saved.index, saved.stepRef)).toBe(0)
    expect(usual.link(0)).not.toContain('out=')
  })

  it('cannot hand off an unchecked walk during a lift outage', async () => {
    const screen = kioskVenue({ campus, worker: failedWorker, stepMap: map })
    const ask = { view, from: room('10-2014').key, to: room('10-3012').key, avoidSteps: true, at }
    await expect(screen.plan({ ...ask, outages: [lift('Lift 10 West')] }, signal)).rejects.toThrow(
      'Cannot check indoor closures',
    )
    expect((await screen.plan(ask, signal)).metres).toBeCloseTo(46.6, 1)
  })

  it('says which closure leaves no way', async () => {
    const ask = { view, from: room('07-207').key, to: room('04-404').key, avoidSteps: true, at }
    await expect(venue.plan({ ...ask, outages: [lift('Lift 04')] }, signal)).rejects.toThrow(
      'Lift 04 is out of service',
    )
  })

  it('leaves out a closure that has ended, one that has not begun and one it cannot read', async () => {
    const ask = { view, from: room('07-207').key, to: room('04-404').key, avoidSteps: true, at }
    const usual = await venue.plan(ask, signal)
    const outages = [
      { ...lift('Lift 04'), to: '2027-01-11T08:00' },
      { ...lift('Lift 04'), id: 'y', from: '2027-02-01' },
      { id: 'z', name: 'Broken row' },
    ]
    const trip = await venue.plan({ ...ask, outages }, signal)
    expect(trip.steps).toEqual(usual.steps)
    expect(trip.link(0)).toBe(usual.link(0))
  })

  it('is drawn floor by floor by the visitor, one step for each it says', async () => {
    const show = vi.fn()
    const drawRoute = vi.fn<NonNullable<KioskView['drawRoute']>>(() => ({ show }))
    const trip = await venue.plan(
      { view: { ...view, drawRoute }, from: room('07-207').key, to: room('04-404').key, at },
      signal,
    )
    const [path, steps] = drawRoute.mock.calls[0]
    expect(path.nodes).toHaveLength(path.edges.length + 1)
    expect(steps).toHaveLength(trip.steps.length)
    // Nothing is drawn between two floors.
    expect(path.edges.filter((_, i) => i % 2).every(({ pointsFeet: [a, b] }) => a === b)).toBe(true)
    trip.show(2, { plan: true })
    expect(show).toHaveBeenCalledWith(2, { plan: true })
  })
  it('says which way it sets off', async () => {
    const plan = (from: string, to: string) =>
      venue.plan({ view, from: room(from).key, to: room(to).key, at }, signal).then((trip) => trip.sets)
    // Two rooms on one hallway, each toward the other.
    const [there, back] = [await plan('07-207', '05-136'), await plan('05-136', '07-207')]
    for (const sets of [there, back]) expect(sets).toBeGreaterThanOrEqual(0)
    expect(there).not.toBe(back)
  })
  it('has nothing to draw without a line', () => {
    expect(drawnRoute([], [])).toBeUndefined()
  })
})

describe('the venue package', () => {
  let packed: Awaited<ReturnType<typeof packVenue>>
  let files: Record<string, Uint8Array>
  let list: Venue
  beforeAll(async () => {
    packed = await packVenue()
    files = unzipSync(packed.bytes)
    list = JSON.parse(strFromU8(files['venue.json']))
  }, 60_000)

  it('is the same every time it is made', async () => {
    expect((await packVenue()).receipt.sha256).toBe(packed.receipt.sha256)
  }, 60_000)

  it('has every organization and mark, and no person', () => {
    const directory = read('../campus-directory.json')
    expect(list.places.filter((p) => p.id.startsWith('group/'))).toHaveLength(directory.groups.length)
    expect(list.places.filter((p) => p.id.startsWith('mark/'))).toHaveLength(read('../campus-marks.json').marks.length)
    expect(new Set(list.places.map((p) => p.id)).size).toBe(list.places.length)
    const text = strFromU8(files['venue.json'])
    for (const { slug } of directory.people) expect(text).not.toContain('people/' + slug)
  })

  it('gives only keys that directions know', () => {
    // The test's own directory has the network's rooms. The basements and facility rooms are found by the visitor.
    const keys = list.places
      .flatMap((p) => [p.walk, ...(p.others ?? []).map((o) => o.walk)])
      .filter((k) => k !== undefined)
    expect(keys.length).toBeGreaterThan(1500)
    const unknown = keys.filter((key) => !key.startsWith('lower-') && !destination(campus as CampusMapData, key))
    expect(unknown).toEqual([])
  })

  it('knows how the drawing lies on the ground', () => {
    // The six corners of the City's outline that place it say the same to a degree.
    expect(list.up).toBeGreaterThan(-10)
    expect(list.up).toBeLessThan(10)
  })

  it('says where the second counter of the coffee shop is', () => {
    const degrees = list.places.find((p) => p.id === 'group/degrees')!
    expect([degrees.rooms![0], degrees.others![0].rooms![0]].sort()).toEqual(['06-240', '10-1310'])
  })

  it('has a picture for every logo, and the notices', () => {
    for (const { logo } of list.places) if (logo) expect(files[packed.receipt.logos[logo].file]).toBeDefined()
    for (const name of ['NOTICE.txt', 'LICENSE-PGMaps', 'LICENSE-GeoToolkit'])
      expect(files[name].length).toBeGreaterThan(0)
  })

  it('adds drawRoute to the visitor once, and refuses one it does not know', () => {
    const text = strFromU8(files['campus.js'])
    expect(text.split('drawRoute(')).toHaveLength(2)
    expect(withDrawRoute(text)).toBe(text)
    expect(() => withDrawRoute('clearRoute(){}')).toThrow(/has changed/)
  })
  it('adds setBearing to the visitor once, and refuses one it does not know', () => {
    const text = strFromU8(files['campus.js'])
    expect(text.split('setBearing(e)')).toHaveLength(2)
    expect(text.split('setBearing:m.setBearing')).toHaveLength(2)
    expect(withBearing(text)).toBe(text)
    expect(() => withBearing('setPlan:m.setPlan,')).toThrow(/has changed/)
  })
})
