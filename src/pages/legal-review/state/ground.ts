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
import { localDayOf } from '@/lib/localDay'

export type CaseGroundReadState =
  | { status: 'idle' }
  | {
      status: 'reading'
      /** What is being read now, as a sentence. */
      stage: string
      /** Layers read of the catalogue's, while the layers are read; absent before and after them. */
      layers?: { done: number; total: number }
      /** Every layer is read and what RESULTS records nearby is being read. */
      layersRead?: boolean
    }
  | { status: 'failed'; error: string }

export const IDLE_GROUND_READ: CaseGroundReadState = { status: 'idle' }

/** What a read is doing, as the panel prints it under its bar: the layer's own title, which the count stands beside. */
export const groundStageText = (stage: GroundStage) =>
  stage.kind === 'layer' ? `${stage.layer.title}…` : `What RESULTS records nearby: ${stage.step}…`

/** A stage as the panel's state: its sentence, and the layers read so far while layers are being read. */
export const groundStageState = (stage: GroundStage): CaseGroundReadState => ({
  status: 'reading',
  stage: groundStageText(stage),
  ...(stage.kind === 'layer' ? { layers: { done: stage.done, total: stage.total } } : { layersRead: true }),
})

/** The day a read is stamped with: British Columbia's for a gravel pit's parts, else today on this device. */
export const groundReadOn = (legalCase: Pick<LegalCase, 'pitPart'>, millis: number) =>
  legalCase.pitPart ? bcDayOf(millis) : localDayOf(millis)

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
      progress: groundStageState,
      done: (read): CaseGroundReadState => {
        get.registry.update(reviewFileAtom, (f) => saveCaseGroundRead(f, read))
        return IDLE_GROUND_READ
      },
      failed: (error): CaseGroundReadState => ({ status: 'failed', error }),
    })
  })
  .pipe(Atom.withLabel('legal-review:case-ground-read'))
