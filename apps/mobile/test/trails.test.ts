import { describe, expect, it, vi } from 'vitest'
import { createLibraryStore, memoryBackend } from '@/lib/library/store'
import { normaliseContent, type LibraryItemInput } from '@/lib/library/model'
import { articleTracks, downloadTrail, trailAddress } from '@/lib/library/links/trailDownload'
import { isViewpoint, returnRoute, trailCoverage, trailPlaces, trailSummary } from '@/lib/library/trailItems'

const article = 'https://hiking.princegeorge.tech/garvins-canyon-bc/'
const address = 'https://example.org/Some%20walk.GPX?token=private'
const line = {
  type: 'LineString',
  coordinates: [
    [-122, 54, 441],
    [-122, 54.01, 472],
  ],
}
const point = { type: 'Point', coordinates: [-122, 54.0005] }
const script = (features: unknown[]) =>
  'waymark_viewer.load_json(' + JSON.stringify({ type: 'FeatureCollection', features }) + ');'

describe('user-pasted trail links', () => {
  it('requires HTTPS and a direct filename or a supported article, never a local file', () => {
    expect(trailAddress(address)).toMatchObject({ article: false, name: 'Some walk.GPX' })
    expect(trailAddress(article.slice(0, -1))?.url).toBe(article)
    for (const bad of [
      'file:///x.gpx',
      'http://example.org/a.gpx',
      'https://127.0.0.1/a.gpx',
      'https://box.local/test.gpx',
      'https://x:y@example.org/a.gpx',
      'https://example.org/foo',
      article + 'more/',
      'https://example.org/a%2Fb.gpx',
      'https://example.org/very%ZZ.gpx',
    ]) {
      expect(trailAddress(bad)).toBeNull()
    }
  })
  it('reads separate lines, named viewpoints and heights, ignoring photos and incomplete tracks', () => {
    const html = script([
      { geometry: line, properties: { title: 'RidgePath' } },
      { geometry: line, properties: { title: 'Loop' } },
      { geometry: point, properties: { title: 'View climbing the ridge' } },
      { geometry: point, properties: { title: 'My Photo 5' } },
      { geometry: { ...line, coordinates: [line.coordinates[0], null, line.coordinates[1]] } },
    ])
    const { items, skipped } = articleTracks(html, article + '?private=1')
    expect(items.map((i) => i.title)).toEqual(['Ridge Path', 'Loop', 'View climbing the ridge'])
    expect(items[0].geometry).toEqual(line)
    expect(items[0].source?.url).toBe(article)
    expect(isViewpoint(normaliseContent(items[2])!)).toBe(true)
    expect(skipped).toBe(1)
    expect(() => articleTracks('<script>ignored()</script>', article)).toThrow(/No recorded trail/)
    expect(() => articleTracks('waymark_viewer.load_json({bad});', article)).toThrow(/could not be read/)
  })
  it('reads a GPX download without forwarding credentials or storing a signed URL', async () => {
    const xml = '<gpx><wpt lat="54" lon="-122"><name>Crête</name></wpt></gpx>'
    const request = vi.fn(async () => new Response(xml))
    const result = await downloadTrail(trailAddress(address)!, request)
    expect(request).toHaveBeenCalledWith(address, expect.objectContaining({ credentials: 'omit', redirect: 'error' }))
    expect(result.items[0]).toMatchObject({ kind: 'waypoint', title: 'Crête', source: { name: 'Some walk.GPX' } })
    expect(JSON.stringify(result)).not.toContain('token')
  })
  it('refuses error pages, oversized bodies and empty GPX', async () => {
    const get = (r: Response) => downloadTrail(trailAddress(address)!, async () => r)
    await expect(get(new Response(null, { status: 404 }))).rejects.toThrow(/download/)
    await expect(get(new Response('', { headers: { 'content-length': '7000000' } }))).rejects.toThrow(/6 MB/)
    await expect(get(new Response(new Uint8Array(6291457)))).rejects.toThrow(/6 MB/)
    await expect(get(new Response('<gpx/>'))).rejects.toThrow(/No waypoints/)
  })
})

describe('a trail in the Field library', () => {
  it('turns a one-way path into a new route with an exact retrace and a single turnaround', () => {
    const track = normaliseContent({ kind: 'track', geometry: line, title: 'Ridge' })!
    const back = normaliseContent(returnRoute(track))!
    expect(back.kind).toBe('route')
    expect(back.geometry).toEqual({
      type: 'LineString',
      coordinates: [
        [-122, 54],
        [-122, 54.01],
        [-122, 54],
      ],
    })
    expect(trailSummary(back)?.shape).toBe('Out and back')
    expect(returnRoute(back)).toBeUndefined()
    expect(track.geometry).toEqual(line)
  })
  it('keeps explicit labels and distinguishes stops on the trail from a neighbouring start or a personal note', async () => {
    let id = 0
    const store = createLibraryStore(memoryBackend(), {
      newId: () => 'trail' + ++id,
      now: () => new Date().toISOString(),
    })
    const stop: LibraryItemInput = { kind: 'waypoint', geometry: point }
    const saved = await store.save([
      { kind: 'route', geometry: line, tags: ['Loop'] },
      { ...stop, title: 'Bridge' },
      { ...stop, title: 'Next start', tags: ['start'] },
      { ...stop, title: 'Personal' },
      { ...stop, title: 'Ridge', tags: ['Viewpoint'] },
      { ...stop, title: 'Far', tags: ['Viewpoint'], geometry: { type: 'Point', coordinates: [-123, 54] } },
    ])
    await store.createList('Walk', { itemIds: saved.slice(0, 3).map((s) => s.item.id) })
    const trail = saved[0].item
    expect(trailSummary(trail)?.shape).toBe('Loop')
    expect(trailPlaces(trail, await store.records()).map((p) => p.title)).toEqual(['Bridge', 'Ridge'])
    const path = trailCoverage(trail)
    expect(path.length).toBeGreaterThan(3)
    expect(path[0]).toEqual([-122, 54])
    expect(path.at(-1)).toEqual([-122, 54.01])
  })
})
