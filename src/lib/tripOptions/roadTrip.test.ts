import { describe, expect, it } from 'vitest'
import { drives } from '@/pages/dev-trip-options/mapContent'
import { addDecision, addOption, chooseOption } from './edits'
import { createTripOptions, readTripOptions, type TripOptions } from './model'
import { areasByHeading, guessMinutes, headingOf } from './places'
import { resolveTrip } from './resolve'
import { roadTripSample } from './roadTripSample'
import { checkDays, dayChoices } from './thingChecks'
import { addThings, planThing } from './thingEdits'
import { minutesOf } from './things'

const me = { by: 'Test' }
const trip = roadTripSample()
const goesOn = (from: TripOptions, id: string) =>
  dayChoices(from, id).flatMap(({ day, problems }) => (problems.length ? [] : [day + 1]))
const steps = (from: TripOptions, day: number) => resolveTrip(from).days[day - 1].plan?.timeline ?? []
const put = (from: TripOptions, id: string, day: number) => planThing(from, id, day - 1, me)

describe('a trip by car', () => {
  it('has the drive on every day that changes beds, and none on the others', () => {
    const { days } = resolveTrip(trip)
    expect(days.map(({ plan }) => plan?.timeline.some(({ label }) => label.startsWith('Drive to')) ?? false)).toEqual([
      false,
      true,
      false,
      true,
      false,
      true,
      true,
      false,
    ])
    expect(days[3].plan?.title).toBe('Clearwater to Jasper')
    // Nobody looked it up, so it says so. The road is about 3 h 20.
    expect(days[3].plan?.timeline[0].label).toMatch(/^Drive to Jasper, about /)
    expect(guessMinutes(trip, 190)).toBeGreaterThan(150)
    expect(guessMinutes(trip, 190)).toBeLessThan(230)
    expect(guessMinutes({ ...trip, byCar: undefined }, 190)).toBeGreaterThan(500)
  })

  it('offers a stop on the way on the day that passes it, or as a day out from a bed that is close', () => {
    expect(goesOn(trip, 'robson')).toEqual([4, 5])
    expect(dayChoices(trip, 'robson')[3]).toMatchObject({ detour: 0, change: 0 })
    expect(dayChoices(trip, 'robson')[4]).not.toHaveProperty('detour')
    expect(goesOn(trip, 'icefield')).toEqual([6])
    // It is past Golden: on the drive of the day after, or back and forth once you are there.
    expect(goesOn(trip, 'rogers')).toEqual([6, 7, 8])
    expect(dayChoices(trip, 'rogers').map(({ detour }) => detour)[5]).toBeUndefined()
    expect(dayChoices(trip, 'rogers')[6].detour).toBe(0)
    expect(dayChoices(trip, 'robson')[2].problems[0]).toBe(
      'Mount Robson viewpoint is a stop on the way, too far for a day out from Clearwater.',
    )
    expect(dayChoices(trip, 'robson')[1].problems[0]).toBe(
      'Mount Robson viewpoint is on the road from Clearwater to Jasper, not from Kamloops to Clearwater.',
    )
  })

  it('cuts the drive where the stop is, without going back', () => {
    const before = steps(trip, 4)
    const after = steps(put(trip, 'robson', 4), 4)
    const drive = (list: typeof after) =>
      list.reduce((n, { kind, from, to }) => n + (kind === 'travel' ? minutesOf(to) - minutesOf(from) : 0), 0)
    expect(after.map(({ kind }) => kind)).toEqual(['travel', 'visit', 'travel'])
    expect(drive(after)).toBe(drive(before))
    expect(minutesOf(before[0].to) % 5).toBe(0)
    expect(checkDays(put(trip, 'robson', 4)).map(({ text }) => text)).not.toContainEqual(
      expect.stringMatching(/Robson/),
    )
  })

  it('draws the drive through its stop on the map, and nothing for a trip not by car', () => {
    const with1 = put(trip, 'robson', 4)
    const now = resolveTrip(with1)
    const { lines, places } = drives(with1, now, [now.days[3]])
    expect(lines).toHaveLength(1)
    expect(lines[0].coordinates).toHaveLength(3)
    expect(places.map(({ name }) => name)).toEqual(['Clearwater', 'Mount Robson viewpoint', 'Jasper'])
    expect(drives({ ...with1, byCar: undefined }, now, now.days).lines).toEqual([])
  })

  it('takes several stops in the order of the road, whichever was added first', () => {
    const [falls] = [{ id: 'falls', title: 'Roadside falls', minutes: 30, onTheWay: true, at: [-117.8831, 52.6645] }]
    const both = put(put(addThings(trip, [falls], me).trip, 'icefield', 6), 'falls', 6)
    expect(steps(both, 6).flatMap(({ kind, label }) => (kind === 'visit' ? [label] : []))).toEqual([
      'Roadside falls',
      'Glacier tour',
    ])
  })

  it('adds the detour that somebody looked up, and no fare there and back', () => {
    const lake = { id: 'lake', title: 'Lake', minutes: 60, onTheWay: true, travel: { minutes: 20, fare: 5 }, rules: [] }
    const with1 = addThings(trip, [{ ...lake, at: [-117.2, 52.2] }], me).trip
    const choice = dayChoices(with1, 'lake')[5]
    expect(choice).toMatchObject({ problems: [], detour: 40, change: 0 })
  })

  it('knows where a stay added by hand is, so days out are checked against it', () => {
    const blank = createTripOptions({ title: 'Loop', dayCount: 3, byCar: true })
    const add = (from: TripOptions, title: string, day: number, area: string, at: [number, number]) => {
      const made = addDecision(from, { title, kind: 'stay', day, nights: 1, area, within: 'Island' }, me)
      const option = addOption(
        made.trip,
        made.decision.id,
        { title: `${title} inn`, at, costs: [{ category: 'Lodging', label: title, amount: 100 }] },
        me,
      )
      return chooseOption(option.trip, made.decision.id, option.option.id, me)
    }
    const loop = add(add(blank, 'First', 0, 'North', [-125, 50]), 'Second', 1, 'South', [-124, 49.2])
    expect(resolveTrip(loop).beds.map((bed) => bed?.area)).toEqual(['North', 'South', undefined])
    expect(headingOf(loop, 'North')).toBe('Island')
    expect(
      goesOn(addThings(loop, [{ id: 'pool', title: 'Pool', minutes: 60, areas: ['North'] }], me).trip, 'pool'),
    ).toEqual([1, 2])
  })

  it('puts areas under headings only when there are two to tell apart', () => {
    expect(areasByHeading(trip).map(({ heading, areas }) => [heading, areas.length])).toEqual([
      ['British Columbia', 4],
      ['Alberta', 1],
    ])
    expect(areasByHeading({ ...trip, areas: trip.areas?.slice(0, 2) })).toHaveLength(1)
    expect(readTripOptions(JSON.parse(JSON.stringify(trip)))).toEqual(trip)
  })
})
