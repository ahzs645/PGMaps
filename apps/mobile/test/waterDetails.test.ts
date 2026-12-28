import { expect, it, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { waterMap, readWaterRecords, sampleText, noticeText } from '../src/maps/water'
import { WaterDetails } from '../src/tools/WaterDetails'
import { waterFiles, WATER_ROOT } from '@/maps/pgdata/water/records'

vi.mock('@expo/ui', () => {
  const label = ({ children }: { children: ReactNode }) => children
  return { Text: label, ListItem: label, FieldGroup: { Section: label, SectionFooter: label } }
})
vi.mock('../src/tools/controls', () => ({ useRead: () => ({}) }))

const site = { id: 'facility-A', name: 'Spring', city: 'West', unique: true }
function reader(files: Record<string, unknown>) {
  const calls: string[] = []
  const signal = new AbortController().signal
  return {
    signal,
    calls,
    json: async <T>(path: string) => {
      calls.push(path)
      const key = path.split('/').pop()!
      if (!(key in files)) throw Error('Source unavailable')
      return files[key] as T
    },
  }
}
it('loads only the register on open, keeps the inspector available, and offers no online actions in an offline copy', async () => {
  const r = reader({
    [waterFiles.facilities]: [
      {
        name: site.name,
        city: site.city,
        details_url: site.id,
        latitude: 54,
        longitude: -122,
        current_hazard_rating: 'Moderate',
      },
    ],
  })
  const {
    places: [place],
  } = await waterMap(r)
  expect(place.facts?.water).toEqual({ ...site, type: 'Unknown' })
  expect(place.legendLabel).toBe('Moderate')
  expect(r.calls).toEqual([WATER_ROOT + '/' + waterFiles.facilities])
  const render = (offline: boolean) => renderToStaticMarkup(createElement(WaterDetails, { place, offline }))
  expect(render(false)).toContain('Dated notices')
  expect(render(false)).toContain('Chemical results')
  expect(render(false)).toContain('Bacteriological samples')
  expect(render(true)).toContain('online')
  expect(render(true)).not.toContain('Chemical results')
})

it('compares the site and community, ignores conflicting facility IDs, and sorts newest samples first', async () => {
  const base = {
    name: site.name,
    city: site.city,
    details_url: 'lab-A',
    samples: [
      { date: '1-Feb-2025', e_coli: 'LT1' },
      { date: '2-Feb-2025', e_coli: '0' },
    ],
  }
  const r = reader({
    [waterFiles.bacteriological]: [base, { ...base, city: 'East' }, { ...base, facility_id: 'another' }],
  })
  const result = await readWaterRecords(r, { kind: 'bacteriological', site })
  expect(r.calls).toHaveLength(1)
  expect(result.rows.map((x) => x.date)).toEqual([new Date(2025, 1, 2), new Date(2025, 1, 1)])
  if (result.kind === 'bacteriological') expect(sampleText(result.rows[1])).toEqual(['E. coli · LT1'])
})
it('requires a matching identifier if two systems share a name in one city', async () => {
  const base = { name: site.name, city: site.city, latitude: 54, longitude: -122 }
  const stations = [
    { ...base, id: 'A' },
    { ...base, id: 'B' },
  ]
  const r = reader({
    [waterFiles.facilities]: stations,
    [waterFiles.chemical]: [base, stations[1]].map((f) => ({
      ...f,
      chemical_result_packages: [{ date: '2025-01-02', results: [{ type: 'Iron', value: '0 mg/L' }] }],
    })),
  })
  const { places } = await waterMap(r)
  expect(places.every((p) => p.facts?.water?.unique === false)).toBe(true)
  const load = (i: number) => readWaterRecords(r, { site: places[i].facts!.water!, kind: 'chemical' })
  expect((await load(0)).rows).toHaveLength(0)
  expect((await load(1)).rows).toHaveLength(1)
})
it('uses embedded register identifiers to separate combined notices with shared names and truncated IDs', async () => {
  const items = ['facility-A', 'facility-B'].map((id) => ({
    id: 'xyz',
    name: site.name,
    start_date_iso: '2020-01-01',
    primary_source: 'HealthSpace',
    sources: [{ source: 'HealthSpace', source_id: id, underlying_problems: id, raw: { scraped_at: '2026-01-31' } }],
  }))
  const r = reader({ [waterFiles.combined]: items, [waterFiles.interior]: { advisories: [] } })
  const result = await readWaterRecords(r, { kind: 'notices', site })
  expect(result.rows).toHaveLength(1)
  expect(result.dates[0]).toContain('2026')
  expect(result.rows[0].date).toEqual(new Date(2020, 0, 1))
  if (result.kind === 'notices') expect(noticeText(result.rows[0])).toEqual(['HealthSpace', 'facility-A'])
})
it('labels the partial notice feed and reports network failure separately from no records', async () => {
  const r = reader({
    [waterFiles.active]: [
      {
        details_url: site.id,
        notice_type: 'Example',
        name: site.name,
        scraped_at: '2025-05-31',
        start_date: '10-Mar-2016',
      },
    ],
  })
  const request = { site, kind: 'notices' as const }
  expect(await readWaterRecords(r, request)).toMatchObject({
    partial: true,
    dates: [expect.stringContaining('2025')],
    rows: [{ type: 'Example', date: new Date(2016, 2, 10) }],
  })
  await expect(readWaterRecords(reader({}), request)).rejects.toThrow('unavailable')
})

it('retains the Interior Health notices when other providers are unavailable', async () => {
  const row = {
    name: site.name,
    community: site.city,
    site_id: 'A',
    advisory_id: 'A1',
    notice_type: 'Boil water',
    start_date_iso: '2026-02-01',
    latitude: 54,
    longitude: -122,
  }
  const r = reader({ [waterFiles.interior]: { scraped_at: '2026-04-01', advisories: [row] } })
  const result = await readWaterRecords(r, { kind: 'notices', site })
  expect(result).toMatchObject({
    partial: true,
    rows: [{ type: 'Boil water' }],
    dates: [expect.stringContaining('Interior Health')],
  })
})
