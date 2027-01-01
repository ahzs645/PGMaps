import { readFileSync } from 'node:fs'
import { gunzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import type { Place } from './campus'
import { noRules } from './campusRules'
import { hallParts, hallPlace, hallPlaceByKey, hallSpots, isHallSpot } from './hallSpots'
import banks from './locker-banks.json'
import { planTrip } from './planTrip'
import { feetOf, planOf } from './routeGraph'
import { stepMap } from './stepMap'
import { campus, graph, room, view, worker } from './visitorNetwork.testing'

const map = stepMap(
  JSON.parse(
    new TextDecoder().decode(gunzipSync(new Uint8Array(readFileSync(new URL('./campus-stats.bin', import.meta.url))))),
  ),
)
const go = (from: Place, to: Place, profile: 'walk' | 'nosteps' = 'walk') =>
  planTrip(
    { view, campus, worker, from, to, profile, outside: false, rules: noRules, at: new Date('2026-07-14T19:00Z') },
    new AbortController().signal,
  )

describe('the spots in the hallway', () => {
  it('are one for every bank of lockers and one for the Good Earth Coffeehouse', () => {
    expect(hallSpots.map((spot) => spot.place).sort()).toEqual(
      ['07-228', ...banks.map(({ range }) => 'Lockers ' + range)].sort(),
    )
  })
  it('stand on open floor beside what they are in front of, in sight of the points they join', () => {
    for (const { place, floor, at, joins } of hallSpots) {
      const storey = map.storey(floor)
      expect(map.inside(storey, at), place).toBe(true)
      for (const join of joins) expect(map.sees(storey, at, join), place).toBe(true)
      expect(hallParts(graph, ['hall-' + place]).edges, place).toHaveLength(joins.length)
      const bank = banks.find(({ range }) => 'Lockers ' + range === place)
      if (bank) {
        const middle = [0, 1].map((i) => (bank.a[i] + bank.b[i]) / 2)
        expect(Math.hypot(at[0] - middle[0], at[1] - middle[1]), place).toBeCloseTo(0.85, 2)
      }
    }
  })
  it('are found by their key and by the name of the place', () => {
    expect(hallPlace('07-228')).toMatchObject({ key: 'hall-07-228', name: '07-228', floor: '1' })
    expect(hallPlaceByKey('hall-07-228')).toBe(hallPlace('07-228'))
    expect(isHallSpot('07-228')).toBe(false)
    expect(hallPlaceByKey('hall-07-229')).toBeUndefined()
  })
  it('go between feet and metres without loss', () => {
    const [x, z] = planOf(feetOf([12.3, -45.6]))
    expect(x).toBeCloseTo(12.3, 9)
    expect(z).toBeCloseTo(-45.6, 9)
  })
})

describe('a trip to one', () => {
  it('ends right in front of it, with or without stairs, and starts there too', async () => {
    const from = room('05-171')
    for (const { place, at } of hallSpots) {
      const to = hallPlace(place)!
      const trip = await go(from, to, 'nosteps')
      const end = trip.floors.stretches.at(-1)!.points.at(-1)!
      expect(Math.hypot(end[0] - at[0], end[1] - at[1]), place).toBeLessThan(0.02)
      expect(trip.steps.at(-1)!.message, place).toContain(place)
    }
    const back = await go(hallPlace('07-228')!, from)
    const start = back.floors.stretches[0].points[0]
    expect(Math.hypot(start[0] - hallSpots[0].at[0], start[1] - hallSpots[0].at[1])).toBeLessThan(0.02)
  }, 60_000)
  it('works between two of them', async () => {
    const trip = await go(hallPlace('Lockers 697–754')!, hallPlace('07-228')!)
    expect(trip.metres).toBeGreaterThan(20)
    expect(trip.metres).toBeLessThan(120)
  })
})
