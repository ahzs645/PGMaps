import { describe, expect, it } from 'vitest'
import { lastRead } from '@/lib/state/results'
import { settled, settledValue, testRegistry } from '@/lib/state/testing'
import { permitReport } from '@/lib/feeds/cityPermits'
import { cityReadingAtom } from '../state/liveReadings'
import { modelWeather, type ReadingId } from './readings'

const now = Date.parse('2026-12-29T18:30:00Z')
const good = (data: unknown) => new Response(JSON.stringify(data))
const at = { LATITUDE: '53.914', LONGITUDE: '-122.745', DATE_PST: '2026-12-29 10:00' }

async function feed(id: ReadingId, data: unknown) {
  const registry = testRegistry({ now, fetch: async () => good(data) })
  try {
    return (await settledValue(registry, cityReadingAtom(id))).reading
  } finally {
    registry.dispose()
  }
}

describe('Prince George current observations', () => {
  it('uses the newest reporting local station, with zero retained, source PST fixed and wind in km/h', async () => {
    const station = {
      ...at,
      CITY: 'Prince George',
      STATION_NAME: 'Near',
      EMS_ID: '1',
      STATUS: 'ON',
      TEMP: '0',
      TEMP_UNIT: 'Deg.C',
      WSPD_SCLR: '1.5',
      WSPD_UNIT: 'm/s',
    }
    const rows = [
      { ...station, CITY: 'Quesnel', TEMP: '9' },
      { ...station, STATUS: 'OFF', TEMP: '8' },
      { ...station, TEMP: '4', DATE_PST: '2026-12-29 09:00' },
      { ...station, TEMP: '2', LONGITUDE: '-122.91' },
      { ...station, TEMP: '' },
      station,
    ]
    const registry = testRegistry({ now, fetch: async () => new Response('<b>Notice</b>' + JSON.stringify(rows)) })
    expect(await settledValue(registry, cityReadingAtom('weather'))).toMatchObject({
      checked: now,
      reading: { kind: 'weather', via: 'station', at: Date.parse('2026-12-29T18:00Z'), temperature: 0, wind: 5.4 },
    })
    registry.dispose()
  })

  it('uses a dated ECCC observation when no local station reports', async () => {
    const forecast = {
      features: [
        {
          geometry: { coordinates: [-122.74, 53.91] },
          properties: {
            name: { en: 'Prince George' },
            currentConditions: { temperature: { value: { en: -5 } }, timestamp: { en: '2026-12-29T17:00:00Z' } },
          },
        },
      ],
    }
    const registry = testRegistry({ now, fetch: async (url) => good(url.includes('weather.gc.ca') ? forecast : []) })
    expect((await settledValue(registry, cityReadingAtom('weather'))).reading).toMatchObject({
      via: 'eccc',
      temperature: -5,
      wind: null,
    })
    registry.dispose()
  })

  it('reads a model estimate only through its own request, with confirmed units and no invented calm', async () => {
    const model = {
      current_units: { temperature_2m: '°C', time: 'unixtime' },
      current: { temperature_2m: -3.2, time: now / 1000 },
    }
    const read = (data: unknown) => modelWeather(async () => good(data), new AbortController().signal, now)
    expect(await read(model)).toEqual({ temperature: -3.2, wind: null, at: now })
    await expect(read({ ...model, current_units: { temperature_2m: '°F', time: 'unixtime' } })).rejects.toThrow()
    await expect(read({ ...model, current: { temperature_2m: 1, time: now / 1000 + 3600 } })).rejects.toThrow()
  })

  it('checks ECCC before showing a stale station, keeps its original time and never asks a model by itself', async () => {
    const stale = [
      {
        ...at,
        DATE_PST: '2026-12-29 02:00',
        CITY: 'Prince George',
        STATION_NAME: 'Old station',
        EMS_ID: '1',
        STATUS: 'ON',
        TEMP: '2',
        TEMP_UNIT: 'Deg.C',
      },
    ]
    const asked: string[] = []
    const registry = testRegistry({
      now,
      fetch: async (url) => {
        asked.push(new URL(url).hostname)
        return good(stale)
      },
    })
    await settledValue(registry, cityReadingAtom('weather'))
    registry.dispose()
    expect(asked).toHaveLength(2)
    expect(asked).not.toContain('api.open-meteo.com')
    expect(await feed('weather', stale)).toMatchObject({
      via: 'station',
      temperature: 2,
      at: Date.parse('2026-12-29T10:00:00Z'),
    })
  })

  it('reads only the observed PG AQHI and accepts a valid 10+ reading', async () => {
    const area = { ...at, AQHI_AREA: 'Prince George', URL: '', VALUE: '10.7', FIRST_FORECAST: '1' }
    expect(await feed('air', [{ ...area, AQHI_AREA: 'Quesnel', VALUE: '1' }, area])).toMatchObject({ index: 11 })
    await expect(feed('air', [{ ...area, VALUE: '' }])).rejects.toThrow()
    await expect(feed('air', [{ ...area, DATE_PST: '2026-12-30 08:00' }])).rejects.toThrow()
  })

  it('selects the newest valid observation and rejects calendar rollover and unzoned weather', async () => {
    const area = { ...at, AQHI_AREA: 'Prince George', URL: '', VALUE: '4' }
    const older = { ...area, DATE_PST: '2025-12-29 10:00', VALUE: '8' }
    const impossible = { ...area, DATE_PST: '2026-11-59 10:00', VALUE: '1' }
    expect(await feed('air', [older, impossible, area])).toMatchObject({
      at: Date.parse('2026-12-29T18:00Z'),
      index: 4,
    })
    await expect(feed('air', [impossible])).rejects.toThrow()
    await expect(
      feed('weather', {
        features: [
          {
            geometry: { coordinates: [-122.74, 53.91] },
            properties: {
              name: { en: 'Prince George' },
              currentConditions: { temperature: { value: { en: -4 } }, timestamp: { en: '2026-12-29T09:00:00' } },
            },
          },
        ],
      }),
    ).rejects.toThrow()
  })
})

