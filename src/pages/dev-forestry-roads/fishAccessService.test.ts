import { describe, expect, it } from 'vitest'
import { LIVE_SEGMENT } from './fishAccessFixture'
import { buildBcfishpassQuery, readFishAccess, type FishAccessRequest } from './fishAccessService'

const POINT: [number, number] = [-122.7832, 53.9266]
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const WIDTH_SEGMENT = {
  type: 'Feature',
  geometry: LIVE_SEGMENT.geometry,
  properties: {
    linear_feature_id: 701449756,
    blue_line_key: 356339599,
    stream_order: 2,
    gradient: 0.0215,
    upstream_area_ha: 120.2,
    map_upstream: 603,
    channel_width: 1.18,
    channel_width_source: 'MODELLED',
  },
}

function fetcher(answers: { live?: Response; width?: Response; group?: Response }) {
  const asked: string[] = []
  const fetch = async (url: string) => {
    asked.push(url)
    if (url.includes('bcfishpass.streams_vw')) return answers.live ?? json({}, 503)
    if (url.includes('fwa_streams_vw')) return answers.width ?? json({}, 503)
    if (url.includes('fish-access')) return answers.group ?? new Response('', { status: 404 })
    throw Error(`unexpected ${url}`)
  }
  return { fetch, asked }
}

const request = (url: string): FishAccessRequest => ({
  point: POINT,
  blueLineKey: 356339599,
  fallback: { url, watershedGroup: 'LCHL', measureM: 300 },
})

describe('reading fish access at a crossing', () => {
  it('asks bcfishpass for the read fields round the point on the stream’s blue line', () => {
    const url = new URL(buildBcfishpassQuery(POINT, 356339599))
    expect(url.searchParams.get('blue_line_key')).toBe('356339599')
    expect(url.searchParams.get('properties')).toContain('access_salmon')
    expect(url.searchParams.get('properties')).not.toContain('crossings_dnstr')
    expect(() => buildBcfishpassQuery([200, 0])).toThrow()
  })

  it('reads bcfishpass and the modelled width side by side', async () => {
    const f = fetcher({ live: json({ features: [LIVE_SEGMENT] }), width: json({ features: [WIDTH_SEGMENT] }) })
    const result = await readFishAccess(request('/data/fish-access/v1/groups/LCHL.json'), f.fetch)
    expect(result.reading?.source).toBe('bcfishpass')
    expect(result.liveError).toBeNull()
    expect(result.width?.source).toBe('bcfishpass-model')
    expect(f.asked.some((u) => u.includes('fish-access'))).toBe(false)
  })

  it('falls back to the provincial copy when bcfishpass does not answer, once a session per file', async () => {
    const url = '/data/fish-access/v1/groups/LCHL-once.json'
    const f = fetcher({ group: json({ '356339599': [0, 2 | (3 << 2)] }) })
    const result = await readFishAccess(request(url), f.fetch)
    expect(result.liveError).toBe('bcfishpass answered 503.')
    expect(result.reading?.source).toBe('provincial-model')
    expect(result.reading?.groups.map((g) => g.access)).toEqual(['accessible', 'observed'])
    expect(result.widthError).toBe('The FWA API answered 503.')
    await readFishAccess(request(url), f.fetch)
    expect(f.asked.filter((u) => u === url)).toHaveLength(1)
  })

  it('says why when neither answers', async () => {
    const f = fetcher({})
    const result = await readFishAccess(request('/data/fish-access/v1/groups/NONE.json'), f.fetch)
    expect(result.reading).toBeNull()
    expect(result.fallbackError).toBe('The provincial copy has no file for this watershed group.')
    const none = await readFishAccess({ ...request('x'), fallback: null }, f.fetch)
    expect(none).toMatchObject({ reading: null, liveError: 'bcfishpass answered 503.', fallbackError: null })
  })
})
