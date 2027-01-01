import { describe, expect, it } from 'vitest'
import { LINK_MAX_CHARS, readShareFile, readShareLink } from '../share/envelope'
import {
  MAX_DAY_STOPS,
  MAX_TRIP_DAYS,
  createStop,
  createTrip,
  dayDate,
  mergeTrips,
  readTrip,
  tripProgress,
  tripStops,
  type Trip,
} from './model'
import { tripAreas } from './areas'
import { MAX_TRIP_TILES, overviewAround, streetsAround } from './offline'
import { readTripPlace } from './place'
import { SiteTripError, fetchSiteTrip, isTripSiteAddress, tripSite } from './site'
import { readShareAsList, readSharedTrip, tripEnvelope, tripShareFile, tripShareLink } from './share'

const stop = (id: string, extra: Partial<Trip['days'][number]['stops'][number]> = {}) => ({
  id,
  name: 'Stop ' + id,
  at: [-122.75, 53.91] as [number, number],
  time: '',
  note: '',
  done: false,
  ...extra,
})
const trip = (days: Trip['days'], extra: Partial<Trip> = {}): Trip => ({
  id: 'trip1',
  name: 'Weekend',
  startDate: '2027-05-01',
  days,
  ...extra,
})
const two = trip([
  { id: 'd1', title: 'Museums', stops: [stop('a', { time: '09:30', note: 'Book ahead', done: true }), stop('b')] },
  { id: 'd2', title: '', stops: [stop('c', { at: null })] },
])

describe('readTrip', () => {
  it('returns a trip as it was written', () => {
    expect(readTrip(structuredClone(two))).toEqual({ trip: two, skipped: 0 })
  })

  it('cleans what it does not know instead of trusting it', () => {
    const read = readTrip({
      id: 'x1',
      name: 5,
      startDate: '2027-02-31',
      extra: true,
      days: [
        {
          id: 'd',
          stops: [
            { id: 'a', name: ' Park\u0007 ', at: [500, 2], time: '25:00', done: 'yes', script: '<b>' },
            { id: 'a', name: 'Same id' },
            { id: 'b' },
            null,
          ],
        },
        'nonsense',
      ],
    })!
    expect(read.skipped).toBe(3)
    expect(read.trip).toMatchObject({ name: '', startDate: '' })
    const [first, second] = tripStops(read.trip)
    expect(first).toEqual({ id: 'a', name: 'Park', at: null, time: '', note: '', done: false })
    expect(second.id).not.toBe('a')
    for (const bad of [null, [], {}, { id: 'x', days: [] }, { id: 'no spaces allowed', days: [{}] }])
      expect(readTrip(bad)).toBeNull()
  })

  it('holds the limits and counts what it left out', () => {
    const many = Array.from({ length: MAX_DAY_STOPS + 2 }, (_, i) => stop('s' + i))
    const days = Array.from({ length: MAX_TRIP_DAYS + 1 }, (_, i) => ({ id: 'd' + i, title: '', stops: i ? [] : many }))
    const read = readTrip(trip(days))!
    expect(read.trip.days).toHaveLength(MAX_TRIP_DAYS)
    expect(read.trip.days[0].stops).toHaveLength(MAX_DAY_STOPS)
    expect(read.skipped).toBe(3)
  })

  it('dates days across a month end and counts progress', () => {
    expect(dayDate({ startDate: '2027-02-27' }, 2)).toBe('2027-03-01')
    expect(dayDate({ startDate: '' }, 2)).toBe('')
    expect(tripProgress(two)).toEqual({ stops: 3, done: 1 })
  })
})

