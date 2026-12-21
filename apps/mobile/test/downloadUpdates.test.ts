import { it, expect, vi } from 'vitest'
import { updateBatch } from '../src/offline/checkUpdates'
import { inventory } from '../src/offline/inventory'
import { validArea, type Area } from '../src/offline/area'
import { reader } from '../src/maps/source'
import { contentRevision, revisionPath, revisionSources } from '@/lib/mapApps/sourceRevisions'
import { sourceVersion, planet, type Version } from '../src/offline/versions'

const path = '/data/citypg/parks.json'
const saved: Area = {
  id: '00000000-0000-0000-0000-000000000001',
  mode: 'parks',
  name: 'Parks',
  bounds: [-124, 53, -122, 54],
  camera: { lng: -123, lat: 53.8, z: 12 },
  savedAt: '2026-11-05T12:00:00Z',
  tiles: 0,
  records: 1,
  bytes: 160,
  versions: [{ path, tag: '"old"' }],
}
const none = async () => ({ places: [] })
const signal = () => new AbortController().signal
const reply = (body: unknown) => new Response(JSON.stringify(body))
it('shares manifest reads, compares project and basemap editions independently, and keeps the old snapshot', async () => {
  const request = vi.fn(async (input: RequestInfo | URL) =>
    String(input) === planet
      ? reply({ tiles: ['https://tiles.openfreemap.org/planet/20261201_1/{z}/{x}/{y}.pbf'] })
      : reply({ projects: [{ catalog: { slug: 'park' }, revision: 'aabbccddeeff' }] }),
  )
  const guide = { file: 'park.json', kind: 'map-story', source: '', metrics: [], revision: 'aabbccddeeff' }
  const area: Area = { ...saved, mode: 'projects', tiles: 5, basemapVersion: '20261201_1' }
  const check = updateBatch(
    signal(),
    async () => ({ places: [{ title: 'Park', layer: 'Story', detail: [], project: 'park', facts: { guide } }] }),
    request,
  )
  const [same, different] = await Promise.all([check(area), check({ ...area, basemapVersion: '20261001_1' })])
  expect(same.label).toBe('Checked versions match')
  expect(same.basemap).toEqual({ status: 'same', edition: '20261201_1' })
  expect(different.basemap).toEqual({ status: 'changed', edition: '20261201_1' })
  expect(different.changed).toBe(true)
  expect(different.detail).toContain('basemap edition')
  guide.revision = '123456abcdef'
  expect((await check(area)).detail).toContain('different project revision')
  expect(request).toHaveBeenCalledTimes(2)
  expect(area.basemapVersion).toBe('20261201_1')
})
it('checks file metadata once with HEAD and exposes only known updates in the filter', async () => {
  const headers = new Headers({ etag: 'W/"new"' })
  const latest = sourceVersion(path, headers)
  const request = vi.fn(async () => new Response(null, { headers }))
  const check = updateBatch(signal(), none, request)
  const current = { ...saved, id: '00000000-0000-0000-0000-000000000002', versions: [latest] }
  const result = await check(saved)
  expect(result.changed).toBe(true)
  expect((await check(current)).changed).toBe(false)
  expect(latest.tag).toBe('"new"')
  expect(request).toHaveBeenCalledTimes(1)
  expect(request).toHaveBeenCalledWith(
    expect.stringContaining('parks.json'),
    expect.objectContaining({ method: 'HEAD' }),
  )
  const items = inventory([saved, current], new Date(), 'updates', new Map([[saved.id, result]]))
  expect(items.rows.map((i) => i.area)).toEqual([saved])
  expect(items.bytes).toBe(320)
})
it('respects legacy dates and leaves unsupported, partial and failed checks explicit', async () => {
  const modified = 'Thu, 05 Nov 2026 12:00:00 GMT'
  const check = updateBatch(signal(), none, async () => new Response(null, { headers: { 'last-modified': modified } }))
  expect((await check(saved)).label).toBe('Version unavailable')
  expect((await check({ ...saved, savedAt: '2026-11-04T00:00:00Z' })).changed).toBe(true)
  expect((await check({ ...saved, versions: [{ path, modified }], tiles: 1 })).label).toBe('Partially checked')
  const fail = updateBatch(signal(), none, async () => new Response(null, { status: 503 }))
  expect(await fail(saved)).toMatchObject({ label: 'Check incomplete', changed: false, failed: true })
  expect((await fail({ ...saved, versions: undefined })).label).toBe('Version unavailable')
})
it('never follows an imported URL or a query and stops work on cancellation', async () => {
  const request = vi.fn(async () => new Response(null))
  const c = new AbortController()
  const check = updateBatch(c.signal, none, request)
  expect(validArea(saved)).toBe(true)
  for (const path of ['https://example.invalid/other', '/data/../private', '/data/a?q=lat', '/data/%2e%2e/local']) {
    const area = { ...saved, versions: [{ path }] }
    expect(validArea(area)).toBe(false)
    expect((await check(area)).label).toBe('Version unavailable')
  }
  c.abort()
  expect((await check(saved)).failed).toBe(true)
  expect(request).not.toHaveBeenCalled()
})

