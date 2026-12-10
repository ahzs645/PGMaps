/**
 * The ground under a case, read on the reviewer's click (`steps/CaseGround.tsx`), as a function atom
 * (`docs/state-atoms.md`, **A read started by a click**). The read is the block planner's
 * (`readGroundInstruments`, `fetch` passed in from the `Fetch` service); what it finds is kept on the case through
 * `saveCaseGroundRead`, keyed to the case's footprint (`caseGroundKey`), and offers nothing until the reviewer's
 * **Use**. A newer click, Cancel (`Atom.Reset`) or another case chosen interrupts the read and aborts its requests.
 * Portable.
 */
import * as Effect from 'effect/Effect'
import * as Queue from 'effect/Queue'
import { Atom } from 'effect/reactivity'
import * as Stream from 'effect/Stream'
import * as Clock from 'effect/Clock'
import type { GroundStage } from '@/lib/legal/ground/groundRead'
import { groundReadFor } from '@/lib/legal/ground/groundRecord'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch } from '@/lib/state/services'
import { bcDayOf, pitCatalogue } from '../gravelPit'
import { caseFootprint, caseGroundKey, CASE_SCHEDULE, saveCaseGroundRead, type LegalCase } from '../reviewFile'
import { reviewFileAtom } from './review'

export type CaseGroundReadState =
  | { status: 'idle' }
  | { status: 'reading'; stage: string }
  | { status: 'failed'; error: string }

export const IDLE_GROUND_READ: CaseGroundReadState = { status: 'idle' }

/** A read's progress as the panel prints it. */
export const groundStageText = (stage: GroundStage) =>
  stage.kind === 'layer'
    ? `Reading ${stage.layer.title.toLowerCase()}… (${stage.done} of ${stage.total} layers)`
    : `Reading RESULTS precedent: ${stage.step}…`

/** The day a read is stamped with: British Columbia's for a gravel pit's parts, else today in UTC, as before. */
export const groundReadOn = (legalCase: Pick<LegalCase, 'pitPart'>, millis: number) =>
  legalCase.pitPart ? bcDayOf(millis) : new Date(millis).toISOString().slice(0, 10)

/**
 * The click: reads the ground under the case as it stood when clicked. Its value runs from "Starting the read…"
 * through each layer to `idle` once the read is kept on the case, or `failed` with the reason.
 */
export const caseGroundReadAtom = toolRuntime
  .fn((legalCase: LegalCase, get) =>
    Stream.callback<CaseGroundReadState, never, Fetch>((queue) =>
      Effect.gen(function* () {
        const key = caseGroundKey(legalCase)
        const footprint = caseFootprint(legalCase)
        if (!key || !footprint) return yield* Queue.end(queue)
        Queue.offerUnsafe(queue, { status: 'reading', stage: 'Starting the read…' })
        const { fetch } = yield* Fetch
        const readOn = groundReadOn(legalCase, yield* Clock.currentTimeMillis)
        const outcome = yield* Effect.tryPromise({
          try: async (signal) => {
            const [{ groundOverlay }, { readGroundInstruments }] = await Promise.all([
              import('@/lib/geo/albersOverlay'),
              import('@/lib/legal/ground/groundRead'),
            ])
            return readGroundInstruments({
              ...(legalCase.pitPart ? { catalogue: pitCatalogue, withPrecedent: false } : {}),
              footprint,
              block: key.block,
              schedule: CASE_SCHEDULE,
              shape: key.shape,
              signature: key.signature,
              fetch,
              signal,
              overlay: groundOverlay,
              readOn,
              asOf: groundReadFor(legalCase.review.date, readOn),
              onProgress: (stage) => Queue.offerUnsafe(queue, { status: 'reading', stage: groundStageText(stage) }),
            })
          },
          catch: (e) => (e instanceof Error ? e.message : 'The read failed.'),
        }).pipe(Effect.result)
        if (outcome._tag === 'Success') {
          get.registry.update(reviewFileAtom, (f) => saveCaseGroundRead(f, outcome.success))
          Queue.offerUnsafe(queue, IDLE_GROUND_READ)
        } else Queue.offerUnsafe(queue, { status: 'failed', error: outcome.failure })
        yield* Queue.end(queue)
      }),
    ),
  )
  .pipe(Atom.withLabel('legal-review:case-ground-read'))
