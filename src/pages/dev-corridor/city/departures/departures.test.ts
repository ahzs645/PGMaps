// @vitest-environment node
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { fromGeo } from '../cityModel'
import { checkedSchedule, nextDepartures, type Departure } from './index'
import { corridorJson } from '@/pages/dev-corridor/testing/corridorFile'

const raw = corridorJson('city-8km/departures/schedule.json')
const source: {
  sha256: string
  first: string
  last: string
  stops: Record<string, { lon: number; lat: number; routes: string[] }>
} = JSON.parse(readFileSync(new URL('../amenities/transit-schedule.json', import.meta.url), 'utf8'))
const schedule = checkedSchedule(raw)
const board = (id: string, at: string, limit?: number) => nextDepartures(schedule, id, Date.parse(at), limit)
const label = ({ time, route, headsign, approximate }: Departure) => [time, route, headsign, approximate]

describe('Prince George scheduled departures', () => {
  it('uses the same stops and BC Transit archive as the static route layer', () => {
    expect([raw.sha256, schedule.first, schedule.last]).toEqual([source.sha256, source.first, source.last])
    expect([...schedule.stops.keys()].sort()).toEqual(Object.keys(source.stops).sort())
    expect(schedule.stops.size).toBe(280)
    let total = 0,
      night = 0,
      estimates = 0
    for (const [id, rows] of schedule.stops) {
      for (const { minutes, route, approximate } of rows) {
        expect(source.stops[id].routes).toContain(route)
        total += minutes.length
        night += minutes.filter((m) => m >= 1440).length
        if (approximate) estimates += minutes.length
      }
    }
    expect([total, night, estimates]).toEqual([47702, 954, 42043])
  })

  it('uses the actual BC clock and the supplied headsign and timepoint at each call', () => {
    const now = new Date('2026-12-29T18:30:00Z')
    const bay = nextDepartures(schedule, '105002', now)
    expect(bay).toMatchObject({ status: 'ok', day: '2026-12-29', servesToday: true })
    expect(bay.departures.map(label)).toEqual([
      ['11:36', '15', 'UNBC', false],
      ['11:42', '47', 'Queensway - To Pine Centre', false],
      ['11:47', '10', 'Spruceland', false],
    ])
    expect(nextDepartures(schedule, '105282', +now, 1).departures.map(label)).toEqual([
      ['11:54', '88', 'Westgate', true],
    ])
    expect(board('105002', '2026-12-29T18:36:00Z', 1).departures[0].time).toBe('11:36')
    expect(board('105002', '2026-12-29T18:36:01Z', 1).departures[0].time).toBe('11:42')
  })

  it('follows the enumerated calendar including holiday service and overnight trips', () => {
    const midnight = board('105002', '2027-01-01T07:00:00Z')
    expect(midnight.day).toBe('2027-01-01')
    expect(midnight.departures.map((r) => [r.time, r.route, r.serviceDay])).toEqual([
      ['00:04', '46', '2026-12-31'],
      ['00:17', '10', '2026-12-31'],
      ['00:36', '15', '2026-12-31'],
    ])
    expect(board('105094', '2027-01-01T10:05:00Z', 1).departures[0]).toMatchObject({
      time: '03:05',
      serviceDay: '2026-12-31',
      route: '5',
      approximate: true,
    })
    expect(board('105002', '2027-03-14T09:00:00Z', 1).departures[0]).toMatchObject({
      time: '02:36',
      serviceDay: '2027-03-13',
      route: '15',
    })
    const routes = (date: string) => board('105028', date + 'T07:00:00Z', 200).departures.map((d) => d.route)
    expect(routes('2026-12-29')).not.toContain('12')
    expect(routes('2027-01-04')).toContain('12')
  })

  it('keeps the onward run at a stop shared with a simultaneous terminal call', () => {
    // Both #55 trips report 17:56 at 105001. The Downtown trip ends here.
    const { departures } = board('105001', '2026-12-30T00:56:00Z', 2)
    expect(departures.map(label)).toEqual([
      ['17:56', '55', 'Victoria - To Pine Centre', false],
      ['18:26', '55', 'Victoria - To Pine Centre', false],
    ])
  })

  it('separates no pickups, finished service, an unknown ID and times outside the feed', () => {
    expect(board('105033', '2027-01-03T07:00:00Z')).toMatchObject({ status: 'ok', servesToday: false, departures: [] })
    expect(board('105002', '2027-04-25T06:55:00Z')).toMatchObject({
      day: '2027-04-24',
      status: 'ok',
      servesToday: true,
      departures: [],
    })
    expect(board('missing', '2027-01-03T07:00:00Z')).toMatchObject({ status: 'unknown', departures: [] })
    expect(board('105002', '2026-12-29T06:59:59Z')).toMatchObject({ status: 'before', departures: [] })
    expect(board('105002', '2026-12-29T07:00:00Z').status).toBe('ok')
    // The final service day has 24:xx calls in the ZIP. Never advertise an April 25 pickup.
    expect(board('105002', '2027-04-25T07:00:00Z')).toMatchObject({ status: 'expired', departures: [] })
    expect(() => nextDepartures(schedule, '105002', NaN)).toThrow()
  })

  it('anchors each onward shape at the scheduled stop and keeps separated sections within the scene', () => {
    const paths = new Set<number[][][]>()
    const atEdge: string[] = []
    let worst = 0
    for (const [id, rows] of schedule.stops) {
      const { lon, lat } = source.stops[id]
      const [x, z] = fromGeo([lon, lat], raw.origin)
      // Two stops stand within a metre of the edge, so their path is only drawn where it comes back in.
      const onEdge = Math.max(Math.abs(x), Math.abs(z)) > 3999
      if (onEdge) atEdge.push(id)
      for (const ride of rows) {
        const [east, south] = ride.paths[0][0]
        if (!onEdge) worst = Math.max(worst, Math.hypot(x - east, z - south))
        paths.add(ride.paths)
      }
    }
    expect(worst).toBeLessThan(1)
    expect(atEdge.sort()).toEqual(['105338', '105339'])
    expect(paths.size).toBe(500)
    expect([...paths].filter((path) => path.length === 2)).toHaveLength(44)
    expect([...paths].flat(3).every((m) => Math.abs(m) <= 4000)).toBe(true)
    expect(gzipSync(JSON.stringify(raw.paths)).length).toBeLessThan(80_000)
  })

  it('rejects a stale frame, malformed calendar, bad pickup or off-scene geometry', () => {
    expect(() => checkedSchedule({ ...raw, origin: [0, 0] })).toThrow()
    expect(() => checkedSchedule({ ...raw, offset: -480 })).toThrow()
    expect(() => checkedSchedule({ ...raw, days: ['110x'] })).toThrow()
    expect(() =>
      checkedSchedule({
        ...raw,
        paths: [
          [
            [
              [0, 0],
              [4001, 0],
            ],
          ],
        ],
      }),
    ).toThrow()
    expect(() => checkedSchedule({ ...raw, stops: [raw.stops[0], raw.stops[0]] })).toThrow()
    for (const minutes of [[0, 0], [-1], [2880]]) {
      expect(() => checkedSchedule({ ...raw, stops: [['1', [[0, '5', null, true, 0, minutes]]]] })).toThrow()
    }
  })
})
