import { describe, expect, it, vi } from 'vitest'
import { lastRead } from '@/lib/state/results'
import { settled, settledValue, testRegistry } from '@/lib/state/testing'
import { permitReport } from '@/lib/feeds/cityPermits'
import type { CityData } from '../sceneData'
import { cityReadingTime } from './liveReadings'
import { permitLocations, permitSites } from './permitSites'

const city = {
  addresses: [
    { name: '12 West Ave', at: [0, 0] },
    { name: '20 West Ave', at: [30, 0] },
    { name: '20 West Avenue', at: [10, 0] },
    { name: '8 East St', at: [20, 30] },
  ],
} satisfies Pick<CityData, 'addresses'>

describe('Optional permit map', () => {
  it('coalesces files on one label and rejects duplicate labels, unusable dates and missing streets', async () => {
    const row = (
      id: number,
      number: number,
      street: string,
      date = 'Nov  3 2026 12:00AM',
      value: number | null = 4200,
    ) => ({
      attributes: {
        ESRI_OID: id,
        FolderNumber: 'P-' + id,
        Address: number,
        StreetName: street,
        DateIssued: date,
        Value: value,
        Type: 'Building',
      },
    })
    const response = {
      features: [
        row(1, 12, 'West Avenue'),
        row(2, 12, 'West Ave.'),
        row(3, 20, 'WEST AVE'),
        row(4, 12, ''),
        row(5, 15, 'West Ave'),
        row(6, 8, 'East St', 'Oct  1 2026 12:00AM', null),
        row(7, 12, 'West Ave', 'Jul  1 2026 12:00AM'),
        row(8, 12, 'West Ave', 'unknown'),
      ],
    }
    const report = await permitReport(
      async (url) => {
        const query = new URL(url).searchParams
        const fields = query.get('outFields')!.split(',')
        const ids = query.get('objectIds')
        expect(fields.includes('StreetName')).toBe(ids !== null)
        expect(fields).not.toContain('Owner')
        expect(fields).not.toContain('Applicant')
        if (ids !== null) {
          expect(ids).toBe('1,2,3,4,5,6')
          return Response.json({ features: response.features.slice(0, 6) })
        }
        return Response.json(response)
      },
      new AbortController().signal,
      Date.parse('2026-12-29T18:00:00Z'),
      true,
    )
    expect(report.summary).toMatchObject({ count: 6, partial: true })
    const sites = permitSites(city, report.records)
    expect(sites).toHaveLength(2)
    // The address picker uses civic number order, while site indices still address the base sheet.
    expect(sites.map((s) => s.index)).toEqual([3, 0])
    const [east, west] = sites
    expect(west.files).toHaveLength(2)
    expect(east.files[0].value).toBeNull()
    expect(east.height).toBeLessThan(west.height)
  })
  it('leaves a valid empty report empty', () => {
    expect(permitSites(city, [])).toEqual([])
  })

  it('expires the Jan 2 window at PG midnight without leaking old files through a failed refresh', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const checked = Date.parse('2027-01-03T06:58:00Z')
    vi.setSystemTime(checked)
    let requests = 0
    let unavailable = false
    const registry = testRegistry({
      fetch: async (url) => {
        requests++
        const ids = new URL(url).searchParams.get('objectIds')?.split(',')
        if (unavailable) return new Response('', { status: 503 })
        return Response.json({
          features: ['Oct 5 2026', 'Oct 6 2026', 'Jan 3 2027']
            .map((day, id) => ({
              attributes: {
                ESRI_OID: id,
                FolderNumber: 'F-' + id,
                DateIssued: day + ' 12:00AM',
                Address: 12,
                StreetName: 'West Avenue',
                Value: 100,
              },
            }))
            .filter(({ attributes }) => !ids || ids.includes(String(attributes.ESRI_OID))),
        })
      },
    })
    const atom = permitLocations(checked)
    const release = registry.mount(atom)
    try {
      const initial = await settledValue(registry, atom)
      expect(initial.summary).toMatchObject({ start: '2026-10-05', end: '2027-01-02', count: 2 })
      expect(initial.records.map((row) => row.file)).toEqual(['F-0', 'F-1'])
      vi.setSystemTime(checked + 60_000)
      registry.refresh(cityReadingTime)
      await settledValue(registry, cityReadingTime)
      expect((await settledValue(registry, atom)).summary.end).toBe('2027-01-02')
      vi.setSystemTime(checked + 120_000)
      registry.refresh(cityReadingTime)
      await settledValue(registry, cityReadingTime)
      expect(lastRead(await settled(registry, atom))).toMatchObject({
        data: undefined,
        error: expect.stringContaining('expired'),
      })
      expect(requests).toBe(2)
      unavailable = true
      registry.refresh(atom)
      expect(lastRead(await settled(registry, atom)).data).toBeUndefined()
      unavailable = false
      registry.refresh(atom)
      const current = await settledValue(registry, atom)
      expect(current.summary).toMatchObject({ start: '2026-10-06', end: '2027-01-03', count: 2 })
      expect(current.records.map((row) => row.file)).toEqual(['F-1', 'F-2'])
      expect(requests).toBe(5)
    } finally {
      release()
      registry.dispose()
      vi.useRealTimers()
    }
  })
})
