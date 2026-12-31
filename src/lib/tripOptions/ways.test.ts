import { describe, expect, it } from 'vitest'
import { carryWork } from './build'
import { readTripOptions, TRIP_OPTIONS_FORMAT, TRIP_OPTIONS_VERSION, type TripOptions } from './model'
import { tripReceipt } from './receipt'
import { resolveTrip } from './resolve'
import { takeWay } from './ways'

const YOU = { by: 'You' }
const place = (name: string, lng: number) => ({ name, at: [lng, 35], kind: 'station' })
const ride = (line: string, minutes: number) => ({ mode: 'ride', label: line, line, minutes })
/** A day with one journey at nine, and a faster line for it. */
const trip = (): TripOptions =>
  readTripOptions({
    format: TRIP_OPTIONS_FORMAT,
    version: TRIP_OPTIONS_VERSION,
    title: 'Two lines',
    currency: 'JPY',
    party: 2,
    dayCount: 1,
    places: { a: place('A', 139), b: place('B', 139.1) },
    journeys: [
      { from: 'a', to: 'b', minutes: 60, fare: 500, steps: [ride('Slow', 60)] },
      {
        id: 'fast',
        from: 'a',
        to: 'b',
        minutes: 40,
        fare: 300,
        steps: [ride('Fast', 40)],
        costs: [{ category: 'Transport', label: 'Fast fare', amount: 600 }],
        replaces: ['Slow fare'],
      },
    ],
    calendar: [
      {
        plan: {
          needs: [],
          pick: { '': 0 },
          values: [
            {
              title: 'Out',
              timeline: [
                { from: '09:00', to: '09:30', kind: 'travel', label: 'Slow, first half' },
                { from: '09:30', to: '10:00', kind: 'travel', label: 'Slow, second half' },
                { from: '10:00', to: '12:00', kind: 'visit', label: 'B' },
              ],
              journeys: [{ journey: 0, depart: '09:00' }],
            },
          ],
        },
        costs: {
          day: {
            needs: [],
            pick: { '': 0 },
            values: [
              [
                { category: 'Transport', label: 'Slow fare', amount: 1000 },
                { category: 'Food', label: 'Lunch', amount: 2000 },
              ],
            ],
          },
        },
      },
    ],
  })
const between = { from: 'a', to: 'b' }

describe('another way in place of the planned one', () => {
  it('changes the hours, the journey and the fare of its day', () => {
    const now = resolveTrip(takeWay(trip(), between, 'fast', YOU))
    const [{ plan, costs }] = now.days
    expect(plan?.timeline.map(({ from, to, label }) => [from, to, label])).toEqual([
      ['09:00', '09:40', 'Fast to B'],
      ['09:40', '12:00', 'B'],
    ])
    expect(plan?.journeys).toEqual([{ journey: 1, depart: '09:00', planned: 0 }])
    expect(costs.map(({ label, amount }) => [label, amount]).sort()).toEqual([
      ['Fast fare', 600],
      ['Lunch', 2000],
    ])
    expect(tripReceipt(takeWay(trip(), between, 'fast', YOU)).total).toBe(2600)
  })

  it('goes back to exactly the planned day', () => {
    const planned = resolveTrip(trip())
    const back = takeWay(takeWay(trip(), between, 'fast', YOU), between, null, YOU)
    expect(resolveTrip(back).days).toEqual(planned.days)
    expect(back.work.ways).toBeUndefined()
  })

  it('refuses a way between other places, and ignores one that is gone', () => {
    expect(() => takeWay(trip(), { from: 'b', to: 'a' }, 'fast', YOU)).toThrow()
    const gone = trip()
    gone.work.ways = { 'a/b': 'closed' }
    expect(resolveTrip(gone).days).toEqual(resolveTrip(trip()).days)
  })

  it('is kept when it is saved, and when a newer file is opened', () => {
    const taken = takeWay(trip(), between, 'fast', YOU)
    expect(readTripOptions(JSON.parse(JSON.stringify(taken))).work.ways).toEqual({ 'a/b': 'fast' })
    expect(carryWork(taken, trip()).work.ways).toEqual({ 'a/b': 'fast' })
  })
})
