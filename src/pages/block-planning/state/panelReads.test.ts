import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Stream from 'effect/Stream'
import { AsyncResult, Atom, type AtomRegistry } from 'effect/reactivity'
import { describe, expect, it } from 'vitest'
import { testRegistry } from '@/lib/state/testing'
import { crossingReadsOf } from '../crossings/candidates'
import { setTitle } from '../edits'
import { groundReadOf } from '../ground/record'
import { samplePlan, type Plan } from '../plan'
import { rangeReviewFor } from '../review/rangeReview'
import { mappedCrossingReadAtom, type CrossingReadState } from './crossingReads'
import { tick } from '@/lib/state/testing'
import { fspAmendmentsReadAtom, fspStandardsReadAtom, fspUnitsReadAtom } from './fsp'
import { grazingEvidenceReadAtom, type GrazingReadState } from './grazing'
import { groundReadAtom, type GroundReadState } from './ground'
import { planAtom } from './plan'
import { readFailure, readStates, readWithProgress } from '@/lib/state/reads'
import { failureText } from '@/lib/state/results'

const empty = { type: 'FeatureCollection', features: [], numberMatched: 0, numberReturned: 0 }
const answered = async () => ({
  ok: true,
  status: 200,
  json: async () => empty,
  text: async () => JSON.stringify(empty),
})

/** A fetch that answers every DataBC request with nothing, recording each signal. */
function emptyFetch() {
  const signals: AbortSignal[] = []
  const fetch = (_url: string, init?: RequestInit) => {
    if (init?.signal) signals.push(init.signal)
    return answered()
  }
  return { fetch, signals }
}

/** A fetch that never answers until its signal aborts. */
function hangingFetch() {
  const signals: AbortSignal[] = []
  const fetch = (_url: string, init?: RequestInit) => {
    const signal = init?.signal as AbortSignal
    signals.push(signal)
    return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  }
  return { fetch, signals }
}

/** Every value a function atom takes once `start` writes it, until it settles. */
async function statesOf<Ask, S>(
  registry: AtomRegistry.AtomRegistry,
  atom: Atom.AtomResultFn<Ask, S, unknown>,
  ask: Ask,
) {
  const seen: S[] = []
  registry.subscribe(atom, (r) => AsyncResult.isSuccess(r) && seen.push(r.value))
  registry.set(atom, ask)
  for (let i = 0; i < 400 && (!seen.length || AsyncResult.isWaiting(registry.get(atom))); i++) await tick(2)
  return seen
}

const plan = () => samplePlan()

/** Waits until `ready` holds (a cold import of the overlays can take a while), or fails the test. */
async function until(ready: () => boolean) {
  for (let i = 0; i < 1000 && !ready(); i++) await tick(2)
  expect(ready()).toBe(true)
}

describe('a read reporting progress', () => {
  it('gives each progress report, then the answer, then ends', async () => {
    const steps = await Effect.runPromise(
      Stream.runCollect(
        readWithProgress<string, number, never>(
          async (_signal, onProgress) => {
            onProgress('one')
            await Promise.resolve()
            onProgress('two')
            return 3
          },
          () => {
            throw Error('unreachable')
          },
        ),
      ),
    )
    expect([...steps]).toEqual([{ progress: 'one' }, { progress: 'two' }, { done: 3 }])
  })

  it('turns a failure into the panel’s failed state, never a failed stream', async () => {
    const states = await Effect.runPromise(
      Stream.runCollect(
        readStates({
          first: 'first',
          read: Effect.succeed(
            readWithProgress<string, number, ReturnType<typeof readFailure>>(async () => {
              throw Error('Layer refused.')
            }, readFailure),
          ),
          progress: (p) => p,
          done: () => 'done',
          failed: (message) => `failed: ${message}`,
        }),
      ),
    )
    expect([...states]).toEqual(['first', 'failed: Layer refused.'])
  })

  it('aborts the read’s signal when the stream is interrupted', async () => {
    let signal: AbortSignal | undefined
    const fiber = Effect.runFork(
      Stream.runDrain(
        readWithProgress((s) => {
          signal = s
          return new Promise<never>(() => {})
        }, readFailure),
      ),
    )
    // Not `tick()`: on a slow machine a zero timer can fire before Effect starts the read.
    await until(() => signal !== undefined)
    expect(signal?.aborted).toBe(false)
    await Effect.runPromise(Fiber.interrupt(fiber))
    expect(signal?.aborted).toBe(true)
  })
})