describe('Regional reports', () => {
  it('counts mapped incidents within 100 km separately from the province and flags missing locations', async () => {
    const fire = (id: string, lat: number | null, status = 'Under Control') => ({
      properties: { FIRE_NUMBER: id, FIRE_STATUS: status, FIRE_YEAR: 2026, FIRE_TYPE: 'Fire' },
      geometry: lat == null ? null : { type: 'Point', coordinates: [-122.75, lat] },
    })
    const features = [fire('1', 53.92), fire('2', 55.9), fire('3', 53.94, 'Out'), fire('1', 53.92), fire('4', null)]
    expect(await feed('fires', { features })).toEqual({
      kind: 'fires',
      nearby: 1,
      province: 3,
      priorYears: 0,
      partial: true,
      modified: null,
    })
    await expect(feed('fires', { features, properties: { exceededTransferLimit: true } })).rejects.toThrow()
  })

  it('distinguishes BCWS fire years when a previous incident is still active', async () => {
    const fire = (year: number, type = 'Fire') => ({
      properties: { FIRE_NUMBER: 'X12345', FIRE_STATUS: 'Under Control', FIRE_YEAR: year, FIRE_TYPE: type },
      geometry: { type: 'Point', coordinates: [-122.75, 53.92] },
    })
    expect(
      await feed('fires', { features: [fire(2025), fire(2026), fire(2025), fire(2024, 'Non Fire')] }),
    ).toMatchObject({
      province: 2,
      nearby: 2,
      priorYears: 1,
    })
    await expect(feed('fires', { features: [fire(2027)] })).rejects.toThrow()
  })

  it('requests a rolling 30-day USGS earthquake window around PG and preserves missing magnitudes', async () => {
    let url = ''
    const registry = testRegistry({
      now,
      fetch: async (input) => {
        url = input
        return good({ features: [null, 1.1, 2.7].map((mag) => ({ properties: { time: now - 3000, mag } })) })
      },
    })
    expect((await settledValue(registry, cityReadingAtom('quakes'))).reading).toMatchObject({
      count: 3,
      largest: 2.7,
      partial: false,
    })
    const params = new URL(url).searchParams
    expect(params.get('starttime')).toBe('2026-11-29T18:30:00.000Z')
    expect(params.get('endtime')).toBe(new Date(now).toISOString())
    expect(params.get('maxradiuskm')).toBe('300')
    expect(params.get('eventtype')).toBe('earthquake')
    expect(await feed('quakes', { features: [] })).toMatchObject({ count: 0, largest: null, largestEvent: null })
    await expect(feed('quakes', {})).rejects.toThrow()
    registry.dispose()
  })

  it('keeps the origin time, place and event link together for the newest equally large event', async () => {
    const url = 'https://earthquake.usgs.gov/earthquakes/eventpage/us12345'
    const result = await feed('quakes', {
      metadata: { generated: now - 1000, status: 200 },
      features: [
        { properties: { time: now - 6000, mag: 2.5, place: 'Older' } },
        { id: 'us12345', properties: { time: now - 4000, updated: now, mag: 2.5, place: ' Newer ', url } },
        { properties: { time: now - 3000, mag: 1, place: 'Smaller' } },
        { properties: { time: now - 2000, mag: null } },
      ],
    })
    expect(result).toMatchObject({
      count: 4,
      largest: 2.5,
      largestEvent: { at: now - 4000, place: 'Newer', url },
      generated: now - 1000,
    })
  })

  it('retains zero magnitude while refusing mismatched, external and unsafe event links', async () => {
    const origin = 'https://earthquake.usgs.gov/earthquakes/eventpage/'
    for (const url of [
      origin + 'usOther',
      origin + 'us12345?next=external',
      'https://earthquake.usgs.gov.example.org/earthquakes/eventpage/us12345',
      'javascript:alert(1)',
      null,
    ]) {
      expect(
        await feed('quakes', {
          features: [{ id: 'us12345', properties: { mag: 0, time: now, place: ' ', url } }],
        }),
      ).toMatchObject({ largest: 0, largestEvent: { at: now, place: null, url: null } })
    }
    expect(await feed('quakes', { features: [{ properties: { mag: null, time: now } }] })).toMatchObject({
      count: 1,
      largest: null,
      largestEvent: null,
    })
  })

  it('does not show a failed catalogue as zero or a report update as the event origin', async () => {
    await expect(feed('quakes', { metadata: { status: 503 }, features: [] })).rejects.toThrow()
    await expect(
      feed('quakes', { metadata: { generated: Date.parse('2025-12-29T12:00Z') }, features: [] }),
    ).rejects.toThrow()
    for (const time of [undefined, now + 1, now - 31 * 86_400_000]) {
      await expect(feed('quakes', { features: [{ properties: { time, updated: now, mag: 2 } }] })).rejects.toThrow()
    }
  })

  it('counts distinct files by local issue date across New Year, using actual page lengths and preserving partial data', async () => {
    const permit = (id: number, folder: string, day: string, value: number | null) => ({
      attributes: { ESRI_OID: id, FolderNumber: folder, DateIssued: day + ' 12:00AM', Value: value },
    })
    const pages = [
      {
        features: [permit(1, 'old', 'Oct 3 2026', 50), permit(2, 'start', 'Oct  4 2026', 100)],
        exceededTransferLimit: true,
      },
      {
        features: [
          permit(3, 'end', 'Jan 1 2027', null),
          permit(4, 'end', 'Jan 1 2027', 500),
          permit(5, 'bad', 'Nov 31 2026', 10),
          permit(6, 'future', 'Jan 2 2027', 250),
        ],
      },
    ]
    const urls: URLSearchParams[] = []
    const registry = testRegistry({
      now: Date.parse('2027-01-02T04:00:00Z'),
      fetch: async (url) => {
        urls.push(new URL(url).searchParams)
        return good(pages.shift())
      },
    })
    expect((await settledValue(registry, cityReadingAtom('permits'))).reading).toEqual({
      kind: 'permits',
      count: 2,
      priced: 1,
      total: 100,
      start: '2026-10-04',
      end: '2027-01-01',
      latest: '2027-01-01',
      partial: true,
      modified: null,
    })
    expect(urls[0].get('where')).toMatch(/2026.*OR.*2027/)
    expect(urls[1].get('resultOffset')).toBe('2')
    expect(urls.map((query) => query.get('outFields'))).toEqual(Array(2).fill('ESRI_OID,FolderNumber,DateIssued,Value'))
    registry.dispose()
  })

  it('does not turn a City server error, a repeated page or a truncated blank into zero permits', async () => {
    await expect(feed('permits', { error: { code: 400 }, features: [] })).rejects.toThrow()
    await expect(
      feed('permits', { features: [{ attributes: { ESRI_OID: 1 } }], exceededTransferLimit: true }),
    ).rejects.toThrow()
    await expect(feed('permits', { features: [], exceededTransferLimit: true })).rejects.toThrow()
  })
})

