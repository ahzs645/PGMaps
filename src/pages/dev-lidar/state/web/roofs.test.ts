import { AsyncResult, Atom } from 'effect/reactivity'
import { expect, it, vi } from 'vitest'
import { sha256Hex } from '@/lib/sha256'
import { fakeWorkers, settledValue, testRegistry } from '@/lib/state/testing'
import { roofTilesAtom, roofWorkerAtom } from './roofs'
import type { RoofRequest } from '../../buildings/roofRequest'

const request: RoofRequest = {
  format: 'tiles',
  source: 'a',
  candidates: 'b',
  engine: 'test',
  sequence: 'mismatch',
  records: [],
}
const url = 'https://example.org/models.city.jsonl'

it('checks the sequence hash before starting a worker', async () => {
  const worker = fakeWorkers()
  const registry = testRegistry({
    fetch: async () => new Response('changed'),
    initialValues: [[roofWorkerAtom, { start: worker.start }]],
  })
  try {
    registry.set(roofTilesAtom, { url, request })
    await expect(settledValue(registry, roofTilesAtom)).rejects.toThrow(/checksum/)
    expect(worker.made).toHaveLength(0)
  } finally {
    registry.dispose()
  }
})

it('terminates a cancelled tile worker and ignores any late reply', async () => {
  const worker = fakeWorkers()
  const bytes = new Uint8Array([1, 2, 3])
  const sequence = await sha256Hex(bytes.buffer)
  const registry = testRegistry({
    fetch: async () => new Response(bytes),
    initialValues: [[roofWorkerAtom, { start: worker.start }]],
  })
  const release = registry.mount(roofTilesAtom)
  try {
    registry.set(roofTilesAtom, { url, request: { ...request, sequence } })
    await vi.waitFor(() => expect(worker.made).toHaveLength(1))
    expect(worker.made[0].sent[0]).toMatchObject({ sequence, bytes: bytes.buffer })
    registry.set(roofTilesAtom, Atom.Reset)
    expect(worker.made[0].terminated).toBe(true)
    worker.made[0].answer({ kind: 'tiles' })
    expect(AsyncResult.isInitial(registry.get(roofTilesAtom))).toBe(true)
  } finally {
    release()
    registry.dispose()
  }
})