it('does not promote a Pages rebuild or an older mirror to an update', async () => {
  const timestamp = (seconds: number, bytes: number) => ({
    path,
    tag: '"' + seconds.toString(16) + '-' + bytes.toString(16) + '"',
    modified: new Date(seconds * 1000).toUTCString(),
  })
  const original = timestamp(1780000000, 400)
  const run = (after: Version) =>
    updateBatch(
      signal(),
      none,
      async () => new Response(null, { headers: { etag: 'W/' + after.tag, 'last-modified': after.modified! } }),
    )({ ...saved, versions: [original] })
  expect((await run(original)).label).toBe('Checked versions match')
  expect((await run(timestamp(1780100000, 400))).label).toBe('Version unavailable')
  expect((await run(timestamp(1779900000, 450))).changed).toBe(false)
  expect((await run(timestamp(1780100000, 402))).changed).toBe(true)
})

it('verifies exact Food Safety inputs across rebuilds and catches equal-length edits in a single shared read', async () => {
  const path = revisionSources[0]
  const text = '[{"name":"Café"}]'
  const versions: Version[] = []
  const get = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(text, { headers: { etag: '"first"' } }))
  try {
    expect(await (await reader(signal(), versions).raw(path)).json()).toEqual(JSON.parse(text))
  } finally {
    get.mockRestore()
  }
  expect(versions[0].revision).toBe(contentRevision(text))
  const request = vi.fn(async () => reply({ [path]: contentRevision(text) }))
  const check = updateBatch(signal(), none, request)
  const [food, explorer] = await Promise.all([
    check({ ...saved, mode: 'food', versions }),
    check({
      ...saved,
      mode: 'explorer',
      versions: [{ path, revision: contentRevision(text.replace('Café', 'Caff')) }],
    }),
  ])
  expect(food.label).toBe('Checked versions match')
  expect(explorer.changed).toBe(true)
  expect(request).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining(revisionPath),
    expect.objectContaining({ method: 'GET' }),
  )
  expect(validArea({ ...saved, versions: [{ path, revision: 'malformed' }] })).toBe(false)
})

it('falls back to HEAD when a site lacks content revisions', async () => {
  const path = revisionSources[0]
  const revision = contentRevision('[]')
  const request = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) =>
    init?.method === 'HEAD' ? new Response(null, { headers: { etag: '"old"' } }) : new Response(null, { status: 404 }),
  )
  const result = await updateBatch(signal(), none, request)({ ...saved, versions: [{ path, tag: '"old"', revision }] })
  expect(result.label).toBe('Checked versions match')
  expect(request).toHaveBeenCalledTimes(2)
})
it('reads a terrain pack without the network: a stale forecast is an update, terrain never is', async () => {
  const resource = (source: 'elevation' | 'weather', extra: object = {}) => ({
    source,
    kind: source === 'weather' ? ('snapshot' as const) : ('tiles' as const),
    file: source + '.g1.' + (source === 'weather' ? 'json' : 'pmtiles'),
    bytes: 10,
    fetchedAt: '2026-12-01T00:00:00Z',
    credit: 'x',
    ...extra,
  })
  const pack = (weather: object) => ({ resources: [resource('elevation'), resource('weather', weather)] }) as never
  const area: Area = {
    ...saved,
    records: 0,
    pack: { generation: 1 } as never,
  }
  const request = vi.fn(async () => new Response(null))
  const stale = await updateBatch(signal(), none, request, () => pack({ staleAt: '2026-12-01T03:00:00Z' }))(area)
  expect(stale.changed).toBe(true)
  expect(stale.detail).toContain('weather')
  const current = await updateBatch(signal(), none, request, () => pack({ staleAt: '2999-01-01T00:00:00Z' }))(area)
  expect(current.changed).toBe(false)
  expect(current.label).toBe('Checked versions match')
  expect((await updateBatch(signal(), none, request, () => undefined)(area)).failed).toBe(true)
  expect(request).not.toHaveBeenCalled()
})
