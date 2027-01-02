import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { expect, it, vi } from 'vitest'
import { decodeReturnFields } from '../inventory/returnFields'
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
    // The recorded fields come with the core and never with another one.
    const recorded = new Uint8Array(readFileSync(new URL('../inventory/points/0-28.returns', import.meta.url)))
    fetchCore.mockResolvedValueOnce(new Response(packed)).mockResolvedValueOnce(new Response(recorded))
    await worker.onmessage({ data: { id: '0-28', asset, fields: '/assets/0-28.returns' } })
    const answer = worker.postMessage.mock.calls.pop()![0]
    if (!('cloud' in answer)) throw Error(answer.error)
    const { cloud } = answer
    expect(cloud.scanDegrees).toBe(true)
    for (const key of [
      'intensity',
      'returnNumber',
      'numberOfReturns',
      'classification',
      'scanAngle',
      'pointSource',
      'gpsTime',
    ] as const)
      expect(cloud[key]).toHaveLength(660)
    expect(cloud.returnNumber!.every((v, i) => v >= 1 && v <= cloud.numberOfReturns![i])).toBe(true)
    // The survey was flown on 13 July 2024, in adjusted standard GPS time.
    expect(
      cloud.gpsTime!.every((t) => Math.abs(t + 1e9 + 315964800 - 18 - Date.UTC(2024, 6, 13, 18) / 1000) < 43200),
    ).toBe(true)
    expect([...new Set(cloud.pointSource)].every((id) => [10005, 10006, 20005, 20006].includes(id))).toBe(true)
    const own = await readCore(new Response(packed), false)
    const body = await new Response(
      new Blob([recorded]).stream().pipeThrough(new DecompressionStream('gzip')),
    ).arrayBuffer()
    expect(() => decodeReturnFields(body, { ...own, chunk: '1-19' })).toThrow(/Invalid recorded/)
    expect(() => decodeReturnFields(body.slice(0, -1), own)).toThrow(/Invalid recorded/)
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
