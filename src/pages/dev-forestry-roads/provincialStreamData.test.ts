import { describe, expect, it, vi } from 'vitest'
import {
  buildProvincialQuery,
  fieldWidthRecordUrl,
  loadBcStreamContext,
  loadProvincialSources,
  normalizeProvincialContext,
  STREAM_QUERY_PAGE_SIZE,
} from './bcStreamData'
import {
  BC_STREAM_SOURCES,
  MAX_PROVINCIAL_FIELD_WIDTHS,
  mergeProvincialStreams,
  parseProvincialStreamData,
  streamQueryBounds,
  type ArcgisDataset,
  type StreamQueryBounds,
  type ProvincialStreamData,
} from './provincialStreamData'
import { DATABC_WFS } from '@/lib/forestry/wfsReads'
import { assessmentFingerprint, EMPTY_STREAM_ASSESSMENT, RIPARIAN_RULES, streamStatus } from './streamClass'
import { createDemoProject } from './terrain'
import { importContextGeoJson, parseProject, projectGeoJson, serializeProject } from './project'

const bounds: StreamQueryBounds = [-122.84, 53.87, -122.8, 53.9]
const date = '2026-11-07T17:00:00.000Z'
const line = (id: number): GeoJSON.Feature<GeoJSON.LineString, Record<string, unknown>> => ({
  type: 'Feature',
  geometry: {
    type: 'LineString',
    coordinates: [
      [-122.83, 53.88],
      [-122.81, 53.89],
    ],
  },
  properties: { OBJECTID: id, GNIS_NAME: `Stream ${id}`, BLUE_LINE_KEY: 123, EDGE_TYPE: 1000, STREAM_ORDER: 2 },
})
const fish: GeoJSON.Feature<GeoJSON.Point, Record<string, unknown>> = {
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [-122.82, 53.885] },
  properties: {
    OBJECTID: 8,
    FISH_OBSERVATION_POINT_ID: 99,
    SPECIES_NAME: 'Rainbow trout',
    OBSERVATION_DATE: Date.parse('2011-05-10'),
  },
}
const watershed: GeoJSON.Feature<GeoJSON.Polygon, Record<string, unknown>> = {
  type: 'Feature',
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [-122.84, 53.87],
        [-122.8, 53.87],
        [-122.8, 53.9],
        [-122.84, 53.9],
        [-122.84, 53.87],
      ],
    ],
  },
  properties: { OBJECTID: 9, WLS_CW_SYSID: 90, CW_NAME: 'Test watershed', CW_LEGISLATION: 'FRPA' },
}
const point = (properties: Record<string, unknown>): GeoJSON.Feature<GeoJSON.Point, Record<string, unknown>> => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [-122.82, 53.885] },
  properties,
})
const culvert = point({
  OBJECTID: 11,
  STREAM_CROSSING_ID: 4927,
  ASSESSMENT_DATE: Date.parse('2010-09-24'),
  LOCATION_CONFIDENCE_IND: 'Y',
  DOWNSTREAM_CHANNEL_WIDTH: 0.45,
  FISH_OBSERVED_IND: 'N',
})
const site = point({
  OBJECTID: 12,
  STREAM_SAMPLE_SITE_ID: 38753,
  SURVEY_DATE: Date.parse('2002-09-23'),
  CHANNEL_WIDTH: 4.45,
  GRADIENT: 3.5,
  VISIBLE_CHANNEL_IND: 'Yes',
  INTERMITTENT_IND: 'No',
})
const fixture = () => ({ streams: [line(1)], fish: [fish], watersheds: [watershed], pscis: [culvert], fdis: [site] })
const normalized = () => normalizeProvincialContext(fixture(), bounds, date)

