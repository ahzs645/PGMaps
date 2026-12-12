import { it, expect, vi } from 'vitest'
import { updateBatch } from '../src/offline/checkUpdates'
import { inventory } from '../src/offline/inventory'
import { validArea, type Area } from '../src/offline/area'
import { sourceVersion, planet } from '../src/offline/versions'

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
