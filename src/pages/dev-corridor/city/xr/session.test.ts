import { describe, expect, it, vi } from 'vitest'
import { vrSession, type Present, type VRStatus } from './session'

function fixture(ready: Promise<void> = Promise.resolve()) {
  const events = new EventTarget()
  const end = vi.fn(async () => {
    events.dispatchEvent(new Event('end'))
  })
  const headset = Object.assign(events, { end }) as unknown as XRSession
  const request = vi.fn(async () => headset)
  const dispose = vi.fn()
  const connect = vi.fn<Present>(() => ({ ready, dispose }))
  const load = vi.fn(async () => connect)
  const resume = vi.fn()
  const manager = vrSession({ request, load, resume })
  const statuses: VRStatus[] = []
  const listeners = new Map<VRStatus, () => void>()
  function until(next: VRStatus) {
    if (statuses.includes(next)) return Promise.resolve()
    return new Promise<void>((resolve) => listeners.set(next, resolve))
  }
  function click() {
    manager.toggle((status) => {
      statuses.push(status)
      listeners.get(status)?.()
    })
  }
  return { manager, statuses, until, click, request, headset, end, load, connect, resume, dispose }
}

describe('Immersive VR lifecycle', () => {
  it('requests during the gesture only, ignores double clicks and releases the session once', async () => {
    const run = fixture()
    expect(run.request).not.toHaveBeenCalled()
    run.click()
    run.click()
    expect(run.request).toHaveBeenCalledTimes(1)
    expect(run.manager.busy()).toBe(true)
    await run.until('active')
    run.click()
    await run.until('ended')
    expect(run.statuses).toEqual(['starting', 'active', 'ending', 'ended'])
    expect(run.end).toHaveBeenCalledTimes(1)
    expect(run.dispose).toHaveBeenCalledTimes(1)
    expect(run.resume).toHaveBeenCalledTimes(1)
    expect(run.manager.busy()).toBe(false)
  })
  it('waits for the browser end event before resuming the desktop renderer', async () => {
    const run = fixture()
    run.end.mockResolvedValueOnce(undefined)
    run.click()
    await run.until('active')
    run.click()
    await Promise.resolve()
    expect(run.manager.busy()).toBe(true)
    expect(run.resume).not.toHaveBeenCalled()
    run.headset.dispatchEvent(new Event('end'))
    expect(run.manager.busy()).toBe(false)
    expect(run.resume).toHaveBeenCalledTimes(1)
  })
  it('does not load any presentation code on denial and allows a later attempt', async () => {
    const run = fixture()
    run.request.mockRejectedValueOnce(new DOMException('Declined', 'NotAllowedError'))
    run.click()
    await run.until('denied')
    expect(run.load).not.toHaveBeenCalled()
    expect(run.manager.busy()).toBe(false)
    run.click()
    await run.until('active')
    run.headset.dispatchEvent(new Event('end'))
    expect(run.end).not.toHaveBeenCalled()
    expect(run.resume).toHaveBeenCalledTimes(2)
    expect(run.dispose).toHaveBeenCalledTimes(1)
  })
  it('returns a late approval without attaching it to a removed map', async () => {
    const run = fixture()
    run.click()
    run.manager.dispose()
    await Promise.resolve()
    expect(run.end).toHaveBeenCalledTimes(1)
    expect(run.load).not.toHaveBeenCalled()
    expect(run.resume).not.toHaveBeenCalled()
    expect(run.manager.busy()).toBe(false)
  })
  it('releases a failed renderer and handles failure during a frame', async () => {
    let reject!: (error: Error) => void
    const run = fixture(
      new Promise<void>((_, failed) => {
        reject = failed
      }),
    )
    run.click()
    await run.request.mock.results[0].value
    await run.load.mock.results[0].value
    reject(new Error('No tracking space'))
    await run.until('failed')
    expect(run.dispose).toHaveBeenCalledTimes(1)
    expect(run.manager.busy()).toBe(false)
    const next = fixture()
    next.click()
    await next.until('active')
    const onFailure = next.connect.mock.calls[0][1]
    onFailure()
    onFailure()
    await next.until('failed')
    expect(next.end).toHaveBeenCalledTimes(1)
    expect(next.resume).toHaveBeenCalledTimes(1)
  })
  it('keeps an external end during setup final, even after setup resolves', async () => {
    let complete!: () => void
    const run = fixture(
      new Promise<void>((resolve) => {
        complete = resolve
      }),
    )
    run.click()
    await run.request.mock.results[0].value
    await run.load.mock.results[0].value
    run.headset.dispatchEvent(new Event('end'))
    complete()
    await Promise.resolve()
    expect(run.dispose).toHaveBeenCalledTimes(1)
    expect(run.statuses).toEqual(['starting', 'ended'])
  })
})
