import { afterEach, describe, expect, it, vi } from 'vitest'
import { albers } from '@/lib/forestry/routeCard/geometry'
import { LANDFORM_RECORD_SOURCES, landformRecordsCover, readLandformRecords, type LandformRecordRead } from './records'

const HERE = [-122.79361, 53.90859] as const
const [x, y] = albers(...HERE)
/** Shapes placed by metres east and north of the point. */
const point = (e: number, n: number) => ({ type: 'Point', coordinates: [x + e, y + n] })
const line = (...at: [number, number][]) => ({ type: 'LineString', coordinates: at.map(([e, n]) => [x + e, y + n]) })
const box = (w: number, s: number, e: number, n: number) => ({
  type: 'Polygon',
  coordinates: [
    [
      [x + w, y + s],
      [x + e, y + s],
      [x + e, y + n],
      [x + w, y + n],
      [x + w, y + s],
    ],
  ],
})

type Answer = { geometry: unknown; properties: Record<string, unknown> }[] | (() => Promise<Response>)
const layerOf = (url: string) => new URL(url).searchParams.get('typeNames')!.split('.')[1]

function service(answers: Record<string, Answer>) {
  const urls: string[] = []
  const fetcher = ((url: string) => {
    urls.push(url)
    const answer = answers[layerOf(url)] ?? []
    if (typeof answer === 'function') return answer()
    return Promise.resolve(new Response(JSON.stringify({ type: 'FeatureCollection', features: answer })))
  }) as unknown as typeof fetch
  return { fetcher, urls }
}
const ROADS = 'DRA_DGTL_ROAD_ATLAS_MPAR_SP',
  PERMITS = 'HSP_NOTICE_OF_WORK_PA_POLY_SV',
  MINFILE = 'MINFIL_MINERAL_FILE',
  CUTBLOCKS = 'VEG_CONSOLIDATED_CUT_BLOCKS_SP'

const ready = (reads: LandformRecordRead[], id: string) => {
  const read = reads.find((entry) => entry.source.id === id)
  if (read?.status !== 'ready') throw new Error(`${id} was not read`)
  return read
}

afterEach(() => vi.useRealTimers())