describe('mergeTrips', () => {
  const theirs = trip([
    {
      id: 'd1',
      title: 'Their title',
      stops: [stop('b', { done: true, note: 'Loved it', name: 'Renamed' }), stop('new1'), stop('a', { note: 'Other' })],
    },
    { id: 'd3', title: 'Extra', stops: [stop('new2')] },
  ])

  it('adds what is new and leaves mine as it is', () => {
    const { trip: merged, news } = mergeTrips(two, theirs)
    expect(news).toEqual({ added: 2, done: 1, leftOut: 0 })
    expect(merged.days.map((day) => day.stops.map((s) => s.id))).toEqual([['a', 'b', 'new1'], ['c'], ['new2']])
    expect(merged.days[0].title).toBe('Museums')
    expect(merged.days[0].stops[0]).toEqual(two.days[0].stops[0])
    expect(merged.days[0].stops[1]).toMatchObject({ name: 'Stop b', note: 'Loved it', done: true })
  })

  it('changes nothing the second time, and nothing with my own copy', () => {
    const once = mergeTrips(two, theirs).trip
    expect(mergeTrips(once, theirs)).toEqual({ trip: once, news: { added: 0, done: 0, leftOut: 0 } })
    expect(mergeTrips(two, two).trip).toEqual(two)
  })

  it('does not bring back a stop I moved to another day', () => {
    const moved = trip([
      { id: 'd1', title: '', stops: [stop('b')] },
      { id: 'd2', title: '', stops: [stop('c'), stop('a')] },
    ])
    expect(mergeTrips(moved, two).trip.days.map((day) => day.stops.map((s) => s.id))).toEqual([['b'], ['c', 'a']])
  })

  it('never passes the limits, and says what did not fit', () => {
    const full = trip([
      { id: 'd1', title: '', stops: Array.from({ length: MAX_DAY_STOPS - 1 }, (_, i) => stop('m' + i)) },
    ])
    const more = trip([{ id: 'd1', title: '', stops: [stop('x'), stop('y')] }])
    const { trip: merged, news } = mergeTrips(full, more)
    expect(news).toEqual({ added: 1, done: 0, leftOut: 1 })
    expect(readTrip(merged)?.skipped).toBe(0)
    const fullDays = trip(Array.from({ length: MAX_TRIP_DAYS }, (_, i) => ({ id: 'm' + i, title: '', stops: [] })))
    expect(mergeTrips(fullDays, more).news).toEqual({ added: 0, done: 0, leftOut: 2 })
  })
})

describe('the trip share', () => {
  // Written by hand in the documented shape, as a site outside PGMaps would. It must keep opening.
  const PINNED =
    'https://pgmaps.ahmadjalil.com/s#share=v1.eNpNjj0PgjAQhv-KuZmaArFoVx0c3BwNw0UuoRFaUg4NIfx32yZGctP7cc_dAm_QeQYvYxvQwN4MYujQQgYNMoJewMSgod6JmIbAYk_BOhuedw3OwRkZPV-Qo13IohJSCZknxjyCfvwgOIvosuEuEciyp7Tvhk0vylTcXrpi1wULOfTyQu1P1VGqrKz2B6VKVUdqKudSSxlPOxsk-4nWbMst_tzbZJ9tlC59fnc9fVrytLOEHtY6zPoFfplWYw'

  it('round-trips through a link and a file', () => {
    const link = tripShareLink(two)!
    expect(link.length).toBeLessThanOrEqual(LINK_MAX_CHARS)
    expect(readSharedTrip(readShareLink(link))).toEqual({ trip: two, skipped: 0 })
    const file = tripShareFile(two)
    expect(file.name).toBe('weekend.pgmaps.json')
    expect(readSharedTrip(readShareFile(file.text)).trip).toEqual(two)
  })

  it('opens a link sent earlier', () => {
    expect(readSharedTrip(readShareLink(PINNED)).trip).toEqual({
      id: 'demo-trip',
      name: 'City day',
      startDate: '2027-06-01',
      days: [
        {
          id: 'day-1',
          title: 'Centre',
          stops: [
            { id: 'stop-1', name: 'City Hall', at: [126.97806, 37.56636], time: '10:00', note: '', done: true },
            { id: 'stop-2', name: 'Lunch', at: null, time: '', note: 'Somewhere near', done: false },
          ],
        },
      ],
    })
  })

  it('offers the file when a trip is too long for a link', () => {
    let seed = 1
    const noise = () =>
      Array.from({ length: 60 }, () => ((seed = (seed * 48271) % 2147483647) % 36).toString(36)).join('')
    const long = trip(
      Array.from({ length: 10 }, (_, d) => ({
        id: 'd' + d,
        title: '',
        stops: Array.from({ length: 20 }, (_, s) => stop(`s${d}-${s}`, { note: noise() })),
      })),
    )
    expect(tripShareLink(long)).toBeNull()
    expect(readSharedTrip(readShareFile(tripShareFile(long).text)).trip).toEqual(long)
  })

  it('is refused by name when it is not a trip', () => {
    expect(() => readSharedTrip({ v: 1, kind: 'library-list', data: {} })).toThrow('This share is not a trip.')
    expect(() => readSharedTrip({ v: 1, kind: 'trip-plan', data: { id: 'x' } })).toThrow(/incomplete/)
  })

  it('reads as a list of places where there is no trip page', () => {
    const again = trip([...two.days, { id: 'd3', title: '', stops: [stop('a2', { name: 'Stop a', time: '18:00' })] }])
    const { list } = readShareAsList(tripEnvelope(again))
    expect(list).toMatchObject({ id: 'trip1', name: 'Weekend' })
    expect(list.description).toBe('2027-05-01 to 2027-05-03\n4 stops, 1 done\nDay 1: Museums')
    expect(list.items.map((item) => [item.kind, item.title, item.tags])).toEqual([
      ['waypoint', 'Stop a', ['day 1']],
      ['waypoint', 'Stop b', ['day 1']],
      ['note', 'Stop c', ['day 2']],
    ])
    expect(list.items[0].notes).toBe('Day 1 · 09:30 · done\nBook ahead\nDay 3 · 18:00')
  })

  it('makes new trips and stops that read back unchanged', () => {
    const made = createTrip('  New   trip ')
    made.days[0].stops.push(createStop('Park', [-122.7512345, 53.9098765]))
    expect(readTrip(made)).toEqual({ trip: made, skipped: 0 })
    expect(made.days[0].stops[0].at).toEqual([-122.75123, 53.90988])
  })
})

