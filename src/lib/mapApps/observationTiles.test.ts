import { afterEach, expect, it, vi } from 'vitest'
import snapshot from '../../../public/data/projects/inaturalist-species-at-risk-live-bc.json'
import type { ProjectStoryLayerDef } from '@pgmaps/geo-toolkit/projects/storyTypes'
import { observationArchive, probeObservationTiles } from './observationTiles'

const layer = snapshot.workspace.layers[0] as ProjectStoryLayerDef
const archive = observationArchive(layer)!
const url = 'https://example.org' + archive.path
const header = 'PMTiles\x03'
afterEach(() => vi.unstubAllGlobals())

it('only streams exact snapshots with all requested fields and no joins', () => {
  expect(archive.count).toBeGreaterThan(100000)
  expect(observationArchive({ ...layer, data: url })).toBeUndefined()
  expect(observationArchive({ ...layer, geometry: 'polygon' })).toBeUndefined()
  expect(observationArchive({ ...layer, selectionDetailProperty: 'unknown' })).toBeUndefined()
  expect(
    observationArchive({ ...layer, attributes: { data: 'more', attributeProperty: 'id', boundaryProperty: 'id' } }),
  ).toBeUndefined()
})

it('checks for partial content and a v3 header before using the native or web archive', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const { signal } = new AbortController()
  for (const response of [
    new Response(header),
    new Response('<html>', { status: 206 }),
    new Response('', { status: 404 }),
  ]) {
    fetch.mockResolvedValueOnce(response)
    expect(await probeObservationTiles(archive, url, signal)).toBeUndefined()
  }
  fetch.mockRejectedValueOnce(Error('unreachable'))
  expect(await probeObservationTiles(archive, url, signal)).toBeUndefined()
  fetch.mockResolvedValueOnce(new Response(header, { status: 206 }))
  expect(await probeObservationTiles(archive, url, signal)).toEqual({
    count: archive.count,
    bytes: archive.bytes,
    pmtilesUrl: url,
    sourceLayer: 'observations',
  })
  expect(fetch.mock.calls[0][1].headers.Range).toBe('bytes=0-7')
})

it('does not start a full download for an abandoned chapter', async () => {
  const controller = new AbortController()
  vi.stubGlobal(
    'fetch',
    (_url: string, { signal }: RequestInit) =>
      new Promise((_, reject) => signal?.addEventListener('abort', () => reject(Error('Aborted')))),
  )
  const check = probeObservationTiles(archive, url, controller.signal)
  controller.abort()
  await expect(check).rejects.toThrow('Cancelled')
})
