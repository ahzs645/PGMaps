/**
 * The grazing review's mapped evidence (`review/GrazingEvidence.tsx`), read on the reviewer's click
 * (`docs/state-atoms.md`, **A read started by a click**). The read itself (`readMappedEvidence`) is
 * unchanged and takes `fetch`; what it found is kept on the review with the footprint it was read
 * for, and dropped if the block was redrawn while it read. The panel owns the run (`useOwnedRun`):
 * a second click, Cancel or leaving it aborts the read.
 *
 * Portable.
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { isoNow } from '@/lib/state/clock'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch } from '@/lib/state/services'
import { saveRangeReview } from '../edits'
import { entryOf, shapeOf, type Block, type MappedLayerId, type Plan } from '../plan'
import { shapeSignature } from '../records'
import { readMappedEvidence } from '../review/grazingEvidence'
import { rangeReviewFor } from '../review/rangeReview'
import { planAtom } from './plan'
import { loaded, readFailure, readStates, readWithProgress } from '@/lib/state/reads'

export type GrazingReadState =
  | { status: 'idle' }
  | { status: 'reading'; layer: MappedLayerId | null }
  | { status: 'failed'; error: string }

/** The click: reads the layers against the block shape as it stood when clicked. */
export const grazingEvidenceReadAtom = toolRuntime
  .fn((ask: { plan: Plan; block: Block; schedule: string }, get) =>
    readStates({
      first: { status: 'reading', layer: null } as GrazingReadState,
      read: Effect.gen(function* () {
        const { fetch } = yield* Fetch
        const readOn = (yield* isoNow).slice(0, 10)
        const { block, schedule } = ask
        const shape = shapeOf(block, entryOf(ask.plan, schedule, block.id))
        const signature = shapeSignature(shape.geometry)
        const { nearFootprint, overlapsWith } = yield* loaded(() => import('../oldForest/oldForest'))
        return readWithProgress(
          (signal, onProgress: (layer: MappedLayerId) => void) =>
            readMappedEvidence({
              footprint: shape.geometry,
              shape: shape.id,
              signature,
              fetch,
              signal,
              measure: overlapsWith,
              near: nearFootprint,
              readOn,
              onProgress,
            }),
          readFailure,
        )
      }),
      progress: (layer): GrazingReadState => ({ status: 'reading', layer }),
      done: (evidence): GrazingReadState => {
        get.registry.update(planAtom, (p) => {
          const next = rangeReviewFor(p, ask.block, ask.schedule).record
          // The block was redrawn during the read: what came back describes other ground.
          if (next.shape !== evidence.shape || next.footprint !== evidence.footprint) return p
          return saveRangeReview(p, { ...next, mapped: evidence })
        })
        return { status: 'idle' }
      },
      failed: (error): GrazingReadState => ({ status: 'failed', error }),
    }),
  )
  .pipe(Atom.withLabel('block-planning:grazing-evidence-read'))