describe('readLandformRecords', () => {
  it('lists a road once, at its nearest piece', async () => {
    const { fetcher } = service({
      [ROADS]: [
        {
          geometry: line([-200, 60], [200, 60]),
          properties: { ROAD_NAME_FULL: 'Cranbrook Hill Rd', ROAD_CLASS: 'local', ROAD_SURFACE: 'paved' },
        },
        {
          geometry: line([-200, 25], [200, 25]),
          properties: { ROAD_NAME_FULL: 'Cranbrook Hill Rd', ROAD_CLASS: 'local', ROAD_SURFACE: 'paved' },
        },
        {
          geometry: line([40, -200], [40, 200]),
          properties: { ROAD_NAME_FULL: null, ROAD_CLASS: 'resource', DATA_CAPTURE_DATE: '2011-06-30Z' },
        },
        // The box asked for reaches further into its corners than the search does.
        { geometry: line([98, 98], [150, 150]), properties: { ROAD_NAME_FULL: 'Too Far Rd' } },
      ],
    })
    const { records, more } = ready(await readLandformRecords(HERE, { fetch: fetcher }), 'roads')
    expect(more).toBe(0)
    expect(records.map((r) => [r.title, r.detail, r.dated, Math.round(r.distanceMeters)])).toEqual([
      ['Cranbrook Hill Rd', 'Local · paved', null, 25],
      ['Unnamed resource road', 'Resource', 'Mapped 2011-06-30', 40],
    ])
  })

  it('reads permits, cutblocks and mineral occurrences with their dates, distance and side', async () => {
    const { fetcher } = service({
      [PERMITS]: ['2012-03-01Z', '2019-05-02Z'].map((issued) => ({
        geometry: box(-50, -50, 50, 50),
        properties: {
          PERMIT_NO: 'G-11-100',
          NOW_APPLICATION_TYPE_DESC: 'Sand & Gravel',
          PERMIT_STATUS_CODE_DESC: 'Closed',
          AMENDMENT_ISSUE_DATE: issued,
        },
      })),
      [CUTBLOCKS]: [
        {
          geometry: box(10, -50, 400, 50),
          properties: { HARVEST_START_YEAR_CALENDAR: 1987, AREA_HA: 3.9, DATA_SOURCE: 'RESULTS' },
        },
      ],
      [MINFILE]: [
        {
          geometry: point(-300, 0),
          properties: {
            MINFILE_NUMBER: '093G  012',
            MINFILE_NAME1: 'HILL PIT    ',
            STATUS_DESCRIPTION: 'Past Producer',
            COMMODITY_DESCRIPTION1: 'Aggregate',
            MINFILE_SUMMARY_URL: 'javascript:alert(1)',
          },
        },
      ],
    })
    const reads = await readLandformRecords(HERE, { fetch: fetcher })
    expect(ready(reads, 'mine-permits').records).toEqual([
      {
        title: 'Sand & Gravel · G-11-100',
        detail: 'Permit closed',
        dated: 'Issued 2019-05-02',
        distanceMeters: 0,
        side: null,
        url: null,
      },
    ])
    expect(ready(reads, 'cutblocks').records[0]).toMatchObject({
      title: 'Cutblock harvested from 1987',
      detail: '3.9 ha · from RESULTS',
      side: null,
    })
    expect(ready(reads, 'cutblocks').records[0].distanceMeters).toBeCloseTo(10, 5)
    expect(ready(reads, 'minfile').records[0]).toMatchObject({
      title: 'HILL PIT · 093G 012',
      detail: 'Past Producer · aggregate',
      dated: null,
      side: 'west',
      url: null,
    })
  })

  it('lists the nearest few and counts the rest', async () => {
    const { fetcher } = service({
      [MINFILE]: [900, 100, 500, 700, 300].map((e) => ({
        geometry: point(e, 0),
        properties: { MINFILE_NAME1: `AT ${e}` },
      })),
    })
    const { records, more } = ready(await readLandformRecords(HERE, { fetch: fetcher }), 'minfile')
    expect(records.map((r) => r.title)).toEqual(['AT 100', 'AT 300', 'AT 500'])
    expect(more).toBe(2)
  })

  it('leaves the others standing when one refuses, one breaks and one never answers', async () => {
    vi.useFakeTimers()
    const { fetcher } = service({
      [ROADS]: () => Promise.resolve(new Response('no', { status: 503 })),
      [PERMITS]: () => Promise.reject(new TypeError('offline')),
      [MINFILE]: () => new Promise(() => {}),
      [CUTBLOCKS]: [{ geometry: box(-5, -5, 5, 5), properties: { HARVEST_START_YEAR_CALENDAR: 2003 } }],
    })
    const seen: string[] = []
    const reading = readLandformRecords(HERE, {
      fetch: fetcher,
      timeoutMs: 5000,
      onRead: (read) => seen.push(`${read.source.id} ${read.status}`),
    })
    await vi.advanceTimersByTimeAsync(5000)
    const reads = await reading
    expect(reads.map((read) => (read.status === 'failed' ? read.reason : read.records.length))).toEqual([
      'error',
      'error',
      'timeout',
      1,
    ])
    expect(seen.at(-1)).toBe('minfile failed')
  })

  it('stops when the caller moves on', async () => {
    const { fetcher } = service({})
    const controller = new AbortController()
    controller.abort()
    const never = ((_: string, init?: RequestInit) =>
      init?.signal?.aborted ? Promise.reject(new Error('aborted')) : fetcher(_)) as typeof fetch
    await expect(readLandformRecords(HERE, { fetch: never, signal: controller.signal })).rejects.toThrow()
  })

  it('asks for nothing outside British Columbia', async () => {
    const { fetcher, urls } = service({})
    expect(await readLandformRecords([-1.8575, 51.4157], { fetch: fetcher })).toEqual([])
    expect(urls).toEqual([])
    expect(landformRecordsCover(HERE)).toBe(true)
  })

  it('asks for no archaeology and no names of people or companies', async () => {
    const { fetcher, urls } = service({})
    await readLandformRecords(HERE, { fetch: fetcher })
    expect(urls).toHaveLength(LANDFORM_RECORD_SOURCES.length)
    for (const url of urls) {
      expect(url).not.toMatch(/ARCH|RAAD|HERITAGE|PERMITTEE|CLIENT|HOLDER|OWNER/i)
    }
  })
})
