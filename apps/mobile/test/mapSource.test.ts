import { gzipSync, strToU8 } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'
import { reader } from '../src/maps/source'
import { readDataset } from '../src/maps/datasets'

afterEach(() => vi.unstubAllGlobals())

function serve(data: unknown, compressed: boolean) {
  const text = strToU8(JSON.stringify(data))
  const bytes = compressed ? gzipSync(text, { level: 0 }) : text
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array(bytes)))
}

it.each([true, false])('reads large map responses intact with host gzip payload %s', async (compressed) => {
  const payload = { name: 'École · rivière 🌲'.repeat(7500) }
  serve(payload, compressed)
  const r = reader(new AbortController().signal)
  expect(await r.json('/data/example.geojson.gz')).toEqual(payload)
})

it('stops processing a received source when another map takes over', async () => {
  const controller = new AbortController()
  serve({ name: 'x'.repeat(1024 * 1024) }, true)
  const request = reader(controller.signal).json('/data/example.geojson.gz')
  setTimeout(() => controller.abort(), 0)
  await expect(request).rejects.toThrow('Cancelled')
})

it('preserves source order and field labels across batches of places', async () => {
  const features = Array.from({ length: 4100 }, (_, i) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [-123, 54] },
    properties: { location: 'Tower ' + i, operators: ['One', 'Two'], lastChanged: 2026 },
  }))
  serve({ type: 'FeatureCollection', features }, true)
  const { places } = await readDataset('network', new AbortController().signal)
  expect(places.map((p) => p.title)).toEqual(features.map((f) => f.properties.location))
  expect(places[2048].detail).toEqual(['Operators · One, Two', 'Changed · 2026'])
})