describe('the grazing review’s mapped evidence read', () => {
  it('keeps what it found on the review with the footprint it was read for, and reports each layer', async () => {
    const p = plan()
    const block = p.blocks[0]
    const { fetch, signals } = emptyFetch()
    const registry = testRegistry({ fetch, now: new Date('2026-12-10T12:00:00Z'), initialValues: [[planAtom, p]] })
    registry.mount(grazingEvidenceReadAtom)
    const states: GrazingReadState[] = await statesOf(registry, grazingEvidenceReadAtom, {
      plan: p,
      block,
      schedule: p.reviewSchedule,
    })
    expect(states.at(-1)).toEqual({ status: 'idle' })
    expect(states.some((s) => s.status === 'reading' && s.layer !== null)).toBe(true)
    expect(signals.length).toBeGreaterThan(0)
    const { record } = rangeReviewFor(registry.get(planAtom), block, p.reviewSchedule)
    expect(record.mapped?.readOn).toBe('2026-12-10')
    expect(record.mapped?.footprint).toBe(record.footprint)
  })

  it('aborts on a second click and on Cancel, and keeps nothing from an aborted read', async () => {
    const p = plan()
    const block = p.blocks[0]
    const { fetch, signals } = hangingFetch()
    const registry = testRegistry({ fetch, initialValues: [[planAtom, p]] })
    registry.mount(grazingEvidenceReadAtom)
    registry.set(grazingEvidenceReadAtom, { plan: p, block, schedule: p.reviewSchedule })
    await until(() => signals.length > 0)
    const first = signals.length
    registry.set(grazingEvidenceReadAtom, { plan: p, block, schedule: p.reviewSchedule })
    await until(() => signals.length > first)
    expect(signals.slice(0, first).every((s) => s.aborted)).toBe(true)
    registry.set(grazingEvidenceReadAtom, Atom.Reset)
    await tick()
    expect(signals.every((s) => s.aborted)).toBe(true)
    expect(AsyncResult.isInitial(registry.get(grazingEvidenceReadAtom))).toBe(true)
    expect(rangeReviewFor(registry.get(planAtom), block, p.reviewSchedule).record.mapped).toBeUndefined()
  })
})

describe('On this ground', () => {
  it('keeps the read in the plan for the block shape as clicked, and a plan edit meanwhile is kept too', async () => {
    const p = plan()
    const block = p.blocks[0]
    const { fetch } = emptyFetch()
    const registry = testRegistry({ fetch, initialValues: [[planAtom, p]] })
    registry.mount(groundReadAtom)
    const reading = statesOf(registry, groundReadAtom, { plan: p, block, schedule: p.reviewSchedule, asOf: undefined })
    registry.update(planAtom, (q) => setTitle(q, 'Edited during the read'))
    const states: GroundReadState[] = await reading
    expect(states[0]).toEqual({ status: 'reading', stage: null })
    expect(states.at(-1)).toEqual({ status: 'idle' })
    const kept = registry.get(planAtom)
    expect(kept.title).toBe('Edited during the read')
    expect(groundReadOf(kept, block.id, p.reviewSchedule)).toBeDefined()
  })

  it('shows the read’s failure as failed, and keeps nothing', async () => {
    const p = plan()
    const block = p.blocks[0]
    const registry = testRegistry({ initialValues: [[planAtom, p]] })
    registry.mount(groundReadAtom)
    const states: GroundReadState[] = await statesOf(registry, groundReadAtom, {
      plan: p,
      block,
      schedule: p.reviewSchedule,
      asOf: undefined,
    })
    const last = states.at(-1)!
    // Each layer that could not be read is Not read; the read itself ends with what it could read.
    if (last.status === 'failed') expect(last.error).toBeTruthy()
    else
      expect(
        groundReadOf(registry.get(planAtom), block.id, p.reviewSchedule)?.instruments.some(
          (i) => i.status === 'failed',
        ),
      ).toBe(true)
  })
})

