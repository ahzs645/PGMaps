import { readFileSync } from 'node:fs'
import { strToU8, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { ageGroups, align, canueSeries, dailyCounts, matches } from '@/lib/mapApps/insights'
import type { Place } from '@/lib/mapApps/places'
import { sampleTrail, elevation } from '../src/tools/terrain'
import { parseSchedule, serviceTime, timeText, loadSchedule } from '../src/tools/schedule'
import { hourlyValues, windowed, history, stationPath } from '../src/tools/stationData'
import { chapters } from '../src/tools/story'
import { reader, type Reader } from '../src/maps/source'
import { readDataset } from '../src/maps/datasets'

const base: Place = { title: 'A', layer: 'Test', detail: [] }
it('retains zero, no-data months and independent ozone channels', () => {
  const measures = canueSeries({ aqfpm_01__pm25_jan_23: 0, aqozn_8h__o3_8h_feb_23: 12, aqozn_mn__o3_mn_dec_23: 7 })
  expect(measures[0].values.slice(0, 2)).toEqual([0, null])
  expect(measures[1].values[1]).toBe(12)
  expect(measures[2].values[11]).toBe(7)
})
it('compares basins by report date even with different periods', () => {
  expect(
    align(
      [
        ['2025-06-14', 2],
        ['2025-06-01', 0],
      ],
      [
        ['2025-06-08', 3],
        ['2025-06-14', null],
      ],
    ),
  ).toEqual({
    dates: ['2025-06-01', '2025-06-08', '2025-06-14'],
    first: [0, null, 2],
    second: [null, 3, null],
  })
})
it('counts calendar days and includes both endpoints when filtering categories', () => {
  const rows = ['2026-02-28', '2026-03-02', '2026-03-02', '2026-03-03'].map((day) => ({ ...base, facts: { day } }))
  const f = { kind: 'crime' as const, category: 'A', from: '2026-02-28', to: '2026-03-02' }
  const subset = [...rows, { ...rows[0], title: 'B' }, base].filter((p) => matches(p, f))
  expect(subset).toHaveLength(3)
  expect(dailyCounts(subset, f.from, f.to).values).toEqual([1, 0, 2])
  const long = dailyCounts(rows, '2026-01-01', '2026-12-31')
  expect(long.values.length).toBeLessThanOrEqual(60)
  expect(long.values.reduce((s, n) => s + n, 0)).toBe(4)
})
it('checks the requested EV connector and level independently', () => {
  const p = { ...base, facts: { charger: { connectors: ['CCS', 'J1772'], fast: 1, level2: null } } }
  const filter = { kind: 'ev' as const, connector: 'CCS', speed: 'DC fast' }
  expect(matches(p, filter)).toBe(true)
  expect(matches(p, { ...filter, connector: 'CHAdeMO' })).toBe(false)
  expect(matches(p, { ...filter, speed: 'Level 2' })).toBe(false)
})
it('keeps station timestamps aligned without replacing missing measurements with zero', () => {
  const a = hourlyValues('date,pm25\n202612101100,\n202612101200,0\n202612101300,4\n202612101400,NA')
  const b = hourlyValues('date,pm25\n202612101400,6')
  expect(hourlyValues('DATE_PST,PM25,DATE\n2026-12-11 12:00,3,Friday').get('2026-12-11T20')).toBe(3)
  expect(windowed(a, b, 0).first.slice(-4)).toEqual([null, 0, 4, null])
  expect(windowed(a, b, 7).first.at(-1)).toBe(2)
  expect(windowed(a, b, 7).second?.at(-1)).toBe(6)
  expect(stationPath({ ...base, facts: { station: { network: 'PA', id: '../abc' } } })).toBeUndefined()
})
it('samples trail endpoints and distances along the polyline, including repeated vertices', () => {
  const a = sampleTrail([
    [0, 0],
    [0, 0],
    [0, 0.01],
    [0.01, 0.01],
    [0.01, 0.01],
  ])!
  expect(a.length).toBeCloseTo(2224, -1)
  expect(a.samples).toHaveLength(40)
  expect(a.samples[0]).toEqual({ lat: 0, lng: 0, m: 0 })
  expect(a.samples.at(-1)?.lng).toBeCloseTo(0.01)
  expect(
    sampleTrail([
      [0, 1],
      [0, 1],
    ]),
  ).toBeUndefined()
})
it('resolves Pacific service days and parses overnight trips, quoted labels, exceptions and no-board stops', async () => {
  const file = (body: string) => strToU8('\uFEFF' + body)
  const bytes = zipSync({
    'calendar_dates.txt': file('service_id,date,exception_type\nlate,20261210,1\nremoved,20261211,2\nextra,20261211,1'),
    'calendar.txt': file('service_id,start_date,end_date,friday\nremoved,20261201,20261231,1'),
    'trips.txt': file(
      'route_id,service_id,trip_id,trip_headsign\n1,late,a,UNBC\n1,removed,b,School\n1,extra,c,"Pine, Centre"',
    ),
    'routes.txt': file('route_id,route_short_name,route_long_name\n1,1,Park'),
    'stop_times.txt': file(
      'trip_id,departure_time,stop_id,pickup_type\na,24:03:00,100,0\nb,12:01:00,100,0\nc,06:02:00,100,0\nc,06:04:00,103,1',
    ),
  })
  const board = await parseSchedule(bytes, '2026-12-11', new AbortController().signal)
  expect(board.get('100')?.map((d) => [timeText(d.minutes), d.to])).toEqual([
    ['00:03', 'UNBC'],
    ['06:02', 'Pine, Centre'],
  ])
  expect(board.has('103')).toBe(false)
  expect(serviceTime(new Date('2026-12-11T01:00:00Z')).day).toBe('2026-12-10')
})
it('reads native navigation for every catalogued story without trusting arbitrary filenames', async () => {
  const load = async (path: string) =>
    JSON.parse(readFileSync(new URL('../../../public' + path, import.meta.url), 'utf8'))
  const r = { json: load, signal: new AbortController().signal } as Reader
  const index = await load('/data/projects/index.json')
  let count = 0
  for (const { catalog, file } of index.projects)
    if (catalog.kind === 'map-story') {
      const scenes = await chapters(r, { ...base, project: catalog.slug, facts: { story: file } })
      if (catalog.sceneCount === 0) {
        expect(scenes, catalog.slug).toMatchObject([{ label: 'Overview', title: catalog.title, text: catalog.summary }])
      } else expect(scenes.length, catalog.slug).toBe(catalog.sceneCount)
      expect(
        scenes.every((s) => typeof s.title === 'string' && typeof s.text === 'string'),
        catalog.slug,
      ).toBe(true)
      count++
    }
  expect(count).toBeGreaterThan(0)
  await expect(chapters(r, { ...base, facts: { story: '../../other.json' } })).rejects.toThrow('Unknown story')
})
it.skipIf(process.env.PGMAPS_LIVE_MAPS !== '1')(
  'checks the on-demand tools against their published feeds',
  async () => {
    const c = new AbortController()
    const r = reader(c.signal)
    const board = await loadSchedule(r, serviceTime(new Date()).day)
    const transit = await readDataset('transit', c.signal)
    expect(transit.places.some((p) => p.facts?.stop && board.has(p.facts.stop))).toBe(true)
    const air = await readDataset('air', c.signal)
    const station = air.places.find((p) => p.facts?.station?.id === '0450307')!
    expect((await history(r, station)).size).toBeGreaterThan(20)
    const parks = await readDataset('parks', c.signal)
    const trail = parks.places.find(
      (p) => p.layer === 'Trails' && p.geometry?.type === 'LineString' && p.geometry.coordinates.length > 10,
    )!
    if (trail.geometry?.type !== 'LineString') throw Error('Trail not found')
    const line = sampleTrail(trail.geometry.coordinates)!
    const meters = await elevation(r, line)
    expect(meters).toHaveLength(line.samples.length)
    expect(meters.every(Number.isFinite)).toBe(true)
    const projects = await readDataset('projects', c.signal)
    expect((await chapters(r, projects.places.find((p) => p.facts?.story)!)).length).toBeGreaterThan(0)
  },
  90000,
)

it('uses the age total vectors by name without substituting other columns when a value is suppressed', () => {
  const ages = { vectors: ['v_CA21_68', 'v_CA21_251', 'v_CA21_11'], data: { area: [null, 0, 12] } }
  expect(ageGroups(ages, 'area')).toEqual([12, null, 0])
  expect(ageGroups(ages, 'missing')).toEqual([null, null, null])
})
