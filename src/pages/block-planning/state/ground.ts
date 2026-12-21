/**
 * Step 5's *On this ground* read (`ground/GroundInstruments.tsx`), on the reviewer's click
 * (`docs/state-atoms.md`, **A read started by a click**). `readGroundInstruments` is unchanged and
 * takes `fetch`; its answer is kept in `Plan.groundReads` by `saveGroundRead`, which refuses an
 * answer for ground the block no longer covers. The panel owns the run: a second click, leaving the
 * panel or the registry going aborts the read.
 *
 * Portable.
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { isoNow } from '@/lib/state/clock'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch } from '@/lib/state/services'
import type { HistoryEntry } from '../review/history'
import { historyCatalogue, saveHistoryGround } from '../review/historyGround'
import type { GroundStage } from '../ground/groundRead'
import { groundFootprint, saveGroundRead } from '../ground/record'
import type { Block, Plan } from '../plan'
import { planAtom } from './plan'
import { loaded, readFailure, readStates, readWithProgress } from '@/lib/state/reads'

export type GroundReadState =
  | { status: 'idle' }
  | { status: 'reading'; stage: GroundStage | null }
  | { status: 'failed'; error: string }

/**
 * The click: the block shape as it stood when clicked, read as the ground stood on `asOf` where
 * the review is dated before today (`groundReadFor`).
 */
const panelGroundRead = (label: string) =>
  toolRuntime
    .fn((ask: { plan: Plan; block: Block; schedule: string; asOf: string | undefined; event?: HistoryEntry }, get) =>
      readStates({
        first: { status: 'reading', stage: null } as GroundReadState,
        read: Effect.gen(function* () {
          const { fetch } = yield* Fetch
          const readOn = (yield* isoNow).slice(0, 10)
          const { shape, signature } = groundFootprint(ask.plan, ask.block, ask.schedule)
          const { groundOverlay } = yield* loaded(() => import('../oldForest/oldForest'))
          const { readGroundInstruments } = yield* loaded(() => import('../ground/groundRead'))
          return readWithProgress(
            (signal, onProgress: (stage: GroundStage) => void) =>
              readGroundInstruments({
                footprint: shape.geometry,
                block: ask.block.id,
                schedule: ask.schedule,
                shape: shape.id,
                signature,
                fetch,
                signal,
                overlay: groundOverlay,
                readOn,
                asOf: ask.asOf,
                ...(ask.event ? { catalogue: historyCatalogue, withPrecedent: false } : {}),
                onProgress,
              }),
            readFailure,
          )
        }),
        progress: (stage): GroundReadState => ({ status: 'reading', stage }),
        done: (result): GroundReadState => {
          // The block was redrawn during the read: `saveGroundRead` refuses an answer for other ground.
          get.registry.update(planAtom, (p) =>
            ask.event ? saveHistoryGround(p, ask.event, result) : saveGroundRead(p, result),
          )
          return { status: 'idle' }
        },
        failed: (error): GroundReadState => ({ status: 'failed', error }),
      }),
    )
    .pipe(Atom.withLabel(label))

// Both panels may be mounted. Closing the dialog must only cancel its own request.
export const groundReadAtom = panelGroundRead('block-planning:ground-read')
export const historyGroundAtom = panelGroundRead('block-planning:history-ground-read')
