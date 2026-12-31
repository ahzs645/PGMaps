import { expect, it, vi } from 'vitest'
import { readCarrierInventory } from './useCarrierInventory'
import { carrierOpacity, carrierProviders, carrierStyles } from './carrierTiles'
const discovery = 'https://maps.test/pg/carrier-tiles.json'
const signal = new AbortController().signal
const source = { discovery }
const url = 'https://tiles.test/coverage'
it('treats a missing site switch as unpublished but keeps service and connection failures retryable', async () => {
  const missing = new Response('<!doctype html>', { status: 404 })
  const read = vi
    .fn()
    .mockResolvedValueOnce(missing)
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ service: url }))
    .mockResolvedValueOnce(missing)
  expect(await readCarrierInventory(source, signal, read)).toEqual({ base: '', providers: [] })
  expect(read).toHaveBeenCalledTimes(1)
  await expect(readCarrierInventory(source, signal, read)).rejects.toThrow('discovery')
  await expect(readCarrierInventory(source, signal, read)).rejects.toThrow('inventory')
})
it('discovers the same approved subsets without putting a service URL in an app binary', async () => {
  const read = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ service: url + '/' }))
    .mockResolvedValueOnce(Response.json(['bell', 'unknown', 'bell']))
  expect(await readCarrierInventory(source, signal, read)).toEqual({ base: url, providers: ['bell'] })
  expect(read.mock.calls).toEqual([
    [discovery, { signal }],
    [url + '/catalog.json?details=1', { signal }],
  ])
})
it('makes no requests to disabled or untrusted endpoints', async () => {
  const read = vi.fn().mockResolvedValueOnce(Response.json({ service: null }))
  expect(await readCarrierInventory(source, signal, read)).toEqual({ base: '', providers: [] })
  for (const override of [
    'http://bad.test/',
    'https://user:pass@tiles.test',
    'https://tiles.test/../data',
    'https://tiles.test?token=abc',
  ])
    await expect(readCarrierInventory({ ...source, override }, signal, read)).rejects.toThrow()
  expect(read).toHaveBeenCalledTimes(1)
})
it('uses a local or explicit override directly and reports failures for retry', async () => {
  const local = 'http://127.0.0.1:5173/__dev_network_data'
  const read = vi
    .fn()
    .mockResolvedValueOnce(Response.json(['telus']))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
  expect((await readCarrierInventory({ ...source, local }, signal, read)).base).toBe(local)
  await expect(readCarrierInventory({ ...source, local, override: url }, signal, read)).rejects.toThrow()
  expect(read.mock.calls.map(([path]) => path)).toEqual([
    local + '/catalog.json?details=1',
    url + '/catalog.json?details=1',
  ])
})
it('leaves the basemap visible even with every carrier switched on', () => {
  const layers = carrierStyles(url, carrierProviders)
  for (const set of [layers, layers.filter((l) => l.standard), layers.slice(-1)]) {
    const transmission = set.reduce((n, l) => n * (1 - carrierOpacity(l.provider, l.rgba, set.length)), 1)
    expect(transmission).toBeGreaterThanOrEqual(0.49999)
  }
})

it.each([new Response(null, { status: 404 }), Response.json([])])(
  'uses discovery if a development device has no local archives',
  async (response) => {
    const read = vi
      .fn()
      .mockResolvedValueOnce(response)
      .mockResolvedValueOnce(Response.json({ service: url }))
      .mockResolvedValueOnce(
        Response.json({
          providers: ['bell', 'rogers'],
          dates: { telus: '2026-06-24', bell: '2026-06-24', rogers: '2026-07-01' },
        }),
      )
    const result = await readCarrierInventory({ ...source, local: 'http://localhost:5173' }, signal, read)
    expect(result).toEqual({
      base: url,
      providers: ['bell', 'rogers'],
      snapshots: 'Bell · 2026-06-24\nRogers · 2026-07-01',
    })
  },
)
it('does not present a disabled catalogue as a connection problem or follow links after cancellation', async () => {
  const read = vi.fn().mockResolvedValueOnce(Response.json({ providers: [], dates: {} }))
  expect(await readCarrierInventory({ ...source, override: url }, signal, read)).toEqual({ base: url, providers: [] })
  const cancelled = new AbortController()
  cancelled.abort()
  read.mockRejectedValueOnce(Error('cancelled'))
  await expect(
    readCarrierInventory({ ...source, local: 'http://localhost:5173' }, cancelled.signal, read),
  ).rejects.toThrow('cancelled')
  expect(read).toHaveBeenCalledTimes(2)
})