describe('Opt-in City permit locations', () => {
  const row = (id: number, fields: Record<string, unknown> = {}) => ({
    attributes: { ESRI_OID: id, FolderNumber: 'P-' + id, DateIssued: 'Dec 29 2026', ...fields },
  })
  const label = { Address: 12, StreetName: 'West Avenue', Type: ' Building ' }

  it('finishes all summary pages, then asks only for unique issue-window IDs and outstanding details', async () => {
    const { signal } = new AbortController()
    const pages = [
      {
        features: [row(1, { DateIssued: 'Sep 30 2026' }), row(2, { DateIssued: 'Oct  1 2026', Value: 10 })],
        exceededTransferLimit: true,
      },
      {
        features: [
          row(3, { DateIssued: 'Nov 31 2026' }),
          row(4, { FolderNumber: ' P-2 ', Value: 500 }),
          row(5, { FolderNumber: ' ' }),
          row(6, { DateIssued: 'Dec 30 2026' }),
          row(7),
        ],
      },
      { features: [row(7, label)], exceededTransferLimit: true },
      { features: [row(2, { ...label, DateIssued: 'Oct 1 2026 12:00AM' })] },
    ]
    const calls: URLSearchParams[] = []
    const { records, summary } = await permitReport(
      async (url, init) => {
        expect(init?.signal).toBe(signal)
        const query = new URL(url).searchParams
        expect(query.get('returnGeometry')).toBe('false')
        calls.push(query)
        return good(pages.shift())
      },
      signal,
      now,
      true,
    )
    expect(calls.map((query) => query.get('objectIds'))).toEqual([null, null, '2,7', '2'])
    expect(calls.map((query) => query.get('outFields'))).toEqual([
      'ESRI_OID,FolderNumber,DateIssued,Value',
      'ESRI_OID,FolderNumber,DateIssued,Value',
      'ESRI_OID,FolderNumber,DateIssued,Address,StreetName,Type',
      'ESRI_OID,FolderNumber,DateIssued,Address,StreetName,Type',
    ])
    expect(calls.slice(2).every((query) => !query.has('where'))).toBe(true)
    expect(summary).toMatchObject({ count: 2, partial: true, total: 10, priced: 1 })
    expect(records).toEqual([
      { file: 'P-2', day: '2026-10-01', address: '12 WEST AVE', kind: 'Building', value: 10 },
      { file: 'P-7', day: '2026-12-29', address: '12 WEST AVE', kind: 'Building', value: null },
    ])
  })

  it('keeps ID batches bounded and disjoint even when a service returns them out of order', async () => {
    const ids = Array.from({ length: 201 }, (_, i) => i)
    const batches: number[][] = []
    const { records } = await permitReport(
      async (url) => {
        const objects = new URL(url).searchParams.get('objectIds')
        if (!objects) return good({ features: ids.map((id) => row(id)) })
        const batch = objects.split(',').map(Number)
        batches.push(batch)
        return good({ features: batch.map((id) => row(id, label)).reverse() })
      },
      new AbortController().signal,
      now,
      true,
    )
    expect(batches.map((batch) => batch.length)).toEqual([100, 100, 1])
    expect(batches.flat()).toEqual(ids)
    expect(records.map((record) => record.file)).toEqual(ids.map((id) => 'P-' + id))
  })

  it('makes no location request if no files qualify and keeps genuinely unaddressed files in the total', async () => {
    const { signal } = new AbortController()
    const empty = await permitReport(
      async (url) => {
        expect(new URL(url).searchParams.has('objectIds')).toBe(false)
        return good({ features: [row(1, { DateIssued: 'Sep 30 2026' })] })
      },
      signal,
      now,
      true,
    )
    expect(empty).toMatchObject({ records: [], summary: { count: 0, partial: false } })

    const pages = [
      { features: [row(1), row(2), row(3)] },
      {
        features: [
          row(1, { ...label, Address: null }),
          row(2, { ...label, StreetName: ' ' }),
          row(3, { ...label, Address: 0 }),
        ],
      },
    ]
    const unmapped = await permitReport(async () => good(pages.shift()), signal, now, true)
    expect(unmapped).toMatchObject({ records: [], summary: { count: 3, partial: false } })
  })

  it('rejects unsafe or duplicate object IDs before asking for any street details', async () => {
    for (const id of [null, '2', -1, 1.5, 1, Number.MAX_SAFE_INTEGER + 1]) {
      let calls = 0
      const report = permitReport(
        async () => {
          calls++
          return good({ features: [row(1), row(2, { ESRI_OID: id })] })
        },
        new AbortController().signal,
        now,
        true,
      )
      await expect(report).rejects.toThrow('invalid page')
      expect(calls).toBe(1)
    }
  })

  it('does not report a missing, duplicated, changed or failed location response as a successful lookup', async () => {
    for (const details of [
      { features: [] },
      { features: [], exceededTransferLimit: true },
      { features: [row(1, label), row(1, label)] },
      { features: [row(2, label)] },
      { features: [row(1, { ...label, ESRI_OID: null })] },
      { features: [row(1, { ...label, FolderNumber: 'P-2' })] },
      { features: [row(1, { ...label, DateIssued: 'Dec 28 2026' })] },
      { features: [row(1, { ...label, DateIssued: null })] },
      { error: { code: 400 }, features: [] },
      null,
    ]) {
      const pages = [good({ features: [row(1)] }), details ? good(details) : new Response('', { status: 503 })]
      await expect(permitReport(async () => pages.shift()!, new AbortController().signal, now, true)).rejects.toThrow()
    }
  })

  it('sends no more location queries after cancellation during a transfer-limited response', async () => {
    const controller = new AbortController()
    let calls = 0
    const report = permitReport(
      async () => {
        if (++calls === 1) return good({ features: [row(1), row(2)] })
        controller.abort()
        return good({ features: [row(1, label)], exceededTransferLimit: true })
      },
      controller.signal,
      now,
      true,
    )
    await expect(report).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls).toBe(2)
  })
})