describe('readTripPlace', () => {
  const at = (text: string) => {
    const typed = readTripPlace(text)
    return typed.kind === 'point' ? [typed.place.lat, typed.place.lng, typed.place.name] : typed.kind
  }
  it('reads a coordinate anywhere on Earth', () => {
    expect(at('37.56636, 126.97806')).toEqual([37.56636, 126.97806, '37.56636, 126.97806'])
    expect(at('-33.8568 151.2153')?.slice(0, 2)).toEqual([-33.8568, 151.2153])
    expect(at('126.97806, 37.56636')).toBe('wrong')
  })
  it('reads the pin of a Google Maps link before the middle of its view', () => {
    const link =
      'https://www.google.com/maps/place/Seoul+City+Hall/@37.5,126.9,17z/data=!3m1!4b1!4m6!3d37.56636!4d126.97806'
    expect(at(link)).toEqual([37.56636, 126.97806, 'Seoul City Hall'])
    expect(at('https://www.google.com/maps/@49.2827,-123.1207,14z')?.slice(0, 2)).toEqual([49.2827, -123.1207])
    expect(at('https://www.google.com/maps/search/?api=1&query=49.2827%2C-123.1207')?.slice(0, 2)).toEqual([
      49.2827, -123.1207,
    ])
    expect(at('https://maps.app.goo.gl/abc')).toBe('wrong')
  })
  it('leaves UTM points and names to the Go to box', () => {
    expect(at('10 516437 5974032')?.[0]).toBeCloseTo(53.915, 1)
    expect(at('Fort George Park')).toBe('name')
  })
})