function fetchFixture(data = fixture(), alter?: (url: URL, raw: unknown, call: number) => unknown) {
  let call = 0
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.href === DATABC_WFS) {
      // PSCIS: one sorted WFS query (`loadPscis`), paged by startIndex.
      const body = new URLSearchParams(String(init?.body))
      expect(body.get('typeNames')).toBe(BC_STREAM_SOURCES.pscis.wfsLayer)
      const start = Number(body.get('startIndex')),
        count = Number(body.get('count'))
      // `alter` tampers with the ArcGIS answers only.
      const raw = { type: 'FeatureCollection', features: data.pscis.slice(start, start + count) }
      return new Response(JSON.stringify(raw), {
        headers: { 'content-type': 'application/json' },
      })
    }
    const dataset = (Object.keys(BC_STREAM_SOURCES) as ArcgisDataset[]).find(
      (k) => k !== ('pscis' as string) && url.href.startsWith(BC_STREAM_SOURCES[k].serviceUrl),
    )!
    const records = data[dataset]
    const ids = url.searchParams.get('objectIds')?.split(',')
    const raw = ids
      ? { type: 'FeatureCollection', features: records.filter((f) => ids.includes(String(f.properties?.OBJECTID))) }
      : { objectIdFieldName: 'OBJECTID', objectIds: records.map((f) => f.properties?.OBJECTID) }
    return new Response(JSON.stringify(alter ? alter(url, raw, ++call) : raw), {
      headers: { 'content-type': 'application/json' },
    })
  }) as unknown as typeof fetch
}

describe('provincial stream loading', () => {
  it('accepts ArcGIS null only when it identifies a successful empty OBJECTID inventory', async () => {
    const empty = { streams: [], fish: [], watersheds: [], pscis: [], fdis: [] }
    const fetcher = fetchFixture(empty, () => ({ objectIdFieldName: 'OBJECTID', objectIds: null }))
    await expect(loadBcStreamContext(bounds, undefined, fetcher)).resolves.toMatchObject({
      streams: [],
      data: { sourceCounts: { streams: 0, fish: 0, watersheds: 0, pscis: 0, fdis: 0 }, fieldWidths: [] },
    })
    await expect(
      loadBcStreamContext(
        bounds,
        undefined,
        fetchFixture(empty, () => ({ objectIds: null })),
      ),
    ).rejects.toThrow(/ID inventory/)
  })
  it('uses explicit geographic queries and rejects wide extents instead of clipping their coverage', () => {
    const query = new URL(buildProvincialQuery('streams', bounds))
    expect(query.searchParams.get('geometry')).toBe(bounds.join(','))
    expect(query.searchParams.get('inSR')).toBe('4326')
    expect(query.searchParams.get('returnIdsOnly')).toBe('true')
    expect(() =>
      streamQueryBounds([
        [-122, 54],
        [-121, 54],
      ]),
    ).toThrow(/shorter active road/)
    expect(() => buildProvincialQuery('fish', bounds, ['1) OR 1=1'])).toThrow(/record IDs/)
  })

  it('loads every ID page and rechecks the four ArcGIS inventories, including empty sources, and PSCIS once', async () => {
    const data = {
      streams: Array.from({ length: STREAM_QUERY_PAGE_SIZE + 1 }, (_, i) => line(i)),
      fish: [],
      watersheds: [],
      pscis: [],
      fdis: [],
    }
    const fetcher = fetchFixture(data)
    const result = await loadBcStreamContext(bounds, undefined, fetcher)
    expect(result.streams).toHaveLength(STREAM_QUERY_PAGE_SIZE + 1)
    expect(result.data.sourceCounts).toEqual({
      streams: STREAM_QUERY_PAGE_SIZE + 1,
      fish: 0,
      watersheds: 0,
      pscis: 0,
      fdis: 0,
    })
    expect(fetcher).toHaveBeenCalledTimes(11) // streams 2 + 2 pages, fish, watersheds, FDIS 2 each, PSCIS 1
    expect(result.streams.every((f) => !f.streamAssessment)).toBe(true)
  })

  it('rejects omitted or duplicate records rather than accepting a partial stream inventory', async () => {
    for (const features of [[], [line(1), line(1)]]) {
      const fetcher = fetchFixture(fixture(), (url, raw) =>
        url.href.startsWith(BC_STREAM_SOURCES.streams.serviceUrl) && url.searchParams.has('objectIds')
          ? { type: 'FeatureCollection', features }
          : raw,
      )
      await expect(loadBcStreamContext(bounds, undefined, fetcher)).rejects.toThrow(/incomplete/)
    }
  })

  it('refuses a truncated result and an inventory that changes during retrieval', async () => {
    await expect(
      loadBcStreamContext(
        bounds,
        undefined,
        fetchFixture(fixture(), (_url, raw) => ({ ...(raw as object), exceededTransferLimit: true })),
      ),
    ).rejects.toThrow(/truncated/)
    let seen = 0
    const fetcher = fetchFixture(fixture(), (url, raw) =>
      url.href.startsWith(BC_STREAM_SOURCES.streams.serviceUrl) && url.searchParams.has('returnIdsOnly') && ++seen === 2
        ? { objectIds: [1, 2] }
        : raw,
    )
    await expect(loadBcStreamContext(bounds, undefined, fetcher)).rejects.toThrow(/changed during loading/)
  })

  it('does not return partially loaded streams when another evidence source fails', async () => {
    const fetcher = fetchFixture(fixture(), (url, raw) =>
      url.href.startsWith(BC_STREAM_SOURCES.fish.serviceUrl) ? { error: { message: 'unavailable' } } : raw,
    )
    await expect(loadBcStreamContext(bounds, undefined, fetcher)).rejects.toThrow(/could not complete/)
  })

  it('honours a pre-aborted request and caps records before downloading geometry', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(loadBcStreamContext(bounds, controller.signal, fetchFixture())).rejects.toThrow()
    const fetcher = fetchFixture(fixture(), (url, raw) =>
      url.href.startsWith(BC_STREAM_SOURCES.streams.serviceUrl)
        ? { objectIds: Array.from({ length: 451 }, (_, i) => i) }
        : raw,
    )
    await expect(loadBcStreamContext(bounds, undefined, fetcher)).rejects.toThrow(/Too many/)
  })
})

