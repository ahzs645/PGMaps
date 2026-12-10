import { RegistryProvider } from '@effect/atom-react'
import { useEffect } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { tick } from '@/lib/state/testing'
import { analysisWorkerAtom } from './state/analysis'

import type { AnalysisInput, AnalysisResult, ReverseInput } from './types'
import type { AnalysisWorkerResponse } from './analysisWorkerMessages'
import { useVisibilityAnalysis, type AnalysisController } from './useVisibilityAnalysis'

/** A worker that only records what it was sent; the test answers for it. */
class FakeWorker {
  static made: FakeWorker[] = []
  onmessage: ((event: MessageEvent<AnalysisWorkerResponse>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  sent: Array<{ type: string; requestId: number }> = []
  terminated = false
  constructor() {
    FakeWorker.made.push(this)
  }
  postMessage(message: { type: string; requestId: number }) {
    this.sent.push(message)
  }
  terminate() {
    this.terminated = true
  }
  answer(message: AnalysisWorkerResponse) {
    if (this.terminated) return
    this.onmessage?.({ data: message } as MessageEvent<AnalysisWorkerResponse>)
  }
}

let hook: AnalysisController | null = null
function Probe() {
  const value = useVisibilityAnalysis()
  useEffect(() => void (hook = value))
  return null
}

const forwardInput = {} as AnalysisInput
const reverseInput = {} as ReverseInput
const current = () => {
  if (!hook) throw new Error('hook not mounted')
  return hook
}

/** Lets the runs' effects and the page's render follow a step. */
const step = (change: () => void) =>
  act(async () => {
    change()
    await tick()
  })

describe('forward and reverse runs on the one worker', () => {
  let renderer: ReactTestRenderer | null = null
  beforeEach(async () => {
    FakeWorker.made = []
    // The page's registry, its analysis worker the test's fake (`state/web.ts` gives the browser's).
    await act(async () => {
      renderer = create(
        <RegistryProvider initialValues={[[analysisWorkerAtom, { start: () => new FakeWorker() }]]}>
          <Probe />
        </RegistryProvider>,
      )
    })
  })
  afterEach(async () => {
    await act(async () => renderer?.unmount())
    renderer = null
    hook = null
  })

  it('settles a forward run that a reverse run replaced', async () => {
    await step(() => current().run(forwardInput))
    expect(current().state.status).toBe('running')
    await step(() => current().runReverse(reverseInput))
    expect(current().reverseState.status).toBe('running')
    // The forward run's worker is gone, so nothing will ever answer it: its state must not stay `running`.
    expect(FakeWorker.made[0].terminated).toBe(true)
    expect(current().state.status).not.toBe('running')
  })

  it('settles a reverse run that a forward run replaced', async () => {
    await step(() => current().runReverse(reverseInput))
    await step(() => current().run(forwardInput))
    expect(current().reverseState.status).not.toBe('running')
    expect(current().state.status).toBe('running')
  })

  it('keeps a forward result when a reverse run starts after it', async () => {
    await step(() => current().run(forwardInput))
    const [worker] = FakeWorker.made
    const result = { stations: [] } as unknown as AnalysisResult
    await step(() => worker.answer({ type: 'result', requestId: worker.sent[0].requestId, result }))
    expect(current().state.status).toBe('ready')
    await step(() => current().runReverse(reverseInput))
    expect(current().state).toMatchObject({ status: 'ready', result })
  })

  it('never lets a superseded run write its answer', async () => {
    await step(() => current().run(forwardInput))
    const [forward] = FakeWorker.made
    await step(() => current().runReverse(reverseInput))
    const [, reverse] = FakeWorker.made
    // A late message from the forward request, even on the reverse worker, is ignored.
    await step(() =>
      reverse.answer({ type: 'error', requestId: forward.sent[0].requestId, message: 'late forward failure' }),
    )
    expect(current().state.error).toBeNull()
    expect(current().reverseState.status).toBe('running')
    await step(() => reverse.answer({ type: 'error', requestId: reverse.sent[0].requestId, message: 'no roads' }))
    expect(current().reverseState).toMatchObject({ status: 'error', error: 'no roads' })
    expect(current().state.status).not.toBe('running')
  })

  it('cancel settles both', async () => {
    await step(() => current().run(forwardInput))
    await step(() => current().cancel())
    expect(current().state.status).toBe('idle')
    expect(current().reverseState.status).toBe('idle')
  })

  it('keeps an idle worker for the next run, with what it read; stops one still working', async () => {
    await step(() => current().run(forwardInput))
    const [first] = FakeWorker.made
    const result = { stations: [] } as unknown as AnalysisResult
    await step(() => first.answer({ type: 'result', requestId: first.sent[0].requestId, result }))
    await step(() => current().run(forwardInput))
    expect(FakeWorker.made).toHaveLength(1)
    expect(first.terminated).toBe(false)
    expect(first.sent).toHaveLength(2)
    // Superseded while it works: a new worker, and the old one's late answer is ignored.
    await step(() => current().run(forwardInput))
    expect(first.terminated).toBe(true)
    expect(FakeWorker.made).toHaveLength(2)
    await step(() =>
      FakeWorker.made[1].answer({ type: 'result', requestId: FakeWorker.made[1].sent[0].requestId, result }),
    )
    expect(current().state).toMatchObject({ status: 'ready', result })
  })
})
