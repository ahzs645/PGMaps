import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readUpstream, upstreamTraceUrl, type Fetcher } from './upstreamHabitatService'

type Columns = { columns: string[]; rows: unknown[][] }
const fixture = JSON.parse(readFileSync(new URL('./fixtures/upstream-126158.json', import.meta.url), 'utf8')) as {
  trace: Columns
  bcfishpass: Columns
}
const features = ({ columns, rows }: Columns) =>
  rows.map((r) => ({
    type: 'Feature',
    geometry: null,
    properties: Object.fromEntries(columns.map((c, i) => [c, r[i]])),
  }))
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })

/** Answers as the public FWA API did on 20 December 2026, and records what was asked. */
function fakeApi() {
  const asked: URL[] = []
  const fetcher: Fetcher = async (input) => {
    const url = new URL(input)
    asked.push(url)
    if (url.pathname.endsWith('fwa_indexpoint/items.json'))
      return json({
        features: [
          { properties: { blue_line_key: 356358985, downstream_route_measure: 843, distance_to_stream: 4.2 } },
        ],
      })
    if (url.pathname.endsWith('fwa_upstreamtrace/items.json')) return json({ features: features(fixture.trace) })
    if (url.pathname.endsWith('streams_vw/items.json')) {
      const ids = new Set(/IN \(([^)]*)\)/.exec(url.searchParams.get('filter')!)![1].split(',').map(Number))
      return json({
        features: features(fixture.bcfishpass).filter((f) => ids.has(f.properties.linear_feature_id as number)),
      })
    }
    if (url.pathname.endsWith('fwa_watershedatmeasure/items.json')) return new Response('down', { status: 503 })
    throw Error(`unexpected ${url}`)
  }
  return { asked, fetcher }
}

describe('reading what is upstream of a point', () => {
  it('places the point, traces upstream, asks bcfishpass for the traced features and sums them', async () => {
    const { asked, fetcher } = fakeApi()
    const result = await readUpstream({ point: [-121.9, 53.2], crossingId: '126158', watershed: true }, fetcher)
    expect(result.indexed).toEqual({ blueLineKey: 356358985, measureM: 843, distanceM: 4.2 })
    expect(result.summary.totalNetworkKm).toBeCloseTo(20.07, 2)
    expect(result.summary.species.find((s) => s.key === 'co')!.rearingKm).toBeCloseTo(3.956, 3)
    // A failed watershed is reported beside the network, never in place of it.
    expect(result.watershed).toBeNull()
    expect(result.watershedError).toMatch(/503/)
    const segmentRead = asked.find((u) => u.pathname.endsWith('streams_vw/items.json'))!
    expect(segmentRead.searchParams.get('client')).toBe('pgmaps')
    expect(segmentRead.searchParams.get('properties')).toContain('rearing_co')
    expect(asked.every((u) => u.hostname === 'features.hillcrestgeo.ca')).toBe(true)
  })

  it('skips placing the point when the blue line and measure are known', async () => {
    const { asked, fetcher } = fakeApi()
    await readUpstream({ point: [0, 0], blueLineKey: 356358985, measureM: 843 }, fetcher)
    expect(asked.some((u) => u.pathname.includes('fwa_indexpoint'))).toBe(false)
    expect(upstreamTraceUrl({ blueLineKey: 1, measureM: 2.04, distanceM: 0 })).toContain('start_measure=2.0')
  })

  it('says when no stream is near', async () => {
    const fetcher: Fetcher = async () => json({ features: [] })
    await expect(readUpstream({ point: [0, 0] }, fetcher)).rejects.toThrow(/No Freshwater Atlas stream/)
  })
})