describe('independent provincial reads', () => {
  it('publishes whole streams while fish wait, persists missing counts and retries only the failed source', async () => {
    const fixtureFetch = fetchFixture()
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const fetcher: typeof fetch = async (url, init) => {
      if (String(url).startsWith(BC_STREAM_SOURCES.fish.serviceUrl)) {
        await gate
        return new Response('', { status: 503 })
      }
      return fixtureFetch(url, init)
    }
    const published: ProvincialStreamData[] = []
    const publish = (data: ProvincialStreamData) => {
      published.push(data)
    }
    const status = vi.fn()
    const signal = new AbortController().signal
    const pending = loadProvincialSources({ bounds, publish }, signal, status, fetcher)
    await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith({ pending: ['fish'], failures: {} }))
    const early = published.at(-1)!
    expect(early.coverage).toBe('partial-query')
    expect(early.streamFeatureIds).toEqual(['bc-fwa-1-0'])
    expect(early.sourceCounts.fish).toBeUndefined()
    release()
    await pending
    expect(status).toHaveBeenLastCalledWith({ pending: [], failures: { fish: expect.stringMatching(/503/) } })
    const resume = parseProject({ ...createDemoProject(), provincialStreamData: early }).provincialStreamData!
    expect(resume).toEqual(early)
    const retry = vi.fn(fetchFixture())
    await loadProvincialSources({ bounds, publish, resume }, signal, status, retry)
    expect(retry.mock.calls).toHaveLength(3)
    expect(retry.mock.calls.every(([url]) => String(url).startsWith(BC_STREAM_SOURCES.fish.serviceUrl))).toBe(true)
    expect(published.at(-1)).toMatchObject({ coverage: 'complete-query', sourceCounts: { fish: 1 } })
    expect(early.sourceCounts.fish).toBeUndefined()
    expect(() => parseProvincialStreamData({ ...early, coverage: 'complete-query' })).toThrow()
    expect(() => parseProvincialStreamData({ ...early, fish: published.at(-1)!.fish })).toThrow()
  })

  it('refuses incomplete geometry, including companion data received first', async () => {
    const fetcher = fetchFixture(fixture(), (url, raw) =>
      url.href.startsWith(BC_STREAM_SOURCES.streams.serviceUrl) && url.searchParams.has('objectIds')
        ? { type: 'FeatureCollection', features: [] }
        : raw,
    )
    const publish = vi.fn(),
      report = vi.fn()
    await loadProvincialSources({ bounds, publish }, new AbortController().signal, report, fetcher)
    expect(publish).not.toHaveBeenCalled()
    expect(report).toHaveBeenLastCalledWith({ pending: [], failures: { streams: expect.stringMatching(/incomplete/) } })
  })

  it('never publishes the rest of a cancelled load', async () => {
    const ctrl = new AbortController()
    const publish = vi.fn(() => ctrl.abort())
    await expect(loadProvincialSources({ bounds, publish }, ctrl.signal, vi.fn(), fetchFixture())).rejects.toThrow()
    expect(publish).toHaveBeenCalledTimes(1)
  })
})

