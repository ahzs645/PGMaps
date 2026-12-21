import { describe, expect, it } from 'vitest'
import { settled, settledValue, testRegistry } from '@/lib/state/testing'
import { samplePlan } from '../plan'
import { currentTenureRead } from '../review/TenureRecords'
import { keptTenureReadAtom, tenureReadAtom } from './tenure'

const empty = { type: 'FeatureCollection', features: [], numberMatched: 0 }

describe('the tenure read atom', () => {
  it('reads with the registry’s fetch and keeps what it found for the footprint read', async () => {
    const plan = samplePlan()
    const block = plan.blocks[0]
    const asked: string[] = []
    const registry = testRegistry({
      fetch: async (url, init) => {
        asked.push(String(init?.body ?? url))
        return { ok: true, status: 200, json: async () => empty }
      },
    })
    registry.set(tenureReadAtom, { plan, block, schedule: plan.reviewSchedule })
    const kept = await settledValue(registry, tenureReadAtom)
    expect(asked.length).toBeGreaterThan(0)
    expect(kept.read.records).toEqual([])
    expect(kept.read.failed).toEqual([])
    expect(registry.get(keptTenureReadAtom)).toBe(kept)
    expect(currentTenureRead(plan, block, plan.reviewSchedule, kept)).toBe(kept.read)
  })

  it('aborts the earlier click when a second supersedes it, and keeps only the second’s', async () => {
    const plan = samplePlan()
    const block = plan.blocks[0]
    const moved = { ...plan, reviewSchedule: plan.reviewSchedule }
    const signals: AbortSignal[] = []
    const registry = testRegistry({
      fetch: (_url, init) => {
        const signal = init?.signal as AbortSignal
        signals.push(signal)
        return new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason))
          setTimeout(() => resolve({ ok: true, status: 200, json: async () => empty }), 5)
        })
      },
    })
    const release = registry.mount(tenureReadAtom)
    registry.set(tenureReadAtom, { plan, block, schedule: plan.reviewSchedule })
    await new Promise((r) => setTimeout(r, 1))
    registry.set(tenureReadAtom, { plan: moved, block, schedule: plan.reviewSchedule })
    const result = await settled(registry, tenureReadAtom)
    expect(result._tag).toBe('Success')
    expect(registry.get(keptTenureReadAtom)).toBe(result._tag === 'Success' ? result.value : null)
    expect(signals[0].aborted).toBe(true)
    expect(signals.at(-1)?.aborted).toBe(false)
    release()
  })
})
