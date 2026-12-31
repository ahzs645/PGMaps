import { afterEach, expect, it, vi } from 'vitest'
import { visitorWorker } from './visitorWorker'

const text = 'var e=`{"v":[],"e":[],"t":[],"places":[]}`'

function setup() {
  vi.useFakeTimers()
  let count = 0
  const create = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:' + ++count)
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  const workers: Thread[] = []
  class Thread {
    onmessage?: (event: { data: string }) => void
    onerror?: () => void
    terminate = vi.fn()
    postMessage = vi.fn()
    constructor(readonly url: string) {
      workers.push(this)
    }
  }
  vi.stubGlobal('Worker', Thread)
  return { ...visitorWorker('route.js', text), workers, create, revoke }
}

afterEach(() => {
  vi.runOnlyPendingTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('shares a script between entrances but keeps calculations and cancellation separate', async () => {
  const { run, workers, create, revoke } = setup()
  const first = new AbortController()
  const next = new AbortController()
  const outside = run(text, { from: 'P01' }, first.signal)
  const inside = run(text, { from: '06-201' }, next.signal)
  expect(create).toHaveBeenCalledTimes(1)
  expect(workers).toHaveLength(2)
  expect(workers[1].url).toBe(workers[0].url)
  expect(workers[1].postMessage).toHaveBeenCalledWith({ from: '06-201' })
  first.abort()
  await expect(outside).rejects.toBe(first.signal.reason)
  expect(workers[0].terminate).toHaveBeenCalledOnce()
  vi.advanceTimersByTime(2000)
  expect(revoke).not.toHaveBeenCalled()
  expect(workers[1].terminate).not.toHaveBeenCalled()
  workers[1].onmessage!({ data: 'walk' })
  await expect(inside).resolves.toBe('walk')
  expect(workers[1].terminate).toHaveBeenCalledOnce()
  vi.advanceTimersByTime(500)
  const retry = run(text, {}, next.signal)
  vi.advanceTimersByTime(1000)
  expect(create).toHaveBeenCalledOnce()
  expect(revoke).not.toHaveBeenCalled()
  workers[2].onmessage!({ data: 'another walk' })
  await expect(retry).resolves.toBe('another walk')
  vi.runAllTimers()
  expect(revoke).toHaveBeenCalledExactlyOnceWith(workers[0].url)
})

it('starts a changed graph separately and releases failed and cancelled scripts after startup', async () => {
  const { run, workers, create, revoke } = setup()
  const signal = new AbortController()
  const before = run(text, {}, signal.signal)
  const after = run(text + '/* lift closed */', {}, new AbortController().signal)
  expect(workers[1].url).not.toBe(workers[0].url)
  signal.abort()
  await expect(before).rejects.toBe(signal.signal.reason)
  await expect(run('never needed', {}, signal.signal)).rejects.toBe(signal.signal.reason)
  expect(create).toHaveBeenCalledTimes(2)
  workers[1].onerror!()
  await expect(after).rejects.toThrow('Indoor worker failed')
  expect(revoke).not.toHaveBeenCalled()
  vi.runAllTimers()
  expect(revoke.mock.calls).toEqual(workers.map(({ url }) => [url]))
  const again = run(text, {}, new AbortController().signal)
  expect(workers[2].url).not.toBe(workers[0].url)
  workers[2].onmessage!({ data: 'walk' })
  await expect(again).resolves.toBe('walk')
})