describe('provincial stream evidence and persistence', () => {
  it('preserves raw stream order and fish dates without assigning a class or fish absence', () => {
    const { streams, data } = normalized()
    expect(streams[0].id).toBe('bc-fwa-1-0')
    expect(streams[0].streamSource?.streamOrder).toBe(2)
    expect(streams[0].streamAssessment).toBeUndefined()
    expect(data.fish[0].observedOn).toBe('2011-05-10T00:00:00.000Z')
    expect(data.watersheds[0].name).toBe('Test watershed')
  })

  it('keeps the measured channel widths at their points, with their dates and flags', () => {
    const { data, streams } = normalized()
    expect(data.fieldWidths).toEqual([
      {
        dataset: 'pscis',
        id: '11',
        recordId: '4927',
        coordinate: [-122.82, 53.885],
        widthM: 0.45,
        measuredOn: '2010-09-24',
        visibleChannel: null,
        intermittent: null,
        gradientPercent: null,
        fishObserved: false,
        locationConfident: true,
      },
      {
        dataset: 'fdis',
        id: '12',
        recordId: '38753',
        coordinate: [-122.82, 53.885],
        widthM: 4.45,
        measuredOn: '2002-09-23',
        visibleChannel: true,
        intermittent: false,
        gradientPercent: 3.5,
        fishObserved: null,
        locationConfident: null,
      },
    ])
    // A width is evidence: no stream's width or class is set from it.
    expect(streams[0].streamAssessment).toBeUndefined()
    // Only measured fields are asked for: no names of streams, roads, crews or companies.
    for (const dataset of ['pscis', 'fdis'] as const)
      expect(BC_STREAM_SOURCES[dataset].fields).not.toMatch(/NAME|CREW|CONSULTANT|FUNDING|RESPONSIBLE|COMMENT|TENURE/)
  })

  it('reads a query saved before the measured widths were loaded', () => {
    const { data } = normalized()
    const older: Record<string, unknown> = { ...data }
    delete older.fieldWidths
    const counts = { streams: data.sourceCounts.streams, fish: data.sourceCounts.fish, watersheds: 1 }
    const read = parseProvincialStreamData({ ...older, sourceCounts: counts })
    expect(read.fieldWidths).toBeUndefined()
    expect(read.sourceCounts).toEqual(counts)
    expect(() => parseProvincialStreamData({ ...data, fieldWidths: [] })).toThrow(/counts/)
  })

  it('round trips source metadata, observations and polygons through actual project formats', () => {
    const { streams, data } = normalized()
    const project = { ...createDemoProject(), context: streams, provincialStreamData: data }
    const reopened = parseProject(serializeProject(project))
    expect(reopened.provincialStreamData).toEqual(data)
    expect(reopened.context[0].streamSource).toEqual(streams[0].streamSource)
    const exported = projectGeoJson(reopened, new Map())
    const contextOnly = {
      type: 'FeatureCollection',
      features: exported.features.filter((f) => f.properties?.kind === 'stream'),
    }
    expect(importContextGeoJson(contextOnly)[0].streamSource).toEqual(streams[0].streamSource)
  })

  it('retains a review and its price on refresh but stales it if the source geometry changes', () => {
    const { streams } = normalized()
    const assessment = {
      ...EMPTY_STREAM_ASSESSMENT,
      channelWidthM: 3,
      fish: 'present' as const,
      reviewedClass: 'S3' as const,
      reviewedRules: RIPARIAN_RULES.id + '@' + RIPARIAN_RULES.consolidatedTo,
    }
    const existing = [
      {
        ...streams[0],
        crossingCost: 30000,
        streamAssessment: {
          ...assessment,
          reviewedFingerprint: assessmentFingerprint(assessment, streams[0].geometry.coordinates),
        },
      },
    ]
    expect(
      streamStatus(mergeProvincialStreams(existing, streams)[0].streamAssessment, streams[0].geometry.coordinates),
    ).toBe('reviewed')
    const changed = structuredClone(streams)
    changed[0].geometry.coordinates[0] = [-122.82, 53.88]
    const merged = mergeProvincialStreams(existing, changed)[0]
    expect(merged.crossingCost).toBe(30000)
    expect(merged.streamAssessment?.reviewedClass).toBe('S3')
    expect(streamStatus(merged.streamAssessment, merged.geometry.coordinates)).toBe('needs-review')
  })

  it('refuses identity collisions, inconsistent retained counts and malformed watershed geometry', () => {
    const { streams, data } = normalized()
    expect(() => mergeProvincialStreams([{ ...streams[0], streamSource: undefined }], streams)).toThrow(/conflicts/)
    expect(() => parseProvincialStreamData({ ...data, fish: [] })).toThrow(/counts/)
    const invalid = structuredClone(data)
    invalid.watersheds[0].geometry = {
      type: 'Polygon',
      coordinates: [
        [
          [-122, 54],
          [-122, 55],
          [-123, 55],
          [-123, 54],
        ],
      ],
    }
    expect(() => parseProvincialStreamData(invalid)).toThrow(/closed/)
  })
})

