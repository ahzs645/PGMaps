import { expect, it, vi } from 'vitest'
import type { Cloud } from '../../cloud'
import { workerDetail } from './client'
import { serveDetail, type DetailReader, type DetailRequest } from './serve'
import { detailSource, registerDetail, releaseDetail } from './source'

const cloud = (id: number) => ({ ids: new Uint32Array([id]), models: [] }) as unknown as Cloud
const nodes = Array.from({ length: 5 }, () => ({ box: [0, 0, 0, 1, 1, 1] as never, count: 1, depth: 0, parent: -1 }))

function client() {
  const worker = {
    postMessage: vi.fn<(message: DetailRequest) => void>(),
    terminate: vi.fn(),
    onmessage: null as Worker['onmessage'],
    onerror: null as Worker['onerror'],
    onmessageerror: null as Worker['onmessageerror'],
  }
  const source = workerDetail(worker as unknown as Worker, { nodes, count: 5 })
  const reply = (data: unknown) => worker.onmessage!.call(worker as unknown as Worker, { data } as MessageEvent)
  return { worker, source, reply }
}

it('asks for two nodes at a time and fails only the node that could not be read', async () => {
  const { worker, source, reply } = client()
  const loads = [0, 1, 2].map((node) => source.load(node))
  expect(worker.postMessage.mock.calls).toEqual([[{ request: 0, node: 0 }], [{ request: 1, node: 1 }]])
  reply({ request: 1, error: 'Damaged' })
  await expect(loads[1]).rejects.toThrow('Damaged')
  expect(worker.postMessage).toHaveBeenLastCalledWith({ request: 2, node: 2 })
  reply({ request: 2, cloud: cloud(2) })
  reply({ request: 0, cloud: cloud(0) })
  expect((await loads[0]).ids[0]).toBe(0)
  expect((await loads[2]).ids[0]).toBe(2)
})

it('cancels what runs, never sends what still waits, and ignores a late answer', async () => {
  const { worker, source, reply } = client()
  const stops = [0, 1, 2].map(() => new AbortController())
  const loads = stops.map((stop, node) => source.load(node, stop.signal))
  const last = source.load(3)
  stops[2].abort()
  await expect(loads[2]).rejects.toMatchObject({ name: 'AbortError' })
  stops[0].abort()
  await expect(loads[0]).rejects.toMatchObject({ name: 'AbortError' })
  expect(worker.postMessage.mock.calls.slice(2)).toEqual([[{ request: 0, abort: true }], [{ request: 3, node: 3 }]])
  reply({ request: 0, cloud: cloud(0) })
  reply({ request: 3, cloud: cloud(3) })
  expect((await last).ids[0]).toBe(3)
  await expect(source.load(4, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
  expect(worker.postMessage).toHaveBeenCalledTimes(4)
})

it('ends the worker and every open request when its plot closes', async () => {
  const { worker, source } = client()
  const plot = cloud(0)
  registerDetail(plot, source)
  expect(detailSource(plot)).toBe(source)
  const loads = [0, 1, 2].map((node) => source.load(node))
  releaseDetail(plot)
  for (const load of loads) await expect(load).rejects.toMatchObject({ name: 'AbortError' })
  releaseDetail(plot)
  expect(worker.terminate).toHaveBeenCalledOnce()
  expect(detailSource(plot)).toBeNull()
  await expect(source.load(0)).rejects.toMatchObject({ name: 'AbortError' })
})

it('fails open requests when the worker stops by itself', async () => {
  const { worker, source } = client()
  const load = source.load(0)
  worker.onerror!.call(worker as unknown as Worker, {} as ErrorEvent)
  await expect(load).rejects.toThrow(/Open the file again/)
  await expect(source.load(1)).rejects.toThrow(/Open the file again/)
})

it('serves an outline first, then nodes, and stays silent about cancelled ones', async () => {
  const sent: unknown[] = []
  const scope = {
    onmessage: null as ((event: MessageEvent) => unknown) | null,
    postMessage: (message: unknown) => void sent.push(message),
  }
  const read = vi.fn<DetailReader['read']>((node, signal) => {
    if (node === 1) throw Error('Damaged')
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason))
      if (node === 0) resolve(cloud(7))
    })
  })
  serveDetail(scope, async (name: string) => ({ cloud: cloud(name.length), detail: { nodes, count: 5, read } }), 'No')
  const tell = (data: unknown) => scope.onmessage!({ data } as MessageEvent)
  await tell('file')
  expect(sent.pop()).toMatchObject({ detail: { nodes, count: 5 } })
  await tell({ request: 0, node: 0 })
  expect(sent.pop()).toMatchObject({ request: 0, cloud: { ids: new Uint32Array([7]) } })
  await tell({ request: 1, node: 1 })
  expect(sent.pop()).toEqual({ request: 1, error: 'Damaged' })
  await tell({ request: 2, node: 9 })
  expect(sent.pop()).toMatchObject({ request: 2, error: expect.any(String) })
  const pending = tell({ request: 3, node: 2 })
  await tell({ request: 3, abort: true })
  await pending
  expect(sent).toEqual([])
})
