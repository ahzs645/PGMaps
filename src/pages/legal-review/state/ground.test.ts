import { describe, expect, it } from 'vitest'
import { Atom } from 'effect/reactivity'
import { settledValue, testRegistry } from '@/lib/state/testing'
import { addCase, caseGroundKey, caseGroundState, emptyReviewFile, type LegalCase } from '../reviewFile'
import { reviewFileAtom } from './review'
import { caseGroundReadAtom, groundReadOn, type CaseGroundReadState } from './ground'

const square = {
  type: 'Polygon' as const,
  coordinates: [
    [
      [-122.8, 53.9],
      [-122.79, 53.9],
      [-122.79, 53.91],
      [-122.8, 53.91],
      [-122.8, 53.9],
    ],
  ],
}
const emptyAnswer = () =>
  new Response(JSON.stringify({ type: 'FeatureCollection', features: [], numberMatched: 0, totalFeatures: 0 }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })

function blockCase(date = '2026-11-27') {
  const made = addCase(emptyReviewFile(), 'block', { shape: square, date })
  return { file: made.file, legalCase: made.file.cases[0] as LegalCase }
}

describe('the case ground read atom', () => {
  it('reads with the registry’s fetch, keeps the read on its case and offers nothing by itself', async () => {
    const { file, legalCase } = blockCase()
    const asked: string[] = []
    const registry = testRegistry({
      now: Date.UTC(2026, 11, 10, 12),
      initialValues: [[reviewFileAtom, file]],
      fetch: async (url, init) => {
        asked.push(String(init?.body ?? url))
        return emptyAnswer()
      },
    })
    const seen: CaseGroundReadState[] = []
    registry.subscribe(caseGroundReadAtom, (r) => {
      if (r._tag === 'Success') seen.push(r.value)
    })
    registry.set(caseGroundReadAtom, legalCase)
    expect(await settledValue(registry, caseGroundReadAtom)).toEqual({ status: 'idle' })
    expect(asked.length).toBeGreaterThan(0)
    expect(seen[0]).toEqual({ status: 'reading', stage: 'Starting the read…' })
    // Each layer is named with the count read so far, and the count reaches the last layer but one: progress is said
    // as a read ends, not only as one starts.
    const counts = seen.flatMap((s) => (s.status === 'reading' && s.layers ? [s.layers] : []))
    expect(counts.length).toBeGreaterThan(0)
    expect(Math.max(...counts.map((c) => c.done))).toBe(counts[0].total - 1)
    const kept = registry.get(reviewFileAtom).cases[0]
    const ground = caseGroundState(kept)
    expect(ground.kind).toBe('current')
    expect(ground.kind !== 'none' && ground.read.readOn).toBe('2026-12-10')
    expect(ground.kind !== 'none' && ground.read.footprint).toBe(caseGroundKey(legalCase)!.signature)
    // The answers are the reviewer's: the read changed no fact set.
    expect(kept.review.sets).toEqual(legalCase.review.sets)
  })

  it('keeps a read whose layers could not be read as not read, never as nothing mapped', async () => {
    const { file, legalCase } = blockCase()
    const registry = testRegistry({
      initialValues: [[reviewFileAtom, file]],
      fetch: async () => {
        throw Error('offline')
      },
    })
    registry.set(caseGroundReadAtom, legalCase)
    expect(await settledValue(registry, caseGroundReadAtom)).toEqual({ status: 'idle' })
    const ground = caseGroundState(registry.get(reviewFileAtom).cases[0])
    if (ground.kind === 'none') throw Error('The read was not kept.')
    expect(ground.read.instruments.some((r) => r.status === 'failed')).toBe(true)
    expect(ground.read.instruments.every((r) => r.features.length === 0)).toBe(true)
  })

  it('aborts the read on Cancel and on a newer click, and keeps only the newer’s', async () => {
    const { file, legalCase } = blockCase()
    const signals: AbortSignal[] = []
    const registry = testRegistry({
      initialValues: [[reviewFileAtom, file]],
      fetch: (_url, init) => {
        const signal = init?.signal as AbortSignal
        signals.push(signal)
        return new Promise((resolve, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason))
          setTimeout(() => resolve(emptyAnswer()), 5)
        })
      },
    })
    const release = registry.mount(caseGroundReadAtom)
    registry.set(caseGroundReadAtom, legalCase)
    await new Promise((r) => setTimeout(r, 30))
    expect(signals.length).toBeGreaterThan(0)
    const before = signals.length
    registry.set(caseGroundReadAtom, Atom.Reset)
    expect(signals.slice(0, before).some((s) => s.aborted)).toBe(true)
    expect(registry.get(caseGroundReadAtom)._tag).toBe('Initial')
    expect(caseGroundState(registry.get(reviewFileAtom).cases[0]).kind).toBe('none')

    registry.set(caseGroundReadAtom, legalCase)
    await new Promise((r) => setTimeout(r, 30))
    const second = signals.length
    registry.set(caseGroundReadAtom, legalCase)
    expect(await settledValue(registry, caseGroundReadAtom)).toEqual({ status: 'idle' })
    expect(signals.slice(before, second).some((s) => s.aborted)).toBe(true)
    expect(signals.at(-1)?.aborted).toBe(false)
    expect(caseGroundState(registry.get(reviewFileAtom).cases[0]).kind).toBe('current')
    release()
  })

  it('stops the read when the registry goes', async () => {
    const { file, legalCase } = blockCase()
    const signals: AbortSignal[] = []
    const registry = testRegistry({
      initialValues: [[reviewFileAtom, file]],
      fetch: (_url, init) => {
        const signal = init?.signal as AbortSignal
        signals.push(signal)
        return new Promise(() => {})
      },
    })
    registry.mount(caseGroundReadAtom)
    registry.set(caseGroundReadAtom, legalCase)
    await new Promise((r) => setTimeout(r, 30))
    expect(signals.length).toBeGreaterThan(0)
    registry.dispose()
    expect(signals.every((s) => s.aborted)).toBe(true)
  })

  it('stamps a gravel pit part with British Columbia’s day and any other case with this device’s day', () => {
    const lateEvening = Date.UTC(2026, 11, 11, 3) // 19:00 on the 10th in Vancouver
    expect(groundReadOn({ pitPart: 'pit' }, lateEvening)).toBe('2026-12-10')
    expect(groundReadOn({}, new Date(2026, 11, 10, 19).getTime())).toBe('2026-12-10')
  })
})