describe('PSCIS from the WFS view', () => {
  it('reads every record in the box, refuses more than the limit, and links each by its crossing ID', async () => {
    const wfsCulvert = {
      ...culvert,
      properties: { ...culvert.properties, OBJECTID: 56055654, ASSESSMENT_DATE: '2010-09-24Z' },
    }
    const result = await loadBcStreamContext(bounds, undefined, fetchFixture({ ...fixture(), pscis: [wfsCulvert] }))
    expect(result.data.fieldWidths?.find((w) => w.dataset === 'pscis')).toMatchObject({
      id: '56055654',
      recordId: '4927',
      measuredOn: '2010-09-24',
      widthM: 0.45,
    })
    const many = Array.from({ length: MAX_PROVINCIAL_FIELD_WIDTHS + 1 }, (_, i) => ({
      ...culvert,
      properties: { ...culvert.properties, OBJECTID: i + 1 },
    }))
    await expect(loadBcStreamContext(bounds, undefined, fetchFixture({ ...fixture(), pscis: many }))).rejects.toThrow(
      /Too many PSCIS/,
    )
    const link = new URL(fieldWidthRecordUrl({ dataset: 'pscis', id: '241922', recordId: '6282' })!)
    expect(link.searchParams.get('typeNames')).toBe('pub:WHSE_FISH.PSCIS_ASSESSMENT_SVW')
    expect(link.searchParams.get('CQL_FILTER')).toBe('STREAM_CROSSING_ID=6282')
    expect(fieldWidthRecordUrl({ dataset: 'pscis', id: '1', recordId: null })).toBeNull()
    expect(fieldWidthRecordUrl({ dataset: 'fdis', id: '12', recordId: '38753' })).toContain('MapServer/0/query')
  })
})
