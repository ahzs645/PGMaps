import { describe, expect, it } from 'vitest'
import { settled, settledValue, testRegistry } from '@/lib/state/testing'
import { localWorkbenchRecordsAtom, localWorkbenchStoreAtom, type LocalWorkbenchStore } from './localWorkbench'

function fakeStore(records: { id: string; kind: string }[]) {
  const listed: (string | undefined)[] = []
  const listeners = new Set<() => void>()
  const store: LocalWorkbenchStore = {
    list: async (kind) => {
      listed.push(kind)
      if (kind === 'broken') throw Error('Storage is unavailable')
      return records.filter((record) => kind === undefined || record.kind === kind)
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  return { store, listed, write: () => listeners.forEach((listener) => listener()), listeners }
}

describe('the local workbench lists', () => {
  it('lists a kind once for every reader, and every record for `all`', async () => {
    const fake = fakeStore([
      { id: 'a', kind: 'style' },
      { id: 'b', kind: 'layer' },
    ])
    const registry = testRegistry({ initialValues: [[localWorkbenchStoreAtom, fake.store]] })
    const releases = [
      registry.mount(localWorkbenchRecordsAtom('style')),
      registry.mount(localWorkbenchRecordsAtom('style')),
    ]
    expect(await settledValue(registry, localWorkbenchRecordsAtom('style'))).toEqual([{ id: 'a', kind: 'style' }])
    expect(await settledValue(registry, localWorkbenchRecordsAtom('all'))).toHaveLength(2)
    expect(fake.listed).toEqual(['style', undefined])
    releases.forEach((release) => release())
  })

  it('lists again after a committed write, on one subscription for every kind, ended with the last reader', async () => {
    const fake = fakeStore([{ id: 'a', kind: 'style' }])
    const registry = testRegistry({ initialValues: [[localWorkbenchStoreAtom, fake.store]] })
    const style = registry.mount(localWorkbenchRecordsAtom('style'))
    const layer = registry.mount(localWorkbenchRecordsAtom('layer'))
    await settled(registry, localWorkbenchRecordsAtom('style'))
    expect(fake.listeners.size).toBe(1)
    fake.write()
    await settled(registry, localWorkbenchRecordsAtom('style'))
    await settled(registry, localWorkbenchRecordsAtom('layer'))
    expect(fake.listed.filter((kind) => kind === 'style')).toHaveLength(2)
    expect(fake.listed.filter((kind) => kind === 'layer')).toHaveLength(2)
    style()
    layer()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(fake.listeners.size).toBe(0)
  })

  it('fails with the store’s message', async () => {
    const fake = fakeStore([])
    const registry = testRegistry({ initialValues: [[localWorkbenchStoreAtom, fake.store]] })
    await expect(settledValue(registry, localWorkbenchRecordsAtom('broken'))).rejects.toThrow('Storage is unavailable')
  })
})