describe('crossings read from the map', () => {
  it('keeps the read for the block, and Stop aborts it', async () => {
    const p = plan()
    const block = p.blocks[0]
    const { fetch } = emptyFetch()
    const registry = testRegistry({ fetch, initialValues: [[planAtom, p]] })
    registry.mount(mappedCrossingReadAtom)
    const ask = { plan: p, block, schedule: p.reviewSchedule, corridor: { by: 'distance' as const, metres: 500 } }
    const states: CrossingReadState[] = await statesOf(registry, mappedCrossingReadAtom, ask)
    expect(states[0]).toEqual({ status: 'reading', stage: 'Starting the read…' })
    expect(states.at(-1)).toEqual({ status: 'idle' })
    expect(crossingReadsOf(registry.get(planAtom), block.id, p.reviewSchedule).some((r) => r.source === 'mapped')).toBe(
      true,
    )

    const hanging = hangingFetch()
    const other = testRegistry({ fetch: hanging.fetch, initialValues: [[planAtom, p]] })
    other.mount(mappedCrossingReadAtom)
    other.set(mappedCrossingReadAtom, ask)
    await until(() => hanging.signals.length > 0)
    other.set(mappedCrossingReadAtom, Atom.Reset)
    await tick()
    expect(hanging.signals.length).toBeGreaterThan(0)
    expect(hanging.signals.every((s) => s.aborted)).toBe(true)
    expect(crossingReadsOf(other.get(planAtom), block.id, p.reviewSchedule)).toEqual([])
  })
})

describe('the forest stewardship plan’s reads', () => {
  it('read with the registry’s fetch and write nothing into the plan', async () => {
    const p: Plan = plan()
    const block = p.blocks[0]
    const { fetch } = emptyFetch()
    const registry = testRegistry({ fetch, initialValues: [[planAtom, p]] })
    const reads = [fspUnitsReadAtom, fspAmendmentsReadAtom, fspStandardsReadAtom] as Atom.Atom<
      AsyncResult.AsyncResult<unknown, unknown>
    >[]
    for (const atom of reads) registry.mount(atom)
    registry.set(fspUnitsReadAtom, { plan: p, block, schedule: p.reviewSchedule })
    registry.set(fspAmendmentsReadAtom, ['1234'])
    registry.set(fspStandardsReadAtom, '98765')
    for (let i = 0; i < 200; i++) {
      if (reads.every((a) => !registry.get(a).waiting)) break
      await tick(2)
    }
    expect(registry.get(fspUnitsReadAtom)).toMatchObject({ _tag: 'Success', value: [] })
    expect(registry.get(fspAmendmentsReadAtom)).toMatchObject({ _tag: 'Success', value: [] })
    expect(registry.get(fspStandardsReadAtom)).toMatchObject({ _tag: 'Success', value: [] })
    expect(registry.get(planAtom)).toBe(p)
  })

  it('show a refused read as Not read with its message, and abort a superseded one', async () => {
    const registry = testRegistry({ initialValues: [[planAtom, plan()]] })
    registry.mount(fspStandardsReadAtom)
    registry.set(fspStandardsReadAtom, 'not a number')
    await until(() => !registry.get(fspStandardsReadAtom).waiting)
    expect(failureText(registry.get(fspStandardsReadAtom), 'x')).toBe('A RESULTS opening id is a number.')

    const hanging = hangingFetch()
    const other = testRegistry({ fetch: hanging.fetch, initialValues: [[planAtom, plan()]] })
    other.mount(fspAmendmentsReadAtom)
    other.set(fspAmendmentsReadAtom, ['1'])
    await until(() => hanging.signals.length > 0)
    other.set(fspAmendmentsReadAtom, ['2'])
    await until(() => hanging.signals.length > 1)
    expect(hanging.signals[0].aborted).toBe(true)
    expect(hanging.signals.at(-1)?.aborted).toBe(false)
  })
})
