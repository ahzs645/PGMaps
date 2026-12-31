import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import type { FetchFn } from '@/lib/state/services'
import type { SurveyReview } from '../survey'
import { loadPointSource } from './pointSource'

const url = 'https://survey.example.org/direct.copc.laz?archive=1'
const sample = readFileSync(new URL('../../../../tests/fixtures/compound-wkt2.copc.laz', import.meta.url))
const prefix = new Uint8Array(65536)
const source = { id: 'direct', name: 'direct.copc.laz', kind: 'copc' as const, url }
const control = () => ({
  loadPointCloud: vi.fn(),
  loadPointCloudStreaming: vi.fn(),
  loadPointCloudEptStreaming: vi.fn(),
})

async function open(fetch: FetchFn, signal = new AbortController().signal, onSurvey?: (review: SurveyReview) => void) {
  const viewer = control()
  await loadPointSource(viewer, source, signal, { fetch, onSurvey })
  expect(viewer.loadPointCloud).not.toHaveBeenCalled()
  expect(viewer.loadPointCloudStreaming).toHaveBeenCalledWith(
    url,
    expect.objectContaining({ getRange: expect.any(Function) }),
  )
  return viewer.loadPointCloudStreaming.mock.calls[0][1].getRange as (start: number, end: number) => Promise<Uint8Array>
}

it('reuses the first direct range, including short files behind CORS that hides Content-Range', async () => {
  for (const exposed of [true, false]) {
    const fetch = vi.fn<FetchFn>(async (target, init) => {
      expect(target).toBe(url)
      expect(init).toMatchObject({ credentials: 'omit', redirect: 'follow', headers: { Range: 'bytes=0-65535' } })
      const headers = new Headers()
      if (exposed) headers.set('Content-Range', `bytes 0-${sample.length - 1}/${sample.length}`)
      return new Response(Uint8Array.from(sample), { status: 206, headers })
    })
    const inspect = vi.fn<(review: SurveyReview) => void>()
    const get = await open(fetch, undefined, inspect)
    expect(inspect).toHaveBeenCalledOnce()
    const [survey] = inspect.mock.calls[0]
    expect(survey).toMatchObject({
      scope: 'stream',
      las: { version: '1.4', pointFormat: 6 },
      evidence: { format: 'copc', points: 512, crs: 'EPSG:3157', verticalDatum: 'EPSG:6647' },
    })
    expect(survey.evidence.bytes).toBe(exposed ? sample.length : undefined)
    expect(JSON.stringify(survey)).not.toMatch(/https|archive|direct|\.laz|PROJCRS|bounds|minimum|maximum/i)
    const bytes = await get(0, 65536)
    expect(bytes).toEqual(Uint8Array.from(sample))
    structuredClone(bytes, { transfer: [bytes.buffer] })
    expect(await get(2000, 2100)).toEqual(Uint8Array.from(sample.subarray(2000, 2100)))
    expect(fetch).toHaveBeenCalledTimes(1)
  }
})

it('streams even when the prefix cannot be inspected and never guesses a hidden total', async () => {
  for (const readable of [true, false]) {
    const bytes = new Uint8Array(65536)
    if (readable) bytes.set(sample)
    const fetch = vi.fn<FetchFn>(async () => new Response(bytes, { status: 206 }))
    const inspect = vi.fn<(review: SurveyReview) => void>()
    const get = await open(fetch, undefined, inspect)
    expect(await get(0, 65536)).toHaveLength(65536)
    expect(fetch).toHaveBeenCalledOnce()
    expect(inspect).toHaveBeenCalledTimes(readable ? 1 : 0)
    if (readable) expect(inspect.mock.calls[0][0].evidence.bytes).toBeUndefined()
  }
})

it('requires a bounded 206 response for every standalone COPC range', async () => {
  for (const exposed of [true, false]) {
    const reads: string[] = []
    const controller = new AbortController()
    const get = await open(async (_, init) => {
      const range = new Headers(init?.headers).get('range')!
      reads.push(range)
      const [start, end] = range.slice(6).split('-').map(Number)
      const headers = new Headers()
      if (exposed) headers.set('Content-Range', `bytes ${start}-${end}/200000`)
      return new Response(new Uint8Array(end - start + 1), { status: 206, headers })
    }, controller.signal)
    expect(await get(0, 65536)).toHaveLength(65536)
    expect(await get(70000, 70016)).toHaveLength(16)
    await expect(get(70000, 70000 + 17 * 1024 ** 2)).rejects.toThrow(/oversized/)
    controller.abort()
    await expect(get(70016, 70032)).rejects.toThrow()
    expect(reads).toEqual(['bytes=0-65535', 'bytes=70000-70015'])
  }
})

it('cancels a server that ignores Range before reading its body or starting a whole-file fallback', async () => {
  const cancel = vi.fn()
  const fetch = vi.fn<FetchFn>(async () => new Response(new ReadableStream({ cancel }), { status: 200 }))
  const viewer = control()
  await expect(loadPointSource(viewer, source, new AbortController().signal, { fetch })).rejects.toThrow(/206/)
  expect(cancel).toHaveBeenCalledOnce()
  expect(fetch).toHaveBeenCalledOnce()
  expect(viewer.loadPointCloud).not.toHaveBeenCalled()
  expect(viewer.loadPointCloudStreaming).not.toHaveBeenCalled()
})

it('rejects truncated, conflicting and oversized direct range responses', async () => {
  for (const response of [
    new Response(new Uint8Array(10), { status: 206 }),
    new Response(Uint8Array.from(sample.subarray(0, 2000)), { status: 206 }),
    new Response(prefix, { status: 206, headers: { 'Content-Range': 'bytes 1-65536/100000' } }),
    new Response(prefix, { status: 206, headers: { 'Content-Range': 'bytes 0-65535/1' } }),
    new Response(new Uint8Array(65535), { status: 206, headers: { 'Content-Length': '65536' } }),
    new Response(new Uint8Array(65537), { status: 206 }),
  ])
    await expect(open(async () => response)).rejects.toThrow(/truncated|206|limit/)
  for (const response of [
    new Response(new Uint8Array(16), { status: 200 }),
    new Response(new Uint8Array(16), { status: 206, headers: { 'Content-Range': 'bytes 70000-70015/100008' } }),
    new Response(new Uint8Array(17), { status: 206 }),
    new Response(new Uint8Array(15), { status: 206 }),
  ]) {
    const fetch = vi
      .fn<FetchFn>()
      .mockResolvedValueOnce(
        new Response(prefix, {
          status: 206,
          headers: { 'Content-Range': 'bytes 0-65535/200000' },
        }),
      )
      .mockResolvedValueOnce(response)
    const get = await open(fetch)
    await expect(get(70000, 70016)).rejects.toThrow(/truncated|206|limit/)
    expect(fetch).toHaveBeenCalledTimes(2)
  }
})

it('cancels a direct range even while its response body is stalled', async () => {
  const controller = new AbortController()
  const cancel = vi.fn()
  const body = new ReadableStream({ cancel })
  const pending = open(async () => new Response(body, { status: 206 }), controller.signal)
  await vi.waitFor(() => expect(body.locked).toBe(true))
  controller.abort()
  await expect(pending).rejects.toThrow()
  expect(cancel).toHaveBeenCalledOnce()
})
