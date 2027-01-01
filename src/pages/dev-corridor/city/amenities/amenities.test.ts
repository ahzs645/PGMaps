import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { pointInRings } from '@/lib/geo/pointInRing'
import { DEFAULT_VIEW, home, pathLength, toGeo, type Selection } from '../cityModel'
import { makeSearch, selectedLayer, isShown, focusOf } from '../features'
import { sharedView, startFrom } from '../position'
import { placeKeys, placeLayer, placeLabel } from '../placeLayers'
import type { CityData } from '../sceneData'
import { isAmenity, placeDetails, withAmenities, type AmenityKind, type AmenitySheet } from './index'
import { corridorJson } from '@/pages/dev-corridor/testing/corridorFile'

const city: CityData = corridorJson('city-8km/downtown.json')
const sheet: AmenitySheet = corridorJson('city-8km/amenities/places.json')
const { places, bikeways } = withAmenities(city, sheet)
const group = (type: AmenityKind) => places.filter(isAmenity).filter((p) => p.amenity === type)

describe('Prince George public places and active transportation', () => {
  it('finds hidden amenities and shares just the selected categories with a bike section', () => {
    const data = { ...city, places, bikeways }
    const search = makeSearch(data)
    const station = search('EV charging')[0]
    expect(selectedLayer(data, station)).toBe('charging')
    expect(isShown(data, DEFAULT_VIEW, station)).toBe(false)
    const view = { ...DEFAULT_VIEW, shown: { ...DEFAULT_VIEW.shown, places: false, charging: true, bikeways: true } }
    const cycle: Selection = { kind: 'bikeways', index: 2 }
    expect(search('cycling').some((s) => s.kind === 'bikeways')).toBe(true)
    for (const item of [station, cycle]) {
      expect(focusOf(data, item).every(Number.isFinite)).toBe(true)
      expect(isShown(data, view, item)).toBe(true)
      expect(startFrom(data, sharedView(data, home, view, item))).toEqual({ camera: home, view, selection: item })
    }
    expect(new Set(places.map(placeLayer))).toEqual(new Set(placeKeys))
  })
  it('preserves base selection indices and matches art and stop details without adding extra markers', () => {
    const original = places.slice(0, city.places.length).map((p) => ({
      name: isAmenity(p) && p.amenity === 'parkade' ? p.name.replace(/^Parking · /, '') : p.name,
      at: p.at,
      kind: p.kind,
    }))
    expect(original).toEqual(city.places)
    expect(places.length - city.places.length).toBe(147)
    expect(group('transit')).toHaveLength(283)
    expect(group('art')).toHaveLength(68)
    expect(group('art').find((p) => p.name === 'Tree Spirits')?.facts).toContainEqual(['Artist', 'Elmer Gunderson'])
    expect(group('transit')[0].facts).toContainEqual(['Stop ID', '180053'])
    expect(group('transit')[0].facts).toContainEqual(['Marked accessible', 'Unknown'])
    expect(placeDetails(city.places[0]).source).toBe('City public places')
  })
  it('shows the routes scheduled for each stop ID and flags the one large source discrepancy', () => {
    const stops = group('transit')
    const routes = stops.flatMap((p) => p.facts.map(([key]) => key).filter((k) => k.startsWith('Route ')))
    expect(routes).toHaveLength(424)
    expect(new Set(routes).size).toBe(15)
    const scheduled = stops.filter((p) => Object.fromEntries(p.facts).Schedule === '2026-12-29 to 2027-04-24')
    expect(scheduled).toHaveLength(280)
    const bay = stops.find((p) => p.name === 'Downtown Exchange Bay A')!
    expect(placeLabel(bay)).toBe('Bus stop · Routes 10, 15, 46, 47')
    expect(placeDetails(bay).rows).toContainEqual(['Route 10', 'Downtown/Spruceland'])
    expect(placeDetails(bay).source).toContain('BC Transit')
    expect(stops.filter((p) => Object.fromEntries(p.facts)['Location check']).map((p) => p.name)).toEqual([
      'Gorse at 15th',
      'N Nechako at Dever',
    ])
    const result = makeSearch({ ...city, places })('route 161')
    expect(result.some((s) => s.kind === 'places' && places[s.index].name === 'Downtown Exchange')).toBe(true)
  })
  it('matches the BC Transit extract by stop ID and shows the feed dates before the route list', () => {
    const schedule: {
      first: string
      last: string
      stops: Record<string, { routes: string[] }>
      names: Record<string, string>
      unserved: string[]
    } = JSON.parse(readFileSync(new URL('./transit-schedule.json', import.meta.url), 'utf8'))
    const stops = group('transit')
    const ids = stops.map((p) => Object.fromEntries(p.facts)['Stop ID'])
    expect(ids.sort()).toEqual([...Object.keys(schedule.stops), ...schedule.unserved].sort())
    expect(Object.keys(schedule.names)).toEqual('1 5 10 11 12 15 46 47 55 88 89 91 96 97 161'.split(' '))
    for (const stop of stops) {
      const id = Object.fromEntries(stop.facts)['Stop ID']
      if (schedule.unserved.includes(id)) {
        // Kept as the City maps it, and said to have no bus.
        expect(stop.facts[1]).toEqual(['Schedule', 'Not in the BC Transit timetable'])
        expect(stop.facts.some(([key]) => key.startsWith('Route '))).toBe(false)
        continue
      }
      expect(stop.facts[1]).toEqual(['Schedule', schedule.first + ' to ' + schedule.last])
      expect(stop.facts.filter(([key]) => key.startsWith('Route '))).toEqual(
        schedule.stops[id].routes.map((n) => ['Route ' + n, schedule.names[n]]),
      )
    }
    const gorse = stops.find((stop) => stop.name === 'Gorse at 15th')!
    expect(gorse.facts).toContainEqual(['Location check', 'Schedule point differs by 62 m'])
  })
  it('dates service in Prince George without removing the City marker after the schedule expires', () => {
    const stop = group('transit')[0]
    expect(placeDetails(stop, '2026-12-28').note).toContain('starts on 2026-12-29')
    for (const day of ['2026-12-29', '2027-01-03', '2027-04-24']) {
      expect(placeDetails(stop, day).note).toContain('Service varies by day')
    }
    const expired = placeDetails(stop, '2027-04-25')
    expect(expired.note).toContain('expired')
    expect(expired.rows).toEqual(placeDetails(stop).rows)
    expect(placeDetails(group('art')[0], '2027-04-25')).toEqual(placeDetails(group('art')[0]))
  })
  it('keeps parking separate from building picks, with lot labels inside the source polygons', () => {
    const data = { ...city, places, bikeways }
    const lots: { rings: number[][][] }[] = JSON.parse(
      readFileSync(new URL('./parking-lots.json', import.meta.url), 'utf8'),
    )
    expect(group('parkade')).toHaveLength(4)
    expect(group('parking')).toHaveLength(6)
    expect(places.filter((p) => placeLayer(p) === 'parking')).toHaveLength(10)
    for (const lot of group('parking')) {
      const [x, y] = toGeo(lot.at, city.origin)
      expect(lots.filter((row) => pointInRings(x, y, row.rings))).toHaveLength(1)
    }
    const search = makeSearch(data)
    const found = search('parking').filter((item) => item.kind === 'places' && selectedLayer(data, item) === 'parking')
    expect(found).toHaveLength(10)
    const plaza = found.find((item) => places[item.index].name === 'Parking · Plaza Parkade')!
    expect(isShown(data, DEFAULT_VIEW, plaza)).toBe(false)
    const view = { ...DEFAULT_VIEW, shown: { ...DEFAULT_VIEW.shown, parking: true } }
    expect(startFrom(data, sharedView(data, home, view, plaza)).selection).toEqual(plaza)
    const { rows } = placeDetails(places[plaza.index])
    expect(rows).toContainEqual(['Hourly', '$1.50'])
    expect(rows).toContainEqual(['Guide checked', '2026-12-29'])
    expect(group('parkade').find((p) => p.name.includes('George St'))?.facts).not.toContainEqual(['Hourly', '$1.50'])
  })
  it('keeps seasonal facility and private heritage caveats with the right sites', () => {
    expect(group('fountain')).toHaveLength(8)
    expect(group('fountain').some((p) => p.name.includes('Hammond'))).toBe(false)
    expect(group('washroom')).toHaveLength(13)
    expect(group('outhouse')).toHaveLength(9)
    expect(group('washroom').some((p) => p.facts.some(([k, v]) => k === 'Marked accessible' && v === 'Unknown'))).toBe(
      true,
    )
    expect(placeDetails(group('washroom')[0]).note).toContain('season')
    expect(group('heritage')).toHaveLength(11)
    const store = group('heritage').find((p) => p.name.includes('Liquor Store'))!
    expect(store.at).toEqual(city.addresses.find((a) => a.name === '1188 6th Ave')?.at)
    expect(placeDetails(store).rows).toContainEqual(['Site', 'South and west façades · Bylaw 4894'])
    expect(placeDetails(store).note).toContain('public access')
  })
  it('keeps public charging counts and station update dates separate from availability', () => {
    const charging = group('charging')
    expect(charging).toHaveLength(31)
    // Each station reports one kind of port. The other stays unknown rather than none.
    const ports = (key: string) => charging.map((p) => Object.fromEntries(p.facts)[key]).filter((n) => n !== 'Unknown')
    const [level2, fast] = ['Level 2 ports', 'DC fast ports'].map(ports)
    expect([level2.length, fast.length]).toEqual([24, 7])
    expect([level2, fast].map((list) => list.reduce((n, v) => n + Number(v), 0))).toEqual([46, 29])
    expect(placeDetails(charging[0]).note).toContain('availability')
    expect(placeDetails(charging[0]).rows).toContainEqual(['Inventory date', '2026-05-26'])
  })
  it('projects junctions to the scene and clips lanes, shoulders and existing connectors into separate pieces', () => {
    const signal = group('signal').find((p) => p.name.includes('Victoria St & 17th Ave'))!
    expect(group('signal')).toHaveLength(50)
    expect(signal.at).toEqual([-599.65, 841.23])
    expect(signal.facts).toEqual([])
    expect(bikeways).toHaveLength(81)
    expect(bikeways.filter((b) => b.kind === 'connector')).toHaveLength(2)
    expect(new Set(bikeways.map((b) => b.kind))).toEqual(new Set(['lane', 'shoulder', 'shared', 'connector']))
    expect(bikeways.reduce((length, b) => length + pathLength(b.path), 0)).toBeCloseTo(49785.79, 1)
    expect(bikeways.some((b) => b.path[0][0] === city.bounds[0])).toBe(true)
  })
  it('rejects a mismatched frame, bad place keys, unsupported fields, and invalid linework', () => {
    const first = sheet.places[0]
    const read = (patch: object) => () => withAmenities(city, { ...sheet, ...patch })
    expect(read({ asOf: '2001-01-01' })).toThrow(/do not match/)
    expect(read({ origin: [0, 0] })).toThrow(/do not match/)
    expect(read({ bounds: [-1, -1, 1, 1] })).toThrow(/do not match/)
    expect(read({ places: [{ ...first, at: [0, -5000] }] })).toThrow(/outside/)
    expect(read({ places: [{ ...first, amenity: 'transit' }] })).toThrow(/do not match/)
    expect(read({ places: [{ ...first, extra: true }] })).toThrow(/unknown/)
    expect(read({ places: [first, first] })).toThrow(/Duplicate/)
    expect(
      read({
        bikeways: [
          {
            kind: 'lane',
            path: [
              [0, 0],
              [0, 0],
            ],
          },
        ],
      }),
    ).toThrow(/Repeated/)
    expect(
      read({
        bikeways: [
          {
            kind: 'proposed',
            path: [
              [0, 0],
              [1, 0],
            ],
          },
        ],
      }),
    ).toThrow(/Bikeway type/)
  })
})
