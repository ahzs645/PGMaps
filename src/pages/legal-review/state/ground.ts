/**
 * The ground under a case, read on the reviewer's click (`steps/CaseGround.tsx`), as a function atom
 * (`docs/state-atoms.md`, **A read started by a click**). The read is the block planner's
 * (`readGroundInstruments`, `fetch` passed in from the `Fetch` service); what it finds is kept on the case through
 * `saveCaseGroundRead`, keyed to the case's footprint (`caseGroundKey`), and offers nothing until the reviewer's
 * **Use**. A newer click, Cancel (`Atom.Reset`) or another case chosen interrupts the read and aborts its requests.
 * Its progress comes from the reader's `onProgress` through `readWithProgress` (`@/lib/state/reads`). Portable.
 */
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import * as Stream from 'effect/Stream'
import type { GroundStage } from '@/lib/legal/ground/groundRead'
import { groundReadFor } from '@/lib/legal/ground/groundRecord'
import { loaded, readFailure, readStates, readWithProgress } from '@/lib/state/reads'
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
  .fn((legalCase: LegalCase, get) => {
    const key = caseGroundKey(legalCase)
    const footprint = caseFootprint(legalCase)
    if (!key || !footprint) return Stream.empty
    return readStates({
      first: { status: 'reading', stage: 'Starting the read…' } as CaseGroundReadState,
      read: Effect.gen(function* () {
        const { fetch } = yield* Fetch
        const readOn = groundReadOn(legalCase, yield* Clock.currentTimeMillis)
        const { groundOverlay } = yield* loaded(() => import('@/lib/geo/albersOverlay'))
        const { readGroundInstruments } = yield* loaded(() => import('@/lib/legal/ground/groundRead'))
        return readWithProgress(
          (signal, onProgress: (stage: GroundStage) => void) =>
            readGroundInstruments({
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
              onProgress,
            }),
          readFailure,
        )
      }),
      progress: (stage): CaseGroundReadState => ({ status: 'reading', stage: groundStageText(stage) }),
      done: (read): CaseGroundReadState => {
        get.registry.update(reviewFileAtom, (f) => saveCaseGroundRead(f, read))
        return IDLE_GROUND_READ
      },
      failed: (error): CaseGroundReadState => ({ status: 'failed', error }),
    })
  })
  .pipe(Atom.withLabel('legal-review:case-ground-read'))
