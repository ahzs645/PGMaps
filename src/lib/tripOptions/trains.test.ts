import { describe, expect, it } from 'vitest'
import { carryWork } from './build'
import { recordBooking, setParty } from './edits'
import { readTripOptions, type TripOptions } from './model'
import { namePayers, paidByWords, payersOf, setPaidBy, tripPayments } from './payments'
import { tripBookings } from './receipt'
import { sampleTrip } from './sample'
import { hasTimes, hourOf, letterOf, sightsOn, stepWords, stopsOnWay, timeJourney } from './trains'

const DATE = '2030-01-02'
const place = (name: string, lng: number) => ({ name, at: [lng, 35], kind: 'station' })
/** Two rides with a change at B: every ten minutes, then every twenty. */
const railway = (): TripOptions =>
  readTripOptions({
    ...sampleTrip(),
    places: { a: place('A', 139), b: place('B', 139.1), c: place('C', 139.2) },
    journeys: [
      {
        from: 'a',
        to: 'c',
        minutes: 45,
        steps: [
          { mode: 'wait', label: 'Find the platform and board', minutes: 5 },
          { mode: 'ride', label: 'Red to B', line: 'Red', from: 'a', to: 'b', minutes: 10 },
          { mode: 'wait', label: 'Change to Blue', minutes: 10 },
          { mode: 'ride', label: 'Blue 7 to C · Car 2', line: 'Blue', from: 'b', to: 'c', minutes: 20 },
        ],
      },
    ],
    trains: {
      checked: DATE,
      words: ['Town', 'Blue 7'],
      rides: [
        {
          line: 'Red',
          from: 'a',
          to: 'b',
          platform: '2',
          days: [{ dates: [DATE], runs: [540, 550, 560, 570].map((dep) => [dep, dep + 10, 0, -1, -1]) }],
        },
        {
          line: 'Blue',
          from: 'b',
          to: 'c',
          days: [
            {
              dates: [DATE],
              runs: [
                [560, 580, 0, -1, -1],
                [580, 600, 0, 1, -1],
                [600, 620, 0, -1, -1],
                [1, 2],
              ],
            },
          ],
        },
      ],
    },
    sights: [
      {
        id: 'hill',
        name: 'Hill',
        at: [139.15, 35.2],
        rides: [{ line: 'Blue', from: 'b', to: 'c', after: 8, side: 'left' }],
      },
      {
        id: 'lake',
        name: 'Lake',
        at: [139.12, 35],
        rides: [{ line: 'Blue', from: 'b', to: 'c', after: 3, side: 'up' }],
      },
    ],
  })
const rides = (timed: ReturnType<typeof timeJourney>) => timed.flatMap(({ run }) => (run ? [run.dep] : []))

describe('trains by the clock', () => {
  const trip = railway()
  const [journey] = trip.journeys

  it('waits for the train that is planned, and says which ones are around it', () => {
    const timed = timeJourney(trip, journey, DATE, 535)
    expect(rides(timed)).toEqual([540, 580])
    expect(timed[1]).toMatchObject({ later: [{ dep: 550 }, { dep: 560 }, { dep: 570 }] })
    expect(timed[3]).toMatchObject({ to: 600, sooner: { dep: 560 }, later: [{ dep: 600 }] })
    expect(hasTimes(trip, journey, DATE)).toBe(true)
    expect(hasTimes(trip, journey, '2030-01-03')).toBe(false)
  })

  it('moves the connection when a train is missed or another is taken', () => {
    expect(rides(timeJourney(trip, journey, DATE, 535, { 1: 570 }))).toEqual([570, 600])
    expect(timeJourney(trip, journey, DATE, 535, { 1: 570 })[3].missed).toMatchObject({ dep: 580, name: 'Blue 7' })
    expect(rides(timeJourney(trip, journey, DATE, 535, { 3: 560 }))).toEqual([540, 560])
    // A pick that can no longer be reached is let go.
    expect(rides(timeJourney(trip, journey, DATE, 555, { 1: 540 }))).toEqual([560, 580])
    expect(timeJourney(trip, journey, DATE, 700).at(-1)).toMatchObject({ part: 1, over: true })
  })

  it('names stations and letters them as on the map', () => {
    expect(stopsOnWay(journey).map((_, index) => letterOf(index))).toEqual(['A', 'B', 'C'])
    expect(stepWords(trip, 0, 0).title).toBe('Board at A')
    expect(stepWords(trip, 0, 2).title).toBe('Change at B to Blue')
    expect(stepWords(trip, 0, 3)).toEqual({ title: 'Blue to C', detail: 'Blue 7 · Car 2' })
    expect(hourOf(1445)).toBe('00:05')
  })

  it('says what comes past the window, in order', () => {
    expect(sightsOn(trip, journey.steps[3]).map(({ id, side }) => [id, side])).toEqual([
      ['lake', undefined],
      ['hill', 'left'],
    ])
    expect(sightsOn(trip, journey.steps[1])).toEqual([])
  })
})

describe('who paid', () => {
  const me = { by: 'Test', at: '2030-01-01T10:00:00Z' }
  const start = setParty(sampleTrip(), [2, 2], me)
  const [line] = tripBookings(start).filter(({ kind }) => kind === 'stay')
  const booked = recordBooking(start, line.key, { price: 400, paid: 300 }, me)
  const pay = (by: Parameters<typeof setPaidBy>[2]) => setPaidBy(booked, [line.key], by, me)

  it('adds up what each paid and what makes it even', () => {
    expect(payersOf(booked)).toEqual(['You', 'Other couple'])
    const before = tripPayments(booked)
    expect(before.unsaid.keys).toContain(line.key)
    expect(tripPayments(pay(0)).owed).toEqual([{ from: 'Other couple', to: 'You', amount: 150 }])
    expect(tripPayments(pay('own')).owed).toEqual([])
    expect(tripPayments(pay([100, 200])).owed).toEqual([{ from: 'You', to: 'Other couple', amount: 50 }])
    expect(() => pay([300, 1])).toThrow(/Only/)
    expect(() => pay(2)).toThrow(/Nobody/)
  })

  it('takes names, and survives a file', () => {
    const named = namePayers(pay(1), ['Us', 'Ana and Ben'], me)
    const read = readTripOptions(JSON.parse(JSON.stringify(named)))
    expect(read.work.paidBy).toEqual({ [line.key]: 1 })
    expect(paidByWords(read, tripBookings(read).find(({ key }) => key === line.key)!)).toBe('Ana and Ben')
    // Nobody is left to be the second one.
    expect(tripPayments(setParty(read, 2, me)).payers).toHaveLength(1)
  })

  it('takes a booking of a newer file, and who paid for it, into the work kept here', () => {
    const file = setPaidBy(
      recordBooking(booked, line.key, { price: 500 }, { by: 'Ana', at: '2031-01-01' }),
      [line.key],
      1,
      me,
    )
    const { work } = carryWork(booked, file)
    expect([work.bookings[line.key].price, work.paidBy?.[line.key]]).toEqual([500, 1])
    // What was done here afterwards stands.
    const later = recordBooking(booked, line.key, { price: 450 }, { by: 'Test', at: '2032-01-01' })
    expect(carryWork(later, file).work.bookings[line.key].price).toBe(450)
  })
})
