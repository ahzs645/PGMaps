import { describe, expect, it, vi } from 'vitest'
import { testRegistry, tick } from '@/lib/state/testing'
import type { CableLayoutInput, CableLayoutResult } from '../cableLayout/cableLayout'
import {
  cableLayoutClientAtom,
  cancelLayout,
  layoutEntriesAtom,
  layoutRunAtom,
  OUTSIDE_DESIGNER,
  type CableLayoutClient,
} from './cableLayout'

const input = {} as CableLayoutInput
const result = (spansTotal: number) => ({ spansTotal }) as unknown as CableLayoutResult

/** A search that waits until `finish` is called, reporting progress and recording its signal. */
function slowSearch() {
  const signals: AbortSignal[] = []
  const finishes: Array<() => void> = []
  const search: CableLayoutClient['search'] = (_input, { signal, onProgress }) =>
    new Promise((resolve, reject) => {
      signals.push(signal!)
      onProgress?.(0.5, 4)
      signal!.addEventListener('abort', () => reject(new DOMException('stop', 'AbortError')))
      finishes.push(() => resolve(result(4)))
    })
  return { search, signals, finishes }
}

const registryWith = (search: CableLayoutClient['search']) =>
  testRegistry({
    initialValues: [[cableLayoutClientAtom, { search, analyze: () => Promise.reject(Error('No check here.')) }]],
  })

describe('support search', () => {
  it('reports progress, keeps the result and hands it on', async () => {
    const { search, finishes } = slowSearch()
    const registry = registryWith(search)
    const onDone = vi.fn()
    registry.set(layoutRunAtom('d1'), { kind: 'search', key: 'k1', input, onDone })
    await tick()
    expect(registry.get(layoutEntriesAtom).get('d1')).toMatchObject({ status: 'running', progress: 0.5, spans: 4 })
    finishes[0]()
    await tick()
    expect(registry.get(layoutEntriesAtom).get('d1')).toMatchObject({ key: 'k1', status: 'done', result: result(4) })
    expect(onDone).toHaveBeenCalledWith(result(4))
  })

  it('a newer search interrupts the one running, and Cancel stops it and forgets it', async () => {
    const { search, signals, finishes } = slowSearch()
    const registry = registryWith(search)
    const first = vi.fn()
    registry.set(layoutRunAtom('d1'), { kind: 'search', key: 'k1', input, onDone: first })
    await tick()
    registry.set(layoutRunAtom('d1'), { kind: 'search', key: 'k2', input })
    await tick()
    expect(signals[0].aborted).toBe(true)
    expect(registry.get(layoutEntriesAtom).get('d1')).toMatchObject({ key: 'k2', status: 'running' })
    finishes[0]()
    await tick()
    expect(first).not.toHaveBeenCalled()
    cancelLayout(registry, 'd1')
    await tick()
    expect(signals[1].aborted).toBe(true)
    expect(registry.get(layoutEntriesAtom).has('d1')).toBe(false)
  })

  it('outside the designer’s registry says so, instead of failing on a worker', async () => {
    const registry = testRegistry()
    registry.set(layoutRunAtom('d1'), { kind: 'search', key: 'k1', input })
    await tick()
    expect(registry.get(layoutEntriesAtom).get('d1')).toMatchObject({ status: 'error', error: OUTSIDE_DESIGNER })
    expect(OUTSIDE_DESIGNER).toMatch(/outside the road designer’s ToolState/)
  })
})
