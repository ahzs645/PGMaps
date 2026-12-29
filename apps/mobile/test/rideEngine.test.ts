import { describe, expect, it, vi } from 'vitest'
import { rendererUrl } from '@/lib/engines/catalogue'
import { SITE_CONFIG } from '@/lib/siteConfig'
import { dispatchControl } from '../src/ski/rideControls'
import { fieldRidePlan, localWorkerEntry, planWithAdapter } from '../src/ski/rideEngine'

describe('Field Free Ride', () => {
  it('requests the shared SmartImposter worker even with a touch screen, and releases its local entry', async () => {
    const plan = fieldRidePlan(true, true, true)
    expect(plan.engine).toBe('smartimposter')
    expect(plan.url).toBe(rendererUrl('smartimposter', { BASE_URL: SITE_CONFIG.origin }))
    const lifetime = new AbortController()
    const entry = localWorkerEntry(plan, lifetime.signal)
    expect(entry.url).toMatch(/^blob:/)
    expect(await (await fetch(entry.url!)).text()).toBe('import ' + JSON.stringify(plan.url))
    lifetime.abort()
    await expect(fetch(entry.url!)).rejects.toThrow()
  })

  it('uses the built-in ride when offline, without WebGPU, or when a worker cannot be started', () => {
    expect(fieldRidePlan(true, true, false)).toMatchObject({
      engine: null,
      reason: expect.stringMatching(/connection/),
    })
    expect(fieldRidePlan(true, false, true)).toMatchObject({ engine: null, reason: expect.stringMatching(/WebGPU/) })
    expect(fieldRidePlan(true, false, true, false)).toMatchObject({
      engine: null,
      reason: expect.stringMatching(/loaded over http:/),
    })
    expect(fieldRidePlan(false, true, true)).toMatchObject({ engine: null, reason: null })
    const blob = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      throw Error('blocked')
    })
    try {
      expect(localWorkerEntry(fieldRidePlan(true, true, true), new AbortController().signal)).toMatchObject({
        engine: null,
        reason: expect.stringMatching(/worker/),
      })
    } finally {
      blob.mockRestore()
    }
  })

  it('starts on Three.js at once where WebGPU has no adapter, and otherwise leaves the engine to try', async () => {
    const plan = fieldRidePlan(true, true, true)
    const asked = (requestAdapter: () => Promise<unknown>) => planWithAdapter(plan, { requestAdapter })
    expect(await asked(async () => null)).toMatchObject({
      engine: null,
      reason: expect.stringMatching(/compatible graphics adapter/),
    })
    expect(await asked(async () => ({}))).toBe(plan)
    expect(await asked(() => Promise.reject(Error('lost')))).toBe(plan)
    expect(await planWithAdapter(plan, undefined)).toBe(plan)
    vi.useFakeTimers()
    try {
      const silent = asked(() => new Promise(() => {}))
      await vi.advanceTimersByTimeAsync(1000)
      expect(await silent).toBe(plan)
    } finally {
      vi.useRealTimers()
    }
  })

  it('forwards the pause sheet actions as taps only', () => {
    const send = vi.fn()
    for (const action of ['pause', 'resume', 'replay', 'photo', 'tuner']) {
      dispatchControl(send, action)
      dispatchControl(send, action, 'down')
    }
    expect(send.mock.calls).toEqual([['pause'], ['resume'], ['replay'], ['photo'], ['tuner']])
  })
})
