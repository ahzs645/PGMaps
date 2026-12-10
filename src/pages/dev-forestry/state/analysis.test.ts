import { Atom, type AtomRegistry } from 'effect/reactivity'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { fakeWorkers, testRegistry, tick } from '@/lib/state/testing'
import type { AnalysisInput, AnalysisResult, ReverseInput } from '../types'
import {
  analysisChannelAtom,
  analysisRunAtom,
  analysisStateAtom,
  analysisWorkerAtom,
  reverseRunAtom,
  reverseStateAtom,
  WORKER_STOPPED,
} from './analysis'

const forwardInput = {} as AnalysisInput
const reverseInput = {} as ReverseInput
const result = { stations: [] } as unknown as AnalysisResult

describe('the analysis run on its one worker', () => {
  let registry: AtomRegistry.AtomRegistry
  let workers: ReturnType<typeof fakeWorkers>
  let unmount: Array<() => void> = []
  const sent = (index: number) => workers.made[index].sent as Array<{ type: string; requestId: number }>
  const forward = () => registry.get(analysisStateAtom)
  const reverse = () => registry.get(reverseStateAtom)

  beforeEach(() => {
    workers = fakeWorkers()
    registry = testRegistry({ initialValues: [[analysisWorkerAtom, { start: workers.start }]] })
    // The page reads both states for as long as it is open.
    unmount = [registry.mount(analysisStateAtom), registry.mount(reverseStateAtom)]
  })
  afterEach(() => {
    unmount.forEach((stop) => stop())
    registry.dispose()
  })

  it('reads running at once, then the answer, which only the run’s own request id can give', async () => {
    registry.set(analysisRunAtom, forwardInput)
    expect(forward().status).toBe('running')
    expect(forward().result).toBeNull()
    await tick()
    expect(sent(0)[0]).toMatchObject({ type: 'analyze', requestId: expect.any(Number) })
    workers.made[0].answer({
      type: 'progress',
      requestId: sent(0)[0].requestId,
      progress: { phase: 'terrain', completed: 1, total: 2 },
    })
    await tick()
    expect(forward()).toMatchObject({ status: 'running', progress: { completed: 1 } })
    workers.made[0].answer({ type: 'result', requestId: sent(0)[0].requestId + 1, result })
    await tick()
    expect(forward().status).toBe('running')
    workers.made[0].answer({ type: 'result', requestId: sent(0)[0].requestId, result })
    await tick()
    expect(forward()).toMatchObject({ status: 'ready', result })
  })

  it('settles a forward run that a reverse run replaced, stopping its worker', async () => {
    registry.set(analysisRunAtom, forwardInput)
    await tick()
    registry.set(reverseRunAtom, reverseInput)
    await tick()
    expect(reverse().status).toBe('running')
    // The forward run's worker is gone, so nothing will ever answer it: its state must not stay `running`.
    expect(workers.made[0].terminated).toBe(true)
    expect(forward().status).toBe('idle')
  })

  it('keeps a forward result when a reverse run starts after it', async () => {
    registry.set(analysisRunAtom, forwardInput)
    await tick()
    workers.made[0].answer({ type: 'result', requestId: sent(0)[0].requestId, result })
    await tick()
    registry.set(reverseRunAtom, reverseInput)
    await tick()
    expect(forward()).toMatchObject({ status: 'ready', result })
    expect(workers.made).toHaveLength(1)
  })

  it('never lets a superseded run write its answer', async () => {
    registry.set(analysisRunAtom, forwardInput)
    await tick()
    registry.set(reverseRunAtom, reverseInput)
    await tick()
    const [first, second] = workers.made
    const forwardId = (first.sent[0] as { requestId: number }).requestId
    // A late message from the forward request, even on the reverse worker, is ignored.
    second.answer({ type: 'error', requestId: forwardId, message: 'late forward failure' })
    await tick()
    expect(forward().error).toBeNull()
    expect(reverse().status).toBe('running')
    second.answer({ type: 'error', requestId: sent(1)[0].requestId, message: 'no roads' })
    await tick()
    expect(reverse()).toMatchObject({ status: 'error', error: 'no roads' })
  })

  it('keeps an idle worker for the next run; stops one still working', async () => {
    registry.set(analysisRunAtom, forwardInput)
    await tick()
    workers.made[0].answer({ type: 'result', requestId: sent(0)[0].requestId, result })
    await tick()
    registry.set(analysisRunAtom, forwardInput)
    await tick()
    expect(workers.made).toHaveLength(1)
    expect(workers.made[0].terminated).toBe(false)
    expect(sent(0)).toHaveLength(2)
    registry.set(analysisRunAtom, forwardInput)
    await tick()
    expect(workers.made[0].terminated).toBe(true)
    expect(workers.made).toHaveLength(2)
    workers.made[1].answer({ type: 'result', requestId: sent(1)[0].requestId, result })
    await tick()
    expect(forward()).toMatchObject({ status: 'ready', result })
  })

  it('reads a worker that stops as an error, and starts another for the next run', async () => {
    registry.set(analysisRunAtom, forwardInput)
    await tick()
    workers.made[0].fail('')
    await tick()
    expect(forward()).toMatchObject({ status: 'error', error: WORKER_STOPPED })
    expect(workers.made[0].terminated).toBe(true)
    registry.set(analysisRunAtom, forwardInput)
    await tick()
    expect(workers.made).toHaveLength(2)
  })

  it('Cancel (a stop and a reset) settles both and stops the worker', async () => {
    registry.set(analysisRunAtom, forwardInput)
    await tick()
    registry.get(analysisChannelAtom).connection.stop()
    registry.set(analysisRunAtom, Atom.Reset)
    registry.set(reverseRunAtom, Atom.Reset)
    await tick()
    expect(forward().status).toBe('idle')
    expect(reverse().status).toBe('idle')
    expect(workers.made[0].terminated).toBe(true)
  })

  it('stops the worker when the page goes', async () => {
    registry.set(analysisRunAtom, forwardInput)
    await tick()
    unmount.forEach((stop) => stop())
    unmount = []
    registry.dispose()
    expect(workers.made[0].terminated).toBe(true)
  })
})
