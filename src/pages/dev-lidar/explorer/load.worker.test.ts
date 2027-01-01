import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { expect, it, vi } from 'vitest'
import { readCore } from '../inventory/pointCodec'
import type { PlotRequest, PlotResponse } from './load.worker'
import { PLOTS } from './usePlot'

it('registers all seven BC plots once and keeps their original IDs', () => {
  expect(PLOTS).toEqual(['0-28', '1-19', '4-12', '7-25', '11-11', '13-21', '14-6'])
})

it('opens a PGI1 core once, checks identity and retains legacy inline JSON support', async () => {
  const packed = new Uint8Array(readFileSync(new URL('../inventory/points/0-28.grid', import.meta.url)))
  const asset = '/assets/0-28-viewer.grid'
  const fetchInline = fetch
  const fetchCore = vi.fn(async (url: string) => (url.startsWith('data:') ? fetchInline(url) : new Response(packed)))
  const worker = {
    onmessage: vi.fn<(event: { data: PlotRequest }) => Promise<void>>(),
    postMessage: vi.fn<(data: PlotResponse) => void>(),
  }
  vi.stubGlobal('fetch', fetchCore)
  vi.stubGlobal('self', worker)
  try {
    await import('./load.worker')
    await worker.onmessage({ data: { id: '0-28', asset } })
    expect(fetchCore).toHaveBeenCalledTimes(1)
    expect(fetchCore).toHaveBeenCalledWith(asset, expect.any(Object))
    expect(worker.postMessage.mock.calls[0][0]).toMatchObject({ cloud: { id: '0-28', sourceCount: 660 } })
    await worker.onmessage({ data: { id: '1-19', asset } })
    expect(worker.postMessage.mock.calls[1][0]).toMatchObject({ error: expect.stringMatching(/mismatch/) })
    const core = await readCore(new Response(packed), false)
    const data = gzipSync(JSON.stringify(core)).toString('base64')
    const inline = 'data:application/json,' + encodeURIComponent(JSON.stringify({ encoding: 'gzip-base64', data }))
    await worker.onmessage({ data: { id: '0-28', asset: inline, legacy: true } })
    expect(worker.postMessage.mock.calls[2][0]).toEqual(worker.postMessage.mock.calls[0][0])
    await worker.onmessage({
      data: {
        id: '0-28',
        asset: 'data:application/octet-stream;base64,' + Buffer.from(packed).toString('base64'),
        legacy: false,
      },
    })
    expect(worker.postMessage.mock.calls[3][0]).toEqual(worker.postMessage.mock.calls[0][0])
  } finally {
    vi.unstubAllGlobals()
  }
}, 30000)
