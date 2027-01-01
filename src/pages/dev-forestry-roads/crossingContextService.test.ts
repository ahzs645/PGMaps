import { describe, expect, it } from 'vitest'
import { CROSSING_ANSWERS, CROSSING_POINT, CROSSINGS_GROUP, crossingService } from './crossingContextFixture'
import { readCrossingContext, type CrossingContextRequest } from './crossingContextService'

const request: CrossingContextRequest = {
  point: CROSSING_POINT,
  blueLineKey: 356339599,
  measureM: null,
  streamOrder: 2,
  edgeType: 1000,
}

function fetcher(fail: string[] = []) {
  const asked: { service: string; url: string; body?: string }[] = []
  const fetch = async (url: string, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? init.body : undefined
    const service = crossingService(url, body)
    asked.push({ service, url, body })
    if (service === 'unknown') throw Error(`unexpected ${url}`)
    if (fail.includes(service)) return new Response('{}', { status: 503 })
    return new Response(JSON.stringify(CROSSING_ANSWERS[service]), { headers: { 'content-type': 'application/json' } })
  }
  return { fetch, asked }
}

describe('reading the FWA API and structure records at a crossing', () => {
  it('reads the watershed, gradient and structures, and calls a recorded bridge', async () => {
    const f = fetcher()
    const r = await readCrossingContext(request, f.fetch)
    expect(r.indexed).toEqual({ blueLineKey: 356339599, measureM: 115.18, distanceM: 0.82 })
    expect(r.watershed?.areaHa).toBe(120.17)
    expect(r.watershedMeasureM).toBe(115.18)
    expect(r.gradient).toMatchObject({ firstInterval: 0.03, steepest: 0.05, readM: 200 })
    expect(r.nearby.map((s) => [s.source, s.code, Math.round(s.distanceM)])).toEqual([
      ['mot', 'BRIDGE', 0],
      ['road-atlas', 'B', 3],
      ['pscis', 'CBS', 8],
    ])
    expect(r.suggestion.kind).toBe('bridge')
    expect(r.suggestion.others[0]).toContain('closed-bottom')
    expect(r.structureErrors).toEqual([])
    // Every Hillcrest read carries the client tag, so no browser gets a cached answer without CORS headers.
    for (const a of f.asked.filter((x) => x.url.includes('hillcrestgeo'))) expect(a.url).toContain('client=pgmaps')
    const watershed = new URL(f.asked.find((a) => a.service === 'watershed')!.url)
    expect(watershed.searchParams.get('downstream_route_measure')).toBe('115.2')
    const slope = new URL(f.asked.find((a) => a.service === 'slope')!.url)
    expect(slope.searchParams.get('start_measure')).toBe('115')
    // A main-flow line (edge type 1000) asks for no waterbody.
    expect(f.asked.some((a) => a.body?.includes('FWA_'))).toBe(false)
    expect(r.waterbody).toBeNull()
  })

  it('reads the waterbody at a line through a lake, and leaves the lake rule out for a pond', async () => {
    const f = fetcher(['mot', 'road-atlas'])
    const r = await readCrossingContext({ ...request, edgeType: 1400 }, f.fetch)
    expect(r.waterbody).toEqual({ key: 329549259, kind: 'lake', areaHa: 0.127610368551461 })
    const segment = new URLSearchParams(f.asked.find((a) => a.service === 'fwa-segment')!.body)
    expect(segment.get('CQL_FILTER')).toBe(
      'BLUE_LINE_KEY=356339599 AND DOWNSTREAM_ROUTE_MEASURE<=115.18 AND DOWNSTREAM_ROUTE_MEASURE+LENGTH_METRE>=115.18',
    )
    expect(segment.get('propertyName')).toBe('WATERBODY_KEY')
    const lake = new URLSearchParams(f.asked.find((a) => a.service === 'lake')!.body)
    expect([lake.get('CQL_FILTER'), lake.get('propertyName')]).toEqual(['WATERBODY_KEY=329549259', 'AREA_HA'])
    expect(r.suggestion.kind).toBe('culvert')
    expect(r.suggestion.notes[0]).toContain('0.13 ha lake')
  })

  it('keeps bcfishpass’s lake rule when the waterbody cannot be read', async () => {
    const r = await readCrossingContext({ ...request, edgeType: 1400 }, fetcher(['mot', 'road-atlas', 'lake']).fetch)
    expect(r.waterbody).toBeNull()
    expect(r.waterbodyError).toMatch(/503/)
    expect(r.suggestion.kind).toBe('bridge')
  })

  it('uses the stream’s own measure when it has one, without placing the point', async () => {
    const f = fetcher()
    const r = await readCrossingContext({ ...request, measureM: 300 }, f.fetch)
    expect(f.asked.some((a) => a.service === 'index')).toBe(false)
    expect(r.indexed).toEqual({ blueLineKey: 356339599, measureM: 300, distanceM: 0 })
  })

  it('says what was not read, and still calls the crossing from what was', async () => {
    const r = await readCrossingContext(request, fetcher(['watershed', 'mot', 'road-atlas']).fetch)
    expect(r.watershed).toBeNull()
    expect(r.watershedError).toBe('The FWA watershed answered 503.')
    expect(r.gradient?.firstInterval).toBe(0.03)
    expect(r.structureErrors).toEqual([
      'Road atlas: The road atlas answered 503.',
      'Ministry of Transportation structures: DataBC answered 503 for WHSE_IMAGERY_AND_BASE_MAPS.MOT_ROAD_STRUCTURE_SP.',
    ])
    expect(r.suggestion.kind).toBe('culvert')
  })

  it('reads the whole stream’s watershed at its mouth when fwapg cuts none at the point', async () => {
    const asked: string[] = []
    const base = fetcher()
    const fetch = async (url: string, init?: RequestInit) => {
      if (url.includes('fwa_watershedatmeasure')) {
        asked.push(new URL(url).searchParams.get('downstream_route_measure')!)
        if (!url.includes('downstream_route_measure=1.0&')) return new Response(JSON.stringify({ features: [] }))
      }
      return base.fetch(url, init)
    }
    const r = await readCrossingContext(request, fetch)
    expect(asked).toEqual(['115.2', '1.0'])
    expect(r).toMatchObject({ watershed: { areaHa: 120.17 }, watershedMeasureM: 1, watershedError: null })
  })

  it('says so when fwapg cuts no watershed at the point and fails at the mouth', async () => {
    const base = fetcher()
    const fetch = async (url: string, init?: RequestInit) => {
      if (url.includes('fwa_watershedatmeasure'))
        return url.includes('downstream_route_measure=1.0&')
          ? new Response('Unable to read data', { status: 500 })
          : new Response(JSON.stringify({ features: [] }))
      return base.fetch(url, init)
    }
    const r = await readCrossingContext(request, fetch)
    expect(r.watershed).toBeNull()
    expect(r.watershedError).toBe(
      'fwapg cut no watershed at the crossing, and its read at the stream’s mouth failed: The FWA watershed answered 500.',
    )
  })

  it('reads bcfishpass’s recorded crossing from the snapshot, once a session per file', async () => {
    const base = fetcher()
    let files = 0
    const fetch = async (url: string, init?: RequestInit) => {
      if (url.endsWith('/LCHL.json')) {
        files++
        return new Response(JSON.stringify(CROSSINGS_GROUP))
      }
      return base.fetch(url, init)
    }
    const at = { ...request, point: [-123.12625, 53.95182] as [number, number], blueLineKey: 356002369, measureM: 140 }
    const r = await readCrossingContext(
      { ...at, crossingsUrl: '/data/fish-passage-crossings/v1/groups/LCHL.json' },
      fetch,
    )
    expect(r).toMatchObject({ recorded: { id: '1009903811' }, recordedRead: true, recordedError: null })
    await readCrossingContext({ ...at, crossingsUrl: '/data/fish-passage-crossings/v1/groups/LCHL.json' }, fetch)
    expect(files).toBe(1)
    const missing = await readCrossingContext(
      { ...at, crossingsUrl: '/data/fish-passage-crossings/v1/groups/NONE.json' },
      async (url, init) => (url.endsWith('NONE.json') ? new Response('', { status: 404 }) : base.fetch(url, init)),
    )
    expect(missing).toMatchObject({ recorded: null, recordedRead: false })
    expect(missing.recordedError).toContain('no file for this watershed group')
  })

  it('reads no watershed when the point is off the network', async () => {
    const f = fetcher()
    const r = await readCrossingContext({ ...request, blueLineKey: 1 }, f.fetch)
    expect(r.indexed).toBeNull()
    expect(r.indexError).toContain('No FWA stream')
    expect(f.asked.some((a) => a.service === 'watershed')).toBe(false)
  })
})
