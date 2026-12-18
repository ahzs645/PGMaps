import { expect, it } from 'vitest'
import { testRegistry, tick } from '@/lib/state/testing'
import { provincialProgressAtom, provincialReaderAtom, provincialRunAtom } from './provincialStreams'

it('cancels the old corridor and ignores late evidence status', async () => {
  let old!: AbortSignal
  let late!: () => void
  const registry = testRegistry()
  registry.set(provincialReaderAtom, {
    async load(_ask, signal, report) {
      old = signal
      report({ pending: ['fish'], failures: {} })
      await new Promise<void>((resolve) => {
        late = resolve
      })
      report({ pending: [], failures: { fish: 'late' } })
    },
  })
  registry.set(provincialRunAtom, { bounds: [-123, 53, -122.95, 53.05], publish: () => {} })
  await tick()
  expect(registry.get(provincialProgressAtom)?.pending).toEqual(['fish'])
  registry.set(provincialRunAtom, null)
  await tick()
  expect(old.aborted).toBe(true)
  late()
  await tick()
  expect(registry.get(provincialProgressAtom)).toBeNull()
})