describe('Independent refresh', () => {
  it('keeps the last good answer through a failed refresh, with its original check time', async () => {
    const atom = cityReadingAtom('fires')
    let failed = false
    const registry = testRegistry({
      now,
      fetch: async () =>
        failed
          ? new Response('', { status: 503 })
          : new Response('{"features":[]}', {
              headers: { 'Last-Modified': 'Tue, 29 Dec 2026 18:25:00 GMT' },
            }),
    })
    const release = registry.mount(atom)
    const previous = await settledValue(registry, atom)
    expect(previous).toMatchObject({ reading: { modified: now - 5 * 60_000 }, checked: now })
    failed = true
    registry.refresh(atom)
    const next = lastRead(await settled(registry, atom))
    expect(next.error).not.toBe('')
    expect(next.data).toEqual(previous)
    failed = false
    registry.refresh(atom)
    expect(lastRead(await settled(registry, atom)).error).toBe('')
    release()
    registry.dispose()
  })

  it('aborts an in-flight weather request on exit without starting a fallback', async () => {
    const signals: AbortSignal[] = []
    const requests: RequestInit[] = []
    const registry = testRegistry({
      now,
      fetch: async (_, init) => {
        signals.push(init!.signal!)
        requests.push(init!)
        return new Promise(() => {})
      },
    })
    registry.mount(cityReadingAtom('weather'))
    await new Promise((resolve) => setTimeout(resolve, 0))
    registry.dispose()
    expect(signals.map((signal) => signal.aborted)).toEqual([true])
    expect(requests).toMatchObject([{ credentials: 'omit', cache: 'no-store' }])
  })
})