describe('streetsAround', () => {
  it('keeps the ground round each stop, not the land between', () => {
    const one = streetsAround([[126.978, 37.566]])!
    const far = streetsAround([
      [126.978, 37.566],
      [129.075, 35.18],
    ])!
    expect(one.detail).toBe(14)
    expect(far.detail).toBe(14)
    // Two cities 300 km apart cost about two of one: a rectangle round both would be thousands.
    expect(far.tiles).toBeLessThan(one.tiles * 3)
    expect(far.polygon.coordinates).toHaveLength(2)
  })

  it('takes less ground, then less detail, to stay under the limit, and says when it cannot', () => {
    const grid = (count: number, step: number) =>
      Array.from({ length: count }, (_, i): [number, number] => [100 + (i % 20) * step, 30 + Math.floor(i / 20) * step])
    const near = streetsAround(grid(60, 0.03))!
    expect(near.tiles).toBeLessThanOrEqual(MAX_TRIP_TILES)
    expect(streetsAround(grid(1000, 1))).toBeNull()
    expect(streetsAround([])).toBeNull()
    expect(
      streetsAround([
        [-179, 0],
        [179, 0],
      ]),
    ).toBeNull()
  })
})

describe('overviewAround', () => {
  it('covers wider ground than the streets for a few tiles, unless the stops span too much', () => {
    const wide = overviewAround([126.9, 34.8, 128.7, 37.7])!
    expect(wide.bounds[0]).toBeLessThan(126)
    expect(wide.tiles).toBeLessThan(40)
    expect(overviewAround([-120, 10, 30, 60])).toBeNull()
  })
})

describe('tripSite', () => {
  it('reads a plain address and asks for its file over HTTPS', () => {
    expect(tripSite(' trip.example.com ')).toEqual({
      host: 'trip.example.com',
      file: 'https://trip.example.com/trip.pgmaps.json',
      handoff: 'http://trip.example.com/#pgmaps',
    })
    expect(tripSite('https://example.com/seoul')).toMatchObject({
      file: 'https://example.com/seoul/trip.pgmaps.json',
      handoff: 'https://example.com/seoul/#pgmaps',
    })
    expect(isTripSiteAddress('http://example.com')).toBe(true)
    expect(isTripSiteAddress('https://example.com/seoul')).toBe(false)
  })

  it('leaves files, shares, private addresses and anything else alone', () => {
    for (const text of [
      '',
      'my trip',
      'localhost',
      '192.168.1.4',
      'https://10.0.0.1/',
      'https://example.com:8080/',
      'https://user:pass@example.com/',
      'https://example.com/map.zip',
      'https://example.com/?file=a',
      'javascript:alert(1)',
      tripShareLink(two)!,
    ])
      expect(tripSite(text), text).toBeNull()
  })

  it('takes only a trip from the site', async () => {
    const site = tripSite('example.com')!
    const answer = (body: string, status = 200) =>
      fetchSiteTrip(site, (async () => new Response(body, { status })) as typeof fetch)
    expect(readSharedTrip(await answer(tripShareFile(two).text)).trip).toEqual(two)
    await expect(answer('<!doctype html>')).rejects.toBeInstanceOf(SiteTripError)
    await expect(answer('{}', 404)).rejects.toThrow('Could not read a trip from example.com.')
    await expect(answer('{"v":1,"kind":"library-list","data":{}}')).rejects.toBeInstanceOf(SiteTripError)
  })
})

describe('tripAreas', () => {
  const at = (name: string, lng: number, lat: number) => stop(name, { name, at: [lng, lat] })
  const of = (...stops: Trip['days'][number]['stops']) => tripAreas(trip([{ id: 'd1', title: '', stops }]))

  it('puts stops near each other together, called by the middle one, in the order of the trip', () => {
    const seoul = [at('Palace', 126.97, 37.57), at('Market', 126.98, 37.56), at('Tower', 127.1, 37.51)]
    const nowhere = stop('Somewhere', { at: null })
    expect(of(seoul[0], at('Luge', 128.67, 34.8), seoul[1], seoul[2], nowhere)).toEqual([
      { name: 'Market', stops: ['Palace', 'Market', 'Tower'] },
      { name: 'Luge', stops: ['Luge'] },
    ])
  })

  it('makes one area of two that a later stop joins', () => {
    const areas = of(at('West', 0, 0), at('Far', 9, 9), at('East', 0.6, 0), at('Between', 0.3, 0))
    expect(areas.map(({ stops }) => stops)).toEqual([['West', 'East', 'Between'], ['Far']])
  })
})
